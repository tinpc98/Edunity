// EDU-CORE-P2-01: class eligibility, teacher reputation and recommendation ranking.
const os = require("os");
const path = require("path");
const fs = require("fs");
if (!process.env.STORAGE_DIR) process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "edunity-storage-"));

const request = require("supertest");
const app = require("../src/app");
const { User, Category, Subject, Course, Class, Enrollment, Review } = require("../src/models");
const rec = require("../src/services/classRecommendationService");
const { hashPassword } = require("../src/utils/password");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const as = (user) => ({ "x-user-id": user._id.toString() });

describe("P2-01 pure scoring", () => {
  const now = new Date("2026-12-01T00:00:00Z");

  test("Bayesian reputation matches the spec table and favours many good reviews", () => {
    expect(rec.weightedRating(4.8, 100)).toBeCloseTo(4.7619, 3);
    expect(rec.weightedRating(4.9, 20)).toBeCloseTo(4.72, 2);
    expect(rec.weightedRating(5, 1)).toBeCloseTo(4.1667, 3);
    expect(rec.weightedRating(4.5, 50)).toBeCloseTo(4.4545, 3);
    expect(rec.weightedRating(0, 0)).toBe(4);
    expect(rec.reputationScore(4.8, 100)).toBeGreaterThan(rec.reputationScore(5, 1));
    expect(rec.reputationScore(NaN, NaN)).toBe(75); // new teacher = neutral prior, no division by zero
    expect(rec.reputationScore(5, 1e9)).toBeLessThanOrEqual(100);
    expect(rec.reputationScore(1, 1e9)).toBeGreaterThanOrEqual(0);
  });

  test("urgency: 7d+ = 0, 1d ≈ 85.71, missing deadline = 0", () => {
    expect(rec.urgencyScore(new Date(now.getTime() + 8 * DAY), now)).toBe(0);
    expect(rec.urgencyScore(new Date(now.getTime() + 5 * DAY), now)).toBeCloseTo(28.571, 2);
    expect(rec.urgencyScore(new Date(now.getTime() + 1 * DAY), now)).toBeCloseTo(85.714, 2);
    expect(rec.urgencyScore(null, now)).toBe(0);
  });

  test("need: proportional below minimum, 0 at/above minimum or without P1-06 data", () => {
    expect([0, 1, 2, 3, 4, 5].map((n) => rec.needScore(n, 5))).toEqual([0, 20, 40, 60, 80, 0]);
    expect(rec.needScore(3, null)).toBe(0);
    expect(rec.needScore(undefined, 5)).toBe(0);
    expect(rec.needScore(2, 0)).toBe(0);
  });

  test("freshness uses approval / enrollmentStart, never updatedAt", () => {
    expect(rec.freshnessScore(now, now)).toBe(100);
    expect(rec.freshnessScore(new Date(now.getTime() - 3 * DAY), now)).toBeCloseTo(57.142, 2);
    expect(rec.freshnessScore(null, now)).toBe(0);
    const cls = { reviewedAt: new Date(now.getTime() - 10 * DAY), enrollmentStart: null, updatedAt: now };
    expect(rec.freshnessScore(rec.enrollmentOpenedAt(cls), now)).toBe(0);
  });

  test("total is weighted, in 0–100, and ties break by reputation, start date, then id", () => {
    const { total } = rec.scoreBreakdown({ reputation: 94, urgency: 83.33, need: 80, freshness: 80 });
    expect(total).toBeCloseTo(37.6 + 25 + 16 + 8, 1);
    expect(rec.scoreBreakdown({ reputation: 100, urgency: 100, need: 100, freshness: 100 }).total).toBe(100);
    expect(rec.scoreBreakdown({ reputation: 0, urgency: 0, need: 0, freshness: 0 }).total).toBe(0);
    const item = (id, score, rep, start) => ({ recommendationScore: score, reputationScore: rep, cls: { _id: id, startDate: start } });
    const list = [item("b", 50, 70, "2027-01-02"), item("a", 50, 70, "2027-01-02"), item("c", 50, 70, "2027-01-01"), item("d", 50, 80, "2027-02-01"), item("e", 60, 0, null)];
    expect(list.sort(rec.compareRanked).map((x) => x.cls._id)).toEqual(["e", "d", "c", "a", "b"]);
  });

  test("selection caps classes per teacher and reports the capped ones", () => {
    const ranked = ["t1", "t1", "t1", "t2"].map((t, i) => ({ cls: { _id: `c${i}`, teacherId: t } }));
    const { selected, capped } = rec.selectRecommended(ranked, { limit: 8, perTeacher: 2 });
    expect(selected.map((x) => x.cls._id)).toEqual(["c0", "c1", "c3"]);
    expect([...capped]).toEqual(["c2"]);
  });
});

describe("P2-01 eligibility, ranking and APIs", () => {
  let admin, category, subject, course, inactiveCourse, studentSeq = 0, referenceNow = Date.now();

  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
  });
  afterAll(disconnectDB);

  const makeTeacher = (name, extra = {}) => User.create({
    email: `${name.toLowerCase().replace(/\s/g, "")}@test.com`, passwordHash: hashPassword("password123"), role: "TEACHER",
    teacherProfile: { fullName: name, verificationStatus: "VERIFIED" }, ...extra,
  });

  const makeClass = (teacher, overrides = {}) => Class.create({
    courseId: course._id, courseTitle: course.title, teacherId: teacher._id, teacherName: teacher.teacherProfile.fullName,
    categoryId: category._id, subjectId: subject._id, gradeLevel: "GRADE_10", className: `Lớp ${Math.random()}`,
    classType: "PAID", price: 100000, capacity: 10, status: "OPEN",
    schedule: [{ dayOfWeek: 1, startTime: "19:00", endTime: "21:00" }],
    enrollmentStart: new Date(referenceNow - DAY), enrollmentEnd: new Date(referenceNow + 10 * DAY),
    startDate: new Date(referenceNow + 20 * DAY), reviewedAt: new Date(referenceNow - 30 * DAY),
    ...overrides,
  });

  // A real, attended review: confirmed enrollment of that student in that class
  const addReviews = async (teacher, ratings) => {
    const cls = await makeClass(teacher, { status: "COMPLETED", className: "Lớp cũ" });
    for (const rating of ratings) {
      studentSeq += 1;
      const student = await User.create({ email: `s${studentSeq}@test.com`, passwordHash: "x", role: "STUDENT", studentProfile: { fullName: `HS ${studentSeq}` } });
      const enrollment = await Enrollment.create({
        classId: cls._id, courseId: course._id, teacherId: teacher._id, studentId: student._id,
        enrollmentStatus: "COMPLETED", paymentSource: "FREE", tuitionAmount: 0,
      });
      await Review.create({ enrollmentId: enrollment._id, studentId: student._id, teacherId: teacher._id, classId: cls._id, rating });
    }
    return cls;
  };

  beforeEach(async () => {
    referenceNow = Date.now();
    await clearDB();
    admin = await User.create({ email: "admin@test.com", passwordHash: "x", role: "ADMIN" });
    category = await Category.create({ name: "THPT", slug: "thpt", createdBy: admin._id, status: "ACTIVE" });
    subject = await Subject.create({ name: "Vật lý", slug: "vat-ly", categoryId: category._id, categoryName: "THPT", createdBy: admin._id, status: "ACTIVE" });
    const courseBase = { categoryId: category._id, categoryName: "THPT", subjectId: subject._id, subjectName: "Vật lý", createdBy: admin._id };
    course = await Course.create({ ...courseBase, title: "Vật lý 10", slug: "vat-ly-10", status: "ACTIVE" });
    inactiveCourse = await Course.create({ ...courseBase, title: "Cũ", slug: "cu", status: "INACTIVE" });
  });

  test("recommendations include approved upcoming classes but keep them closed for enrollment", async () => {
    const teacher = await makeTeacher("Giáo Viên A");
    const suspended = await makeTeacher("Giáo Viên B", { status: "SUSPENDED" });
    const now = Date.now();
    const ok = await makeClass(teacher, { className: "OK" });
    const underMin = await makeClass(teacher, { className: "Thiếu sĩ số", minimumEnrollment: 5, enrollmentEnd: new Date(now + 3 * DAY) });
    const upcomingTeacher = await makeTeacher("Giáo Viên C");
    const upcoming = await makeClass(upcomingTeacher, { className: "Chưa mở", enrollmentStart: new Date(now + DAY) });
    await Promise.all([
      makeClass(teacher, { className: "Chờ duyệt", status: "PENDING_APPROVAL" }),
      makeClass(teacher, { className: "Đã hủy", status: "CANCELLED" }),
      makeClass(teacher, { className: "Đã khai giảng", status: "IN_PROGRESS" }),
      makeClass(teacher, { className: "Hết hạn", enrollmentEnd: new Date(now - HOUR) }),
      makeClass(teacher, { className: "Hết hạn P1-06", minimumEnrollment: 3, enrollmentEnd: new Date(now - HOUR) }),
      makeClass(teacher, { className: "Hết chỗ", capacity: 2, enrolledCount: 2 }),
      makeClass(teacher, { className: "Qua ngày khai giảng", startDate: new Date(now - DAY) }),
      makeClass(teacher, { className: "Không lịch", schedule: [] }),
      makeClass(teacher, { className: "Khóa ngừng", courseId: inactiveCourse._id }),
      makeClass(suspended, { className: "GV đình chỉ" }),
      makeClass(teacher, { className: "Đã xóa", isDeleted: true }),
      makeClass(teacher, { className: "Yêu cầu hủy", enrollmentPlan: { action: "CANCEL", status: "PENDING" } }),
    ]);

    const res = await request(app).get("/api/classes/recommended");
    expect(res.status).toBe(200);
    const names = res.body.data.items.map((c) => c.className).sort();
    expect(names).toEqual([ok.className, underMin.className, upcoming.className].sort());
    expect(res.body.data.items.find((item) => item._id === String(upcoming._id))).toMatchObject({ enrollmentState: "NOT_OPEN_YET", enrollmentOpen: false });
    expect(res.body.data.items[0]).not.toHaveProperty("recommendationScore");

    const listed = await request(app).get("/api/classes").query({ sort: "recommended", pageSize: 100 });
    expect(listed.body.data.items.map((c) => c.className).sort()).toEqual(names);
  });

  test("highest real average leads; a new teacher still appears with no fake rating", async () => {
    const veteran = await makeTeacher("Cựu Binh");
    const lucky = await makeTeacher("May Mắn");
    const newbie = await makeTeacher("Người Mới");
    await addReviews(veteran, Array(20).fill(5).concat([4, 4]));
    await addReviews(lucky, [5]);
    const [vClass, lClass, nClass] = await Promise.all([makeClass(veteran), makeClass(lucky), makeClass(newbie)]);

    const res = await request(app).get("/api/classes/recommended");
    const ids = res.body.data.items.map((c) => c._id);
    expect(ids).toEqual([lClass, vClass, nClass].map((c) => c._id.toString()));
    const newbieItem = res.body.data.items[2];
    expect(newbieItem.teacherRatingCount).toBe(0);
    expect(newbieItem.teacherRatingAverage).toBe(0);

    const teachers = await request(app).get("/api/teachers").query({ featured: "true", limit: 3 });
    expect(teachers.body.data.map((t) => t.fullName)).toEqual(["Cựu Binh", "May Mắn", "Người Mới"]);
    expect(teachers.body.data[0].ratingCount).toBe(22);
  });

  test("hidden, deleted and refunded-enrollment reviews are excluded from reputation", async () => {
    const teacher = await makeTeacher("Giáo Viên R");
    const cls = await addReviews(teacher, [5, 1, 1]);
    const reviews = await Review.find({ classId: cls._id }).sort({ rating: 1 });
    await Review.updateOne({ _id: reviews[0]._id }, { isHidden: true });
    await Enrollment.updateOne({ _id: reviews[1].enrollmentId }, { enrollmentStatus: "CANCELLED" });
    const stats = await rec.getTeacherRatingStats([teacher._id]);
    expect(stats.get(teacher._id.toString())).toEqual({ ratingAverage: 5, ratingCount: 1 });
  });

  test("need score uses CONFIRMED count of the current schedule version; price never matters", async () => {
    const teacher = await makeTeacher("Giáo Viên N");
    const end = new Date(Date.now() + 10 * DAY);
    const nearMin = await makeClass(teacher, { className: "4/5", minimumEnrollment: 5, enrollmentEnd: end, price: 1000 });
    const full = await makeClass(teacher, { className: "5/5", minimumEnrollment: 5, enrollmentEnd: end, price: 5000000 });
    const enroll = (cls, n, status = "CONFIRMED") => Promise.all(Array.from({ length: n }, async () => {
      studentSeq += 1;
      const s = await User.create({ email: `n${studentSeq}@test.com`, passwordHash: "x", role: "STUDENT", studentProfile: { fullName: "x" } });
      return Enrollment.create({ classId: cls._id, courseId: course._id, teacherId: teacher._id, studentId: s._id, enrollmentStatus: status, paymentSource: "FREE", tuitionAmount: 0 });
    }));
    await enroll(nearMin, 4);
    await enroll(full, 5);
    const ranked = await rec.rankEligibleClasses({}, new Date());
    const byName = Object.fromEntries(ranked.map((r) => [r.cls.className, r]));
    expect(byName["4/5"].parts.need.score).toBe(80);
    expect(byName["5/5"].parts.need.score).toBe(0);
    expect(ranked[0].cls.className).toBe("4/5"); // cheaper class first: only the need score differs
  });

  test("recommended section: max 8, max 2 per teacher; ranking happens before paging", async () => {
    const teachers = await Promise.all([1, 2, 3, 4, 5].map((i) => makeTeacher(`GV ${i}`)));
    const now = Date.now();
    for (const [i, t] of teachers.entries()) {
      for (let k = 0; k < 3; k += 1) {
        // later teachers have earlier deadlines → higher urgency
        await makeClass(t, { className: `T${i}-${k}`, enrollmentEnd: new Date(now + (6 - i) * DAY + k * HOUR) });
      }
    }
    const res = await request(app).get("/api/classes/recommended");
    const items = res.body.data.items;
    expect(items).toHaveLength(8);
    const perTeacher = items.reduce((m, c) => m.set(c.teacherId, (m.get(c.teacherId) || 0) + 1), new Map());
    expect(Math.max(...perTeacher.values())).toBe(2);
    expect(items[0].className).toBe("T4-0");

    const page2 = await request(app).get("/api/classes").query({ sort: "recommended", page: 2, pageSize: 5 });
    expect(page2.body.data.total).toBe(15);
    expect(page2.body.data.items.map((c) => c.className)).toEqual(["T3-2", "T2-0", "T2-1", "T2-2", "T1-0"]);
  });

  test("default catalog sort is unchanged (start date ascending, no eligibility filtering)", async () => {
    const teacher = await makeTeacher("Giáo Viên D");
    await makeClass(teacher, { className: "Muộn", startDate: new Date(Date.now() + 30 * DAY) });
    await makeClass(teacher, { className: "Sớm", startDate: new Date(Date.now() + 5 * DAY), schedule: [] });
    const res = await request(app).get("/api/classes");
    expect(res.body.data.items.map((c) => c.className)).toEqual(["Sớm", "Muộn"]);
  });

  test("teacher status: owner only, states and reasons follow the Home selection", async () => {
    const teacher = await makeTeacher("Chủ Lớp");
    const other = await makeTeacher("Người Khác");
    const shown = await makeClass(teacher, { className: "A1" });
    await makeClass(teacher, { className: "A2" });
    const capped = await makeClass(teacher, { className: "A3", startDate: new Date(Date.now() + 40 * DAY) });
    const pending = await makeClass(teacher, { className: "P", status: "PENDING_APPROVAL" });

    const get = (user, cls) => request(app).get(`/api/teacher/classes/${cls._id}/recommendation-status`).set(as(user));
    expect((await get(other, shown)).status).toBe(403);

    const a = (await get(teacher, shown)).body.data;
    expect(a.state).toBe("RECOMMENDED");
    expect(a.teacherRating).toEqual({ ratingAverage: 0, ratingCount: 0, hasRatings: false });
    expect(a.breakdown.reputation).toEqual({ score: 75, points: 30, maxPoints: 40 });

    const c = (await get(teacher, capped)).body.data;
    expect(c).toMatchObject({ state: "ELIGIBLE_NOT_SELECTED", notSelectedReason: "TEACHER_LIMIT" });

    const p = (await get(teacher, pending)).body.data;
    expect(p.state).toBe("INELIGIBLE");
    expect(p.reasons.map((r) => r.code)).toContain("NOT_APPROVED");
  });
});
