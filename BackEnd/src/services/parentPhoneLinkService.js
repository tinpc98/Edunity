const { connection } = require("mongoose");
const { FamilyInvite, FamilyLink, User } = require("../models");
const {
  ParentContact,
  ParentPhoneLink,
  ParentNotificationOutbox,
} = require("../models/parentRegistrationModels");
const { audit } = require("./auditService");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");
const { assertId, validationError, paged } = require("../utils/http");
const { verifyPasswordAsync } = require("../utils/password");
const { getStudentAge, MIN_AGE_WITHOUT_PARENT } = require("../utils/studentAge");
const pii = require("../utils/pii");
const otp = require("./parentOtpService");

const active = { status: "ACTIVE", isDeleted: { $ne: true } };
const LINK = "PARENT_LINK_CONFIRMATION";
const pending = "PENDING_VERIFICATION";
const relations = new Set(["FATHER", "MOTHER", "GUARDIAN", "OTHER"]);
const inviteTTL = 7 * 86_400_000;
const unavailable = () =>
  NOT_FOUND("Lời mời liên kết không khả dụng. Vui lòng liên hệ Edunity.");
const conflict = () =>
  new AppError(
    "Yêu cầu liên kết đã thay đổi hoặc cần Edunity hỗ trợ.",
    "PARENT_LINK_CONFLICT",
    409,
  );
const reasonFor = (input) => {
  if (typeof input !== "string" || !input.trim() || input.trim().length > 300)
    throw validationError("Nhập lý do từ 1 đến 300 ký tự.");
  return input.trim();
};
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function declaration(body) {
  if (!relations.has(body?.relationship))
    throw validationError("Chọn mối quan hệ với phụ huynh.");
  const fullName =
    body.fullName === undefined || body.fullName === "" ? "" : body.fullName;
  if (typeof fullName !== "string" || fullName.trim().length > 100)
    throw validationError("Họ tên phụ huynh tối đa 100 ký tự.");
  return {
    phone: otp.normalize(body.phone),
    relationship: body.relationship,
    fullName: fullName.trim(),
  };
}

function studentDetails(body) {
  const date =
    typeof body.dateOfBirth === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(body.dateOfBirth)
      ? new Date(`${body.dateOfBirth}T00:00:00Z`)
      : null;
  if (
    !date ||
    !Number.isFinite(+date) ||
    date.toISOString().slice(0, 10) !== body.dateOfBirth ||
    date >= new Date() ||
    date.getUTCFullYear() < 1900
  )
    throw validationError("Nhập ngày sinh hợp lệ.");

  const details = { dateOfBirth: date };
  if (body.schoolGrade !== undefined && body.schoolGrade !== null) {
    if (
      !Number.isInteger(body.schoolGrade) ||
      body.schoolGrade < 1 ||
      body.schoolGrade > 12
    )
      throw validationError("Lớp đang học không hợp lệ.");
    details.schoolGrade = body.schoolGrade;
  }
  return details;
}

function invitationToken(nonce) {
  return Buffer.from(
    pii.blindIndex(`parent-invitation:${nonce}`),
    "hex",
  ).toString("base64url");
}

async function findContact(phone, session) {
  const phoneHash = otp.phoneHash(phone);
  return ParentContact.findOneAndUpdate(
    { phoneHash },
    {
      $setOnInsert: {
        phoneHash,
        phoneCipher: pii.encrypt(phone),
        phoneLast4: phone.slice(-4),
        accountStatus: "CONTACT_ONLY",
      },
    },
    { upsert: true, returnDocument: "after", session },
  ).lean();
}

async function enqueue(
  link,
  event,
  entity,
  channel,
  session = null,
  occurredAt = new Date(),
) {
  const scopedId =
    event === "STUDENT_WEEKLY_REPORT" ? link.contactId : link._id;
  const key = `${scopedId}:${event}:${entity}:${channel}`;
  await ParentNotificationOutbox.updateOne(
    { key },
    {
      $setOnInsert: {
        key,
        linkId: link._id,
        event,
        entity: String(entity),
        occurredAt,
        channel,
        purgeAt: new Date(+occurredAt + 120 * 86_400_000),
      },
    },
    { upsert: true, session },
  );
}

async function inviteLink(studentId, contact, details, session, link = null) {
  const now = new Date();
  if (contact.accountStatus === "SUSPENDED") throw conflict();
  if (
    link &&
    (link.status !== pending ||
      +link.invitedAt > +now - 60_000 ||
      link.invitationCount >= 5)
  ) {
    throw new AppError(
      "Vui lòng chờ trước khi gửi lại. Nếu đã gửi nhiều lần, hãy liên hệ Edunity.",
      "PARENT_INVITATION_LIMIT",
      429,
    );
  }
  const recent = await ParentPhoneLink.countDocuments({
    contactId: contact._id,
    invitedAt: { $gt: new Date(+now - 86_400_000) },
  }).session(session);
  if (!link && recent >= 5)
    throw new AppError(
      "Vui lòng liên hệ Edunity để gửi yêu cầu liên kết.",
      "PARENT_INVITATION_LIMIT",
      429,
    );
  const nonce = otp.token();
  const tokenHash = otp.hash(invitationToken(nonce));
  const updates = {
    nonce,
    tokenHash,
    invitedAt: now,
    expiresAt: new Date(+now + inviteTTL),
  };
  let row;
  if (link) {
    row = await ParentPhoneLink.findOneAndUpdate(
      { _id: link._id, status: pending, revision: link.revision },
      { $set: updates, $inc: { revision: 1, invitationCount: 1 } },
      { session, returnDocument: "after" },
    );
  } else {
    const [created] = await ParentPhoneLink.create(
      [
        {
          ...updates,
          studentId,
          contactId: contact._id,
          relationship: details.relationship,
          declaredName: details.fullName,
          invitationCount: 1,
        },
      ],
      { session },
    );
    row = created;
  }
  if (!row) throw conflict();
  await enqueue(row, "PARENT_LINK_INVITED", row.revision, "SMS", session);
  return row;
}

async function finishRegistration(user, details, session) {
  const contact = await findContact(details.phone, session);
  let link = await ParentPhoneLink.findOne({
    studentId: user._id,
    contactId: contact._id,
  }).session(session);
  if (!link) link = await inviteLink(user._id, contact, details, session);
  else
    await enqueue(link, "PARENT_LINK_INVITED", link.revision, "SMS", session);
  return { link, phoneMasked: otp.masked(contact.phoneLast4) };
}

async function registerStudent(fields, body, password) {
  const profile = { ...fields.studentProfile, ...studentDetails(body) };
  if (body.parent == null) {
    const age = getStudentAge(profile.dateOfBirth);
    if (age === null) throw validationError("Nhập ngày sinh hợp lệ.");
    if (age < MIN_AGE_WITHOUT_PARENT) {
      throw new AppError(
        "Học sinh chưa đủ 16 tuổi cần cung cấp thông tin phụ huynh.",
        "STUDENT_PARENT_CONTACT_REQUIRED",
        400,
      );
    }
    return { user: await User.create({ ...fields, studentProfile: profile }) };
  }

  const details = declaration(body.parent);
  const topology = await connection.db.admin().command({ hello: 1 });
  if (topology.setName || topology.msg === "isdbgrid") {
    let result;
    await connection.transaction(async (session) => {
      const [user] = await User.create(
        [{ ...fields, studentProfile: profile }],
        { session },
      );
      result = { user, ...(await finishRegistration(user, details, session)) };
    });
    return result;
  }
  // On a standalone server a staged user stays non-loginable until all references and the outbox exist.
  let user = await User.findOne({
    email: fields.email,
    role: "STUDENT",
    status: "PENDING",
  }).select("+pendingParentRegistration");
  if (!user)
    user = await User.create({
      ...fields,
      studentProfile: profile,
      status: "PENDING",
      pendingParentRegistration: pii.encrypt(JSON.stringify(details)),
    });
  else if (
    !user.pendingParentRegistration ||
    !(await verifyPasswordAsync(password, user.passwordHash))
  ) {
    throw new AppError("Email already exists", "DUPLICATE_EMAIL", 409);
  }
  const staged = JSON.parse(pii.decrypt(user.pendingParentRegistration));
  const linked = await finishRegistration(user, staged, null);
  const updated = await User.findOneAndUpdate(
    {
      _id: user._id,
      status: "PENDING",
      pendingParentRegistration: user.pendingParentRegistration,
    },
    { $set: { status: "ACTIVE" }, $unset: { pendingParentRegistration: "" } },
    { returnDocument: "after" },
  );
  const activeUser =
    updated || (await User.findOne({ _id: user._id, ...active }));
  if (!activeUser) throw conflict();
  return { user: activeUser, ...linked };
}

async function invitation(raw, session = null) {
  if (!otp.isToken(raw)) throw unavailable();
  const row = await ParentPhoneLink.findOne({
    tokenHash: otp.hash(raw),
    status: pending,
    expiresAt: { $gt: new Date() },
  })
    .session(session)
    .lean();
  if (
    !row ||
    !(await User.exists({
      _id: row.studentId,
      role: "STUDENT",
      ...active,
    }).session(session))
  )
    throw unavailable();
  const contact = await ParentContact.findOne({
    _id: row.contactId,
    accountStatus: { $ne: "SUSPENDED" },
  })
    .select("+phoneHash +phoneCipher")
    .session(session)
    .lean();
  if (!contact) throw unavailable();
  if (
    contact.parentUserId &&
    !(await User.exists({
      _id: contact.parentUserId,
      role: "PARENT",
      ...active,
    }).session(session))
  )
    throw unavailable();
  return { row, contact, context: `${row._id}:${row.revision}` };
}

async function preview(raw) {
  const { contact } = await invitation(raw);
  return {
    phoneMasked: otp.masked(contact.phoneLast4),
    support: process.env.PARENT_SUPPORT_CONTACT || null,
  };
}

async function requestInvitationOtp(raw, ip) {
  const { contact, context } = await invitation(raw);
  return otp.request(pii.decrypt(contact.phoneCipher), LINK, context, ip);
}

async function minimalStudent(row, session = null) {
  const user = await User.findOne({
    _id: row.studentId,
    role: "STUDENT",
    ...active,
  })
    .select("studentProfile.fullName studentProfile.schoolGrade")
    .session(session)
    .lean();
  if (!user) throw unavailable();
  return {
    fullName: user.studentProfile.fullName,
    schoolGrade: user.studentProfile.schoolGrade ?? null,
    relationship: row.relationship,
  };
}

async function verifyInvitation(raw, body) {
  const { contact, context } = await invitation(raw);
  const phone = pii.decrypt(contact.phoneCipher);
  const proof = await otp.verify(phone, LINK, context, body);
  await require("./parentPhoneAuthService").ensureUnclaimedLegacyPhone(
    phone,
    null,
    contact.parentUserId,
  );
  const { row } = await invitation(raw);
  return { proof, student: await minimalStudent(row) };
}

async function materialize(row, contact, session) {
  if (!contact.parentUserId || row.webLinkId) return;
  const { lockStudentRefunds } = require("./familyLinkService");
  if (!(await lockStudentRefunds(row.studentId, session)).matchedCount)
    throw unavailable();
  const pair = { studentId: row.studentId, parentId: contact.parentUserId };
  if (await FamilyLink.exists({ ...pair, status: "REMOVED" }).session(session))
    throw conflict();
  let link = await FamilyLink.findOne({
    ...pair,
    status: { $in: ["LINKED", "PENDING"] },
  }).session(session);
  if (link && link.status === "PENDING") throw conflict();
  if (!link) {
    if (
      (await FamilyLink.countDocuments({
        studentId: row.studentId,
        status: "LINKED",
      }).session(session)) >= 2
    )
      throw conflict();
    const [invite] = await FamilyInvite.create(
      [
        {
          initiatorRole: "STUDENT",
          studentId: row.studentId,
          codeDigest: otp.hash(otp.token()),
          tokenDigest: otp.hash(otp.token()),
          fixedStudentCode: true,
          consumed: true,
          revokedAt: new Date(),
        },
      ],
      { session },
    );
    [link] = await FamilyLink.create(
      [
        {
          ...pair,
          inviteId: invite._id,
          status: "LINKED",
          initiatedByRole: "STUDENT_CLAIM",
          linkedAt: row.acceptedAt,
          respondedAt: row.acceptedAt,
          phoneRegistrationLinkId: row._id,
          financialVerified: false,
        },
      ],
      { session },
    );
  }
  await ParentPhoneLink.updateOne(
    { _id: row._id, status: "ACTIVE", webLinkId: null },
    { $set: { webLinkId: link._id } },
    { session },
  );
}

async function decide(row, contact, accepted, consent, session) {
  if (accepted && typeof consent !== "boolean")
    throw validationError("Chọn có muốn nhận thông báo hay không.");
  const now = new Date();
  const fields = accepted
    ? {
        status: "ACTIVE",
        verificationLevel: "PHONE_VERIFIED",
        verifiedAt: now,
        acceptedAt: now,
        ...(consent && { notificationConsentAt: now }),
      }
    : {
        status: "REJECTED",
        rejectedAt: now,
        verifiedAt: now,
        verificationLevel: "PHONE_VERIFIED",
      };
  const changed = await ParentPhoneLink.findOneAndUpdate(
    {
      _id: row._id,
      status: pending,
      revision: row.revision,
      expiresAt: { $gt: now },
    },
    {
      $set: fields,
      $inc: { revision: 1 },
      $unset: { nonce: "", tokenHash: "" },
    },
    { session, returnDocument: "after" },
  );
  if (!changed) throw conflict();
  await ParentContact.updateOne(
    {
      _id: contact._id,
      accountStatus: { $in: ["CONTACT_ONLY", "PHONE_VERIFIED"] },
    },
    { $set: { phoneVerifiedAt: now, accountStatus: "PHONE_VERIFIED" } },
    { session },
  );
  if (accepted) {
    if (consent)
      await ParentContact.updateOne(
        { _id: contact._id },
        { $set: { "preferences.sms": true } },
        { session },
      );
    await materialize(changed, contact, session);
    if (consent)
      await enqueue(
        changed,
        "PARENT_LINK_CONFIRMED",
        changed.revision,
        "SMS",
        session,
      );
    if (contact.parentUserId)
      await enqueue(
        changed,
        "PARENT_LINK_CONFIRMED",
        changed.revision,
        "IN_APP",
        session,
      );
  }
  return { status: changed.status };
}

async function decideInvitation(raw, body, accepted) {
  return connection.transaction(async (session) => {
    const { row, contact, context } = await invitation(raw, session);
    await otp.consume(body.proof, LINK, context, session, contact.phoneHash);
    return decide(row, contact, accepted, body.notifications, session);
  });
}

async function parentContact(userId, session = null) {
  return ParentContact.findOne({
    parentUserId: userId,
    accountStatus: "ACCOUNT_ACTIVATED",
    phoneVerifiedAt: { $type: "date" },
  })
    .select("+phoneHash +phoneCipher")
    .session(session)
    .lean();
}

async function parentRequests(userId) {
  const contact = await parentContact(userId);
  if (!contact) return [];
  const rows = await ParentPhoneLink.find({
    contactId: contact._id,
    status: pending,
    expiresAt: { $gt: new Date() },
  })
    .sort({ invitedAt: -1 })
    .limit(50)
    .lean();
  return (
    await Promise.all(
      rows.map(async (row) => {
        try {
          return {
            id: row.id || String(row._id),
            invitedAt: row.invitedAt,
            ...(await minimalStudent(row)),
          };
        } catch (error) {
          if (error.statusCode === 404 || error.status === 404) return null;
          throw error;
        }
      }),
    )
  ).filter(Boolean);
}

async function decideAsParent(userId, id, body, accepted) {
  assertId(id);
  return connection.transaction(async (session) => {
    const contact = await parentContact(userId, session);
    if (!contact) throw unavailable();
    const row = await ParentPhoneLink.findOne({
      _id: id,
      contactId: contact._id,
      status: pending,
    }).session(session);
    if (
      !row ||
      !(await User.exists({
        _id: row.studentId,
        role: "STUDENT",
        ...active,
      }).session(session))
    )
      throw unavailable();
    const result = await decide(
      row,
      contact,
      accepted,
      body.notifications,
      session,
    );
    if (!accepted && body.report === true)
      await audit(
        {
          action: "PARENT_PHONE_REPORTED",
          targetId: row._id,
          targetType: "ParentPhoneLink",
          afterState: {
            status: result.status,
            reason: "Phụ huynh báo cáo yêu cầu không hợp lệ.",
          },
        },
        session,
      );
    return result;
  });
}

async function studentLinks(studentId) {
  const rows = await ParentPhoneLink.find({ studentId })
    .sort({ createdAt: -1 })
    .limit(50)
    .populate("contactId", "phoneLast4 accountStatus")
    .lean();
  const jobs = await ParentNotificationOutbox.find({
    linkId: { $in: rows.map((row) => row._id) },
    event: "PARENT_LINK_INVITED",
  })
    .select("linkId status")
    .sort({ createdAt: -1 })
    .lean();
  const delivery = new Map();
  for (const job of jobs)
    if (!delivery.has(String(job.linkId)))
      delivery.set(String(job.linkId), job.status);
  return rows.map((row) => ({
    id: String(row._id),
    fullName: row.declaredName,
    phoneMasked: otp.masked(row.contactId?.phoneLast4),
    relationship: row.relationship,
    status: row.status,
    verificationLevel: row.verificationLevel,
    acceptedAt: row.acceptedAt,
    expiresAt: row.expiresAt,
    invitedAt: row.invitedAt,
    delivery: delivery.get(String(row._id)) || null,
    changeRequestedAt: row.changeRequest?.requestedAt,
  }));
}

async function resend(actor, id, reason) {
  assertId(id);
  const admin = actor.role === "ADMIN";
  const note = admin ? reasonFor(reason) : null;
  return connection.transaction(async (session) => {
    const row = await ParentPhoneLink.findOne({
      _id: id,
      ...(!admin && { studentId: actor.id }),
    })
      .session(session)
      .lean();
    if (
      !row ||
      !(await User.exists({
        _id: row.studentId,
        role: "STUDENT",
        ...active,
      }).session(session))
    )
      throw unavailable();
    const contact = await ParentContact.findById(row.contactId)
      .session(session)
      .lean();
    if (!contact) throw unavailable();
    await inviteLink(row.studentId, contact, null, session, row);
    if (admin)
      await audit(
        {
          actorAdminId: actor.id,
          action: "PARENT_PHONE_RESEND",
          targetId: row._id,
          targetType: "ParentPhoneLink",
          afterState: { reason: note },
        },
        session,
      );
    return { status: pending };
  });
}

async function declareForStudent(studentId, body, oldId) {
  if (oldId) assertId(oldId);
  const details = declaration(body);
  return connection.transaction(async (session) => {
    const { lockStudentRefunds } = require("./familyLinkService");
    if (!(await lockStudentRefunds(studentId, session)).matchedCount)
      throw unavailable();
    const existing = await ParentPhoneLink.find({ studentId })
      .session(session)
      .lean();
    if (
      existing.some(
        (row) => row.status === "ACTIVE" || row.status === "SUSPENDED",
      )
    )
      throw FORBIDDEN("Gửi yêu cầu hỗ trợ để đổi phụ huynh đã xác nhận.");
    const current = existing.find((row) => row.status === pending);
    if (
      existing.length >= 3 ||
      (current && String(current._id) !== oldId) ||
      (oldId && !current)
    )
      throw conflict();
    if (
      !current &&
      (await FamilyLink.exists({ studentId, status: "LINKED" }).session(
        session,
      ))
    )
      throw conflict();
    if (current && +current.invitedAt > Date.now() - 60_000) throw conflict();
    const contact = await findContact(details.phone, session);
    if (existing.some((row) => String(row.contactId) === String(contact._id)))
      throw conflict();
    if (current)
      await ParentPhoneLink.updateOne(
        { _id: current._id, status: pending },
        {
          $set: { status: "REVOKED", revokedAt: new Date() },
          $unset: { nonce: "", tokenHash: "" },
          $inc: { revision: 1 },
        },
        { session },
      );
    const next = await inviteLink(studentId, contact, details, session);
    return {
      id: String(next._id),
      phoneMasked: otp.masked(contact.phoneLast4),
      status: next.status,
    };
  });
}

async function requestChange(studentId, id, reason) {
  assertId(id);
  const note = reasonFor(reason);
  const result = await ParentPhoneLink.updateOne(
    {
      _id: id,
      studentId,
      status: { $in: ["ACTIVE", "REJECTED", "REVOKED", "SUSPENDED"] },
      $or: [
        { "changeRequest.requestedAt": { $exists: false } },
        { "changeRequest.reviewedAt": { $type: "date" } },
      ],
    },
    { $set: { changeRequest: { reason: note, requestedAt: new Date() } } },
  );
  if (!result.modifiedCount) throw conflict();
  return { requested: true };
}

async function adminList(query, paging) {
  const { status, account } = query;
  const filter = {};
  if (status === "CHANGE_REQUESTED") {
    filter["changeRequest.requestedAt"] = { $type: "date" };
    filter["changeRequest.reviewedAt"] = null;
  } else if (status && status !== "ALL") {
    if (
      ![
        "PENDING_VERIFICATION",
        "ACTIVE",
        "REJECTED",
        "REVOKED",
        "SUSPENDED",
      ].includes(status)
    )
      throw validationError("Trạng thái liên kết không hợp lệ.");
    filter.status = status;
  }
  if (account && account !== "ALL") {
    if (
      ![
        "CONTACT_ONLY",
        "PHONE_VERIFIED",
        "ACCOUNT_ACTIVATED",
        "SUSPENDED",
      ].includes(account)
    )
      throw validationError("Trạng thái tài khoản không hợp lệ.");
    filter.contactId = {
      $in: await ParentContact.distinct("_id", { accountStatus: account }),
    };
  }
  const [rows, total] = await Promise.all([
    ParentPhoneLink.find(filter)
      .sort({ createdAt: -1 })
      .skip(paging.skip)
      .limit(paging.pageSize)
      .populate("studentId", "studentProfile.fullName")
      .populate("contactId", "phoneLast4 phoneVerifiedAt accountStatus")
      .lean(),
    ParentPhoneLink.countDocuments(filter),
  ]);
  const counts = await ParentPhoneLink.aggregate([
    {
      $match: {
        contactId: {
          $in: rows.flatMap((row) =>
            row.contactId ? [row.contactId._id] : [],
          ),
        },
        status: "ACTIVE",
      },
    },
    { $group: { _id: "$contactId", count: { $sum: 1 } } },
  ]);
  const count = new Map(counts.map((row) => [String(row._id), row.count]));
  return paged(
    rows.map((row) => ({
      id: String(row._id),
      student: row.studentId?.studentProfile?.fullName,
      name: row.declaredName,
      phoneMasked: otp.masked(row.contactId?.phoneLast4),
      status: row.status,
      relationship: row.relationship,
      accountStatus: row.contactId?.accountStatus,
      phoneVerifiedAt: row.contactId?.phoneVerifiedAt,
      verificationLevel: row.verificationLevel,
      activeChildren: count.get(String(row.contactId?._id)) || 0,
      changeRequest: row.changeRequest,
      invitedAt: row.invitedAt,
    })),
    total,
    paging,
  );
}

async function adminReview(adminId, id, action, reason) {
  assertId(id);
  const note = reasonFor(reason);
  if (!["NOTE", "SUSPEND"].includes(action))
    throw validationError("Thao tác hỗ trợ không hợp lệ.");
  return connection.transaction(async (session) => {
    const row = await ParentPhoneLink.findById(id).session(session);
    if (!row) throw unavailable();
    const beforeState = { status: row.status };
    if (action === "SUSPEND") {
      if (row.status !== "ACTIVE" && row.status !== pending) throw conflict();
      if (row.webLinkId) {
        const family = require("./familyLinkService");
        const web = await FamilyLink.findOne({
          _id: row.webLinkId,
          status: "LINKED",
        })
          .session(session)
          .lean();
        if (web)
          await family.revokeLink(
            web,
            { id: adminId },
            note,
            new Date(),
            session,
          );
      }
      row.status = "SUSPENDED";
      row.revokedAt = new Date();
      row.tokenHash = undefined;
      row.nonce = undefined;
      row.revision += 1;
    }
    if (row.changeRequest?.requestedAt)
      row.changeRequest.reviewedAt = new Date();
    await row.save({ session });
    await audit(
      {
        actorAdminId: adminId,
        action: `PARENT_PHONE_${action}`,
        targetType: "ParentPhoneLink",
        targetId: id,
        beforeState,
        afterState: { status: row.status, reason: note },
      },
      session,
    );
    return { status: row.status };
  });
}

async function preferences(userId, body) {
  const contact = await parentContact(userId);
  const user = await User.findById(userId).select("passwordHash").lean();
  if (!contact)
    return {
      phoneMasked: null,
      preferences: null,
      hasPassword: Boolean(user?.passwordHash),
    };
  if (body) {
    const fields = {};
    for (const key of ["sms", "alerts", "weekly", "inApp"])
      if (hasOwn(body, key)) {
        if (typeof body[key] !== "boolean")
          throw validationError("Tùy chọn thông báo không hợp lệ.");
        fields[`preferences.${key}`] = body[key];
      }
    const hasLink = hasOwn(body, "linkId");
    if (hasLink) {
      assertId(body.linkId);
      if (typeof body.smsConsent !== "boolean")
        throw validationError("Chọn tùy chọn nhận tin nhắn.");
    }
    await connection.transaction(async (session) => {
      const current = await parentContact(userId, session);
      if (!current || String(current._id) !== String(contact._id))
        throw unavailable();
      if (hasLink) {
        const change = body.smsConsent
          ? { $set: { notificationConsentAt: new Date() } }
          : { $unset: { notificationConsentAt: "" } };
        const result = await ParentPhoneLink.updateOne(
          { _id: body.linkId, contactId: current._id, status: "ACTIVE" },
          change,
          { session },
        );
        if (!result.matchedCount) throw unavailable();
      }
      if (Object.keys(fields).length)
        await ParentContact.updateOne(
          { _id: current._id, parentUserId: userId },
          { $set: fields },
          { session },
        );
    });
    return preferences(userId);
  }
  const rows = await ParentPhoneLink.find({
    contactId: contact._id,
    status: "ACTIVE",
  })
    .select("studentId notificationConsentAt")
    .populate("studentId", "studentProfile.fullName")
    .lean();
  return {
    phoneMasked: otp.masked(contact.phoneLast4),
    preferences: contact.preferences,
    hasPassword: Boolean(user?.passwordHash),
    links: rows.map((row) => ({
      id: String(row._id),
      name: row.studentId?.studentProfile?.fullName,
      smsConsent: Boolean(row.notificationConsentAt),
    })),
  };
}

module.exports = {
  registerStudent,
  findContact,
  materialize,
  invitationToken,
  enqueue,
  preview,
  requestInvitationOtp,
  verifyInvitation,
  decideInvitation,
  parentContact,
  parentRequests,
  decideAsParent,
  studentLinks,
  resend,
  declareForStudent,
  requestChange,
  adminList,
  adminReview,
  preferences,
  active,
};
