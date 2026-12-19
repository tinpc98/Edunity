import { expect, test, type Page } from "@playwright/test";

// Helper to seed localStorage with authenticated ADMIN user
async function setupAdminAuth(page: Page) {
  const adminUser = {
    userId: "admin-test",
    id: "admin-test",
    email: "admin@edunity.test",
    fullName: "Admin Edunity",
    role: "ADMIN",
    status: "ACTIVE",
  };

  await page.addInitScript((account) => {
    const raw = JSON.stringify({
      state: {
        user: account,
        accessToken: "test-admin-access",
        refreshToken: "test-admin-refresh",
        isAuthenticated: true,
        rememberMe: true,
      },
      version: 0,
    });
    localStorage.setItem("edunity-auth", raw);
    sessionStorage.setItem("edunity-auth", raw);
  }, adminUser);

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { success: true, data: adminUser } })
  );
}

// Helper to seed localStorage with authenticated VERIFIER user
async function setupVerifierAuth(page: Page, memberRole: "MANAGER" | "STAFF" = "MANAGER") {
  const verifierUser = {
    userId: "verifier-test-1",
    id: "verifier-test-1",
    email: "canbo.tandinh@gov.vn",
    fullName: "Nguyễn Văn Cán Bộ",
    role: "VERIFIER",
    status: "ACTIVE",
    verifierProfile: {
      fullName: "Nguyễn Văn Cán Bộ",
      phone: "0901234567",
      position: "Phó chủ tịch UBND",
    },
  };

  await page.addInitScript((account) => {
    const raw = JSON.stringify({
      state: {
        user: account,
        accessToken: "test-verifier-access",
        refreshToken: "test-verifier-refresh",
        isAuthenticated: true,
        rememberMe: true,
      },
      version: 0,
    });
    localStorage.setItem("edunity-auth", raw);
    sessionStorage.setItem("edunity-auth", raw);
  }, verifierUser);

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { success: true, data: verifierUser } })
  );

  // Mock /api/verifier/me
  await page.route("**/api/verifier/me", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          user: verifierUser,
          member: {
            id: "mem-01",
            memberRole,
            position: "Phó chủ tịch UBND",
            status: "ACTIVE",
            joinedAt: new Date().toISOString(),
          },
          organization: {
            id: "org-01",
            code: "VO-202611-001",
            name: "UBND Phường Tân Định",
            shortName: "UBND TĐ",
            type: "LOCAL_AUTHORITY",
            status: "ACTIVE",
            email: "tandinh@gov.vn",
            phone: "028.3820.1234",
            address: "Số 123 Hai Bà Trưng, Phường Tân Định, Quận 1",
            provinceName: "TP Hồ Chí Minh",
            representative: {
              fullName: "Lê Văn Đại Diện",
              position: "Chủ tịch UBND",
            },
          },
          isOrgActive: true,
          isOrgSuspended: false,
        },
      },
    })
  );

  // Mock /api/verifier/organization
  await page.route("**/api/verifier/organization", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          _id: "org-01",
          code: "VO-202611-001",
          name: "UBND Phường Tân Định",
          shortName: "UBND TĐ",
          type: "LOCAL_AUTHORITY",
          status: "ACTIVE",
          email: "tandinh@gov.vn",
          phone: "028.3820.1234",
          address: "Số 123 Hai Bà Trưng, Phường Tân Định, Quận 1",
          provinceName: "TP Hồ Chí Minh",
          representative: {
            fullName: "Lê Văn Đại Diện",
            position: "Chủ tịch UBND",
          },
          scopes: [
            {
              _id: "scope-01",
              scopeType: "RESIDENCE",
              provinceCode: "79",
              provinceName: "TP Hồ Chí Minh",
              wardCodes: ["Q1_TANDINH"],
              wardNames: ["Phường Tân Định"],
              status: "ACTIVE",
            },
          ],
          documents: [
            {
              _id: "doc-01",
              documentType: "COOPERATION_AGREEMENT",
              title: "Thỏa thuận hợp tác xác minh năm 2026",
              storageKey: "private/docs/agreement.pdf",
              verificationStatus: "VERIFIED",
            },
          ],
        },
      },
    })
  );

  // Mock /api/verifier/organization/members
  await page.route("**/api/verifier/organization/members", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          items: [
            {
              id: "mem-01",
              organizationId: "org-01",
              email: "canbo.tandinh@gov.vn",
              fullName: "Nguyễn Văn Cán Bộ",
              position: "Phó chủ tịch UBND",
              memberRole: "MANAGER",
              status: "ACTIVE",
              joinedAt: "2026-11-20T00:00:00.000Z",
            },
            {
              id: "mem-02",
              organizationId: "org-01",
              email: "chuyenvien@gov.vn",
              fullName: "Trần Thị Chuyên Viên",
              position: "Chuyên viên Khuyến học",
              memberRole: "STAFF",
              status: "ACTIVE",
              joinedAt: "2026-11-22T00:00:00.000Z",
            },
          ],
          pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
        },
      },
    })
  );

  // Mock /api/verifier/organization/scopes
  await page.route("**/api/verifier/organization/scopes", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          {
            _id: "scope-01",
            scopeType: "RESIDENCE",
            provinceCode: "79",
            provinceName: "TP Hồ Chí Minh",
            wardNames: ["Phường Tân Định"],
            status: "ACTIVE",
          },
        ],
      },
    })
  );
}

test.describe("E2E Browser Test Suite: Verification Partner Foundation", () => {
  test("1. Admin: Navigates to /admin/verification-organizations and views stats & table", async ({ page }) => {
    await setupAdminAuth(page);
    const organization = {
      _id: "org-mock-01",
      code: "VO-202611-001",
      name: "UBND Phường Bến Nghé",
      shortName: "UBND BN",
      type: "LOCAL_AUTHORITY",
      status: "ACTIVE",
      provinceName: "TP Hồ Chí Minh",
      representative: {
        fullName: "Nguyễn Văn Đại Diện",
        position: "Chủ tịch UBND",
        phone: "028.3822.0000",
      },
      scopes: [{ scopeType: "RESIDENCE", provinceName: "TP Hồ Chí Minh", status: "ACTIVE" }],
      documents: [],
      memberStats: { activeMembers: 3, managers: 1, staff: 2, invited: 0 },
    };

    // Mock list API
    await page.route("**/api/admin/verification-organizations*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            items: [organization],
            pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
            statusCounts: { TOTAL: 1, ACTIVE: 1, PENDING_VERIFICATION: 0, DRAFT: 0, SUSPENDED: 0, INACTIVE: 0 },
          },
        },
      })
    );
    await page.route(`**/api/admin/verification-organizations/${organization._id}`, (route) =>
      route.fulfill({ json: { success: true, data: organization } })
    );
    await page.route(
      (url) => url.pathname === `/api/admin/verification-organizations/${organization._id}/members`,
      (route) => route.fulfill({
        json: { success: true, data: { items: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } } },
      })
    );
    await page.route(`**/api/admin/verification-organizations/${organization._id}/audit-logs`, (route) =>
      route.fulfill({ json: { success: true, data: [] } })
    );

    await page.goto("/admin/verification-organizations");

    await expect(page.getByRole("heading", { name: "Đối tác xác minh hồ sơ học bổng" })).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: organization.name });
    await expect(row.getByRole("cell", { name: "Đang hoạt động", exact: true })).toBeVisible();
    await expect(page.getByText("Đang hoạt động", { exact: true }).first()).toBeVisible();
    await row.getByRole("link", { name: organization.name }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/verification-organizations/${organization._id}$`));
    await expect(page.getByRole("heading", { name: organization.name })).toBeVisible();
    await expect(page.getByRole("tabpanel").getByText(organization.code, { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Lịch sử hoạt động" }).click();
    await expect(page.getByText("Chưa có lịch sử hoạt động.")).toBeVisible();
  });

  test("2. Admin: Opens the partner and manager account creation form", async ({ page }) => {
    await setupAdminAuth(page);

    await page.route("**/api/admin/verification-organizations*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            items: [],
            pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
            statusCounts: { TOTAL: 0, ACTIVE: 0, PENDING_VERIFICATION: 0, DRAFT: 0, SUSPENDED: 0, INACTIVE: 0 },
          },
        },
      })
    );

    await page.goto("/admin/verification-organizations");

    // Click "Thêm đối tác mới"
    await page.getByRole("button", { name: /Thêm đối tác mới/i }).click();

    const dialog = page.getByRole("dialog", { name: /Tạo đối tác xác minh & cấp tài khoản/ });
    await expect(dialog.getByText("1. Thông tin đơn vị & Phạm vi phụ trách")).toBeVisible();
    await expect(dialog.getByLabel("Tên đơn vị xác minh")).toBeVisible();
    await expect(dialog.getByText("2. Tài khoản người phụ trách đơn vị")).toBeVisible();
    await expect(dialog.getByLabel("Họ và tên người phụ trách")).toBeVisible();
    await expect(dialog.getByLabel("Email đăng nhập")).toBeVisible();
  });

  test("3. Verifier Platform: Verifier logs in and views Verifier Dashboard", async ({ page }) => {
    await setupVerifierAuth(page, "MANAGER");
    await page.route("**/api/verifier/reviews?*", (route) =>
      route.fulfill({ json: { success: true, data: { items: [], total: 0, page: 1, limit: 100, totalPages: 0 } } })
    );

    await page.goto("/verifier");

    await expect(page.getByRole("heading", { name: "Tổng quan xác minh" })).toBeVisible();
    await expect(page.getByText(/Xin chào Nguyễn Văn Cán Bộ/)).toContainText("UBND Phường Tân Định");
    await expect(page.getByText("Trưởng nhóm xác minh").first()).toBeVisible();

    const main = page.getByRole("main");
    await expect(main.getByText("Tổng hồ sơ được giao")).toBeVisible();
    await expect(main.getByText("Hồ sơ cần xử lý & Hạn thẩm định gần nhất")).toBeVisible();
    await expect(main.getByText("Hiện chưa có hồ sơ nào được phân công cần xử lý.")).toBeVisible();
    await expect(main.getByText("Không thể tải dữ liệu hồ sơ xác minh")).toHaveCount(0);
    await expect(main.getByRole("link", { name: "Xem tất cả hồ sơ" })).toHaveAttribute("href", "/verifier/scholarship-applications");
  });

  test("4. Verifier Platform: Verifier views Organization Profile and internal Members roster", async ({ page }) => {
    await setupVerifierAuth(page, "MANAGER");

    // Navigate to Organization page
    await page.goto("/verifier/organization");
    await expect(page.locator("h1")).toContainText("UBND Phường Tân Định");
    await expect(page.getByText("Phạm vi phụ trách xác minh")).toBeVisible();

    // Navigate to Members page
    await page.goto("/verifier/members");
    await expect(page.getByRole("heading", { name: "Nhân sự đơn vị" })).toBeVisible();
    await expect(page.getByText("canbo.tandinh@gov.vn")).toBeVisible();
    await expect(page.getByText("chuyenvien@gov.vn")).toBeVisible();
    // As MANAGER, member list is view-only (no invite button)
    await expect(page.getByRole("button", { name: /Mời cán bộ mới/i })).not.toBeVisible();
  });

  test("4b. Verifier Platform: STAFF cannot view internal Members roster (Forbidden)", async ({ page }) => {
    await setupVerifierAuth(page, "STAFF");

    await page.goto("/verifier/members");
    await expect(page.getByText("Không có quyền truy cập")).toBeVisible();
  });

  test("5. Public: Navigates to Invitation Activation page with valid token", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // Mock validate token endpoint
    await page.route("**/api/auth/verifier-invitations/validate?token=valid-token-test", (route) =>
      route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            valid: true,
            member: {
              id: "mem-invite-01",
              memberRole: "STAFF",
              position: "Chuyên viên xác minh",
            },
            organization: {
              _id: "org-01",
              name: "Hội Khuyến học Tỉnh Đồng Nai",
              code: "VO-202611-002",
              type: "EDUCATION_ASSOCIATION",
              status: "ACTIVE",
            },
            user: {
              email: "verifier.invitee@test.local",
              fullName: "Nguyễn Văn Nhận Lời Mời",
            },
          },
        },
      })
    );

    await page.goto("/verifier-invitations/accept?token=valid-token-test");

    await expect(page.getByRole("heading", { name: "Kích hoạt tài khoản đối tác xác minh" })).toBeVisible();
    await expect(page.getByText("Hội Khuyến học Tỉnh Đồng Nai")).toBeVisible();
    await expect(page.getByText("verifier.invitee@test.local")).toBeVisible();
    await expect(page.getByLabel("Mật khẩu mới (tối thiểu 8 ký tự)")).toBeVisible();
    await expect(page.getByRole("button", { name: /Kích hoạt tài khoản & Tham gia/i })).toBeVisible();
  });
});
