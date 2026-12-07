const request = require("supertest");
const app = require("../src/app");
const { User, Class, Enrollment, Session, SessionAttendance, SessionPresenceInterval, Notification } = require("../src/models");
const { finalizeSessionAttendance } = require("../src/services/sessionPresenceService");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");

let admin, teacher, student, otherStudent, otherTeacher, session, row;

const call = (actor, method, route, body) => {
  const req = request(app)[method](`/api${route}`).set("x-user-id", actor.id);
  return body ? req.send(body) : req;
};
const requestPath = () => `/teacher/sessions/${session.id}/attendance/${row.id}/corrections`;
const reviewPath = (id) => `/admin/attendance-corrections/${row.id}/${id}/review`;
const propose = (actor = teacher) => call(actor, "post", requestPath(), {
  requestedStatus: "PRESENT", reason: "Học viên vào lại sau khi bị ngắt kết nối.",
});

beforeAll(async () => {
  await connectDB();
  await syncIndexes();
});
afterAll(disconnectDB);

beforeEach(async () => {
  await clearDB();
  const actors = await seedActorsAndCatalog();
  ({ admin, teacher, student } = actors);
  await User.updateOne({ _id: teacher._id }, { $set: { "teacherProfile.verificationStatus": "VERIFIED" } });
  [otherStudent, otherTeacher] = await User.create([
    { role: "STUDENT", email: "other-student@attendance.test", passwordHash: "fixture" },
    {
      role: "TEACHER", email: "other-teacher@attendance.test", passwordHash: "fixture",
      teacherProfile: { fullName: "Giáo viên khác", verificationStatus: "VERIFIED" },
    },
  ]);
  const cls = await Class.create({
    className: "Lớp kiểm thử", courseId: actors.course._id, courseTitle: actors.course.title,
    teacherId: teacher._id, teacherName: teacher.teacherProfile.fullName,
    categoryId: actors.category._id, subjectId: actors.subject._id,
    classType: "FREE", price: 0, capacity: 10, status: "OPEN",
  });
  await Enrollment.create({
    classId: cls._id, courseId: cls.courseId, studentId: student._id, teacherId: teacher._id,
    enrollmentStatus: "CONFIRMED", paymentSource: "FREE",
  });
  const endDatetime = new Date(Date.now() - 60000);
  session = await Session.create({
    classId: cls._id, className: cls.className, teacherId: teacher._id, title: "Buổi học",
    startDatetime: new Date(endDatetime.getTime() - 60 * 60000), endDatetime,
    status: "COMPLETED", roomState: "ENDED", lifecycleState: "COMPLETED",
    attendanceFinalizedAt: endDatetime, actualEndAt: endDatetime,
  });
  row = await SessionAttendance.create({
    sessionId: session._id, classId: cls._id, studentId: student._id,
    attendanceStatus: "ABSENT", evaluationStatus: "FINALIZED", finalizedAt: endDatetime,
  });
});

test("only the owner can request a correction and only one admin can decide it", async () => {
  expect((await propose(otherTeacher)).status).toBe(403);
  const requests = await Promise.all([propose(), propose()]);
  expect(requests.map(({ status }) => status).sort()).toEqual([201, 409]);
  const requestId = requests.find(({ status }) => status === 201).body.data.id;
  expect((await call(student, "get", "/admin/attendance-corrections")).status).toBe(403);
  const queue = await call(admin, "get", "/admin/attendance-corrections");
  expect(queue.body.data.items[0].correctionRequest.requestedBy.teacherProfile.fullName).toBe(teacher.teacherProfile.fullName);
  const decision = { decision: "MANUAL", attendanceStatus: "EXCUSED", reviewNote: "Đã xác nhận lý do nghỉ." };
  const decisions = await Promise.all([
    call(admin, "post", reviewPath(requestId), decision),
    call(admin, "post", reviewPath(requestId), decision),
  ]);
  expect(decisions.map(({ status }) => status).sort()).toEqual([200, 409]);
  await finalizeSessionAttendance(session._id, { forceRecalculate: true });
  const privateResult = (await call(student, "get", `/student/sessions/${session.id}/attendance`)).body.data.attendance;
  expect(privateResult).toMatchObject({
    attendanceStatus: "EXCUSED", correction: { before: { status: "ABSENT" }, after: { status: "EXCUSED" } },
  });
  expect(privateResult.correction.reviewNote).toBeUndefined();
  expect((await call(otherStudent, "get", `/student/sessions/${session.id}/attendance`)).body.data.attendance).toBeNull();
  const stored = await SessionAttendance.findById(row._id).select("+correctionHistory").lean();
  expect(stored.correctionHistory).toHaveLength(1);
  expect(await Notification.countDocuments({ type: "ATTENDANCE_CORRECTION_REVIEWED" })).toBe(2);
});

test("recomputes from closed LiveKit intervals and keeps the original evidence", async () => {
  await Session.updateOne({ _id: session._id }, { $set: { status: "IN_PROGRESS" } });
  expect((await propose()).body.error).toBe("ATTENDANCE_NOT_FINALIZED");
  await Session.updateOne({ _id: session._id }, { $set: { status: "COMPLETED" } });
  const requestId = (await propose()).body.data.id;
  const decision = { decision: "LIVEKIT", reviewNote: "Đối chiếu nhật ký lớp." };
  expect((await call(admin, "post", reviewPath(requestId), decision)).body.error).toBe("ATTENDANCE_EVIDENCE_INSUFFICIENT");
  const interval = (id, source, minutes) => ({
    classId: row.classId, sessionId: session._id, userId: student._id, role: "STUDENT",
    connectionSessionId: id, source, connectedAt: session.startDatetime,
    disconnectedAt: new Date(session.startDatetime.getTime() + minutes * 60000),
  });
  await SessionPresenceInterval.create([
    interval("join-api", "JOIN_API", 60),
    interval("verified-room", "LIVEKIT_WEBHOOK", 48),
  ]);
  expect((await call(admin, "post", reviewPath(requestId), decision)).status).toBe(200);
  const updated = await SessionAttendance.findById(row._id).lean();
  expect(updated).toMatchObject({ attendanceStatus: "PRESENT", attendancePercentage: 80, correctionRequest: { method: "LIVEKIT" } });
  expect(await SessionPresenceInterval.countDocuments({ sessionId: session._id })).toBe(2);
});

test("teacher presence checks are scoped, idempotent and independent of attendance", async () => {
  const teacherPath = `/teacher/sessions/${session.id}/presence-checks`;
  const studentPath = `/student/sessions/${session.id}/presence-checks`;
  await call(teacher, "post", teacherPath).expect(409);
  await Session.updateOne({ _id: session._id }, { $set: { status: "IN_PROGRESS", roomState: "LIVE", actualEndAt: null } });
  await call(otherTeacher, "post", teacherPath).expect(403);
  await call(teacher, "post", teacherPath).expect(409);
  await SessionPresenceInterval.create({
    classId: row.classId, sessionId: session._id, userId: student._id, role: "STUDENT",
    connectionSessionId: "verified-participant", source: "LIVEKIT_WEBHOOK", connectedAt: new Date(),
  });
  const opens = await Promise.all([call(teacher, "post", teacherPath), call(teacher, "post", teacherPath)]);
  expect(opens.map(({ status }) => status)).toEqual([201, 201]);
  const check = opens[0].body.data;
  expect(opens[1].body.data._id).toBe(check._id);
  await call(otherStudent, "get", `${studentPath}/active`).expect(403);
  await call(otherStudent, "post", `${studentPath}/${check._id}/confirm`).expect(403);
  const active = (await call(student, "get", `${studentPath}/active`).expect(200)).body.data;
  expect(active).toEqual({ id: check._id, openedAt: check.openedAt, confirmedAt: null });
  const confirm = () => call(student, "post", `${studentPath}/${check._id}/confirm`).expect(200);
  const [first, repeat] = await Promise.all([confirm(), confirm()]);
  expect(first.body.data.confirmedAt).toBeTruthy();
  expect(repeat.body.data).toEqual(first.body.data);
  await call(teacher, "post", `${teacherPath}/${check._id}/close`).expect(200);
  const next = (await call(teacher, "post", teacherPath).expect(201)).body.data;
  await SessionPresenceInterval.updateOne({ sessionId: session._id, userId: student._id }, { $set: { disconnectedAt: new Date() } });
  const offline = await call(student, "post", `${studentPath}/${next._id}/confirm`).expect(409);
  expect(offline.body.error).toBe("PRESENCE_CHECK_NOT_CONNECTED");
  await call(teacher, "post", `/teacher/sessions/${session.id}/end`).expect(200);
  await call(student, "post", `${studentPath}/${next._id}/confirm`).expect(409);
  const saved = (await call(teacher, "get", teacherPath).expect(200)).body.data;
  expect(saved.total).toBe(2);
  expect(saved.items[0]).toMatchObject({ closedAt: expect.any(String), recipients: [{ confirmedAt: null }] });
  const attendance = await SessionAttendance.findById(row._id).lean();
  expect(attendance.attendanceStatus).toBe("ABSENT");
  await propose().expect(201);
  const queue = await call(admin, "get", "/admin/attendance-corrections").expect(200);
  expect(queue.body.data.items[0].presenceChecks).toMatchObject({ requested: 2, confirmed: 1 });
});

test("teacher early end preserves the measured percentage and protects an attendee still connected at close", async () => {
  const end = new Date(session.startDatetime.getTime() + 30 * 60_000);
  await Session.updateOne({ _id: session._id }, { $set: { actualEndAt: end, endReason: "TEACHER_ENDED" } });
  await Enrollment.create({ classId: row.classId, courseId: (await Class.findById(row.classId)).courseId,
    studentId: otherStudent._id, teacherId: teacher._id, enrollmentStatus: "CONFIRMED", paymentSource: "FREE" });
  const interval = (userId, disconnectedAt) => ({
    classId: row.classId, sessionId: session._id, userId, role: "STUDENT", connectionSessionId: "verified",
    connectedAt: session.startDatetime, disconnectedAt, source: "LIVEKIT_WEBHOOK",
  });
  await SessionPresenceInterval.create([interval(student._id, null), interval(otherStudent._id, new Date(end.getTime() - 60_000))]);
  await finalizeSessionAttendance(session._id, { now: end });
  const protectedRow = await SessionAttendance.findById(row._id).lean();
  expect(protectedRow).toMatchObject({ attendanceStatus: "NOT_EVALUATED", earlyEndReviewRequired: true, attendancePercentage: 50 });
  expect(await SessionAttendance.findOne({ sessionId: session._id, studentId: otherStudent._id }).lean())
    .toMatchObject({ attendanceStatus: "ABSENT", earlyEndReviewRequired: false });
  const correction = (await propose().expect(201)).body.data.id;
  await call(admin, "post", reviewPath(correction), { decision: "LIVEKIT", reviewNote: "Đối chiếu kết nối." }).expect(409);
  await call(admin, "post", reviewPath(correction), { decision: "MANUAL", attendanceStatus: "PRESENT", reviewNote: "Đã đối chiếu." }).expect(200);
  expect(await SessionAttendance.findById(row._id).lean())
    .toMatchObject({ attendanceStatus: "PRESENT", earlyEndReviewRequired: false, attendancePercentage: 50 });
});
