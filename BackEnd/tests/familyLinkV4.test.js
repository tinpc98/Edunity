const request = require("supertest");
const { connection, Types } = require("mongoose");
const app = require("../src/app");
const { FamilyInvite, FamilyLink, Notification, Payment, RefundCase, User } = require("../src/models");
const family = require("../src/services/familyLinkService");
const { signAccessToken } = require("../src/utils/jwt");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const { seedActorsAndCatalog, seedTuitionIncident } = require("./helpers/financialFixtures");
const { runFamilyV4Preflight } = require("../scripts/migrationPreflight");

const activationKey = "FAMILY_LINK_V4_ACTIVATED_AT";
const originalActivation = process.env[activationKey];
const activate = (time = new Date()) => { process.env[activationKey] = time.toISOString(); };
const call = (actor, method, route, body) => {
  const req = request(app)[method](`/api${route}`).set("Authorization", `Bearer ${signAccessToken(actor)}`);
  return body === undefined ? req : req.send(body);
};
const data = (response) => response.body.data;
const createActor = (role, name) => User.create({ email: `${name}@example.test`, passwordHash: "fixture", role, status: "ACTIVE",
  ...(role === "STUDENT" && { studentProfile: { fullName: `Học sinh ${name}` } }),
  ...(role === "PARENT" && { parentProfile: { fullName: `Phụ huynh ${name}` } }) });
const createInvite = async (student) => data(await call(student, "post", "/student/family/invites").expect(201));
const preview = (parent, secret) => call(parent, "post", "/parent/family/invite/preview", secret);
const claim = (parent, secret) => call(parent, "post", "/parent/family/requests", secret);
const respond = (student, id, decision = "LINKED") => call(student, "post", `/student/family/requests/${id}/respond`, { decision });
const cancel = (parent, id) => call(parent, "delete", `/parent/family/requests/${id}`);
const newRequest = async (parent, student) => data(await claim(parent, { code: (await createInvite(student)).code }).expect(201)).link;

beforeAll(async () => { await connectDB(); await syncIndexes(); });
beforeEach(async () => { await clearDB(); activate(); });
afterAll(async () => {
  if (originalActivation === undefined) delete process.env[activationKey];
  else process.env[activationKey] = originalActivation;
  await disconnectDB();
});

test("TC-FAM-01: defaults to V4 and persists a single private code until the student rotates it", async () => {
  delete process.env[activationKey];
  const student = await createActor("STUDENT", "student");
  const other = await createActor("STUDENT", "other");
  const parent = await createActor("PARENT", "parent");
  await call(parent, "post", "/student/family/invites").expect(403);
  await call(parent, "post", "/parent/family/invites").expect(409);
  expect(data(await call(parent, "get", "/family/flow").expect(200))).toMatchObject({ v4: true, acceptingV4Requests: true, legacyOpen: false });
  await preview(student, { code: "000000" }).expect(403);
  await call(parent, "get", "/student/family/requests/pending").expect(403);
  const made = await Promise.all([createInvite(student), createInvite(student)]);
  const current = await call(student, "get", "/student/family/invites").expect(200).expect("Cache-Control", "private, no-store");
  const [invite] = made;
  expect(made[1]).toEqual(invite);
  expect(invite.code).toMatch(/^\d{10}$/);
  expect(invite.qrToken).toMatch(/^[\w-]{32}$/);
  expect(data(current).activeInvite).toEqual(invite);
  const stored = await FamilyInvite.findById(invite.inviteId).select("+credentialCipher").lean();
  expect(stored).toMatchObject({ studentId: student._id, initiatorRole: "STUDENT", fixedStudentCode: true,
    codeDigest: expect.stringMatching(/^[a-f0-9]{64}$/), tokenDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
    credentialCipher: expect.stringMatching(/^v1:/) });
  expect(stored).not.toHaveProperty("expiresAt");
  expect(stored.codeDigest).not.toBe(invite.code);
  expect(stored.tokenDigest).not.toBe(invite.qrToken);
  expect(stored.credentialCipher).not.toContain(invite.qrToken);
  await expect(family.currentStudentInvite(student.id, new Date(Date.now() + 30 * 86_400_000)))
    .resolves.toMatchObject({ activeInvite: { code: invite.code, qrToken: invite.qrToken } });
  await expect(family.sendParentRequest(student.id, { code: invite.code })).rejects.toMatchObject({ code: "FAMILY_INVITE_UNAVAILABLE" });
  const rotatePath = `/student/family/invites/${invite.inviteId}/rotate`;
  await call(other, "post", rotatePath).expect(404);
  const rotated = data(await call(student, "post", rotatePath).expect(201));
  expect(rotated.code).not.toBe(invite.code);
  expect(rotated.qrToken).not.toBe(invite.qrToken);
  await call(student, "post", rotatePath).expect(404);
  await preview(parent, { code: invite.code }).expect(404);
  await preview(parent, { token: invite.qrToken }).expect(404);
  await claim(parent, { code: invite.code }).expect(404);
  await preview(parent, { token: rotated.qrToken }).expect(200);
});

test("TC-FAM-02: the persistent account limit applies to preview and claim together", async () => {
  const parent = await createActor("PARENT", "limited");
  const now = new Date();
  for (let attempt = 0; attempt < 10; attempt++) {
    await expect(family.previewStudentInvite(parent.id, { code: "wrong" }, now)).rejects.toMatchObject({ code: "FAMILY_INVITE_UNAVAILABLE" });
  }
  await expect(family.sendParentRequest(parent.id, { code: "000000" }, now)).rejects.toMatchObject({ code: "FAMILY_INVITE_RATE_LIMIT", statusCode: 429 });
  await expect(family.previewStudentInvite(parent.id, { code: "wrong" }, new Date(+now + 10 * 60_000)))
    .rejects.toMatchObject({ code: "FAMILY_INVITE_UNAVAILABLE" });
});

test("TC-FAM-03: masks student identity until confirmation, rejects duplicates and cross-account actions", async () => {
  const student = await createActor("STUDENT", "student");
  const otherStudent = await createActor("STUDENT", "other");
  const parent = await createActor("PARENT", "parent");
  const outsider = await createActor("PARENT", "outsider");
  const invite = await createInvite(student);
  expect(data(await preview(parent, { token: invite.qrToken }).expect(200)).studentPreview)
    .toEqual({ fullNameMasked: "Học sinh s***", emailMasked: "s***@e***" });
  await preview(parent, { code: invite.code, token: invite.qrToken }).expect(404);
  await call(parent, "get", `/parent/children/${student.id}`).expect(404);
  const { id } = data(await claim(parent, { code: invite.code }).expect(201)).link;
  expect(data(await call(parent, "get", "/parent/family").expect(200))[0]).toMatchObject({ status: "PENDING", studentPreview: { fullNameMasked: "Học sinh s***" } });
  expect(data(await call(parent, "get", "/parent/family").expect(200))[0]).not.toHaveProperty("student");
  expect(data(await call(student, "get", "/student/family").expect(200))[0]).toMatchObject({ parentEmailMasked: "p***@e***" });
  await call(parent, "get", `/parent/children/${student.id}/progress`).expect(404);
  const outsiderRequest = data(await claim(outsider, { token: invite.qrToken }).expect(201)).link;
  const pendingPath = "/student/family/requests/pending";
  expect(data(await call(student, "get", pendingPath).expect(200).expect("Cache-Control", "private, no-store")).map((item) => item.id))
    .toEqual([id, outsiderRequest.id]);
  expect(data(await call(otherStudent, "get", pendingPath).expect(200))).toEqual([]);
  const duplicate = await claim(parent, { code: invite.code }).expect(409);
  expect(duplicate.body.code).toBe("FAMILY_LINK_CONFLICT");
  expect((await FamilyInvite.findById(invite.inviteId)).consumed).toBe(false);
  await respond(otherStudent, id).expect(404);
  await cancel(outsider, id).expect(404);
  await call(parent, "post", `/parent/family/requests/${id}/respond`, { decision: "LINKED" }).expect(404);
  await respond(student, id).expect(200);
  await respond(student, id).expect(200);
  await respond(student, id, "DECLINED").expect(409);
  expect(data(await call(student, "get", pendingPath).expect(200)).map((item) => item.id)).toEqual([outsiderRequest.id]);
  await respond(student, outsiderRequest.id, "DECLINED").expect(200);
  expect(data(await call(student, "get", pendingPath).expect(200))).toEqual([]);
  const child = data(await call(parent, "get", `/parent/children/${student.id}`).expect(200));
  expect(child.link).toMatchObject({ status: "LINKED", financialVerified: false, student: { fullName: "Học sinh student" } });
  await call(outsider, "get", `/parent/children/${student.id}/schedule`).expect(404);
  expect(await Notification.countDocuments({ userId: parent.id, targetId: id, type: "FAMILY_LINK_RESPONSE" })).toBe(1);
  expect(await Notification.countDocuments({ userId: student.id, targetId: id, type: "FAMILY_LINK_RESPONSE" })).toBe(1);
  expect(await Notification.countDocuments({ userId: outsider.id, targetId: outsiderRequest.id, type: "FAMILY_LINK_RESPONSE" })).toBe(1);
  await claim(parent, { code: invite.code }).expect(409);
  expect(await createInvite(student)).toEqual(invite);
});

test("decline, cancel and expire requests while allowing a later retry with the same student code", async () => {
  const student = await createActor("STUDENT", "student");
  const parent = await createActor("PARENT", "parent");
  const first = await newRequest(parent, student);
  await respond(student, first.id, "DECLINED").expect(200);
  const second = await newRequest(parent, student);
  await cancel(parent, second.id).expect(200);
  await cancel(parent, second.id).expect(200);
  await respond(student, second.id).expect(409);
  const third = await newRequest(parent, student);
  await FamilyLink.updateOne({ _id: third.id }, { $set: { requestExpiresAt: new Date(Date.now() - 1000) } });
  expect(data(await call(student, "get", "/student/family/requests/pending").expect(200))).toEqual([]);
  await respond(student, third.id).expect(409);
  await cancel(parent, third.id).expect(409);
  const fourth = await newRequest(parent, student);
  await respond(student, fourth.id).expect(200);
  const links = data(await call(parent, "get", "/parent/family").expect(200));
  expect(links).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: first.id, status: "DECLINED" }),
    expect.objectContaining({ id: second.id, status: "CANCELLED" }),
    expect.objectContaining({ id: third.id, status: "CANCELLED", closedReason: "EXPIRED" }),
    expect.objectContaining({ id: fourth.id, status: "LINKED" }),
  ]));
  expect(await Notification.countDocuments({ userId: student.id, targetId: second.id, type: "FAMILY_LINK_CANCELLED" })).toBe(1);
});

test("TC-FAM-04: concurrent approvals respect the cap and a parent can link to multiple students", async () => {
  const student = await createActor("STUDENT", "student");
  const other = await createActor("STUDENT", "other");
  const parents = await Promise.all(["first", "second", "third", "fourth"].map((name) => createActor("PARENT", name)));
  const pending = [];
  for (const parent of parents.slice(0, 3)) pending.push(await newRequest(parent, student));
  const outcomes = await Promise.all(pending.map(({ id }) => respond(student, id)));
  expect(outcomes.map(({ status }) => status).sort()).toEqual([200, 200, 409]);
  expect(outcomes.find(({ status }) => status === 409).body.code).toBe("FAMILY_PARENT_LIMIT_REACHED");
  const linked = await FamilyLink.find({ studentId: student.id, status: "LINKED" }).lean();
  expect(linked).toHaveLength(2);
  expect((await claim(parents[3], { code: (await createInvite(student)).code }).expect(409)).body.code).toBe("FAMILY_PARENT_LIMIT_REACHED");
  const parent = parents.find((person) => person.id === String(linked[0].parentId));
  await respond(other, (await newRequest(parent, other)).id).expect(200);
  expect(await FamilyLink.countDocuments({ parentId: parent.id, status: "LINKED" })).toBe(2);
});

test("two parents can claim the same fixed code while cancellation versus approval commits a single outcome", async () => {
  const student = await createActor("STUDENT", "student");
  const first = await createActor("PARENT", "first");
  const second = await createActor("PARENT", "second");
  const { code, qrToken, inviteId } = await createInvite(student);
  const claimed = await Promise.all([claim(first, { code }), claim(second, { token: qrToken })]);
  expect(claimed.map(({ status }) => status)).toEqual([201, 201]);
  const [id, anotherId] = claimed.map((result) => data(result).link.id);
  const [firstLink, secondLink] = await Promise.all([FamilyLink.findById(id), FamilyLink.findById(anotherId)]);
  expect(firstLink.inviteId).not.toEqual(secondLink.inviteId);
  expect(await FamilyInvite.countDocuments({ sourceInviteId: inviteId, consumed: true })).toBe(2);
  const outcomes = await Promise.all([cancel(first, id), respond(student, id)]);
  expect(outcomes.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(await Notification.countDocuments({ userId: student.id, type: "FAMILY_LINK_REQUEST", targetId: id })).toBe(1);
  const linked = outcomes[1].status === 200;
  expect(await Notification.countDocuments({ type: "FAMILY_LINK_RESPONSE", targetId: id })).toBe(linked ? 2 : 0);
  expect(await Notification.countDocuments({ type: "FAMILY_LINK_CANCELLED", targetId: id })).toBe(linked ? 0 : 1);
});

test("legacy transition honors original expiry and preserves students above the new cap", async () => {
  activate(new Date(Date.now() + 86_400_000));
  const student = await createActor("STUDENT", "legacy");
  const another = await createActor("STUDENT", "transition");
  const parents = await Promise.all(["p01", "p02", "p03", "p04", "p05"].map((name) => createActor("PARENT", name)));
  const legacyInvite = async (parent) => data(await call(parent, "post", "/parent/family/invites").expect(201));
  const legacyClaim = async (child, parent, invite) => data(await call(child, "post", "/student/family/requests", { code: invite.code, parentId: parent.id }).expect(201));
  for (const parent of parents.slice(0, 3)) {
    const link = await legacyClaim(student, parent, await legacyInvite(parent));
    await call(parent, "post", `/parent/family/requests/${link.id}/respond`, { decision: "LINKED" }).expect(200);
  }
  const old = await legacyClaim(another, parents[3], await legacyInvite(parents[3]));
  const validOldInvite = await legacyInvite(parents[4]);
  const expiredOldInvite = await legacyInvite(parents[0]);
  await FamilyInvite.updateOne({ parentId: parents[0].id, consumed: false }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  const activatedAt = new Date();
  activate(activatedAt);
  await call(another, "post", "/student/family/invite/preview", { code: expiredOldInvite.code }).expect(404);
  const later = await legacyClaim(another, parents[4], validOldInvite);
  await call(parents[3], "post", `/parent/family/requests/${old.id}/respond`, { decision: "LINKED" }).expect(200);
  expect((await claim(parents[3], { code: (await createInvite(student)).code }).expect(409)).body.code).toBe("FAMILY_PARENT_LIMIT_REACHED");
  const deadline = new Date(+activatedAt + 7 * 24 * 60 * 60_000);
  await expect(family.respond(parents[4].id, later.id, "LINKED", deadline)).rejects.toMatchObject({ code: "FAMILY_FLOW_MIGRATED" });
  await family.expireRequests(deadline);
  expect(await FamilyLink.findById(later.id).lean()).toMatchObject({ status: "CANCELLED", closedReason: "FLOW_MIGRATED" });
  expect(await FamilyLink.countDocuments({ studentId: student.id, status: "LINKED" })).toBe(3);
  await call(parents[0], "get", `/parent/children/${student.id}`).expect(200);
});

test("pausing issuance preserves student approval and keeps legacy issuance closed", async () => {
  const student = await createActor("STUDENT", "student");
  const parent = await createActor("PARENT", "parent");
  const id = (await newRequest(parent, student)).id;
  const pendingCode = (await createInvite(student)).code;
  const prev = process.env.FAMILY_LINK_V4_PAUSED;
  process.env.FAMILY_LINK_V4_PAUSED = "true";
  try {
    expect((await call(student, "post", "/student/family/invites").expect(409)).body.code).toBe("FAMILY_FLOW_PAUSED");
    await claim(parent, { code: pendingCode }).expect(409);
    await call(parent, "post", "/parent/family/invites").expect(409);
    await call(parent, "post", `/parent/family/requests/${id}/respond`, { decision: "LINKED" }).expect(404);
    await respond(student, id).expect(200);
  } finally {
    if (prev === undefined) delete process.env.FAMILY_LINK_V4_PAUSED;
    else process.env.FAMILY_LINK_V4_PAUSED = prev;
  }
});

test("TC-FAM-05: admin history and revocation, dynamic permissions, and financial privacy are isolated", async () => {
  const actors = await seedActorsAndCatalog();
  const { student, admin, teacher } = actors;
  const owner = await createActor("PARENT", "owner");
  const other = await createActor("PARENT", "other");
  const { confirmed } = await seedTuitionIncident(actors);
  const original = await Payment.findOneAndUpdate({ enrollmentId: confirmed.id }, {
    $set: { payerUserId: owner.id, providerMetadata: { confidential: "synthetic-private" } },
  }, { returnDocument: "after" });
  const refund = await RefundCase.create({ purpose: "TUITION", channelKey: "TUITION", caseNumber: "FAM-FIXTURE",
    sourcePaymentId: original.id, relatedEnrollmentId: confirmed.id, recipientUserId: owner.id, reason: "OTHER", status: "NEEDS_REVIEW",
    beneficiaryBankAccount: { bankName: "Fixture Bank", accountNumber: "0000009471", bankId: "FIXTURE" }, originalAmount: "3000", eligibleAmount: "3000",
  });
  const ownerLink = await newRequest(owner, student);
  const otherLink = await newRequest(other, student);
  await respond(student, ownerLink.id).expect(200);
  await respond(student, otherLink.id).expect(200);
  const permissions = (version, overrides) => call(admin, "put", "/admin/permissions", { version, overrides });
  await permissions(0, { "parent.learning": false }).expect(200);
  await call(other, "get", `/parent/children/${student.id}/schedule`).expect(403);
  const enrollmentHistory = `/enrollments/${confirmed.id}/payments`;
  expect(data(await call(other, "get", enrollmentHistory).expect(200))[0]).toMatchObject({ gatewayReference: null });
  expect(data(await call(other, "get", `/payments/${original.id}`).expect(200)).providerMetadata).toBeUndefined();
  expect(data(await call(other, "get", `/parent/refund-cases/${refund.id}`).expect(200)).beneficiary).toBeNull();
  expect(data(await call(student, "get", "/me/payments?page=1").expect(200)).items)
    .toEqual(expect.arrayContaining([expect.objectContaining({ id: original.id, paidByParent: true, gatewayReference: null })]));
  expect(data(await call(student, "get", `/payments/${original.id}`).expect(200))).toMatchObject({ gatewayReference: null });
  await permissions(1, { "admin.family": false }).expect(200);
  const disputeRoute = `/admin/family/links/${ownerLink.id}/resolve-dispute`;
  await call(admin, "post", disputeRoute, { action: "REVOKE_LINK", reason: "Kiểm thử" }).expect(403);
  await call(teacher, "post", disputeRoute, { action: "REVOKE_LINK", reason: "Kiểm thử" }).expect(403);
  await permissions(2, {}).expect(200);
  await call(admin, "post", disputeRoute, { action: "LINKED", reason: "Kiểm thử" }).expect(400);
  await call(admin, "post", disputeRoute, { action: "RECORD_NOTE", reason: "Ghi nhận hỗ trợ" }).expect(200);
  const removed = data(await call(admin, "post", disputeRoute, { action: "REVOKE_LINK", reason: "Yêu cầu từ học sinh" }).expect(200));
  expect(removed.link.status).toBe("REMOVED");
  expect(removed.auditLogId).toBeDefined();
  expect(data(await call(admin, "get", `/admin/family/links/${ownerLink.id}/history`).expect(200)).total).toBe(2);
  await call(owner, "get", `/parent/children/${student.id}/schedule`).expect(404);
  await call(owner, "get", `/parent/children/${student.id}/progress`).expect(404);
  await call(owner, "get", `/parent/children/${student.id}/cancellation-choices`).expect(404);
  await call(owner, "get", enrollmentHistory).expect(404);
  expect(data(await call(owner, "get", "/parent/payments").expect(200)).items).toEqual([
    expect.objectContaining({ paymentId: original.id, refundCases: [expect.objectContaining({ id: refund.id })] }),
  ]);
  expect(data(await call(owner, "get", `/parent/refund-cases/${refund.id}`).expect(200)))
    .toMatchObject({ id: refund.id, canDecide: false, ownsPaymentOrRefund: true, beneficiary: { accountNumberMasked: "•••• 9471" } });
  expect(data(await call(other, "get", "/parent/payments").expect(200)).items).toHaveLength(0);
  await family.notifyLinkedParents(student.id, "Lịch kiểm thử", "Thông tin kiểm thử", "FAMILY_FIXTURE_EVENT", "first");
  expect(await Notification.countDocuments({ userId: owner.id, type: "FAMILY_FIXTURE_EVENT" })).toBe(0);
  expect(await Notification.countDocuments({ userId: other.id, type: "FAMILY_FIXTURE_EVENT" })).toBe(1);
  await call(student, "delete", `/student/family/links/${otherLink.id}`).expect(200);
  await call(other, "get", `/parent/refund-cases/${refund.id}`).expect(404);
});

test("schema preflight is read-only by default and idempotently backfills legacy direction on a replica set", async () => {
  const childId = new Types.ObjectId();
  const parentId = new Types.ObjectId();
  const invite = await FamilyInvite.collection.insertOne({ parentId, codeDigest: "fixture-code", tokenDigest: "fixture-token" });
  const link = await FamilyLink.collection.insertOne({ parentId, studentId: childId, status: "LINKED", inviteId: invite.insertedId });
  const first = await runFamilyV4Preflight(connection.db);
  expect(first).toMatchObject({ dryRun: true, supportsTransactions: true, blockers: [], missingV3InviteDirection: 1, missingV3LinkDirection: 1 });
  expect(await FamilyLink.collection.findOne({ _id: link.insertedId })).not.toHaveProperty("initiatedByRole");
  expect(await runFamilyV4Preflight(connection.db, { apply: true })).toMatchObject({ applied: true, updatedLinks: 1, updatedInvites: 1 });
  expect(await runFamilyV4Preflight(connection.db, { apply: true })).toMatchObject({ applied: true, updatedLinks: 0, updatedInvites: 0 });
  expect(await FamilyLink.collection.findOne({ _id: link.insertedId })).toMatchObject({ status: "LINKED", initiatedByRole: "STUDENT_CLAIM" });
});
