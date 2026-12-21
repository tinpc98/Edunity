import { expect, test } from "@playwright/test";

test("LiveKit keeps its room mounted and exposes only teaching and assessment for both roles", async ({ page }) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const assignmentRequests: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.route((url) => new URL(url).pathname.startsWith("/api/"), async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.toLowerCase().includes("assignment")) assignmentRequests.push(pathname);
    await route.fulfill({ json: { success: true, data: { items: [], total: 0 } } });
  });

  for (const role of ["teacher", "student"]) {
    await page.goto(`/e2e/fixtures/classroom-layout-context.html?role=${role}`);
    await expect(page.getByRole("button", { name: "Giảng bài" })).toBeVisible();
    await expect(page.locator("[data-testid=teaching-panel]")).toBeVisible();
    await expect(page.getByRole("button", { name: "Bài tập" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Kiểm tra" })).toBeVisible();
    const roomId = await page.getByTestId("room-instance").textContent();

    await page.getByRole("button", { name: "Kiểm tra" }).click();
    await expect(page.locator(".lk-settings-toggle")).toBeVisible();
    await expect(page.getByTestId("room-instance")).toHaveText(roomId!);

    await page.getByRole("button", { name: "Giảng bài" }).click();
    await expect(page.locator("[data-testid=teaching-panel]")).toBeVisible();
    await expect(page.getByTestId("room-instance")).toHaveText(roomId!);
  }

  expect(assignmentRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("a student can open and submit a classroom assessment in a split window", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  const now = new Date().toISOString();
  const closes = new Date(Date.now() + 15 * 60_000).toISOString();
  const assessment = {
    id: "quiz-e2e", title: "Kiểm tra 15 phút", sessionId: "session-e2e", assessmentType: "UNIT_QUIZ",
    status: "PUBLISHED", openAt: now, closeAt: closes, startedAt: now, questionCount: 1, durationMinutes: 15, maxAttempts: 1,
  };
  await page.route((url) => url.pathname.startsWith("/api/"), (route) => {
    const { pathname } = new URL(route.request().url());
    const respond = (data: unknown) => route.fulfill({ json: { success: true, data } });
    switch (pathname) {
      case "/api/sessions/session-e2e/classroom-assessment":
        return respond({ activeAssessment: assessment });
      case "/api/student/assessments":
        return respond({ items: [{ assessment, canStart: true, remainingAttempts: 1,
          officialScoreIfPublished: null, displayState: { code: "NOT_STARTED", label: "Chưa làm bài" } }] });
      case "/api/student/assessments/quiz-e2e/attempts":
        return respond({ attemptId: "attempt-e2e", assessmentId: assessment.id, assessmentTitle: assessment.title,
          attemptNumber: 1, startedAt: now, serverNow: now, serverExpiresAt: closes, savedAnswers: [],
          questions: [{ questionId: "q1", order: 1, points: 10, questionType: "SHORT_ANSWER", prompt: "Hai cộng hai bằng mấy?" }] });
      case "/api/student/attempts/attempt-e2e/answers":
        return respond({ savedAt: now, serverNow: now, serverExpiresAt: closes });
      case "/api/student/attempts/attempt-e2e/submit":
        return respond({ attemptId: "attempt-e2e", status: "SUBMITTED", scoreVisible: false });
      default:
        return respond({});
    }
  });

  await page.goto("/e2e/fixtures/classroom-layout-context.html?role=student");
  const roomId = await page.getByTestId("room-instance").textContent();
  await expect(page.getByText("Giáo viên đã thông báo bắt đầu: Kiểm tra 15 phút")).toBeInViewport();
  await page.getByRole("button", { name: /Bắt đầu làm bài$/ }).click();
  await page.getByRole("button", { name: "Bắt đầu làm bài trong phòng" }).click();
  const attempt = page.getByRole("dialog", { name: "Đang làm bài kiểm tra: Kiểm tra 15 phút" });
  await expect(attempt.getByText("Hai cộng hai bằng mấy?")).toBeInViewport();
  await expect(attempt.locator(".lk-settings-toggle")).toBeInViewport();
  await attempt.getByPlaceholder("Nhập câu trả lời của bạn...").fill("4");
  await attempt.getByRole("button", { name: /Nộp bài$/ }).click();
  await page.getByRole("button", { name: "Nộp bài ngay" }).click();
  await expect(page.getByTestId("teaching-panel")).toBeVisible();
  await expect(page.getByTestId("room-instance")).toHaveText(roomId!);
});

test("the assessment panel keeps usable space beside or above the classroom camera controls", async ({ page }) => {
  await page.route((url) => url.pathname.startsWith("/api/"), (route) =>
    route.fulfill({ json: { success: true, data: { items: [], total: 0 } } }),
  );

  for (const viewport of [{ width: 1000, height: 800 }, { width: 390, height: 720 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    for (const role of ["teacher", "student"]) {
      await page.goto(`/e2e/fixtures/classroom-layout-context.html?role=${role}`);
      await page.getByRole("button", { name: "Kiểm tra" }).click();
      const panel = page.getByRole("main");
      const media = page.getByRole("complementary");
      await expect(page.locator(".lk-settings-toggle")).toBeInViewport();
      const panelBox = (await panel.boundingBox())!;
      const mediaBox = (await media.boundingBox())!;
      expect(panelBox.height, `${role} assessment height at ${viewport.width}px`).toBeGreaterThan(viewport.height / 2);
      if (viewport.width < 1024) {
        expect(panelBox.y + panelBox.height).toBeLessThan(mediaBox.y);
      } else {
        expect(panelBox.x + panelBox.width).toBeLessThan(mediaBox.x);
      }
    }
  }
});
