import { expect, test } from "@playwright/test";

test("student reviews changed sessions, confirms decline and opens the refund timeline", async ({ page }) => {
  const student = { userId: "student-policy", role: "STUDENT", status: "ACTIVE", fullName: "Học viên", email: "student@example.test" };
  const session = {
    sessionId: "lesson-one", title: "Buổi đầu", previousStart: "2026-12-10T02:00:00Z", previousEnd: "2026-12-10T03:00:00Z",
    nextStart: "2026-12-13T02:00:00Z", nextEnd: "2026-12-13T03:00:00Z",
  };
  const confirmation = {
    id: "consent-one", className: "Lớp Toán", version: 1, respondBy: "2026-12-11T02:00:00Z",
    reason: "Cần thêm học viên", previousFirstSessionAt: session.previousStart, firstSessionAt: session.nextStart,
    sessions: [session], paid: 500000, eligible: 500000, requiresParent: false,
  };
  const refund = {
    id: "refund-one", caseNumber: "REF-EXAMPLE", className: confirmation.className, status: "NEEDS_REVIEW",
    reason: "SCHEDULE_CHANGE_DECLINED", originalAmount: 500000, eligibleAmount: 500000, approvedAmount: null,
    beneficiary: null, canSupplyBeneficiary: true, createdAt: "2026-12-08T02:00:00Z",
    updatedAt: "2026-12-08T02:00:00Z", timeline: [{ action: "CREATED", timestamp: "2026-12-08T02:00:00Z" }],
  };
  let decision: unknown;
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
        data = { status: "APPROVED", version: 1, refundId: refund.id };
        break;
      case "/api/student/schedule-refunds": data = { items: [], total: 0 }; break;
      case "/api/student/refunds": data = { items: [refund], total: 1, pageSize: 10 }; break;
      case "/api/student/refunds/refund-one": data = refund; break;
      case "/api/me/enrollments": data = { items: [], total: 0 }; break;
    }
    return route.fulfill({ json: { success: true, data } });
  });
  await page.goto("/student/enrollments");
  await page.getByRole("button", { name: "Xem và phản hồi" }).click();
  await page.getByText("Các buổi học thay đổi", { exact: true }).click();
  await expect(page.getByText("Buổi đầu", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Yêu cầu rút lớp và hoàn học phí" }).click();
  await page.getByRole("button", { name: "Gửi yêu cầu", exact: true }).click();
  await expect.poll(() => decision).toEqual({ version: 1, decision: "DECLINED", note: "" });
  await page.goto("/student/payments");
  const row = page.getByRole("row").filter({ hasText: refund.caseNumber });
  await row.getByRole("button", { name: "Chi tiết" }).click();
  await expect(page.getByText("Đã tạo hồ sơ", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Bổ sung", exact: true })).toBeVisible();
});
