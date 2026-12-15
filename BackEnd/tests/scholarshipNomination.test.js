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
      studentProfile: { fullName: "Trần Thị Cũ" },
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
      fundingStart: new Date(Date.now() - 10 * DAY),
      fundingEnd: new Date(Date.now() + 30 * DAY),
      applicationStart: new Date(Date.now() - 5 * DAY),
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
    expect(String(linked.studentId)).toBe(String(existingStudent._id));
    expect(linked.nomination.studentAccountCreated).toBe(false);

    // Another organization cannot nominate the same student in the same campaign
    const cross = await request(app)
      .post(`/api/verifier/nominations/campaigns/${campaign._id}/nominees`)
      .set(as(otherOrgManager))
      .send({ nominees: [nominee({ fullName: "Đề cử chéo" })] });
    expect(cross.body.data.errors[0].code).toBe("DUPLICATE_NOMINEE");
    expect(cross.body.data.errors[0].message).toContain("Trường THCS An Khánh");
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

  test("credentials are only issued after admin accepts; accepted nominees reach the award ranking", async () => {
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
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: creds.body.data.loginEmail, password: creds.body.data.temporaryPassword });
    expect(login.status).toBe(200);

    const linkedApp = await ScholarshipApplication.findOne({ "applicantInfo.fullName": "Trần Thị Cũ" }).lean();
    const own = await request(app)
      .post(`/api/verifier/nominations/nominees/${linkedApp._id}/issue-credentials`)
      .set(as(manager));
    expect(own.status).toBe(409);

    const candidates = await request(app)
      .get(`/api/admin/campaigns/${campaign._id}/awards/candidates`)
      .set(as(admin));
    expect(candidates.status).toBe(200);
    const codes = candidates.body.data.candidates.map((c) => c.applicationCode);
    expect(codes).toEqual(expect.arrayContaining([newApp.applicationCode, linkedApp.applicationCode]));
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

    // Nothing left to send
    expect((await submit()).status).toBe(400);
  });
});
