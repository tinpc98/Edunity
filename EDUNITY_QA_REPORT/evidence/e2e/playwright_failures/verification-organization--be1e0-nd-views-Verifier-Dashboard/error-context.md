# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: verification-organization.spec.ts >> E2E Browser Test Suite: Verification Partner Foundation >> 3. Verifier Platform: Verifier logs in and views Verifier Dashboard
- Location: e2e\verification-organization.spec.ts:279:3

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('h1')
Expected substring: "Xin chào, Nguyễn Văn Cán Bộ!"
Received string:    "Tổng quan xác minh"
Timeout: 5000ms

Call log:
  - Expect "toContainText" locator('h1') with timeout 5000ms
  - waiting for locator('h1')
    12 × locator resolved to <h1 class="text-xl sm:text-2xl font-bold text-[#163B40] leading-snug m-0">Tổng quan xác minh</h1>
       - unexpected value "Tổng quan xác minh"

```

```yaml
- heading "Tổng quan xác minh" [level=1]
```

# Test source

```ts
  185 |   // Mock /api/verifier/organization/scopes
  186 |   await page.route("**/api/verifier/organization/scopes", (route: any) =>
  187 |     route.fulfill({
  188 |       json: {
  189 |         success: true,
  190 |         data: [
  191 |           {
  192 |             _id: "scope-01",
  193 |             scopeType: "RESIDENCE",
  194 |             provinceCode: "79",
  195 |             provinceName: "TP Hồ Chí Minh",
  196 |             wardNames: ["Phường Tân Định"],
  197 |             status: "ACTIVE",
  198 |           },
  199 |         ],
  200 |       },
  201 |     })
  202 |   );
  203 | }
  204 | 
  205 | test.describe("E2E Browser Test Suite: Verification Partner Foundation", () => {
  206 |   test("1. Admin: Navigates to /admin/verification-organizations and views stats & table", async ({ page }) => {
  207 |     await setupAdminAuth(page);
  208 | 
  209 |     // Mock list API
  210 |     await page.route("**/api/admin/verification-organizations*", (route) =>
  211 |       route.fulfill({
  212 |         status: 200,
  213 |         json: {
  214 |           success: true,
  215 |           data: {
  216 |             items: [
  217 |               {
  218 |                 _id: "org-mock-01",
  219 |                 code: "VO-202611-001",
  220 |                 name: "UBND Phường Bến Nghé",
  221 |                 shortName: "UBND BN",
  222 |                 type: "LOCAL_AUTHORITY",
  223 |                 status: "ACTIVE",
  224 |                 provinceName: "TP Hồ Chí Minh",
  225 |                 representative: {
  226 |                   fullName: "Nguyễn Văn Đại Diện",
  227 |                   position: "Chủ tịch UBND",
  228 |                   phone: "028.3822.0000",
  229 |                 },
  230 |                 scopes: [{ scopeType: "RESIDENCE", provinceName: "TP Hồ Chí Minh", status: "ACTIVE" }],
  231 |                 memberStats: { activeMembers: 3, managers: 1, staff: 2, invited: 0 },
  232 |               },
  233 |             ],
  234 |             pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
  235 |             statusCounts: { TOTAL: 1, ACTIVE: 1, PENDING_VERIFICATION: 0, DRAFT: 0, SUSPENDED: 0, INACTIVE: 0 },
  236 |           },
  237 |         },
  238 |       })
  239 |     );
  240 | 
  241 |     await page.goto("/admin/verification-organizations");
  242 | 
  243 |     // Header title and descriptions
  244 |     await expect(page.locator("h1")).toContainText("Đối tác xác minh");
  245 |     await expect(page.getByText("UBND Phường Bến Nghé")).toBeVisible();
  246 |     await expect(page.getByText("VO-202611-001")).toBeVisible();
  247 |     await expect(page.getByText("Đang hoạt động").first()).toBeVisible();
  248 |   });
  249 | 
  250 |   test("2. Admin: Opens Create Partner Modal and verifies 3-step wizard", async ({ page }) => {
  251 |     await setupAdminAuth(page);
  252 | 
  253 |     await page.route("**/api/admin/verification-organizations*", (route) =>
  254 |       route.fulfill({
  255 |         status: 200,
  256 |         json: {
  257 |           success: true,
  258 |           data: {
  259 |             items: [],
  260 |             pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
  261 |             statusCounts: { TOTAL: 0, ACTIVE: 0, PENDING_VERIFICATION: 0, DRAFT: 0, SUSPENDED: 0, INACTIVE: 0 },
  262 |           },
  263 |         },
  264 |       })
  265 |     );
  266 | 
  267 |     await page.goto("/admin/verification-organizations");
  268 | 
  269 |     // Click "Thêm đối tác mới"
  270 |     await page.getByRole("button", { name: /Thêm đối tác mới/i }).click();
  271 | 
  272 |     // Verify modal appears
  273 |     await expect(page.getByText("Thiết lập đối tác xác minh mới")).toBeVisible();
  274 |     await expect(page.getByText("1. Thông tin chung của đơn vị")).toBeVisible();
  275 |     await expect(page.getByLabel("Tên tổ chức / cơ quan")).toBeVisible();
  276 |     await expect(page.getByLabel("Họ và tên người đại diện")).toBeVisible();
  277 |   });
  278 | 
  279 |   test("3. Verifier Platform: Verifier logs in and views Verifier Dashboard", async ({ page }) => {
  280 |     await setupVerifierAuth(page, "MANAGER");
  281 | 
  282 |     await page.goto("/verifier");
  283 | 
  284 |     // Welcome banner
> 285 |     await expect(page.locator("h1")).toContainText("Xin chào, Nguyễn Văn Cán Bộ!");
      |                                      ^ Error: expect(locator).toContainText(expected) failed
  286 |     await expect(page.getByText("VO-202611-001").first()).toBeVisible();
  287 |     await expect(page.getByText("Trưởng nhóm xác minh").first()).toBeVisible();
  288 | 
  289 |     // KPI stats cards
  290 |     await expect(page.getByRole("main").getByText("Tổng hồ sơ đơn vị")).toBeVisible();
  291 |     await expect(page.getByRole("main").getByText("Tiến độ thẩm định hồ sơ thực tế")).toBeVisible();
  292 |     await expect(page.getByRole("main").getByText("Thông tin đơn vị công tác")).toBeVisible();
  293 |   });
  294 | 
  295 |   test("4. Verifier Platform: Verifier views Organization Profile and internal Members roster", async ({ page }) => {
  296 |     await setupVerifierAuth(page, "MANAGER");
  297 | 
  298 |     // Navigate to Organization page
  299 |     await page.goto("/verifier/organization");
  300 |     await expect(page.locator("h1")).toContainText("UBND Phường Tân Định");
  301 |     await expect(page.getByText("Phạm vi phụ trách xác minh")).toBeVisible();
  302 | 
  303 |     // Navigate to Members page
  304 |     await page.goto("/verifier/members");
  305 |     await expect(page.locator("h1")).toContainText("Nhân sự nội bộ");
  306 |     await expect(page.getByText("canbo.tandinh@gov.vn")).toBeVisible();
  307 |     await expect(page.getByText("chuyenvien@gov.vn")).toBeVisible();
  308 |     // As MANAGER, member list is view-only (no invite button)
  309 |     await expect(page.getByRole("button", { name: /Mời cán bộ mới/i })).not.toBeVisible();
  310 |   });
  311 | 
  312 |   test("4b. Verifier Platform: STAFF cannot view internal Members roster (Forbidden)", async ({ page }) => {
  313 |     await setupVerifierAuth(page, "STAFF");
  314 | 
  315 |     await page.goto("/verifier/members");
  316 |     await expect(page.getByText("Không có quyền truy cập")).toBeVisible();
  317 |   });
  318 | 
  319 |   test("5. Public: Navigates to Invitation Activation page with valid token", async ({ page }) => {
  320 |     // Mock validate token endpoint
  321 |     await page.route("**/api/auth/verifier-invitations/validate?token=valid-token-test", (route) =>
  322 |       route.fulfill({
  323 |         status: 200,
  324 |         json: {
  325 |           success: true,
  326 |           data: {
  327 |             valid: true,
  328 |             member: {
  329 |               id: "mem-invite-01",
  330 |               memberRole: "STAFF",
  331 |               position: "Chuyên viên xác minh",
  332 |             },
  333 |             organization: {
  334 |               _id: "org-01",
  335 |               name: "Hội Khuyến học Tỉnh Đồng Nai",
  336 |               code: "VO-202611-002",
  337 |               type: "EDUCATION_ASSOCIATION",
  338 |               status: "ACTIVE",
  339 |             },
  340 |             user: {
  341 |               email: "verifier.invitee@test.local",
  342 |               fullName: "Nguyễn Văn Nhận Lời Mời",
  343 |             },
  344 |           },
  345 |         },
  346 |       })
  347 |     );
  348 | 
  349 |     await page.goto("/verifier-invitations/accept?token=valid-token-test");
  350 | 
  351 |     await expect(page.getByText("Kích hoạt tài khoản Verifier")).toBeVisible();
  352 |     await expect(page.getByText("Hội Khuyến học Tỉnh Đồng Nai")).toBeVisible();
  353 |     await expect(page.getByText("verifier.invitee@test.local")).toBeVisible();
  354 |     await expect(page.getByLabel("Mật khẩu mới (tối thiểu 8 ký tự)")).toBeVisible();
  355 |     await expect(page.getByRole("button", { name: /Kích hoạt tài khoản & Tham gia/i })).toBeVisible();
  356 |   });
  357 | });
  358 | 
```