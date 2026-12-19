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
