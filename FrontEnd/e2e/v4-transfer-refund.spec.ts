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

test.describe("Edunity V4 48h Cancellation, Transfer & Refund UI Flow", () => {
  test("1. Student sees 48h cancellation banner & countdown, compares classes, and transfers without re-paying", async ({
    page,
  }) => {
    const student = {
      userId: "stu-v4-1",
      role: "STUDENT",
      status: "ACTIVE",
      fullName: "Nguyễn Văn An",
      email: "an@stu.test",
    };
    await stubFonts(page);
    await setAuth(page, student);

    const nowMs = Date.now();
    const deadlineIso = new Date(nowMs + 47 * 3600_000).toISOString();
    const serverNowIso = new Date(nowMs).toISOString();
    let transferred = false;

    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/auth/me") return route.fulfill({ json: { success: true, data: student } });
      if (pathname === "/api/me/permissions") {
        return route.fulfill({
          json: { success: true, data: { version: 0, permissions: ["student.schedule", "student.refund"] } },
        });
      }
      if (pathname === "/api/student/schedule-confirmations") return route.fulfill({ json: { success: true, data: [] } });
      if (pathname === "/api/student/reschedule-requests") return route.fulfill({ json: { success: true, data: [] } });

      if (pathname === "/api/me/enrollments") {
        return route.fulfill({
          json: {
            success: true,
            data: {
              items: [
                {
                  _id: "enr-cancelled-1",
                  classId: "cls-a",
                  courseId: "course-1",
                  teacherId: "t1",
                  studentId: "stu-v4-1",
                  enrollmentStatus: "CANCELLED",
                  cancellationReason: "CLASS_CANCELLED_LOW_ENROLLMENT",
                  cancellationChoiceStatus: transferred ? "TRANSFERRED" : "PENDING_CHOICE",
                  cancellationChoiceDeadlineAt: deadlineIso,
                  serverNow: serverNowIso,
                  paymentSource: "DIRECT_PAYMENT",
                  tuitionAmount: "500000",
                  amountPaidViaPayment: "500000",
                  amountPaidViaScholarship: "0",
                  enrolledAt: new Date(nowMs - 5 * 86400_000).toISOString(),
                  holdExpiresAt: null,
                  transferredToClass: transferred
                    ? {
                        enrollmentId: "enr-new-1",
                        classId: "cls-b",
                        className: "Toán 10 - Lớp Chiều",
                        teacherName: "Cô Thảo",
                      }
                    : null,
                  class: {
                    id: "cls-a",
                    className: "Toán 10 - Lớp Sáng",
                    courseTitle: "Toán 10 V4",
                    teacherName: "Thầy Minh",
                    status: "CANCELLED",
                    classType: "PAID",
                    price: 500000,
                  },
                },
              ],
              page: 1,
              limit: 10,
              total: 1,
            },
          },
        });
      }

      if (pathname === "/api/student/enrollments/enr-cancelled-1/transfer-options") {
        return route.fulfill({
          json: {
            success: true,
            data: {
              sourceEnrollmentId: "enr-cancelled-1",
              transferRootEnrollmentId: "enr-cancelled-1",
              sourceClass: {
                id: "cls-a",
                className: "Toán 10 - Lớp Sáng",
                courseId: "course-1",
                courseTitle: "Toán 10 V4",
                teacherName: "Thầy Minh",
                price: 500000,
                classType: "PAID",
                cancellationReason: "CLASS_CANCELLED_LOW_ENROLLMENT",
              },
              choiceStatus: "PENDING_CHOICE",
              choiceStatusLabel: "Đang chờ học sinh chọn phương án trong 48 giờ",
              deadlineAt: deadlineIso,
              serverNow: serverNowIso,
              remainingSeconds: 47 * 3600,
              expired: false,
              canChoose: true,
              canTransfer: true,
              canRequestRefund: true,
              financialSummary: {
                paymentSource: "DIRECT_PAYMENT",
                tuitionAmount: 500000,
                paidViaPayment: 500000,
                paidViaScholarship: 0,
                isFree: false,
                refundRecipientRole: "STUDENT",
              },
              items: [
                {
                  classId: "cls-b",
                  className: "Toán 10 - Lớp Chiều",
                  courseTitle: "Toán 10 V4",
                  teacherId: "t2",
                  teacherName: "Cô Thảo",
                  isSameTeacher: false,
                  classType: "PAID",
                  price: 500000,
                  schedule: [{ dayOfWeek: 3, startTime: "18:00", endTime: "20:00" }],
                  startDate: new Date(nowMs + 4 * 86400_000).toISOString(),
                  capacity: 20,
                  confirmedCount: 6,
                  reservedCount: 0,
                  availableCount: 14,
                  minimumEnrollment: 5,
                  isReadyToStart: true,
                  enrollmentState: "READY_TO_START",
                  scheduleVersion: 0,
                },
              ],
            },
          },
        });
      }

      if (pathname === "/api/student/enrollments/enr-cancelled-1/transfer") {
        transferred = true;
        return route.fulfill({
          json: {
            success: true,
            data: {
              requestId: "req-1",
              transferCode: "XFER-20261211-ABC123",
              choiceMode: "TRANSFER",
              status: "COMPLETED",
              sourceEnrollmentId: "enr-cancelled-1",
              targetEnrollmentId: "enr-new-1",
              transferRootEnrollmentId: "enr-cancelled-1",
              sourceClassId: "cls-a",
              targetClassId: "cls-b",
              cancellationChoiceStatus: "TRANSFERRED",
              targetClass: {
                id: "cls-b",
                className: "Toán 10 - Lớp Chiều",
                courseTitle: "Toán 10 V4",
                teacherName: "Cô Thảo",
                price: 500000,
                classType: "PAID",
              },
            },
          },
        });
      }

      return route.fulfill({ json: { success: true, data: [] } });
    });

    await page.goto("/student/enrollments");
    await expect(
      page.getByText(
        "Lớp học chưa đủ số lượng học sinh để khai giảng. Bạn có thể chuyển sang lớp học phù hợp hoặc yêu cầu hoàn trả học phí trong vòng 48 giờ."
      )
    ).toBeVisible();
    await expect(page.getByTestId("choice-countdown-timer")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("PENDING_CHOICE");

    await page.getByRole("button", { name: /Chọn lớp học khác/i }).click();
    await expect(page.getByText("Toán 10 - Lớp Chiều")).toBeVisible();
    await expect(page.getByText("Đã đủ sĩ số khai giảng")).toBeVisible();
    await page.getByText("Toán 10 - Lớp Chiều").click();
    await page.getByRole("button", { name: /Tiếp tục kiểm tra/i }).click();

    await expect(page.getByText(/Không cần thanh toán thêm/i)).toBeVisible();
    await page.getByRole("button", { name: /Xác nhận chuyển lớp ngay/i }).click();

    await expect(page.getByText(/Đã chuyển sang lớp "Toán 10 - Lớp Chiều"/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Chọn lớp học khác/i })).toHaveCount(0);
  });

  test("2. Parent views child 48h cancellation choices read-only with no transfer confirm action", async ({ page }) => {
    const parent = {
      userId: "par-v4-1",
      role: "PARENT",
      status: "ACTIVE",
      fullName: "Phụ huynh Trần Mai",
      email: "mai@par.test",
    };
    await stubFonts(page);
    await setAuth(page, parent);
    const deadlineIso = new Date(Date.now() + 24 * 3600_000).toISOString();

    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/auth/me") return route.fulfill({ json: { success: true, data: parent } });
      if (pathname === "/api/me/permissions") {
        return route.fulfill({
          json: {
            success: true,
            data: { version: 0, permissions: ["parent.children", "parent.payment", "parent.refund"] },
          },
        });
      }
      if (pathname === "/api/parent/family") {
        return route.fulfill({
          json: {
            success: true,
            data: [
              {
                id: "link-1",
                status: "LINKED",
                financialVerified: true,
                student: { id: "stu-v4-1", fullName: "Nguyễn Văn An" },
                parent: { id: "par-v4-1", fullName: "Phụ huynh Trần Mai" },
              },
            ],
          },
        });
      }
      if (pathname === "/api/parent/children/stu-v4-1") {
        return route.fulfill({
          json: {
            success: true,
            data: {
              link: {
                id: "link-1",
                status: "LINKED",
                financialVerified: true,
                student: { id: "stu-v4-1", fullName: "Nguyễn Văn An" },
                parent: { id: "par-v4-1", fullName: "Phụ huynh Trần Mai" },
              },
              classes: [],
              sessions: [],
            },
          },
        });
      }
      if (pathname === "/api/parent/children/stu-v4-1/cancellation-choices") {
        return route.fulfill({
          json: {
            success: true,
            data: {
              student: { id: "stu-v4-1", fullName: "Nguyễn Văn An" },
              serverNow: new Date().toISOString(),
              items: [
                {
                  enrollmentId: "enr-cancelled-1",
                  sourceClass: {
                    id: "cls-a",
                    className: "Toán 10 - Lớp Sáng",
                    courseTitle: "Toán 10 V4",
                    teacherName: "Thầy Minh",
                    price: 500000,
                    classType: "PAID",
                    cancelledAt: new Date().toISOString(),
                  },
                  cancellationReason: "CLASS_CANCELLED_LOW_ENROLLMENT",
                  choiceStatus: "REFUND_SELECTED",
                  choiceStatusLabel: "Đã chọn yêu cầu hoàn trả học phí",
                  refundStatusLabel: "Chờ Admin kiểm tra hồ sơ hoàn tiền",
                  deadlineAt: deadlineIso,
                  remainingSeconds: 0,
                  serverNow: new Date().toISOString(),
                  canConfirmTransfer: false,
                  paymentSummary: {
                    paymentSource: "DIRECT_PAYMENT",
                    tuitionAmount: 500000,
                    paidViaPayment: 500000,
                    paidViaScholarship: 0,
                    isViewerOriginalPayer: true,
                    payerRole: "SELF",
                  },
                  refundCase: {
                    id: "ref-case-1",
                    caseNumber: "REF-20261211-AAA111",
                    status: "NEEDS_REVIEW",
                    eligibleAmount: 500000,
                    canViewOwnRefundDetail: true,
                  },
                },
              ],
            },
          },
        });
      }
      return route.fulfill({ json: { success: true, data: { items: [], total: 0, page: 1 } } });
    });

    await page.goto("/parent/children/stu-v4-1");
    await expect(page.getByText("Lớp hủy thiếu sĩ số & Lựa chọn 48 giờ của con")).toBeVisible();
    await expect(page.getByText("Toán 10 - Lớp Sáng")).toBeVisible();
    await expect(page.getByText("Chờ Admin kiểm tra hồ sơ hoàn tiền")).toBeVisible();
    // Parent must NEVER see "Đã hoàn tiền thành công" for NEEDS_REVIEW nor a transfer-confirm button
    await expect(page.locator("body")).not.toContainText("Đã hoàn tiền thành công");
    await expect(page.getByRole("button", { name: /Chọn lớp học khác/i })).toHaveCount(0);
  });

  test("3. Admin views 48h transfer & cancellation monitoring tab in Refunds page", async ({ page }) => {
    const admin = {
      userId: "adm-v4-1",
      role: "ADMIN",
      status: "ACTIVE",
      fullName: "Quản trị viên",
      email: "admin@edunity.test",
    };
    await stubFonts(page);
    await setAuth(page, admin);

    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/auth/me") return route.fulfill({ json: { success: true, data: admin } });
      if (pathname === "/api/me/permissions") {
        return route.fulfill({
          json: {
            success: true,
            data: { version: 0, permissions: ["admin.refund", "admin.schedule", "admin.family", "admin.permissions"] },
          },
        });
      }
      if (pathname === "/api/admin/finance/refunds") {
        return route.fulfill({
          json: { success: true, data: { items: [], pagination: { total: 0 }, statusSummary: {} } },
        });
      }
      if (pathname === "/api/admin/enrollment-transfers") {
        return route.fulfill({
          json: {
            success: true,
            data: {
              stats: {
                cancelledV4ClassesCount: 2,
                totalAffectedEnrollments: 6,
                pendingChoiceCount: 2,
                transferredCount: 3,
                refundSelectedCount: 1,
                expiredAutoRefundCount: 0,
                pendingCashAmount: 1000000,
                reconciliationRequiredCount: 0,
              },
              items: [
                {
                  enrollmentId: "enr-1",
                  student: { id: "s1", fullName: "Nguyễn Văn An", email: "an@stu.test" },
                  sourceClass: { id: "ca", className: "Lớp Nguồn Sáng" },
                  targetClass: { id: "cb", className: "Lớp Đích Chiều" },
                  payer: { id: "p1", role: "PARENT", fullName: "Trần Thị Mai" },
                  paidViaPayment: 500000,
                  paidViaScholarship: 0,
                  deadlineAt: new Date(Date.now() + 20 * 3600_000).toISOString(),
                  choiceStatus: "TRANSFERRED",
                  choiceStatusLabel: "Đã chuyển sang lớp học mới",
                  refundCase: null,
                },
              ],
              total: 1,
              page: 1,
              pageSize: 15,
            },
          },
        });
      }
      return route.fulfill({ json: { success: true, data: { items: [], total: 0 } } });
    });

    await page.goto("/admin/refunds");
    await page.getByRole("tab", { name: /Giám sát chuyển lớp & Hủy 48h/i }).click();
    await expect(page.getByText("Lớp hủy thiếu sĩ số V4")).toBeVisible();
    await expect(page.getByText("Lớp Nguồn Sáng")).toBeVisible();
    await expect(page.getByText("Lớp Đích Chiều")).toBeVisible();
  });
});
