const request = require("supertest");
const app = require("../src/app");
const { FamilyLink, Notification, RolePermission, User } = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedTeachingOverviewFixture } = require("./helpers/teachingOverviewFixture");
const { sendScheduledAssessmentOpenings } = require("../src/services/assessmentService");

const auth = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });
beforeAll(async () => { await connectDB(); await syncIndexes(); });
beforeEach(clearDB);
afterAll(disconnectDB);

test("Live oversight paginates real classes, respects time and role filters and shows only work for the teacher's own classes", async () => {
  const f = await seedTeachingOverviewFixture();
  const adminPath = "/api/admin/learning/overview";
  const workPath = "/api/teacher/learning/work-items";
  const result = await request(app).get(adminPath).query({ pageSize: 1, classId: f.target.id, status: "IN_PROGRESS", options: "true" }).set(auth(f.admin));
  expect(result.status).toBe(200);
  expect(result.headers["cache-control"]).toBe("private, no-store");
  expect(result.body.data).toMatchObject({ total: 1, pageSize: 1, metrics: { activeClasses: 1, activeStudents: 1,
    assignments: 5, pendingAssignments: 1, assessments: 2, pendingAssessments: 1, incompleteEvaluations: 1, overdueEvaluations: 1 } });
  expect(result.body.data.items[0].next).toMatchObject({ assignment: { id: f.due.id }, evaluation: { sessionId: f.lesson.id } });
  const unfiltered = await request(app).get(adminPath).query({ pageSize: 1, options: "true" }).set(auth(f.admin));
  expect(unfiltered.body.data.items).toHaveLength(1);
  expect(unfiltered.body.data.total).toBeGreaterThan(1);
  expect(unfiltered.body.data.metrics).toMatchObject({ incompleteFinalizations: 1, finalizationsNeedingUpdate: 1 });
  expect(unfiltered.text).not.toContain(f.demo.id);
  expect(unfiltered.text).not.toContain("Bài chờ chấm kiểm thử");
  const filtered = await request(app).get(adminPath).query({ teacherId: f.teacher.id, subjectId: f.otherSubject.id, status: "COMPLETED" }).set(auth(f.admin));
  expect(filtered.body.data.items.map(({ id }) => id)).toEqual([f.finished.id]);
  const old = await request(app).get(adminPath).query({ from: "2020-01-01", to: "2020-01-02", classId: f.target.id }).set(auth(f.admin));
  expect(old.body.data.total).toBe(0);
  expect((await request(app).get(adminPath).set(auth(f.teacher))).status).toBe(403);
  const verifier = await User.create({ email: "verifier-monitor@example.test", passwordHash: "fixture", role: "VERIFIER", status: "ACTIVE" });
  expect((await request(app).get(adminPath).set(auth(verifier))).status).toBe(403);
  const otherTeacher = await User.create({ email: "teacher-other-monitor@example.test", passwordHash: "fixture", role: "TEACHER", status: "ACTIVE" });
  expect((await request(app).get(workPath).query({ teacherId: f.teacher.id }).set(auth(otherTeacher))).body.data.total).toBe(0);
  const work = await request(app).get(workPath).set(auth(f.teacher));
  expect(work.body.data.items.map(({ id }) => id)).toEqual(expect.arrayContaining([f.target.id, f.pendingClass.id]));
  await RolePermission.create({ _id: "system", version: 1, overrides: { "admin.learning": false, "teacher.evaluation": false } });
  for (const url of [adminPath, `/api/admin/classes/${f.target.id}/gradebook`, `/api/admin/classes/${f.target.id}/assignments`]) {
    expect((await request(app).get(url).set(auth(f.admin))).status).toBe(403);
  }
  expect((await request(app).get(`/api/teacher/sessions/${f.lesson.id}/evaluations`).set(auth(f.teacher))).status).toBe(403);
  const limitedWork = await request(app).get(workPath).set(auth(f.teacher));
  expect(limitedWork.body.data.metrics.incompleteEvaluations).toBe(0);
  expect(limitedWork.body.data.metrics.pendingAssignments).toBe(1);
});

test("Opening a scheduled assessment routes with class context, deduplicates and excludes revoked or disallowed parents", async () => {
  const f = await seedTeachingOverviewFixture();
  await FamilyLink.updateOne({ parentId: f.parent.id, studentId: f.student.id }, { $set: { status: "REMOVED" } });
  await sendScheduledAssessmentOpenings();
  await sendScheduledAssessmentOpenings();
  const notifications = await Notification.find({ type: "ASSESSMENT_OPENED" }).lean();
  expect(notifications).toHaveLength(2);
  expect(notifications).toEqual(expect.arrayContaining([
    expect.objectContaining({ userId: f.student._id, targetId: f.futureTest._id, classId: f.target._id }),
    expect.objectContaining({ userId: f.payer._id, targetId: f.student._id, classId: f.target._id }),
  ]));
  expect(notifications.some((item) => String(item.userId) === f.parent.id)).toBe(false);
  expect(notifications.every((item) => !/đáp án|điểm nháp/i.test(item.content))).toBe(true);
  await Notification.deleteMany({ type: "ASSESSMENT_OPENED" });
  await RolePermission.create({ _id: "system", version: 1, overrides: { "parent.learning": false } });
  await sendScheduledAssessmentOpenings();
  expect(await Notification.distinct("userId", { type: "ASSESSMENT_OPENED" })).toEqual([f.student._id]);
});
