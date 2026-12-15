# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: FrontEnd\e2e\verification-organization.spec.ts >> E2E Browser Test Suite: Verification Partner Foundation >> 1. Admin: Navigates to /admin/verification-organizations and views stats & table
- Location: FrontEnd\e2e\verification-organization.spec.ts:206:3

# Error details

```
Error: page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL
Call log:
  - navigating to "/admin/verification-organizations", waiting until "load"

```

# Test source

```ts
  141 |               title: "Thỏa thuận hợp tác xác minh năm 2026",
  142 |               storageKey: "private/docs/agreement.pdf",
  143 |               verificationStatus: "VERIFIED",
  144 |             },
  145 |           ],
  146 |         },
  147 |       },
  148 |     })
  149 |   );
  150 | 
  151 |   // Mock /api/verifier/organization/members
  152 |   await page.route("**/api/verifier/organization/members", (route: any) =>
  153 |     route.fulfill({
  154 |       json: {
  155 |         success: true,
  156 |         data: {
  157 |           items: [
  158 |             {
  159 |               id: "mem-01",
  160 |               organizationId: "org-01",
  161 |               email: "canbo.tandinh@gov.vn",
  162 |               fullName: "Nguyễn Văn Cán Bộ",
  163 |               position: "Phó chủ tịch UBND",
  164 |               memberRole: "MANAGER",
  165 |               status: "ACTIVE",
  166 |               joinedAt: "2026-11-20T00:00:00.000Z",
  167 |             },
  168 |             {
  169 |               id: "mem-02",
  170 |               organizationId: "org-01",
  171 |               email: "chuyenvien@gov.vn",
  172 |               fullName: "Trần Thị Chuyên Viên",
  173 |               position: "Chuyên viên Khuyến học",
  174 |               memberRole: "STAFF",
  175 |               status: "ACTIVE",
  176 |               joinedAt: "2026-11-22T00:00:00.000Z",
  177 |             },
  178 |           ],
  179 |           pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
  180 |         },
  181 |       },
  182 |     })
  183 |   );
  184 | 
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
> 241 |     await page.goto("/admin/verification-organizations");
      |                ^ Error: page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL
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
  285 |     await expect(page.locator("h1")).toContainText("Xin chào, Nguyễn Văn Cán Bộ!");
  286 |     await expect(page.getByText("VO-202611-001").first()).toBeVisible();
  287 |     await expect(page.getByText("Trưởng nhóm xác minh").first()).toBeVisible();
  288 | 
  289 |     // KPI stats cards
  290 |     await expect(page.getByText("Thành viên đơn vị")).toBeVisible();
  291 |     await expect(page.getByText("Phạm vi phụ trách")).toBeVisible();
  292 |     await expect(page.getByText("Hồ sơ xác minh")).toBeVisible();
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
  305 |     await expect(page.locator("h1")).toContainText("Nhân sự xác minh nội bộ");
  306 |     await expect(page.getByText("canbo.tandinh@gov.vn")).toBeVisible();
  307 |     await expect(page.getByText("chuyenvien@gov.vn")).toBeVisible();
  308 |     // As MANAGER, "Mời nhân sự mới" button should be visible
  309 |     await expect(page.getByRole("button", { name: /Mời nhân sự mới/i })).toBeVisible();
  310 |   });
  311 | 
  312 |   test("5. Public: Navigates to Invitation Activation page with valid token", async ({ page }) => {
  313 |     // Mock validate token endpoint
  314 |     await page.route("**/api/auth/verifier-invitations/validate?token=valid-token-test", (route) =>
  315 |       route.fulfill({
  316 |         status: 200,
  317 |         json: {
  318 |           success: true,
  319 |           data: {
  320 |             valid: true,
  321 |             member: {
  322 |               id: "mem-invite-01",
  323 |               memberRole: "STAFF",
  324 |               position: "Chuyên viên xác minh",
  325 |             },
  326 |             organization: {
  327 |               _id: "org-01",
  328 |               name: "Hội Khuyến học Tỉnh Đồng Nai",
  329 |               code: "VO-202611-002",
  330 |               type: "EDUCATION_ASSOCIATION",
  331 |               status: "ACTIVE",
  332 |             },
  333 |             user: {
  334 |               email: "verifier.invitee@test.local",
  335 |               fullName: "Nguyễn Văn Nhận Lời Mời",
  336 |             },
  337 |           },
  338 |         },
  339 |       })
  340 |     );
  341 | 
```