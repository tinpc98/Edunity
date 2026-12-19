import { expect, test } from "@playwright/test";

const stubFonts = (page: import("@playwright/test").Page) =>
  page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());

const setAuth = (page: import("@playwright/test").Page, user: Record<string, unknown>) =>
  page.addInitScript((u) => {
    localStorage.setItem(
      "edunity-auth",
      JSON.stringify({
        state: {
          user: u,
          accessToken: "test-access",
          refreshToken: "test-refresh",
          isAuthenticated: true,
          rememberMe: true,
        },
        version: 0,
      })
    );
  }, user);

test.describe("Edunity V4 Enrollment Policy UI Verification", () => {
  test("1. Teacher creates class with V4 limits (5..20 PAID, 5..35 FREE, min fixed 5) without raw V4 jargon", async ({
    page,
  }) => {
    const teacher = {
      userId: "teacher-v4-ui",
      role: "TEACHER",
      status: "ACTIVE",
      fullName: "Cô Nguyễn Lan",
      email: "teacher.v4@example.test",
    };
    await stubFonts(page);
    await setAuth(page, teacher);

    const futureEnd = new Date(Date.now() + 30 * 86400_000).toISOString();

    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/auth/me") return route.fulfill({ json: { success: true, data: teacher } });
      if (pathname === "/api/me/permissions") {
        return route.fulfill({ json: { success: true, data: { version: 0, permissions: ["teacher.schedule"] } } });
      }
      if (pathname === "/api/teacher/verification") {
        return route.fulfill({
          json: {
            success: true,
            data: {
              verificationStatus: "VERIFIED",
              teachingProfile: { subjects: ["Toán học"], gradeLevels: ["GRADE_10"] },
            },
          },
        });
      }
      if (pathname === "/api/teacher/contracts") {
        return route.fulfill({
          json: {
            success: true,
            data: [{ _id: "c1", status: "ACTIVE", effectiveFrom: "2020-01-01T00:00:00Z", expiresAt: futureEnd }],
          },
        });
      }
      if (pathname === "/api/teacher/subject-authorizations") {
        return route.fulfill({
          json: {
            success: true,
            data: [{ _id: "a1", status: "APPROVED", subjectId: "sub-1", gradeLevel: "GRADE_10" }],
          },
        });
      }
      if (pathname === "/api/catalog/teaching-subjects") {
        return route.fulfill({ json: { success: true, data: [{ value: "Toán học", label: "Toán học" }] } });
      }
      if (pathname === "/api/catalog/categories") {
        return route.fulfill({
          json: { success: true, data: [{ _id: "cat-1", id: "cat-1", name: "THPT", slug: "thpt" }] },
        });
      }
      if (pathname === "/api/courses") {
        return route.fulfill({
          json: {
            success: true,
            data: {
              items: [
                {
                  _id: "course-1",
                  id: "course-1",
                  title: "Toán 10 Hình học",
                  status: "ACTIVE",
                  subjectId: "sub-1",
                  subjectName: "Toán học",
                  categoryId: "cat-1",
                  categoryName: "THPT",
                  gradeLevel: "GRADE_10",
                },
              ],
              total: 1,
              page: 1,
              pageSize: 100,
              totalPages: 1,
            },
          },
        });
      }
      if (pathname === "/api/courses/course-1/syllabus") {
        return route.fulfill({ json: { success: true, data: { source: "NONE", units: [] } } });
      }
      if (pathname === "/api/teacher/classes/enrollment-policy") {
        return route.fulfill({
          json: {
            success: true,
            data: {
              policyVersion: "V4",
              v4PolicyEnabled: true,
              v4AutoCancelEnabled: false,
              cutoffHours: 24,
              holdMinutes: 10,
              limits: {
                PAID: { minimumEnrollment: 5, minimumFixed: true, minCapacity: 5, maxCapacity: 20 },
                FREE: { minimumEnrollment: 5, minimumFixed: true, minCapacity: 5, maxCapacity: 35 },
              },
            },
          },
        });
      }
      if (pathname === "/api/teacher/sessions/busy") {
        return route.fulfill({ json: { success: true, data: [] } });
      }
      if (pathname === "/api/notifications" || pathname === "/api/notifications/unread-count") {
        return route.fulfill({ json: { success: true, data: { items: [], unreadCount: 0 } } });
      }
      return route.fulfill({ json: { success: true, data: [] } });
    });

    await page.goto("/teacher/classes/create");
    await page.getByText("Toán 10 Hình học", { exact: true }).click();
    await page.getByRole("button", { name: "Tiếp tục" }).click();

    await expect(page.getByText("Lớp có thu phí cho phép sức chứa từ 5 đến 20 học viên.")).toBeVisible();
    await expect(page.getByLabel("Sĩ số tối thiểu")).toBeDisabled();
    await expect(page.getByLabel("Sĩ số tối thiểu")).toHaveValue("5");
    await expect(page.locator("body")).not.toContainText("V4");
    await expect(page.locator("body")).not.toContainText("V3");

    // Entering > 20 in PAID clamps safely at max (20) and disables further increment; switching FREE(30)->PAID flags > 20
    const capInput = page.getByLabel("Sĩ số tối đa (học viên)");
    await capInput.fill("21");
    await capInput.press("Tab");
    await expect(capInput).toHaveValue("20");

    // Switching to FREE expands max limit cleanly to 35 and allows 30
    await page.getByText("Lớp cộng đồng (FREE)").click();
    await expect(page.getByText("Lớp miễn phí cho phép sức chứa từ 5 đến 35 học viên.")).toBeVisible();
    await capInput.fill("30");
    await capInput.press("Tab");
    await expect(capInput).toHaveValue("30");

    // Switching back to PAID with 30 immediately alerts max 20 violation
    await page.getByText("Lớp có thu phí (PAID)").click();
    await expect(page.getByText("Lớp có thu phí tối đa 20 học viên.")).toBeVisible();
  });

  test("2. Teacher detail shows 4 confirmed, 2 holds, 14 available, missing 1 without CONTINUE button", async ({
    page,
  }) => {
    const teacher = {
      userId: "teacher-v4-ui",
      role: "TEACHER",
      status: "ACTIVE",
      fullName: "Cô Nguyễn Lan",
      email: "teacher.v4@example.test",
    };
    await stubFonts(page);
    await setAuth(page, teacher);

    const cutoff = new Date(Date.now() + 24 * 3600_000).toISOString();
    const firstStart = new Date(Date.now() + 48 * 3600_000).toISOString();
    const classData = {
      _id: "cls-v4-1",
      courseId: "course-1",
      courseTitle: "Toán 10 Hình học",
      teacherId: "teacher-v4-ui",
      teacherName: "Cô Nguyễn Lan",
      categoryId: "cat-1",
      subjectId: "sub-1",
      className: "Hình học 10 Chuyên sâu",
      classType: "PAID",
      price: 500000,
      capacity: 20,
      minimumEnrollment: 5,
      enrollmentPolicyVersion: "V4",
      enrolledCount: 6,
      confirmedCount: 4,
      reservedCount: 2,
      occupiedCount: 6,
      availableCount: 14,
      status: "OPEN",
      enrollmentEnd: cutoff,
      startDate: firstStart,
      endDate: new Date(Date.now() + 14 * 86400_000).toISOString(),
      schedule: [{ dayOfWeek: 1, startTime: "19:00", endTime: "21:00" }],
      sessions: [{ _id: "s1", title: "Buổi 1", startDatetime: firstStart, status: "SCHEDULED" }],
      enrollmentPolicy: {
        minimumEnrollment: 5,
        enrollmentPolicyVersion: "V4",
        isV4Policy: true,
        autoCancelEnabled: false,
        confirmedCount: 4,
        reservedCount: 2,
        occupiedCount: 6,
        availableCount: 14,
        isReadyToStart: false,
        missingCount: 1,
        cutoff,
        firstSessionAt: firstStart,
        canReschedule: true,
        canContinue: false,
        canCancelUnderfilled: false,
        canChoosePlan: true,
        policy: { cutoffHours: 24, responseHours: 48, maxDelayDays: 7, maxReschedules: 1 },
      },
    };

    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/auth/me") return route.fulfill({ json: { success: true, data: teacher } });
      if (pathname === "/api/me/permissions") {
        return route.fulfill({ json: { success: true, data: { version: 0, permissions: ["teacher.schedule"] } } });
      }
      if (pathname === "/api/teacher/verification") {
        return route.fulfill({ json: { success: true, data: { verificationStatus: "VERIFIED" } } });
      }
      if (pathname === "/api/teacher/classes/cls-v4-1") return route.fulfill({ json: { success: true, data: classData } });
      if (pathname === "/api/teacher/classes/cls-v4-1/recommendation-status") {
        return route.fulfill({ json: { success: true, data: null } });
      }
      return route.fulfill({ json: { success: true, data: [] } });
    });

    await page.goto("/teacher/classes/cls-v4-1");
    await expect(page.getByText("4/5 học sinh")).toBeVisible();
    await expect(page.getByText("2 học sinh")).toBeVisible();
    await expect(page.getByText("14/20")).toBeVisible();
    await expect(page.getByText("Chưa đủ điều kiện khai giảng")).toBeVisible();
    await expect(page.getByText("Cần thêm 1 học sinh đăng ký thành công để đủ điều kiện khai giảng.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Tiếp tục dạy" })).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("V4");
  });

  test("3. Student/Public UI shows 4 confirmed + 2 pending holds as Chưa đủ sĩ số (not Đủ sĩ số) and 5 confirmed as Đã đủ sĩ số", async ({
    page,
  }) => {
    await stubFonts(page);
    const futureCutoff = new Date(Date.now() + 2 * 86400_000).toISOString();
    const futureStart = new Date(Date.now() + 4 * 86400_000).toISOString();

    const underfilledClass = {
      _id: "pub-v4-under",
      courseId: "c1",
      courseTitle: "Toán 10",
      teacherId: "t1",
      teacherName: "Thầy Nam",
      categoryId: "cat1",
      subjectId: "sub1",
      className: "Lớp Toán 4 XN + 2 Giữ Chỗ",
      classType: "PAID",
      price: 500000,
      capacity: 20,
      enrolledCount: 6,
      confirmedCount: 4,
      reservedCount: 2,
      occupiedCount: 6,
      availableCount: 14,
      minimumEnrollment: 5,
      missingToMinimum: 1,
      isReadyToStart: false,
      isFull: false,
      enrollmentOpen: true,
      v4EnrollmentBlocked: false,
      enrollmentStart: new Date(Date.now() - 86400_000).toISOString(),
      enrollmentEnd: futureCutoff,
      startDate: futureStart,
      endDate: new Date(Date.now() + 20 * 86400_000).toISOString(),
      status: "OPEN",
      schedule: [{ dayOfWeek: 1, startTime: "19:00", endTime: "21:00" }],
    };

    const readyClass = {
      ...underfilledClass,
      _id: "pub-v4-ready",
      className: "Lớp Toán Đủ 5 Học Sinh",
      enrolledCount: 5,
      confirmedCount: 5,
      reservedCount: 0,
      occupiedCount: 5,
      availableCount: 15,
      missingToMinimum: 0,
      isReadyToStart: true,
    };

    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/catalog/categories") return route.fulfill({ json: { success: true, data: { categories: [], subjects: [] } } });
      if (pathname === "/api/catalog/filters") return route.fulfill({ json: { success: true, data: { subjects: [], grades: [], courses: [], teachers: [] } } });
      if (pathname === "/api/classes") {
        return route.fulfill({ json: { success: true, data: { items: [underfilledClass, readyClass], total: 2, page: 1, pageSize: 12, totalPages: 1 } } });
      }
      if (pathname === "/api/classes/pub-v4-under") return route.fulfill({ json: { success: true, data: underfilledClass } });
      if (pathname === "/api/classes/pub-v4-under/availability") {
        return route.fulfill({
          json: {
            success: true,
            data: {
              capacity: 20,
              enrolledCount: 6,
              confirmedCount: 4,
              reservedCount: 2,
              occupiedCount: 6,
              availableCount: 14,
              remaining: 14,
              minimumEnrollment: 5,
              missingToMinimum: 1,
              isReadyToStart: false,
              isFull: false,
              enrollmentOpen: true,
              v4EnrollmentBlocked: false,
              enrollmentStart: underfilledClass.enrollmentStart,
              enrollmentEnd: futureCutoff,
              classType: "PAID",
              price: 500000,
            },
          },
        });
      }
      if (pathname === "/api/classes/pub-v4-under/sessions") {
        return route.fulfill({ json: { success: true, data: [] } });
      }
      return route.fulfill({ json: { success: true, data: [] } });
    });

    await page.goto("/classes");
    await expect(page.getByText("Lớp Toán 4 XN + 2 Giữ Chỗ")).toBeVisible();
    await expect(page.getByText("Chưa đủ sĩ số khai giảng")).toBeVisible();
    await expect(page.getByText("Đã đủ sĩ số khai giảng")).toBeVisible();
    await expect(page.getByText("Đã xác nhận: 4/5")).toBeVisible();
    await expect(page.getByText("Còn 14/20 chỗ")).toBeVisible();

    // Detail page on 4 confirmed + 2 pending holds MUST NOT display "Đã đủ sĩ số khai giảng"
    await page.goto("/classes/pub-v4-under");
    await expect(page.getByText("Chưa đủ sĩ số khai giảng")).toBeVisible();
    await expect(page.getByText("Còn 14/20 chỗ trống")).toBeVisible();
    await expect(page.getByText("Đã xác nhận: 4/5")).toBeVisible();
    await expect(page.getByText("Đang giữ chỗ chờ thanh toán: 2 (không tính vào sĩ số khai giảng)")).toBeVisible();
    await expect(page.getByText("Đã đủ sĩ số khai giảng")).toHaveCount(0);
  });

  test("4. Admin Enrollment Monitoring KPIs and multi-filter work smoothly on AdminClassesPage", async ({
    page,
  }) => {
    const admin = {
      userId: "admin-v4-ui",
      role: "ADMIN",
      status: "ACTIVE",
      fullName: "Quản trị viên",
      email: "admin.v4@example.test",
    };
    await stubFonts(page);
    await setAuth(page, admin);

    const monitoringQueries: string[] = [];
    const baseItem = {
      _id: "mon-1",
      courseId: "c1",
      courseTitle: "Vật lý 11",
      teacherId: "t1",
      teacherName: "Thầy Hùng",
      categoryId: "cat1",
      subjectId: "sub1",
      className: "Lý 11 Nâng cao",
      classType: "PAID",
      price: 450000,
      capacity: 20,
      minimumEnrollment: 5,
      enrolledCount: 5,
      confirmedCount: 3,
      reservedCount: 2,
      occupiedCount: 5,
      availableCount: 15,
      isReadyToStart: false,
      isFull: false,
      isAtRisk: true,
      isClosingSoon: true,
      status: "OPEN",
      enrollmentEnd: new Date(Date.now() + 18 * 3600_000).toISOString(),
    };

    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const url = new URL(route.request().url());
      const { pathname } = url;
      if (pathname === "/api/auth/me") return route.fulfill({ json: { success: true, data: admin } });
      if (pathname === "/api/me/permissions") {
        return route.fulfill({ json: { success: true, data: { version: 0, permissions: ["admin.schedule", "admin.refund"] } } });
      }
      if (pathname === "/api/admin/classes/pending") {
        return route.fulfill({ json: { success: true, data: { items: [], total: 0, page: 1, pageSize: 10, totalPages: 1 } } });
      }
      if (pathname === "/api/admin/classes") {
        return route.fulfill({ json: { success: true, data: { items: [baseItem], total: 1, page: 1, pageSize: 10, totalPages: 1 } } });
      }
      if (pathname === "/api/admin/classes/enrollment-monitoring") {
        monitoringQueries.push(url.searchParams.toString());
        return route.fulfill({
          json: {
            success: true,
            data: {
              items: [baseItem],
              total: 1,
              page: 1,
              pageSize: 10,
              totalPages: 1,
              summary: {
                totalOpen: 7,
                readyToStartCount: 4,
                underfilledCount: 3,
                closingSoonCount: 2,
                fullCount: 1,
                atRiskCount: 2,
                cancelledLowEnrollmentCount: 0,
                v4OpenCount: 5,
                v4UnderfilledPastCutoffCount: 0,
              },
              teachers: [{ id: "t1", fullName: "Thầy Hùng" }],
            },
          },
        });
      }
      return route.fulfill({ json: { success: true, data: { items: [], total: 0, unreadCount: 0 } } });
    });

    await page.goto("/admin/classes");
    await expect(page.getByText("Giám sát tuyển sinh", { exact: true })).toBeVisible();
    await expect(page.getByText("Lý 11 Nâng cao")).toBeVisible();
    await expect(page.getByText("Xác nhận: 3/5 · Tối đa: 20")).toBeVisible();
    await expect(page.getByText("Giữ chỗ: 2 · Còn trống: 15")).toBeVisible();
    await expect(page.getByText("Nguy cơ thiếu sĩ số")).toBeVisible();

    // Clicking KPI card updates monitoring filter query automatically
    await page.getByText("Chưa đủ sĩ số").first().click();
    await expect.poll(() => monitoringQueries.some((q) => q.includes("seatStatus=UNDERFILLED"))).toBe(true);
  });
});
