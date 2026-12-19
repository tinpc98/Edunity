const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const request = require("supertest");
const app = require("../src/app");
const { Class, Enrollment, FamilyLink, Session, SessionAttendance, User } = require("../src/models");
const { Types, connection } = require("mongoose");
const { signAccessToken } = require("../src/utils/jwt");
const { clearDB, connectDB, disconnectDB, syncIndexes } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");
const { runLearningSnapshotPreflight } = require("../scripts/migrationPreflight");
const { replanSessions } = require("../src/services/sessionService");
const storage = require("../src/services/storageService");

const as = (actor) => ({ Authorization: `Bearer ${signAccessToken(actor)}` });
const api = (method, url, actor, body) => {
  const req = request(app)[method](`/api${url}`);
  if (actor) req.set(as(actor));
  return body === undefined ? req : req.send(body);
};
const payload = (res) => res.body.data;
const pdf = Buffer.from("%PDF-1.4 Fixture learning material");
const user = (email, role) => User.create({ email, role, status: "ACTIVE", passwordHash: "fixture",
  ...(role === "TEACHER" && { teacherProfile: { fullName: "Giáo viên kiểm thử", verificationStatus: "VERIFIED" } }) });
let storageDir;
let originalStorageDir;

beforeAll(async () => {
  originalStorageDir = process.env.STORAGE_DIR;
  storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "edunity-learning-test-"));
  process.env.STORAGE_DIR = storageDir;
  await connectDB(); await syncIndexes();
});
beforeEach(clearDB);
afterAll(async () => {
  await disconnectDB();
  if (originalStorageDir === undefined) delete process.env.STORAGE_DIR;
  else process.env.STORAGE_DIR = originalStorageDir;
  if (storageDir && path.dirname(storageDir) === os.tmpdir() && !fs.lstatSync(storageDir).isSymbolicLink()) fs.rmSync(storageDir, { recursive: true, force: true });
});

async function fixture({ attach = true } = {}) {
  const { admin, student, teacher, course, category, subject } = await seedActorsAndCatalog();
  await User.updateOne({ _id: teacher.id }, { $set: { "teacherProfile.verificationStatus": "VERIFIED" } });
  const parent = await user("learning-parent@example.test", "PARENT");
  const second = await user("learning-other@example.test", "PARENT");
  const otherTeacher = await user("other-teacher@example.test", "TEACHER");
  const skill = payload(await api("patch", `/admin/subjects/${subject.id}`, admin, { addLearningSkill: "Tính đạo hàm" }).expect(200)).learningSkills[0];
  const versions = `/admin/courses/${course.id}/syllabus-versions`;
  const version = payload(await api("post", versions, admin, { title: "Đề cương Toán 12", units: [{ title: "Đơn điệu của hàm số",
    chapter: "Ứng dụng đạo hàm", topics: ["Bảng biến thiên"], objectives: [{ title: "Xác định khoảng đồng biến" }], skillIds: [skill.id], expectedSessions: 2 }] }).expect(201));
  await api("post", `${versions}/${version.id}/publish`, admin).expect(200);
  const start = new Date(Date.now() + 3 * 24 * 60 * 60_000);
  const end = new Date(+start + 60 * 60_000);
  const cls = await Class.create({ className: "Lớp Toán 12 kiểm thử", courseId: course.id, courseTitle: course.title, teacherId: teacher.id,
    teacherName: teacher.teacherProfile.fullName, categoryId: category.id, subjectId: subject.id,
    classType: "FREE", price: "0", capacity: 12, status: "OPEN", startDate: start, endDate: new Date(+start + 30 * 86400000),
    ...(attach && { syllabusVersionId: version.id, syllabusVersionNumber: version.versionNumber }) });
  const lesson = await Session.create({ classId: cls.id, className: cls.className, teacherId: teacher.id, title: "Buổi thứ nhất",
    startDatetime: start, endDatetime: end, sessionNumber: 1 });
  const enrollment = await Enrollment.create({ classId: cls.id, courseId: course.id, teacherId: teacher.id, studentId: student.id,
    paymentSource: "FREE", enrollmentStatus: "CONFIRMED" });
  const link = await FamilyLink.create({ parentId: parent.id, studentId: student.id, status: "LINKED", inviteId: new Types.ObjectId() });
  return { admin, student, teacher, parent, second, otherTeacher, course, cls, lesson, enrollment, link, version, versions, skill };
}

test("a class reads its immutable version, offers explicit attachment for older classes, and keeps stable objective and skill IDs", async () => {
  const { admin, cls, version, versions, skill } = await fixture({ attach: false });
  const syllabus = `/classes/${cls.id}/syllabus`;
  expect(await runLearningSnapshotPreflight(connection.db)).toMatchObject({ dryRun: true, legacyClasses: 1, invalidClassSnapshots: 0 });
  expect((await api("get", syllabus).expect(404)).body.code).toBe("CLASS_SYLLABUS_SNAPSHOT_NOT_FOUND");
  await api("put", `/admin/classes/${cls.id}/syllabus`, admin, { syllabusVersionId: version.id }).expect(200);
  const source = payload(await api("get", syllabus).expect(200));
  expect(source.units[0]).toMatchObject({ chapter: "Ứng dụng đạo hàm", expectedSessions: 2, skills: [{ skillId: skill.id }] });
  const cloned = payload(await api("post", versions, admin, { title: "Phiên bản mới", cloneFromVersionId: version.id }).expect(201));
  const objectiveId = source.units[0].objectives[0].id;
  const unitRoute = `${versions}/${cloned.id}/units/${cloned.units[0].id}`;
  await api("patch", unitRoute, admin, { title: "Chuyên đề mới", objectives: [{ id: objectiveId, title: "Nhận biết biến thiên" }], skillIds: [skill.id] }).expect(200);
  await api("post", `${versions}/${cloned.id}/publish`, admin).expect(200);
  await api("patch", unitRoute, admin, { title: "Không thể sửa bản đã công bố" }).expect(409);
  await api("put", `/admin/classes/${cls.id}/syllabus`, admin, { syllabusVersionId: cloned.id }).expect(409);
  expect(payload(await api("get", syllabus).expect(200))).toMatchObject({ syllabusVersionId: version.id, units: [
    expect.objectContaining({ title: "Đơn điệu của hàm số", objectives: [expect.objectContaining({ id: objectiveId, title: "Xác định khoảng đồng biến" })] }),
  ] });
});

test("draft and published content have separate views, protected materials and live family permissions", async () => {
  const { admin, student, teacher, otherTeacher, parent, second, cls, lesson, version, link } = await fixture();
  const page = `/sessions/${lesson.id}/learning-content`;
  const edit = `/teacher/sessions/${lesson.id}`;
  const overview = `/classes/${cls.id}/curriculum-overview`;
  const fileList = `/sessions/${lesson.id}/materials`;
  const learning = { revision: 0, curriculumUnitId: version.units[0].id, title: "Tên bài công bố", content: "Bài giảng về đạo hàm",
    preparation: "Đọc tài liệu trước", review: "Ôn lại bảng biến thiên" };
  await api("patch", edit, otherTeacher, { learning }).expect(403);
  await api("get", overview).expect(403);
  await api("patch", edit, teacher, { learning }).expect(200);
  await api("patch", edit, teacher, { learning }).expect(409);
  expect(payload(await api("get", page, admin).expect(200)).content).toBeNull();
  expect(payload(await api("get", page, student).expect(200)).content).toBeNull();
  expect(payload(await api("get", page, teacher).expect(200)).content).toMatchObject({ content: learning.content });

  const uploaded = payload(await request(app).post("/api/uploads/private").set(as(teacher)).field("purpose", "SESSION_MATERIAL")
    .attach("file", pdf, { filename: "lesson.pdf", contentType: "application/pdf" }).expect(201));
  await request(app).post("/api/uploads/private").set(as(student)).field("purpose", "SESSION_MATERIAL")
    .attach("file", pdf, { filename: "lesson.pdf", contentType: "application/pdf" }).expect(403);
  const [file] = payload(await api("post", `/teacher/sessions/${lesson.id}/materials`, teacher, { storageKey: uploaded.storageKey,
    fileName: "lesson.pdf", draft: true }).expect(201));
  expect(file).toMatchObject({ draft: true, url: null });
  expect(payload(await api("get", fileList, student).expect(200))).toEqual([]);
  await api("get", file.downloadPath, student).expect(404);
  await api("patch", edit, teacher, { learning: { ...learning, revision: 1, publish: true } }).expect(200);
  await api("patch", edit, teacher, { learning: { ...learning, revision: 2, content: "Nháp sửa sau công bố" } }).expect(200);
  const visible = payload(await api("get", page, student).expect(200));
  expect(visible.content).toMatchObject({ content: learning.content, review: learning.review });
  expect(visible).not.toHaveProperty("revision");
  await api("get", file.downloadPath, student).expect(200).expect("Cache-Control", "private, no-store");
  await api("get", file.downloadPath, second).expect(403);
  await api("get", `${overview}?studentId=${student.id}`, second).expect(404);
  await api("get", overview, parent).expect(403);
  const parentFiles = payload(await api("get", `${fileList}?studentId=${student.id}`, parent).expect(200));
  expect(parentFiles[0]).toMatchObject({ url: null });
  expect(parentFiles[0]).not.toHaveProperty("storageKey");
  await api("get", parentFiles[0].downloadPath, parent).expect(200);
  await api("put", "/admin/permissions", admin, { version: 0, overrides: { "parent.learning": false } }).expect(200);
  await api("get", parentFiles[0].downloadPath, parent).expect(403);
  await api("put", "/admin/permissions", admin, { version: 1, overrides: {} }).expect(200);
  await api("delete", `/student/family/links/${link.id}`, student).expect(200);
  await api("get", parentFiles[0].downloadPath, parent).expect(404);
  await api("get", `${page}?studentId=${student.id}`, parent).expect(404);
  const summary = payload(await api("get", overview, student).expect(200));
  expect(summary.units[0].sessions[0]).toMatchObject({ taughtContent: learning.content, materialsCount: 1, status: "SCHEDULED", attendance: null });
  await api("put", "/admin/permissions", admin, { version: 2, overrides: { "student.learning": false } }).expect(200);
  await api("get", page, student).expect(403);
  await api("get", file.downloadPath, student).expect(403);
});

test("a previously issued material download requires current enrollment, linked child and active account", async () => {
  const { student, teacher, parent, lesson, enrollment, link } = await fixture();
  const uploaded = payload(await request(app).post("/api/uploads/private").set(as(teacher)).field("purpose", "SESSION_MATERIAL")
    .attach("file", pdf, { filename: "material.pdf", contentType: "application/pdf" }).expect(201));
  const [file] = payload(await api("post", `/teacher/sessions/${lesson.id}/materials`, teacher, {
    storageKey: uploaded.storageKey, fileName: "material.pdf",
  }).expect(201));
  const [parentFile] = payload(await api("get", `/sessions/${lesson.id}/materials?studentId=${student.id}`, parent).expect(200));

  // Simulate a still-unexpired URL issued by the previous version.
  const legacy = storage.createSignedUrl(uploaded.storageKey, { fileName: "material.pdf" });
  const { pathname, search } = new URL(legacy.url);
  expect(legacy.expiresAt.getTime()).toBeGreaterThan(Date.now());
  await api("get", file.downloadPath, student).expect(200).expect("Cache-Control", "private, no-store");
  await api("get", parentFile.downloadPath, parent).expect(200);

  await api("delete", `/student/family/links/${link.id}`, student).expect(200);
  await api("get", parentFile.downloadPath, parent).expect(404);
  await Enrollment.updateOne({ _id: enrollment.id }, { $set: { enrollmentStatus: "CANCELLED" } });
  await api("get", file.downloadPath, student).expect(403);
  await Enrollment.updateOne({ _id: enrollment.id }, { $set: { enrollmentStatus: "CONFIRMED" } });
  await api("get", file.downloadPath, student).expect(200);
  await User.updateOne({ _id: student.id }, { $set: { status: "SUSPENDED" } });
  await api("get", file.downloadPath, student).expect(403);

  await request(app).get(pathname + search).expect(403);
  await api("post", "/files/signed-url", teacher, { storageKey: uploaded.storageKey }).expect(404);
  expect(file).toMatchObject({ url: null, urlExpiresAt: null });
});

test("make-up carries published learning, excludes the old slot from progress, and accepts finalized attendance only", async () => {
  const { admin, student, teacher, parent, cls, lesson, version } = await fixture();
  // This case isolates learning carry-over on a legacy class without a managed enrollment cutoff.
  await Class.collection.updateOne({ _id: cls._id }, { $unset: { minimumEnrollment: "" } });
  const curriculumUnitId = version.units[0].id;
  await api("put", `/teacher/classes/${cls.id}/session-unit-mapping`, teacher, { mappings: [{ sessionId: lesson.id, curriculumUnitId }] }).expect(200);
  await api("patch", `/teacher/sessions/${lesson.id}`, teacher, { learning: { curriculumUnitId, revision: 1, content: "Công thức áp dụng", publish: true } }).expect(200);
  const proposedStartDatetime = new Date(+lesson.startDatetime + 2 * 3600_000);
  const proposedEndDatetime = new Date(+proposedStartDatetime + 3600_000);
  const proposed = payload(await api("post", `/teacher/sessions/${lesson.id}/reschedule-requests`, teacher, {
    proposedStartDatetime, proposedEndDatetime, reason: "Đổi giờ để bảo toàn nội dung",
  }).expect(201));
  await api("post", `/admin/reschedule-requests/${proposed.id}/review`, admin, { decision: "APPROVED" }).expect(200);
  const makeup = await Session.findOne({ "rescheduleMetadata.rescheduledFromSessionId": lesson.id }).select("+publishedLearning").lean();
  expect(makeup.publishedLearning).toMatchObject({ content: "Công thức áp dụng" });
  expect(String(makeup.publishedLearning.curriculumUnitId)).toBe(curriculumUnitId);
  await Session.updateOne({ _id: makeup._id }, { $set: { status: "COMPLETED" } });
  await SessionAttendance.create({ sessionId: makeup._id, classId: cls.id, studentId: student.id, attendanceStatus: "PRESENT",
    finalizedAt: new Date() });
  await Session.create({ classId: cls.id, className: cls.className, teacherId: teacher.id, title: "Buổi demo thử", isDemo: true,
    startDatetime: lesson.startDatetime, endDatetime: lesson.endDatetime, status: "COMPLETED" });
  const data = payload(await api("get", `/classes/${cls.id}/curriculum-overview?studentId=${student.id}`, parent).expect(200));
  expect(data.progress).toEqual({ total: 1, completed: 1 });
  expect(data.units[0].sessions).toEqual([expect.objectContaining({ id: String(makeup._id), attendance: "PRESENT", published: true })]);
  await Class.updateOne({ _id: cls.id }, { $set: { status: "COMPLETED" } });
  await Enrollment.updateOne({ classId: cls.id, studentId: student.id }, { $set: { enrollmentStatus: "COMPLETED" } });
  await api("get", `/sessions/${makeup._id}/learning-content`, student).expect(200);
  expect(await runLearningSnapshotPreflight(connection.db)).toMatchObject({ dryRun: true, invalidSessionUnits: 0 });
});

test("replanning a draft keeps the only published copy even when no teaching slots remain", async () => {
  const { teacher, cls, lesson, version } = await fixture();
  await Class.updateOne({ _id: cls.id }, { $set: { status: "DRAFT", schedule: [] } });
  await api("patch", `/teacher/sessions/${lesson.id}`, teacher, { learning: {
    revision: 0, curriculumUnitId: version.units[0].id, content: "Nội dung được giữ lại", publish: true,
  } }).expect(200);
  expect(await replanSessions(teacher.id, cls.id)).toMatchObject({ generatedCount: 0 });
  const saved = await Session.findById(lesson.id).select("+publishedLearning").lean();
  expect(saved).toMatchObject({ status: "CANCELLED", publishedLearning: { content: "Nội dung được giữ lại" } });
});
