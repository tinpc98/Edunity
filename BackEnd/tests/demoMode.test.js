const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../src/app");
const { Class, Course, Enrollment, Payment, Session, SessionAttendance, SessionPresenceInterval, User } = require("../src/models");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");
const { runSessionLifecycleJob } = require("../src/jobs/sessionLifecycleJob");
const video = require("../src/services/videoProvider");
const presence = require("../src/services/sessionPresenceService");
const originalDemoModeEnabled = process.env.DEMO_MODE_ENABLED;

const use = (user, method, path, payload) => {
  const call = request(app)[method](`/api${path}`).set("x-user-id", user.id);
  return payload ? call.send(payload) : call;
};

beforeAll(async () => { process.env.DEMO_MODE_ENABLED = "true"; await connectDB(); await syncIndexes(); });
afterAll(async () => {
  await disconnectDB();
  if (originalDemoModeEnabled === undefined) delete process.env.DEMO_MODE_ENABLED;
  else process.env.DEMO_MODE_ENABLED = originalDemoModeEnabled;
});
beforeEach(clearDB);
afterEach(() => jest.restoreAllMocks());

test("disabled Demo Mode hides its status and blocks creation, start, and participation APIs", async () => {
  jest.replaceProperty(process, "env", { ...process.env, DEMO_MODE_ENABLED: "true", LIVEKIT_URL: "ws://127.0.0.1:7880",
    LIVEKIT_API_KEY: "test", LIVEKIT_API_SECRET: "isolated-jest-test-signing-fixture-only" });
  const { admin, teacher, student, course } = await seedActorsAndCatalog();
  await User.updateOne({ _id: teacher._id }, { $set: { "teacherProfile.verificationStatus": "VERIFIED" } });
  const config = { courseId: course.id, controllerIds: [teacher.id], durationMinutes: 60 };
  const setup = (await use(admin, "put", "/admin/demo-mode", config).expect(200)).body.data;
  const waiting = (await use(teacher, "post", "/teacher/demo-mode/start").expect(200)).body.data;
  await Enrollment.create({ classId: setup.classId, courseId: course._id, teacherId: teacher._id,
    studentId: student._id, paymentSource: "FREE", enrollmentStatus: "CONFIRMED" });
  const classCount = await Class.countDocuments({ isDemo: true });
  const sessionCount = await Session.countDocuments({ isDemo: true });

  jest.replaceProperty(process, "env", { ...process.env, DEMO_MODE_ENABLED: "false" });
  await use(student, "get", "/demo-mode").expect(200).expect(({ body }) => expect(body.data).toEqual({ enabled: false, configured: false }));
  await use(admin, "put", "/admin/demo-mode", config).expect(403);
  await use(admin, "post", "/admin/demo-mode/prepare", { teacherId: teacher.id }).expect(403);
  await use(teacher, "post", "/teacher/demo-mode/start").expect(403);
  await use(student, "post", `/sessions/${waiting.id}/join`).expect(403);
  await use(student, "post", `/sessions/${waiting.id}/presence/connect`, { connectionSessionId: "disabled-demo-client" }).expect(403);
  await use(teacher, "post", `/teacher/sessions/${waiting.id}/start`).expect(403);
  await use(admin, "get", "/admin/demo-mode/sessions").expect(403);
  expect(await Class.countDocuments({ isDemo: true })).toBe(classCount);
  expect(await Session.countDocuments({ isDemo: true })).toBe(sessionCount);
});

test("demo uses the standard LIVE transition and admits only enrolled students", async () => {
  jest.replaceProperty(process, "env", { ...process.env, LIVEKIT_URL: "ws://127.0.0.1:7880", LIVEKIT_API_KEY: "test",
    LIVEKIT_API_SECRET: "isolated-jest-test-signing-fixture-only" });
  const { admin, teacher, student, course, category, subject } = await seedActorsAndCatalog();
  await User.updateOne({ _id: teacher._id }, { $set: { "teacherProfile.verificationStatus": "VERIFIED" } });
  const other = await User.create({ role: "TEACHER", email: "other@demo.test", passwordHash: "fixture", teacherProfile: {
    fullName: "Another teacher", verificationStatus: "VERIFIED",
  } });
  const students = [student, ...await User.create(["second", "third", "never"].map((name) => ({
    role: "STUDENT", passwordHash: "fixture", email: `${name}@demo.test`, studentProfile: { fullName: name },
  })))];
  jest.spyOn(video, "startRecording").mockResolvedValue("demo-egress");
  jest.spyOn(video, "stopRecording").mockResolvedValue(true);
  const close = jest.spyOn(video, "closeRoom").mockResolvedValue(true);
  const playerList = jest.spyOn(video, "listRoomParticipants").mockResolvedValue([]);
  const authenticate = jest.spyOn(video, "verifyParticipantInRoom").mockResolvedValue({ verified: false, reason: "NOT_IN_ROOM" });
  const config = { courseId: course.id, controllerIds: [teacher.id], durationMinutes: 60 };
  await use(student, "put", "/admin/demo-mode", config).expect(403);
  const setup = (await use(admin, "put", "/admin/demo-mode", config).expect(200)).body.data;
  await Enrollment.create(students.slice(0, 3).map((demoStudent) => ({
    classId: setup.classId,
    courseId: course._id,
    teacherId: teacher._id,
    studentId: demoStudent._id,
    paymentSource: "FREE",
    enrollmentStatus: "CONFIRMED",
  })));
  await use(other, "post", "/teacher/demo-mode/start").expect(403);
  await use(student, "post", "/teacher/demo-mode/start").expect(403);
  const reserve = () => use(teacher, "post", "/teacher/demo-mode/start");
  const claims = await Promise.all([reserve(), reserve()]);
  expect(claims.every((result) => [200, 409].includes(result.status))).toBe(true);
  const id = claims.find((result) => result.status === 200).body.data.id;
  expect((await reserve().expect(200)).body.data.id).toBe(id);
  expect(await Session.countDocuments({ isDemo: true })).toBe(1);
  expect(await Class.countDocuments({ isDemo: true })).toBe(1);
  expect((await use(student, "get", "/demo-mode").expect(200)).body.data.state).toBe("READY");
  await use(student, "post", `/sessions/${id}/join`).expect(409);
  await use(student, "get", `/sessions/${id}/live-status`).expect(200);
  expect(await SessionAttendance.countDocuments()).toBe(0);
  await use(teacher, "post", `/sessions/${id}/join`).expect(200);
  await use(teacher, "post", `/teacher/sessions/${id}/start`).expect(409);
  authenticate.mockResolvedValue({ verified: true, participant: { sid: "teacher-sid" } });
  const before = Date.now();
  const started = (await use(teacher, "post", `/teacher/sessions/${id}/start`).expect(200)).body.data;
  expect(started).toMatchObject({ status: "IN_PROGRESS", roomState: "LIVE", isDemo: true });
  expect((await use(student, "get", "/demo-mode").expect(200)).body.data.canJoin).toBe(true);
  expect((await use(students[3], "get", "/demo-mode").expect(200)).body.data.canJoin).toBe(false);
  expect(started.startDatetime).toBe(started.actualStartAt);
  expect(new Date(started.startDatetime).getTime()).toBeGreaterThanOrEqual(before);
  expect(new Date(started.endDatetime) - new Date(started.startDatetime)).toBe(60 * 60_000);
  expect((await use(teacher, "post", `/teacher/sessions/${id}/start`).expect(200)).body.data.actualStartAt).toBe(started.actualStartAt);
  await use(students[3], "post", `/sessions/${id}/join`).expect(403);
  await use(other, "post", `/teacher/sessions/${id}/end`).expect(403);
  await use(admin, "put", "/admin/demo-mode", { ...config, controllerIds: [teacher.id, other.id] }).expect(200);
  await use(other, "post", "/teacher/demo-mode/start").expect(409);
  await use(other, "post", `/teacher/sessions/${id}/end`).expect(403);
  await use(student, "post", `/teacher/sessions/${id}/end`).expect(403);
  await use(admin, "post", "/admin/demo-mode/prepare", { teacherId: teacher.id }).expect(409);

  const normal = await Class.create({ courseId: course._id, courseTitle: course.title, categoryId: category._id,
    subjectId: subject._id, className: "Ordinary class", teacherName: "Teacher", teacherId: teacher._id,
    status: "OPEN", classType: "FREE", price: 0, capacity: 5 });
  const ordinary = await Session.create({ classId: normal._id, className: normal.className, title: "Ordinary session",
    teacherId: teacher._id, startDatetime: started.startDatetime, endDatetime: started.endDatetime, status: "IN_PROGRESS", roomState: "LIVE" });
  await use(student, "post", `/sessions/${ordinary.id}/join`).expect(403);

  for (const user of students.slice(0, 3)) {
    const joined = (await use(user, "post", `/sessions/${id}/join`).expect(200)).body.data;
    expect(joined.role).toBe("PARTICIPANT");
    expect(jwt.decode(joined.accessToken).video).toMatchObject({ room: started.meetingRoomId, roomJoin: true, roomAdmin: false });
  }
  await Session.updateOne({ _id: id }, { $set: { startDatetime: new Date(Date.now() - 25 * 60_000) } });
  await use(students[2], "post", `/sessions/${id}/join`).expect(200);
  const early = Date.now() - 60 * 60_000;
  const at = (percent) => new Date(early + percent * 36_000);
  await Session.updateOne({ _id: id }, { $set: { startDatetime: at(0), actualStartAt: at(0), endDatetime: at(100) } });
  const connect = (user, sid, percentage) => presence.recordParticipantConnected({ sessionId: id, userId: user.id,
    role: "STUDENT", connectionSessionId: sid, connectedAt: at(percentage), source: "LIVEKIT_WEBHOOK" });
  const leave = (user, sid, percentage) => presence.recordParticipantDisconnected({ sessionId: id, userId: user.id,
    connectionSessionId: sid, disconnectedAt: at(percentage) });
  await connect(student, "first", 0);
  await leave(student, "first", 40);
  await connect(student, "rejoin", 50);
  await leave(student, "rejoin", 80);
  for (let i = 1; i <= 2; i++) {
    await connect(students[i], `student-${i}`, 0);
    await leave(students[i], `student-${i}`, i === 1 ? 69 : 71);
  }
  const whileLive = await use(student, "get", `/sessions/${id}/live-status`).expect(200);
  expect(whileLive.body.data.myAttendance).toMatchObject({ attendancePercentage: 70 });
  await use(students[3], "get", `/sessions/${id}/live-status`).expect(403);
  expect(await SessionAttendance.countDocuments({ sessionId: id })).toBe(3);
  await use(admin, "put", "/admin/demo-mode", { ...config, controllerIds: [] }).expect(200);
  await use(teacher, "post", `/teacher/sessions/${id}/end`).expect(403);
  await use(admin, "put", "/admin/demo-mode", config).expect(200);
  await use(teacher, "post", `/teacher/sessions/${id}/end`).expect(200);
  await use(student, "post", `/sessions/${id}/join`).expect(409);
  expect(close).toHaveBeenCalledWith(started.meetingRoomId);
  expect(await SessionPresenceInterval.countDocuments({ sessionId: id, userId: student.id })).toBe(2);
  for (const [index, percentage, status] of [[0, 70, "PRESENT"], [1, 69, "ABSENT"], [2, 71, "PRESENT"]]) {
    expect(await SessionAttendance.findOne({ sessionId: id, studentId: students[index]._id }).lean())
      .toMatchObject({ attendancePercentage: percentage, attendanceStatus: status });
  }
  expect(await SessionAttendance.countDocuments({ sessionId: id })).toBe(3);
  playerList.mockResolvedValueOnce([{ identity: student.id }]);
  await use(admin, "post", "/admin/demo-mode/prepare", { teacherId: teacher.id }).expect(409);
  playerList.mockResolvedValueOnce(null);
  await use(admin, "post", "/admin/demo-mode/prepare", { teacherId: teacher.id }).expect(409);
  const next = (await use(admin, "post", "/admin/demo-mode/prepare", { teacherId: teacher.id }).expect(201)).body.data;
  expect(next.id).not.toBe(id);
  expect((await use(admin, "get", "/admin/demo-mode/sessions").expect(200)).body.data.total).toBe(2);
  expect((await use(admin, "get", `/admin/demo-mode/sessions/${id}/participants`).expect(200)).body.data.total).toBe(3);
  expect(await Enrollment.countDocuments()).toBe(3);
  expect(await Payment.countDocuments()).toBe(0);
  expect((await Class.findById(setup.classId)).status).toBe("DRAFT");
});

test("the lifecycle job closes an overdue started demo so an administrator can prepare the next one", async () => {
  const { admin, teacher, course } = await seedActorsAndCatalog();
  await User.updateOne({ _id: teacher._id }, { $set: { "teacherProfile.verificationStatus": "VERIFIED" } });
  const config = { courseId: course.id, controllerIds: [teacher.id], durationMinutes: 60 };
  const setup = (await use(admin, "put", "/admin/demo-mode", config).expect(200)).body.data;
  const lesson = (await use(admin, "post", "/admin/demo-mode/prepare", { teacherId: teacher.id }).expect(201)).body.data;
  const start = new Date(lesson.startDatetime);
  const end = new Date(lesson.endDatetime);
  const graceEnds = new Date(end.getTime() + presence.POST_END_GRACE_PERIOD_MS);
  const afterGrace = new Date(graceEnds.getTime() + 1_000);
  const room = `room_${lesson.id}`;
  const close = jest.spyOn(video, "closeRoom").mockResolvedValue(true);
  jest.spyOn(video, "listRoomParticipants").mockResolvedValue([]);

  await runSessionLifecycleJob(afterGrace);
  expect(await Session.findById(lesson.id).lean()).toMatchObject({ status: "WAITING" });

  await Session.updateOne({ _id: lesson.id }, { $set: {
    status: "IN_PROGRESS", roomState: "TEACHER_DISCONNECTED", actualStartAt: start, meetingRoomId: room,
  } });
  await runSessionLifecycleJob(graceEnds);
  expect(await Session.findById(lesson.id).lean()).toMatchObject({ status: "IN_PROGRESS" });

  expect(await runSessionLifecycleJob(afterGrace)).toMatchObject({ autoEndedSessionIds: [lesson.id], errorCount: 0 });
  expect(await Session.findById(lesson.id).lean()).toMatchObject({
    status: "COMPLETED", roomState: "ENDED", endReason: "AUTO_ENDED_AFTER_GRACE_PERIOD",
    actualEndAt: afterGrace, attendanceFinalizedAt: afterGrace,
  });
  expect(close).toHaveBeenCalledWith(room);
  expect((await use(admin, "get", "/demo-mode").expect(200)).body.data).toMatchObject({ state: "COMPLETED", canPrepare: true });
  const next = (await use(admin, "post", "/admin/demo-mode/prepare", { teacherId: teacher.id }).expect(201)).body.data;
  expect(next.id).not.toBe(lesson.id);
  expect(await Class.findById(setup.classId).lean()).toMatchObject({ status: "DRAFT" });
});

test("changing the demo course carries forward the roster and keeps completed sessions accessible", async () => {
  const { admin, teacher, student, course, subject, category } = await seedActorsAndCatalog();
  await User.updateOne({ _id: teacher._id }, { $set: { "teacherProfile.verificationStatus": "VERIFIED" } });
  const nextCourse = await Course.create({ title: "Toán 10", slug: "fixture-toan-10", status: "ACTIVE", gradeLevel: "GRADE_10",
    subjectId: subject._id, subjectName: subject.name, categoryId: category._id, categoryName: category.name, createdBy: admin._id });
  const options = { controllerIds: [teacher.id], durationMinutes: 60 };
  const setup = (await use(admin, "put", "/admin/demo-mode", { ...options, courseId: course.id }).expect(200)).body.data;
  await Class.collection.createIndex({ isDemo: 1 }, { unique: true, partialFilterExpression: { isDemo: true } });
  await Class.updateOne({ _id: setup.classId }, { $unset: { demoArchived: 1 } });
  await Enrollment.create({ classId: setup.classId, courseId: course._id, teacherId: teacher._id,
    studentId: student._id, paymentSource: "FREE", enrollmentStatus: "CONFIRMED" });
  const old = (await use(admin, "post", "/admin/demo-mode/prepare", { teacherId: teacher.id }).expect(201)).body.data;
  await use(admin, "put", "/admin/demo-mode", { ...options, courseId: nextCourse.id }).expect(409);
  await Session.updateOne({ _id: old.id }, { $set: { status: "COMPLETED", roomState: "ENDED", lifecycleState: "COMPLETED", meetingRoomId: `room_${old.id}` } });
  jest.spyOn(video, "listRoomParticipants").mockResolvedValue([]).mockResolvedValueOnce([{ identity: student.id }]);
  await use(admin, "put", "/admin/demo-mode", { ...options, courseId: nextCourse.id }).expect(409);

  const change = await use(admin, "put", "/admin/demo-mode", { ...options, courseId: nextCourse.id })
    .expect((response) => { if (response.status !== 200) throw new Error(response.body.message); });
  const switched = change.body.data;
  expect(switched).toMatchObject({ courseId: nextCourse.id, courseTitle: "Toán 10", state: "READY", session: null });
  expect(switched.classId).not.toBe(setup.classId);
  expect((await Class.findById(setup.classId)).courseId.toString()).toBe(course.id);
  expect(await Enrollment.countDocuments({ studentId: student.id, enrollmentStatus: "CONFIRMED" })).toBe(2);
  expect(await Enrollment.exists({ studentId: student.id, classId: switched.classId, courseId: nextCourse.id, paymentSource: "FREE" })).toBeTruthy();
  expect(await Payment.countDocuments()).toBe(0);
  await use(admin, "get", `/admin/demo-mode/sessions/${old.id}/participants`).expect(200);
  await use(student, "get", `/sessions/${old.id}/live-status`).expect(200);
  const next = (await use(admin, "post", "/admin/demo-mode/prepare", { teacherId: teacher.id }).expect(201)).body.data;
  expect((await Session.findById(next.id)).classId.toString()).toBe(switched.classId);
  expect((await use(admin, "get", "/admin/demo-mode/sessions").expect(200)).body.data.items.map(({ id }) => id))
    .toEqual([next.id, old.id]);
  await use(admin, "put", "/admin/demo-mode", { ...options, courseId: nextCourse.id }).expect(200);
  expect(await Class.countDocuments({ isDemo: true })).toBe(2);
});
