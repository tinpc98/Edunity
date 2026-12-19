const fs = require("fs");
const os = require("os");
const path = require("path");
process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "edunity-nomination-"));

const request = require("supertest");
const app = require("../src/app");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const {
  User,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationBatch,
  VerificationBatchItem,
  VerificationReport,
  ScholarshipApplication,
  ScholarshipCampaign,
  Scholarship,
  AuditLog,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");

const PDF_BYTES = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const DAY = 24 * 60 * 60 * 1000;

describe("Scholarship nomination by schools/agencies", () => {
  let admin, manager, staff, existingStudent, otherOrgManager;
  let org, otherOrg, campaign;
  const as = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });

  const nominee = (overrides = {}) => ({
    fullName: "Nguyễn Văn Mới",
    dob: "2011-05-20",
    cccd: "079211000001",
    schoolName: "THCS An Khánh",
    gradeLevel: "8",
    className: "8A",
    guardianName: "Nguyễn Văn Bố",
    guardianPhone: "0901234567",
    guardianRelationship: "FATHER",
    hardshipCategories: "POOR_HOUSEHOLD",
    statement: "Gia đình hộ nghèo",
    ...overrides,
  });

  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
    await clearDB();
    const pwd = await hashPassword("StrongPass@123");

    admin = await User.create({ email: "admin.nom@test.local", role: "ADMIN", status: "ACTIVE", passwordHash: pwd });
    manager = await User.create({ email: "manager.nom@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd });
    staff = await User.create({ email: "staff.nom@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd });
    otherOrgManager = await User.create({ email: "other.nom@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd });
    existingStudent = await User.create({
      email: "hocsinh.cu@test.local",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: pwd,
      studentProfile: { fullName: "Trần Thị Cũ", dateOfBirth: new Date("2011-05-20") },
    });

    org = await VerificationOrganization.create({ name: "Trường THCS An Khánh", code: "ORG-NOM-A", type: "SCHOOL", status: "ACTIVE", representative: { fullName: "Hiệu trưởng A", position: "Hiệu trưởng" } });
    otherOrg = await VerificationOrganization.create({ name: "UBND Phường B", code: "ORG-NOM-B", type: "LOCAL_AUTHORITY", status: "ACTIVE", representative: { fullName: "Chủ tịch B", position: "Chủ tịch" } });
    await VerificationOrganizationMember.create({ userId: manager._id, organizationId: org._id, memberRole: "MANAGER", status: "ACTIVE" });
    await VerificationOrganizationMember.create({ userId: staff._id, organizationId: org._id, memberRole: "STAFF", status: "ACTIVE" });
    await VerificationOrganizationMember.create({ userId: otherOrgManager._id, organizationId: otherOrg._id, memberRole: "MANAGER", status: "ACTIVE" });

    campaign = await ScholarshipCampaign.create({
      title: "Học bổng đề cử 2026",
      verificationWorkflow: "ORGANIZATION_BASED",
      status: "OPEN_FOR_FUNDING",
      targetBudget: 30000000,
      expectedSlots: 5,
      awardAmountPerStudent: 5000000,
      fundedAmount: 30000000,
      createdBy: admin._id,
      fundingStart: new Date(Date.now() - 20 * DAY),
      fundingEnd: new Date(Date.now() - 1 * DAY),
      fundingClosed: true,
      fundingClosedAt: new Date(Date.now() - 1 * DAY),
      applicationStart: new Date(Date.now() - 1 * DAY),
      applicationEnd: new Date(Date.now() + 30 * DAY),
    });
  });

  afterAll(async () => {
    await disconnectDB();
    fs.rmSync(process.env.STORAGE_DIR, { recursive: true, force: true });
  });

  test("students can no longer apply by themselves", async () => {
    const res = await request(app)
      .post(`/api/campaigns/${campaign._id}/dossiers`)
      .set(as(existingStudent))
      .send({ saveAsDraft: true });
    expect(res.status).toBe(403);
    expect(res.body.error?.code || res.body.code || JSON.stringify(res.body)).toContain("SELF_APPLY_DISABLED");
  });

  test("organization without a quota cannot nominate", async () => {
    const res = await request(app)
      .post(`/api/verifier/nominations/campaigns/${campaign._id}/nominees`)
      .set(as(manager))
      .send({ nominees: [nominee()] });
    expect(res.status).toBe(403);
  });

  test("admin quotas cannot exceed the campaign slots", async () => {
    const tooMany = await request(app)
      .put(`/api/admin/campaigns/${campaign._id}/nomination-quotas`)
      .set(as(admin))
      .send({ quotas: [{ organizationId: org._id, quota: 4 }, { organizationId: otherOrg._id, quota: 2 }] });
    expect(tooMany.status).toBe(400);

    const ok = await request(app)
      .put(`/api/admin/campaigns/${campaign._id}/nomination-quotas`)
      .set(as(admin))
      .send({ quotas: [{ organizationId: org._id, quota: 2 }, { organizationId: otherOrg._id, quota: 2 }] });
    expect(ok.status).toBe(200);
    expect(ok.body.data.totalQuota).toBe(4);
  });

  test("manager nominates; duplicates and over-quota rows are rejected per row", async () => {
    const staffRes = await request(app)
      .post(`/api/verifier/nominations/campaigns/${campaign._id}/nominees`)
      .set(as(staff))
      .send({ nominees: [nominee()] });
    expect(staffRes.status).toBe(403);

    const res = await request(app)
      .post(`/api/verifier/nominations/campaigns/${campaign._id}/nominees`)
      .set(as(manager))
      .send({
        nominees: [
          nominee(), // new student, no email -> PENDING account created
          nominee({ fullName: "Trùng CCCD" }), // same CCCD -> duplicate
          nominee({ fullName: "Trần Thị Cũ", cccd: "079211000002", email: "hocsinh.cu@test.local" }), // existing account
          nominee({ fullName: "Vượt hạn mức", cccd: "079211000003" }), // quota 2 already used
        ],
      });
    expect(res.status).toBe(201);
    expect(res.body.data.created).toHaveLength(2);
    expect(res.body.data.errors.map((e) => e.code)).toEqual(["DUPLICATE_NOMINEE", "NOMINATION_QUOTA_EXCEEDED"]);

    const newApp = await ScholarshipApplication.findOne({ "applicantInfo.fullName": "Nguyễn Văn Mới" }).lean();
    expect(newApp.nomination.studentAccountCreated).toBe(true);
    const newUser = await User.findById(newApp.studentId).lean();
    expect(newUser.status).toBe("PENDING");

    const linked = await ScholarshipApplication.findOne({ "applicantInfo.fullName": "Trần Thị Cũ" }).lean();
    expect(linked.nomination.studentAccountCreated).toBe(false);
    expect(linked.nomination.accountLinkStatus).toBe("PENDING_STUDENT_CONFIRMATION");
    expect(String(linked.nomination.candidateUserId)).toBe(String(existingStudent._id));

    // Another organization cannot nominate the same student in the same campaign
    const cross = await request(app)
      .post(`/api/verifier/nominations/campaigns/${campaign._id}/nominees`)
      .set(as(otherOrgManager))
      .send({ nominees: [nominee({ fullName: "Đề cử chéo" })] });
    expect(cross.body.data.errors[0].code).toBe("DUPLICATE_NOMINEE");
    expect(cross.body.data.errors[0].message).toBe("Học sinh này đã có hồ sơ trong chiến dịch");
    expect(JSON.stringify(cross.body)).not.toContain(org.name);
  });

  test("admin cannot lower a quota below what was already nominated", async () => {
    const res = await request(app)
      .put(`/api/admin/campaigns/${campaign._id}/nomination-quotas`)
      .set(as(admin))
      .send({ quotas: [{ organizationId: org._id, quota: 1 }] });
    expect(res.status).toBe(400);
  });

  test("submitting requires the stamped confirmation letter, then lands in the admin handover queue", async () => {
    const noDoc = await request(app)
      .post(`/api/verifier/nominations/campaigns/${campaign._id}/submit`)
      .set(as(manager))
      .send({ isConfirmed: true });
    expect(noDoc.status).toBe(400);

    const upload = await request(app)
      .post("/api/uploads/private")
      .set(as(manager))
      .field("purpose", "VERIFICATION_DOCUMENT")
      .attach("file", PDF_BYTES, { filename: "xac-nhan.pdf", contentType: "application/pdf" });
    expect(upload.status).toBe(201);

    const res = await request(app)
      .post(`/api/verifier/nominations/campaigns/${campaign._id}/submit`)
      .set(as(manager))
      .send({
        isConfirmed: true,
        confirmationDocument: { storageKey: upload.body.data.storageKey, originalFileName: "xac-nhan.pdf" },
      });
    expect(res.status).toBe(200);
    expect(res.body.data.count).toBe(2);

    const batch = await VerificationBatch.findById(res.body.data.batchId).lean();
    expect(batch.status).toBe("SUBMITTED_TO_ADMIN");
    expect(batch.confirmationDocument.storageKey).toBe(upload.body.data.storageKey);

    const list = await request(app)
      .get(`/api/verifier/nominations/campaigns/${campaign._id}`)
      .set(as(manager));
    expect(list.body.data.nominees.every((n) => n.status === "SUBMITTED" && !n.editable)).toBe(true);
  });

  test("credential issuance waits for Admin acceptance; V3 award APIs stay disabled for nominees", async () => {
    const newApp = await ScholarshipApplication.findOne({ "applicantInfo.fullName": "Nguyễn Văn Mới" }).lean();
    const early = await request(app)
      .post(`/api/verifier/nominations/nominees/${newApp._id}/issue-credentials`)
      .set(as(manager));
    expect(early.status).toBe(409);

    const batch = await VerificationBatch.findOne({ organizationId: org._id }).lean();
    const accept = await request(app)
      .post(`/api/admin/verification-batches/${batch._id}/bulk-accept`)
      .set(as(admin))
      .send({});
    expect(accept.status).toBe(200);
    expect(await VerificationBatchItem.countDocuments({ batchId: batch._id, itemReviewStatus: "ACCEPTED" })).toBe(2);

    const reports = await VerificationReport.find({ organizationId: org._id }).lean();
    expect(reports.every((r) => r.handoverStatus === "ADMIN_ACCEPTED" && r.eligibilityForRanking)).toBe(true);
    expect((await User.findById(newApp.studentId).lean()).status).toBe("ACTIVE");

    const creds = await request(app)
      .post(`/api/verifier/nominations/nominees/${newApp._id}/issue-credentials`)
      .set(as(manager));
    expect(creds.status).toBe(200);
    expect(creds.body.data.temporaryPassword).toBeUndefined();
    expect(creds.body.data.activationToken).toHaveLength(43);

    const activate = await request(app)
      .post("/api/auth/activate-nominated-student")
      .send({ token: creds.body.data.activationToken, password: "StudentNewPass@123" });
    expect(activate.status).toBe(200);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: creds.body.data.loginEmail, password: "StudentNewPass@123" });
    expect(login.status).toBe(200);

    const linkedApp = await ScholarshipApplication.findOne({ "applicantInfo.fullName": "Trần Thị Cũ" }).lean();
    const own = await request(app)
      .post(`/api/verifier/nominations/nominees/${linkedApp._id}/issue-credentials`)
      .set(as(manager));
    expect(own.status).toBe(409);

    // V3 selection APIs are blocked for nomination campaigns, including direct API calls.
    const beforeConfirm = await request(app)
      .get(`/api/admin/campaigns/${campaign._id}/awards/candidates`)
      .set(as(admin));
    expect(beforeConfirm.status).toBe(409);
    expect(beforeConfirm.body.code).toBe("NOMINATION_AWARD_WORKFLOW_DISABLED");
    const readiness = await request(app)
      .get(`/api/admin/campaigns/${campaign._id}/awards/readiness`)
      .set(as(admin));
    expect(readiness.status).toBe(409);
    const v3Award = await request(app)
      .post(`/api/admin/campaigns/${campaign._id}/awards/batches`)
      .set(as(admin)).send({});
    expect(v3Award.status).toBe(409);
    const directApproval = await request(app)
      .post(`/api/admin/scholarship-applications/${linkedApp._id}/approve`)
      .set(as(admin)).send({});
    expect(directApproval.status).toBe(409);

    const confirmLink = await request(app)
      .post(`/api/me/scholarship-nominations/${linkedApp._id}/confirm-link`)
      .set(as(existingStudent));
    expect(confirmLink.status).toBe(200);

    const afterConfirm = await request(app)
      .get(`/api/admin/campaigns/${campaign._id}/awards/candidates`)
      .set(as(admin));
    expect(afterConfirm.status).toBe(409);
  });

  test("admin sends a nominee back; the organization corrects it and resubmits", async () => {
    const add = await request(app)
      .post(`/api/verifier/nominations/campaigns/${campaign._id}/nominees`)
      .set(as(otherOrgManager))
      .send({ nominees: [nominee({ fullName: "Lê Văn Sửa", cccd: "079211000009", schoolName: "Sai tên trường" })] });
    const appId = add.body.data.created[0].id;

    const upload = async () =>
      (
        await request(app)
          .post("/api/uploads/private")
          .set(as(otherOrgManager))
          .field("purpose", "VERIFICATION_DOCUMENT")
          .attach("file", PDF_BYTES, { filename: "xac-nhan.pdf", contentType: "application/pdf" })
      ).body.data.storageKey;
    const submit = async () =>
      request(app)
        .post(`/api/verifier/nominations/campaigns/${campaign._id}/submit`)
        .set(as(otherOrgManager))
        .send({ isConfirmed: true, confirmationDocument: { storageKey: await upload() } });

    const first = await submit();
    expect(first.status).toBe(200);
    const item = await VerificationBatchItem.findOne({ batchId: first.body.data.batchId }).lean();
    const revision = await request(app)
      .post(`/api/admin/verification-batch-items/${item._id}/request-revision`)
      .set(as(admin))
      .send({ reason: "Tên trường chưa đúng" });
    expect(revision.status).toBe(200);

    const list = await request(app).get(`/api/verifier/nominations/campaigns/${campaign._id}`).set(as(otherOrgManager));
    const sentBack = list.body.data.nominees.find((n) => String(n.id) === String(appId));
    expect(sentBack.editable).toBe(true);
    expect(sentBack.adminRevisionReason).toBe("Tên trường chưa đúng");

    const edit = await request(app)
      .patch(`/api/verifier/nominations/nominees/${appId}`)
      .set(as(otherOrgManager))
      .send({ ...nominee({ fullName: "Lê Văn Sửa", schoolName: "THCS Đúng Tên" }), cccd: "" });
    expect(edit.status).toBe(200);

    const second = await submit();
    expect(second.status).toBe(200);
    expect(second.body.data.count).toBe(1);
    const report = await VerificationReport.findOne({ applicationId: appId, isCurrent: true }).lean();
    expect(report.verificationStatus).toBe("MANAGER_APPROVED");
    expect(report.handoverStatus).toBe("SUBMITTED_TO_ADMIN");
    expect(report.verifiedSchoolInfo.schoolName).toBe("THCS Đúng Tên");

    // The revised submission is locked until Admin completes the next review.
    expect((await submit()).body.code).toBe("NOMINATION_LIST_LOCKED");
    const history = await request(app).get(`/api/verifier/nominations/campaigns/${campaign._id}`).set(as(otherOrgManager));
    expect(history.body.data.submissions.map(({ id }) => id)).toEqual([second.body.data.batchId, first.body.data.batchId]);
    expect((await VerificationBatchItem.findById(item._id)).itemReviewStatus).toBe("REVISION_REQUIRED");
  });

  const newCampaign = (title, quota) => ScholarshipCampaign.create({
    title, verificationWorkflow: "ORGANIZATION_BASED", status: "OPEN_FOR_FUNDING",
    targetBudget: 25000000, expectedSlots: 5, awardAmountPerStudent: 5000000, fundedAmount: 25000000,
    createdBy: admin._id, fundingClosed: true, fundingEnd: new Date(Date.now() - DAY),
    applicationStart: new Date(Date.now() - DAY), applicationEnd: new Date(Date.now() + DAY),
    organizationSubmissionDeadlineAt: new Date(Date.now() + 2 * DAY),
    nominationQuotas: [{ organizationId: org._id, quota }],
  });
  const letter = async () => {
    const upload = await request(app).post("/api/uploads/private").set(as(manager))
      .field("purpose", "VERIFICATION_DOCUMENT")
      .attach("file", PDF_BYTES, { filename: "xac-nhan.pdf", contentType: "application/pdf" }).expect(201);
    return { storageKey: upload.body.data.storageKey, originalFileName: "xac-nhan.pdf" };
  };
  const nominate = (path, rows) => request(app).post(`${path}/nominees`).set(as(manager)).send({ nominees: rows });
  const submitList = (path, confirmationDocument, confirmNoNominees = false) =>
    request(app).post(`${path}/submit`).set(as(manager)).send({ confirmationDocument, isConfirmed: true, confirmNoNominees });

  test("school draft, manual/CSV grades, concurrent submission, review and release of two unused slots", async () => {
    const camp = await newCampaign("Hạn mức năm suất", 5);
    const path = `/api/verifier/nominations/campaigns/${camp._id}`;
    const quotasPath = `/api/admin/campaigns/${camp._id}/nomination-quotas`;
    const detail = () => request(app).get(path).set(as(manager)).expect(200);
    expect((await detail()).body.data.campaign).toMatchObject({
      nominationStatus: "NOT_STARTED", awardAmountPerStudent: 5000000, used: 0, remaining: 5,
    });
    await request(app).get(path).set(as(otherOrgManager)).expect(404);
    const manual = await nominate(path, [
      nominee({ fullName: "Học sinh nhập tay", cccd: "079222000001", gradeLevel: "GRADE_8" }),
    ]).expect(201);
    const csv = await nominate(path, [
      nominee({ fullName: "Học sinh CSV một", cccd: "079222000002", gradeLevel: "8" }),
      nominee({ fullName: "Học sinh CSV hai", cccd: "079222000003", gradeLevel: "Lớp 8" }),
      nominee({ fullName: "Học sinh nháp", cccd: "079222000004", gradeLevel: "08" }),
    ]).expect(201);
    expect(csv.body.data.errors).toEqual([]);
    const manualId = manual.body.data.created[0].id;
    const draftId = csv.body.data.created[2].id;
    expect((await detail()).body.data.nominees.map((record) => record.gradeLevel)).toEqual(Array(4).fill("GRADE_8"));
    await request(app).delete(`/api/verifier/nominations/nominees/${draftId}`).set(as(manager)).expect(200);
    const confirmation = await letter();
    await request(app).put(`${path}/confirmation-draft`).set(as(manager)).send(confirmation).expect(200);
    expect((await detail()).body.data.draftConfirmationDocument).toMatchObject(confirmation);
    const replies = await Promise.all([submitList(path, confirmation), submitList(path, confirmation)]);
    expect(replies.map((reply) => reply.status)).toEqual([200, 200]);
    const batchId = replies[0].body.data.batchId;
    expect(replies[1].body.data.batchId).toBe(batchId);
    expect((await detail()).body.data).toMatchObject({
      campaign: { quota: 5, used: 3, nominationStatus: "SUBMITTED", canSubmit: false },
      draftConfirmationDocument: null,
    });
    await nominate(path, [nominee({ cccd: "079222000005" })]).expect(409);
    await request(app).patch(`/api/verifier/nominations/nominees/${manualId}`).set(as(manager)).send({}).expect(409);
    await request(app).delete(`/api/verifier/nominations/nominees/${manualId}`).set(as(manager)).expect(409);
    await request(app).put(quotasPath).set(as(admin))
      .send({ quotas: [{ organizationId: org._id, quota: 3 }, { organizationId: otherOrg._id, quota: 2 }] }).expect(409);
    const signed = await request(app).post("/api/files/signed-url").set(as(manager)).send(confirmation).expect(200);
    await request(app).get(signed.body.data.url.replace(/^https?:\/\/[^/]+/, "")).expect(200);
    await request(app).post("/api/files/signed-url").set(as(otherOrgManager)).send(confirmation).expect(404);
    await request(app).post("/api/files/signed-url").set(as(staff)).send(confirmation).expect(403);
    await request(app).post(`/api/admin/verification-batches/${batchId}/nomination-review`).set(as(admin))
      .send({ action: "START" }).expect(200);
    expect((await detail()).body.data.campaign.nominationStatus).toBe("ADMIN_REVIEWING");
    const [item] = await VerificationBatchItem.find({ batchId }).lean();
    await request(app).post(`/api/admin/verification-batch-items/${item._id}/accept`).set(as(admin)).expect(200);
    expect((await detail()).body.data.campaign.quota).toBe(5);
    await request(app).post(`/api/admin/verification-batches/${batchId}/bulk-accept`).set(as(admin)).send({}).expect(200);
    expect((await detail()).body.data).toMatchObject({
      campaign: { quota: 3, used: 3, remaining: 0, nominationStatus: "ACCEPTED" },
      submissions: [{ releasedSlots: 2, status: "ACCEPTED" }],
    });
    await request(app).put(quotasPath).set(as(admin))
      .send({ quotas: [{ organizationId: org._id, quota: 3 }, { organizationId: otherOrg._id, quota: 2 }],
        reason: "Chuyển hai suất nhà trường đã trả lại", useReturnedSlots: true }).expect(200);
    const repeat = await submitList(path, confirmation).expect(200);
    expect(repeat.body.data.batchId).toBe(batchId);
    expect(await AuditLog.countDocuments({ action: "SCHOLARSHIP_NOMINATION_QUOTA_SETTLED", targetId: batchId })).toBe(1);
    expect((await request(app).get("/api/verifier/nominations/results").set(as(manager)).expect(200)).body.data).toEqual([]);

    const approved = await ScholarshipApplication.findById(manualId);
    await approved.updateOne({ $set: { status: "APPROVED" } });
    expect((await request(app).get("/api/verifier/nominations/results").set(as(manager)).expect(200)).body.data).toEqual([]);
    await Scholarship.create({
      campaignId: camp._id, applicationId: approved._id, studentId: approved.studentId,
      code: "SCH-FIX03-FIXTURE", allocatedAmount: 5000000, remainingAmount: 5000000, validFrom: new Date(), status: "ACTIVE",
    });
    expect((await request(app).get("/api/verifier/nominations/results").set(as(manager)).expect(200))
      .body.data.map(({ code }) => code)).toEqual(["SCH-FIX03-FIXTURE"]);
    expect((await request(app).get("/api/verifier/nominations/results").set(as(otherOrgManager)).expect(200)).body.data).toEqual([]);
  });

  test("empty submission needs explicit confirmation, can be returned for correction, and releases quota once", async () => {
    const camp = await newCampaign("Hoàn thành với không học sinh", 5);
    const path = `/api/verifier/nominations/campaigns/${camp._id}`;
    const document = await letter();
    await submitList(path, document).expect(400);
    await ScholarshipCampaign.updateOne({ _id: camp._id }, { $set: { organizationSubmissionDeadlineAt: new Date(Date.now() - 1000) } });
    await submitList(path, document, true).expect(409);
    await ScholarshipCampaign.updateOne({ _id: camp._id }, { $set: { organizationSubmissionDeadlineAt: new Date(Date.now() + DAY) } });
    const first = await submitList(path, document, true).expect(200);
    const firstId = first.body.data.batchId;
    expect(first.body.data.count).toBe(0);
    const started = () => request(app).get(path).set(as(manager)).expect(200);
    expect((await started()).body.data.campaign).toMatchObject({ quota: 5, nominationStatus: "SUBMITTED" });
    await request(app).post(`/api/admin/verification-batches/${firstId}/nomination-review`).set(as(admin))
      .send({ action: "REQUEST_REVISION", reason: "Xác nhận lại công văn của nhà trường." }).expect(200);
    await ScholarshipCampaign.updateOne({ _id: camp._id }, { $set: { organizationSubmissionDeadlineAt: new Date(Date.now() - 1000) } });
    expect((await started()).body.data.campaign).toMatchObject({ quota: 5, nominationStatus: "REVISION_REQUIRED", canSubmit: true });
    const second = await submitList(path, await letter(), true).expect(200);
    const batchId = second.body.data.batchId;
    expect(batchId).not.toBe(firstId);
    const accepts = await Promise.all([admin, admin].map((user) =>
      request(app).post(`/api/admin/verification-batches/${batchId}/bulk-accept`).set(as(user)).send({})));
    expect(accepts.map(({ status }) => status)).toEqual([200, 200]);
    const final = (await started()).body.data;
    expect(final.campaign).toMatchObject({ quota: 0, used: 0, nominationStatus: "ACCEPTED", canSubmit: false });
    expect(final.submissions.map(({ version, releasedSlots }) => [version, releasedSlots])).toEqual([[2, 5], [1, 0]]);
    expect(final.submissions[1].revisionReason).toBe("Xác nhận lại công văn của nhà trường.");
    expect(await AuditLog.countDocuments({ action: "SCHOLARSHIP_NOMINATION_QUOTA_SETTLED", targetId: batchId })).toBe(1);
    expect((await request(app).get("/api/verifier/nominations/campaigns").set(as(manager)).expect(200))
      .body.data.some(({ id }) => id === String(camp._id))).toBe(true);
  });

  test("Admin reclaims only overdue uncommitted slots and can reallocate them once", async () => {
    const camp = await newCampaign("Thu hồi suất chưa cam kết", 5);
    const path = `/api/verifier/nominations/campaigns/${camp._id}`;
    await request(app).post(`${path}/nominees`).set(as(manager))
      .send({ nominees: [nominee({ cccd: "079222000099" })] }).expect(201);
    await ScholarshipCampaign.updateOne({ _id: camp._id }, {
      $set: { organizationSubmissionDeadlineAt: new Date(Date.now() - 1000) },
    });

    const reclaimed = await request(app)
      .post(`/api/admin/campaigns/${camp._id}/nomination-quotas/${org._id}/reclaim`)
      .set(as(admin)).send({ reason: "Đã quá hạn và còn bốn suất trống" }).expect(200);
    expect(reclaimed.body.data.quotas.find((row) => row.organizationId === String(org._id)))
      .toMatchObject({ quota: 1, reclaimedSlots: 4 });
    expect(await AuditLog.countDocuments({ action: "SCHOLARSHIP_NOMINATION_QUOTA_RECLAIMED", targetId: camp._id })).toBe(1);

    const version = reclaimed.body.data.version;
    const transferred = await request(app).put(`/api/admin/campaigns/${camp._id}/nomination-quotas`).set(as(admin))
      .send({ expectedVersion: version, useReturnedSlots: true, reason: "Chuyển bốn suất sang đơn vị còn nhu cầu",
        quotas: [{ organizationId: org._id, quota: 1 }, { organizationId: otherOrg._id, quota: 4 }] }).expect(200);
    expect(transferred.body.data).toMatchObject({ totalQuota: 5, remainingSlots: 0, returnedSlotsAvailable: 0 });
    await request(app).post(`/api/admin/campaigns/${camp._id}/nomination-quotas/${org._id}/reclaim`)
      .set(as(admin)).send({ reason: "Thử thu hồi lặp lại" }).expect(409);
    expect(await AuditLog.countDocuments({ action: "SCHOLARSHIP_NOMINATION_QUOTA_RECLAIMED", targetId: camp._id })).toBe(1);
  });

  test("school inbox uses the existing messaging channel with Edunity and denies former STAFF", async () => {
    const open = (user) => request(app).post("/api/conversations/school-support").set(as(user));
    const conversation = await open(manager).expect(200);
    const id = conversation.body.data.id || conversation.body.data._id;
    expect(id).toBeTruthy();
    const repeat = await open(manager).expect(200);
    expect(repeat.body.data.id || repeat.body.data._id).toBe(id);
    await request(app).get(`/api/conversations/${id}`).set(as(otherOrgManager)).expect(404);
    await open(staff).expect(403);
  });

  test("Admin nominee dossier detail enforces role + campaign/school scope and returns full dossier with revision history", async () => {
    const camp = await newCampaign("Chi tiết hồ sơ học sinh đề cử", 2);
    const otherCamp = await newCampaign("Chiến dịch khác phạm vi", 1);
    const pathBase = `/api/verifier/nominations/campaigns/${camp._id}`;
    const createdRes = await request(app)
      .post(`${pathBase}/nominees`)
      .set(as(manager))
      .send({ nominees: [nominee({ cccd: "079222000188", fullName: "Lê Minh Chi Tiết" })] })
      .expect(201);
    const appId = createdRes.body.data.created[0].id;
    const doc = await letter();
    const submitted = await submitList(pathBase, doc).expect(200);
    const batchId = submitted.body.data.batchId;

    const schoolDetail = await request(app)
      .get(`/api/admin/campaigns/${camp._id}/nomination-schools/${org._id}`)
      .set(as(admin))
      .expect(200);
    const reviewItemId = schoolDetail.body.data.nominees[0].reviewItemId;
    expect(reviewItemId).toBeTruthy();

    // Non-admin forbidden
    await request(app)
      .get(`/api/admin/campaigns/${camp._id}/nomination-schools/${org._id}/nominees/${appId}`)
      .set(as(manager))
      .expect(403);

    // Scope isolation: wrong campaign or wrong school -> 404
    await request(app)
      .get(`/api/admin/campaigns/${otherCamp._id}/nomination-schools/${org._id}/nominees/${appId}`)
      .set(as(admin))
      .expect(404);
    await request(app)
      .get(`/api/admin/campaigns/${camp._id}/nomination-schools/${otherOrg._id}/nominees/${appId}`)
      .set(as(admin))
      .expect(404);

    // Request revision and verify revisionHistory + masked CCCD + confirmationDocuments
    await request(app)
      .post(`/api/admin/verification-batches/${batchId}/nomination-review`)
      .set(as(admin))
      .send({ action: "REQUEST_REVISION", itemId: reviewItemId, reason: "Vui lòng bổ sung rõ lớp học của học sinh." })
      .expect(200);

    const detailRes = await request(app)
      .get(`/api/admin/campaigns/${camp._id}/nomination-schools/${org._id}/nominees/${appId}`)
      .set(as(admin))
      .expect(200);
    const payload = detailRes.body.data;
    expect(payload.campaign.id).toBe(String(camp._id));
    expect(payload.organization.id).toBe(String(org._id));
    expect(payload.dossier.personalInfo.fullName).toBe("Lê Minh Chi Tiết");
    expect(payload.dossier.personalInfo.cccdMasked).toBe("********0188");
    expect(payload.dossier.reviewStatus).toBe("REVISION_REQUIRED");
    expect(payload.dossier.documents.confirmationDocuments).toHaveLength(1);
    expect(payload.dossier.revisionHistory[0]).toMatchObject({
      decision: "REVISION_REQUIRED",
      reason: "Vui lòng bổ sung rõ lớp học của học sinh.",
    });
  });
});
