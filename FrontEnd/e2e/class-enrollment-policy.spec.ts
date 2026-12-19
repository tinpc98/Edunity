import { expect, test } from "@playwright/test";

test.use({ timezoneId: "UTC" });

test("student reviews changed sessions and the authorized parent confirms and views the refund case", async ({ page, browser, baseURL }) => {
  const student = { userId: "student-policy", role: "STUDENT", status: "ACTIVE", fullName: "Học viên", email: "student@example.test" };
  const parent = { userId: "parent-policy", role: "PARENT", status: "ACTIVE", fullName: "Phụ huynh", email: "parent@example.test" };
  await page.clock.setFixedTime(new Date("2026-12-07T18:30:00Z"));
  const session = {
    sessionId: "lesson-one", title: "Buổi đầu", previousStart: "2026-12-09T17:30:00Z", previousEnd: "2026-12-09T18:30:00Z",
    nextStart: "2026-12-13T02:00:00Z", nextEnd: "2026-12-13T03:00:00Z",
  };
  const confirmation = {
    id: "consent-one", className: "Lớp Toán", version: 1, respondBy: "2026-12-11T02:00:00Z",
    reason: "Dời lịch khai giảng", previousFirstSessionAt: session.previousStart, firstSessionAt: session.nextStart,
    sessions: [session], paid: 500000, eligible: 500000, requiresParent: true,
  };
  const refundRequest = {
    id: "request-one", studentId: student.userId, studentName: student.fullName, className: confirmation.className,
    scope: "CLASS", oldStart: session.previousStart, oldEnd: session.previousEnd, newStart: session.nextStart, newEnd: session.nextEnd,
    scheduleReason: confirmation.reason, studentRespondBy: confirmation.respondBy,
    paid: 500000, eligible: 500000, parentDecision: false, canDecide: true, status: "WAITING_PARENT",
  };
  const refund = {
    id: "refund-one", caseNumber: "REF-EXAMPLE", className: confirmation.className, status: "NEEDS_REVIEW",
    studentId: student.userId, studentName: student.fullName, eligibleAmount: 500000, approvedAmount: null,
    beneficiary: null, reasonDetails: "Học viên từ chối đổi lịch", canDecide: false,
  };
  let decision: unknown;
  let parentDecision: unknown;
  const legacyRefundRequests: string[] = [];
  await page.addInitScript((user) => {
    localStorage.setItem("edunity-auth", JSON.stringify({
      state: { user, accessToken: "test-access", refreshToken: "test-refresh", isAuthenticated: true, rememberMe: true },
      version: 0,
    }));
  }, student);
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    let data: unknown = [];
    const request = route.request();
    const { pathname } = new URL(request.url());
    switch (pathname) {
      case "/api/auth/me": data = student; break;
      case "/api/me/permissions": data = { version: 0, permissions: ["student.schedule", "student.refund"] }; break;
      case "/api/student/schedule-confirmations": data = decision ? [] : [confirmation]; break;
      case "/api/student/schedule-confirmations/consent-one/respond":
        decision = request.postDataJSON();
        data = { status: "WAITING_PARENT", version: 1, id: refundRequest.id };
        break;
      case "/api/student/schedule-refunds": data = { items: [], total: 0 }; break;
      case "/api/student/refunds":
      case "/api/student/refunds/refund-one":
        legacyRefundRequests.push(pathname);
        return route.fulfill({ status: 403, json: { success: false, message: "Phụ huynh quản lý hoàn học phí." } });
      case "/api/me/enrollments": data = { items: [], total: 0 }; break;
    }
    return route.fulfill({ json: { success: true, data } });
  });
  await page.goto("/student/enrollments");
  await page.getByRole("button", { name: "Xem và phản hồi" }).click();
  await page.getByText("Các buổi học thay đổi", { exact: true }).click();
  await expect(page.getByText("Buổi đầu", { exact: true })).toBeVisible();
  await expect(page.getByText("00:30 10/12/2026 – 01:30 → 09:00 13/12/2026 – 10:00")).toBeVisible();
  await expect(page.getByText(/Khi hết hạn mà bạn chưa phản hồi, bạn vẫn giữ đăng ký theo lịch mới/)).toBeVisible();
  await page.getByRole("button", { name: "Yêu cầu rút lớp và hoàn học phí" }).click();
  await page.getByRole("button", { name: "Gửi yêu cầu", exact: true }).click();
  await expect.poll(() => decision).toEqual({ version: 1, decision: "DECLINED", note: "" });
  await expect(page.getByText("Đã gửi yêu cầu và giữ đăng ký trong thời gian chờ phụ huynh.")).toBeVisible();
  await page.goto("/student/payments");
  await expect(page.getByText("Phụ huynh quản lý học phí")).toBeVisible();
  await expect(page.getByText(refund.caseNumber, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Bổ sung", exact: true })).toHaveCount(0);
  expect(legacyRefundRequests).toEqual([]);

  const parentPage = await browser.newPage({ baseURL, timezoneId: "Asia/Ho_Chi_Minh", viewport: { width: 390, height: 844 } });
  try {
    await parentPage.addInitScript((user) => {
      localStorage.setItem("edunity-auth", JSON.stringify({
        state: { user, accessToken: "test-parent-access", refreshToken: "test-parent-refresh", isAuthenticated: true, rememberMe: true },
        version: 0,
      }));
    }, parent);
    await parentPage.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
    await parentPage.route((url) => url.pathname.startsWith("/api/"), (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      let data: unknown = [];
      switch (pathname) {
        case "/api/auth/me": data = parent; break;
        case "/api/me/permissions": data = { version: 0, permissions: ["parent.children", "parent.refund"] }; break;
        case "/api/parent/children/student-policy/schedule-refunds":
          data = { items: decision ? [refundRequest] : [], total: decision ? 1 : 0 };
          break;
        case "/api/parent/children/student-policy/refund-actions": data = { items: [], total: 0 }; break;
        case "/api/parent/children/student-policy/refunds":
          data = { items: parentDecision ? [refund] : [], total: parentDecision ? 1 : 0 };
          break;
        case "/api/parent/schedule-refunds/request-one":
          data = parentDecision ? { ...refundRequest, status: "APPROVED", parentDecision: true, canDecide: false, refund } : refundRequest;
          break;
        case "/api/parent/schedule-refunds/request-one/decision":
          parentDecision = request.postDataJSON();
          data = { id: refundRequest.id, status: "APPROVED", refundId: refund.id };
          break;
        case "/api/parent/refund-cases/refund-one": data = refund; break;
      }
      return route.fulfill({ json: { success: true, data } });
    });
    await parentPage.goto("/parent/children/student-policy/refund-history");
    await expect(parentPage.getByText("Chưa có hồ sơ hoàn tiền")).toBeVisible();
    await parentPage.getByRole("link", { name: "Xem yêu cầu" }).click();
    await parentPage.getByRole("button", { name: "Đồng ý yêu cầu hoàn tiền" }).click();
    await parentPage.getByRole("button", { name: "Xác nhận đồng ý" }).click();
    await expect.poll(() => parentDecision).toEqual({ decision: "APPROVED" });
    await expect(parentPage.getByRole("button", { name: "Đồng ý yêu cầu hoàn tiền" })).toHaveCount(0);
    await parentPage.goto("/parent/children/student-policy/refund-history");
    await expect(parentPage.getByText(refund.caseNumber, { exact: true })).toBeVisible();
    await parentPage.getByRole("link", { name: "Xem hồ sơ" }).click();
    await expect(parentPage).toHaveURL(/\/parent\/refund-cases\/refund-one$/);
    await expect(parentPage.getByText("Học viên từ chối đổi lịch", { exact: true })).toBeVisible();
    await expect(parentPage.getByText("Chờ Edunity xét duyệt", { exact: true })).toBeVisible();
  } finally {
    await parentPage.close();
  }
});
