// Registration step 2: the teaching profile is stored with the dossier and shown to the Admin reviewing it.
const os = require("os");
const path = require("path");
const fs = require("fs");
process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "edunity-teaching-"));

const request = require("supertest");
const app = require("../src/app");
const { User, VerificationDocument } = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const identity = { fullName: "Nguyễn Văn A", idNumber: "079203001234", dateOfBirth: "1990-05-01", address: "12 Lê Lợi, Quận 1, TP.HCM" };
const profile = (overrides = {}) => ({
  degree: "BACHELOR",
  major: "Sư phạm Toán",
  school: "ĐH Sư phạm Hà Nội",
  certificates: [{ name: "IELTS 7.5", year: 2023 }],
  achievements: "10 học sinh đỗ chuyên",
  subjects: ["Toán", "Vật lý", "Toán"],
  gradeLevels: ["GRADE_10", "UNIVERSITY_EXAM_PREP"],
  studentNote: "Học sinh mất gốc",
  yearsOfExperience: 5,
  ...overrides,
});

let teacher, admin;
const as = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });
const upload = async (purpose, revision) => {
  const call = request(app).post("/api/uploads/private").set(as(teacher)).field("purpose", purpose);
  if (revision !== undefined) call.field("verificationRevision", String(revision));
  const result = await call.attach("file", PNG, { filename: "x.png", contentType: "image/png" });
  expect(result.status).toBe(201);
  return result.body.data.storageKey;
};
const documentsForSubmit = (view, replacements = {}) =>
  view.documents.filter((doc) => doc.verificationRevision === view.verificationRevision).map(({ documentType, files }) => ({
    documentType,
    files: (replacements[documentType] ?? files.map(({ side, storageKey, mimeType, qualificationEvidenceType }) => ({ side, storageKey, mimeType, qualificationEvidenceType })))
      .map((file) => documentType === "QUALIFICATION" && !file.qualificationEvidenceType
        ? { ...file, qualificationEvidenceType: "GRADUATION_DIPLOMA" }
        : file),
  }));
const submit = async (teachingProfile) =>
  request(app)
    .post("/api/teacher/verification")
    .set(as(teacher))
    .send({
      documents: [
        { documentType: "IDENTITY", files: [{ side: "FRONT", storageKey: await upload("IDENTITY") }, { side: "BACK", storageKey: await upload("IDENTITY") }] },
        { documentType: "QUALIFICATION", files: [{ storageKey: await upload("QUALIFICATION"), qualificationEvidenceType: "GRADUATION_DIPLOMA" }] },
      ],
      identity,
      ...(teachingProfile === undefined ? {} : { teachingProfile }),
    });

beforeAll(async () => {
  await connectDB();
  await syncIndexes();
});
afterAll(disconnectDB);
beforeEach(async () => {
  await clearDB();
  admin = await User.create({ email: "admin@tp.test", passwordHash: "x", role: "ADMIN", status: "ACTIVE" });
  teacher = await User.create({ email: "t@tp.test", passwordHash: "x", role: "TEACHER", status: "ACTIVE", teacherProfile: { fullName: "GV" } });
});

test("the teaching profile is saved with the dossier and the Admin sees it", async () => {
  const res = await submit(profile());
  expect(res.status).toBe(201);

  const stored = (await User.findById(teacher._id).lean()).teacherProfile;
  expect(stored.verificationStatus).toBe("PENDING");
  expect(stored.teachingProfile).toMatchObject({
    degree: "BACHELOR",
    certificates: [{ name: "IELTS 7.5", year: 2023 }],
    subjects: ["Toán", "Vật lý"],
    gradeLevels: ["GRADE_10", "UNIVERSITY_EXAM_PREP"],
    yearsOfExperience: 5,
  });

  const view = await request(app).get(`/api/admin/teacher-verifications/${teacher._id}`).set(as(admin));
  expect(view.status).toBe(200);
  expect(view.body.data.teachingProfile.subjects).toEqual(["Toán", "Vật lý"]);
});

test.each([
  ["an unknown degree", { degree: "PHD" }],
  ["no subject", { subjects: [] }],
  ["a grade outside the offer", { gradeLevels: ["GRADE_3"] }],
  ["no grade", { gradeLevels: [] }],
  ["no target students", { studentNote: "  " }],
  ["missing target students", { studentNote: undefined }],
  ["negative experience", { yearsOfExperience: -1 }],
  ["missing experience", { yearsOfExperience: null }],
  ["a certificate without a name", { certificates: [{ name: " ", year: 2020 }] }],
  ["a certificate from the future", { certificates: [{ name: "X", year: 3000 }] }],
])("refuses %s and leaves the teacher unverified", async (_label, overrides) => {
  const res = await submit(profile(overrides));
  expect(res.status).toBe(400);
  expect((await User.findById(teacher._id).lean()).teacherProfile.verificationStatus).toBe("UNVERIFIED");
});

test("requires an explicitly classified graduation diploma and rejects student-card evidence", async () => {
  const payload = {
    identity,
    documents: [
      { documentType: "IDENTITY", files: [{ side: "FRONT", storageKey: await upload("IDENTITY") }, { side: "BACK", storageKey: await upload("IDENTITY") }] },
      { documentType: "QUALIFICATION", files: [{ storageKey: await upload("QUALIFICATION"), qualificationEvidenceType: "PROFESSIONAL_CERTIFICATE" }] },
    ],
  };
  const missingDiploma = await request(app).post("/api/teacher/verification").set(as(teacher)).send(payload);
  expect(missingDiploma.status).toBe(400);
  expect(missingDiploma.body.message).toMatch(/graduation diploma is required/i);
  expect((await User.findById(teacher._id).lean()).teacherProfile.verificationStatus).toBe("UNVERIFIED");

  payload.documents[1].files[0].qualificationEvidenceType = "STUDENT_CARD";
  const studentCard = await request(app).post("/api/teacher/verification").set(as(teacher)).send(payload);
  expect(studentCard.status).toBe(400);
  expect(studentCard.body.message).toMatch(/GRADUATION_DIPLOMA or PROFESSIONAL_CERTIFICATE/i);
  expect((await User.findById(teacher._id).lean()).teacherProfile.verificationStatus).toBe("UNVERIFIED");
});

test("approving the profile grants each subject at the profile's grades its category teaches", async () => {
  const { Category, Subject, TeacherSubjectAuthorization } = require("../src/models");
  const thcs = await Category.create({ name: "THCS", slug: "thcs-tp", createdBy: admin._id });
  const thpt = await Category.create({ name: "THPT", slug: "thpt-tp", createdBy: admin._id });
  const subject = (name, slug, category) => Subject.create({ name, slug, categoryId: category._id, categoryName: category.name, createdBy: admin._id });
  const toanThcs = await subject("Toán", "toan-thcs-tp", thcs);
  const toanThpt = await subject("Toán", "toan-thpt-tp", thpt);
  await subject("Hóa học", "hoa-thpt-tp", thpt);

  await submit(profile({ subjects: ["Toán"], gradeLevels: ["GRADE_8", "GRADE_12"] }));
  const res = await request(app).post(`/api/admin/teacher-verifications/${teacher._id}/approve`).set(as(admin)).send({ reviewNote: "ok" });
  expect(res.status).toBe(200);

  const auths = await TeacherSubjectAuthorization.find({ teacherId: teacher._id }).lean();
  expect(auths.map((a) => [String(a.subjectId), a.gradeLevel, a.status]).sort()).toEqual(
    [
      [String(toanThcs._id), "GRADE_8", "APPROVED"],
      [String(toanThpt._id), "GRADE_12", "APPROVED"],
    ].sort()
  );
});

test("a language-only dossier can be approved without assigning a school grade", async () => {
  const { Category, Subject, TeacherSubjectAuthorization } = require("../src/models");
  const category = await Category.create({ name: "Ngoại ngữ", slug: "ngoai-ngu", createdBy: admin._id });
  const subject = await Subject.create({
    name: "Tiếng Nhật", slug: "tieng-nhat", categoryId: category._id, categoryName: category.name, createdBy: admin._id,
  });
  const missingGrade = await submit(profile({ subjects: [subject.name, "Toán"], gradeLevels: [] }));
  expect(missingGrade.body.error).toBe("GRADE_LEVEL_REQUIRED");
  expect((await submit(profile({ subjects: [subject.name], gradeLevels: [] }))).status).toBe(201);
  const approved = await request(app).post(`/api/admin/teacher-verifications/${teacher._id}/approve`).set(as(admin)).send({ reviewNote: "ok" });
  expect(approved.status).toBe(200);
  const grant = await TeacherSubjectAuthorization.findOne({ teacherId: teacher._id, subjectId: subject._id }).lean();
  expect(grant).toMatchObject({ status: "APPROVED", gradeLevel: null });
});

describe("approving the dossier sends the teaching contract", () => {
  const { TeacherContract } = require("../src/models");
  const { signContract } = require("./helpers/contract");
  const approve = async () => {
    await submit(profile());
    return request(app).post(`/api/admin/teacher-verifications/${teacher._id}/approve`).set(as(admin)).send({ reviewNote: "ok" });
  };

  test("a newly verified teacher receives one contract to sign", async () => {
    expect((await approve()).status).toBe(200);
    const contracts = await TeacherContract.find({ teacherId: teacher._id }).lean();
    expect(contracts.map((c) => c.status)).toEqual(["PENDING_SIGNATURE"]);
    const { Notification } = require("../src/models");
    expect(await Notification.countDocuments({ userId: teacher._id, type: "TEACHER_CONTRACT_SENT" })).toBe(1);
  });

  test("a teacher whose contract is still current is not sent another", async () => {
    await signContract(teacher._id, admin._id);
    expect((await approve()).status).toBe(200);
    expect(await TeacherContract.countDocuments({ teacherId: teacher._id })).toBe(1);
  });

  test("a teacher whose contract expired is sent a new one", async () => {
    await signContract(teacher._id, admin._id, { effectiveFrom: new Date(Date.now() - 400 * 86400000), expiresAt: new Date(Date.now() - 86400000) });
    expect((await approve()).status).toBe(200);
    const statuses = (await TeacherContract.find({ teacherId: teacher._id }).lean()).map((c) => c.status).sort();
    expect(statuses).toEqual(["ACTIVE", "PENDING_SIGNATURE"]);
  });
});

test("a resubmission without a teaching profile keeps the stored one", async () => {
  await submit(profile());
  await User.updateOne({ _id: teacher._id }, { "teacherProfile.verificationStatus": "REJECTED" });

  expect((await submit(undefined)).status).toBe(201);
  expect((await User.findById(teacher._id).lean()).teacherProfile.teachingProfile.degree).toBe("BACHELOR");
});

test("a teacher can edit a pending dossier, and only the latest revision can be reviewed", async () => {
  const initial = (await submit(profile())).body.data;
  const verificationUrl = "/api/teacher/verification";
  const approveUrl = `/api/admin/teacher-verifications/${teacher._id}/approve`;
  const replacement = await upload("QUALIFICATION", initial.verificationRevision);
  const updates = {
    verificationRevision: initial.verificationRevision,
    documents: documentsForSubmit(initial, { QUALIFICATION: [{ storageKey: replacement }] }),
    teachingProfile: profile({ yearsOfExperience: 7 }),
    fullName: "Tên hiển thị mới",
  };
  const edited = await request(app).patch(verificationUrl).set(as(teacher)).send(updates);
  expect(edited.status).toBe(200);
  expect(edited.body.data).toMatchObject({
    fullName: updates.fullName,
    verificationStatus: "PENDING",
    verificationRevision: initial.verificationRevision + 1,
    identity: initial.identity,
    teachingProfile: { yearsOfExperience: 7 },
  });
  expect(edited.body.data.documents.filter((doc) => doc.status === "SUPERSEDED").map((doc) => doc._id).sort())
    .toEqual(initial.documents.map((doc) => doc._id).sort());

  const staleEdit = await request(app).patch(verificationUrl).set(as(teacher)).send(updates);
  expect(staleEdit.body.error).toBe("VERIFICATION_SUBMISSION_CONFLICT");
  for (const payload of [{}, { verificationRevision: initial.verificationRevision }]) {
    const staleReview = await request(app).post(approveUrl).set(as(admin)).send(payload);
    expect(staleReview.body.error).toBe("VERIFICATION_SUBMISSION_CONFLICT");
  }
  const approved = await request(app).post(approveUrl).set(as(admin))
    .send({ verificationRevision: edited.body.data.verificationRevision });
  expect(approved.status).toBe(200);
  expect(approved.body.data.documents.filter((doc) => doc.status === "APPROVED").map((doc) => doc.verificationRevision))
    .toEqual([edited.body.data.verificationRevision, edited.body.data.verificationRevision]);
  expect(approved.body.data.documents.find((doc) => doc.documentType === "QUALIFICATION" && doc.status === "APPROVED").files[0].storageKey)
    .toBe(replacement);
  const afterApproval = await request(app).patch(verificationUrl).set(as(teacher))
    .send({ ...updates, verificationRevision: edited.body.data.verificationRevision });
  expect(afterApproval.body.error).toBe("VERIFICATION_SUBMISSION_CONFLICT");
});

test("a regular profile edit also invalidates an older pending review", async () => {
  const initial = (await submit(profile())).body.data;
  const updated = await request(app).patch("/api/me/profile").set(as(teacher)).send({ biography: "Tiểu sử mới" });
  expect(updated.status).toBe(200);
  const url = `/api/admin/teacher-verifications/${teacher._id}`;
  const stale = await request(app).post(`${url}/reject`).set(as(admin))
    .send({ verificationRevision: initial.verificationRevision, reviewNote: "Thiếu giấy tờ" });
  expect(stale.body.error).toBe("VERIFICATION_SUBMISSION_CONFLICT");
  const latest = (await request(app).get(url).set(as(admin))).body.data;
  expect(latest.biography).toBe("Tiểu sử mới");
  expect(latest.documents.every((doc) => doc.verificationRevision === latest.verificationRevision)).toBe(true);
});

test("a rejected dossier can keep its identity files and replace only the qualification file", async () => {
  const initial = (await submit(profile())).body.data;
  const rejected = await request(app).post(`/api/admin/teacher-verifications/${teacher._id}/reject`).set(as(admin))
    .send({ reviewNote: "Cần bản bằng cấp rõ hơn", verificationRevision: initial.verificationRevision });
  expect(rejected.status).toBe(200);

  const replacement = await upload("QUALIFICATION");
  const newFront = await upload("IDENTITY");
  const documents = documentsForSubmit(rejected.body.data, { QUALIFICATION: [{ storageKey: replacement }] });
  const verificationUrl = "/api/teacher/verification";
  const front = documents.find((doc) => doc.documentType === "IDENTITY").files.find((file) => file.side === "FRONT");
  const oldFront = front.storageKey;
  front.storageKey = newFront;
  const missingIdentity = await request(app).post(verificationUrl).set(as(teacher))
    .send({ verificationRevision: initial.verificationRevision, documents });
  expect(missingIdentity.status).toBe(400);

  front.storageKey = oldFront;
  const resubmitted = await request(app).post(verificationUrl).set(as(teacher))
    .send({ verificationRevision: initial.verificationRevision, documents });
  expect(resubmitted.status).toBe(201);
  expect(resubmitted.body.data).toMatchObject({ verificationStatus: "PENDING", identity: initial.identity });
  const oldRecords = await VerificationDocument.find({ userId: teacher._id, verificationRevision: initial.verificationRevision }).lean();
  expect(oldRecords.every((doc) => doc.status === "REJECTED" && doc.reviewNote === "Cần bản bằng cấp rõ hơn")).toBe(true);
});

test("a pending dossier created before revisions existed can be edited", async () => {
  const initial = (await submit(profile())).body.data;
  await User.collection.updateOne({ _id: teacher._id }, { $unset: { "teacherProfile.verificationRevision": "" } });
  await VerificationDocument.collection.updateMany({ userId: teacher._id }, { $unset: { verificationRevision: "" } });

  const edited = await request(app).patch("/api/teacher/verification").set(as(teacher)).send({
    verificationRevision: 0,
    qualificationSummary: "Thông tin cập nhật",
    documents: documentsForSubmit(initial),
  });
  expect(edited.status).toBe(200);
  expect(edited.body.data).toMatchObject({ verificationRevision: 2, verificationStatus: "PENDING", qualificationSummary: "Thông tin cập nhật" });
  expect(edited.body.data.documents.filter((doc) => doc.status === "SUPERSEDED")).toHaveLength(2);
});
