# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: verification-organization.spec.ts >> E2E Browser Test Suite: Verification Partner Foundation >> 1. Admin: Navigates to /admin/verification-organizations and views stats & table
- Location: e2e\verification-organization.spec.ts:206:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('VO-202611-001')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('VO-202611-001') with timeout 5000ms
  - waiting for getByText('VO-202611-001')

```

```yaml
- complementary:
  - text: E Edunity Management V3 Admin
  - button "left":
    - img "left"
  - text: TỔNG QUAN
  - link "dashboard Tổng quan":
    - /url: /admin
    - img "dashboard"
    - text: Tổng quan
  - text: QUẢN LÝ HỆ THỐNG
  - link "team Người dùng":
    - /url: /admin/users
    - img "team"
    - text: Người dùng
  - link "idcard Giáo viên":
    - /url: /admin/teachers/verifications
    - img "idcard"
    - text: Giáo viên
  - link "solution Duyệt quyền giảng dạy":
    - /url: /admin/subject-authorizations
    - img "solution"
    - text: Duyệt quyền giảng dạy
  - link "folder Danh mục":
    - /url: /admin/categories
    - img "folder"
    - text: Danh mục
  - link "read Môn học":
    - /url: /admin/subjects
    - img "read"
    - text: Môn học
  - link "book Khóa học":
    - /url: /admin/courses
    - img "book"
    - text: Khóa học
  - link "file-done Duyệt đề xuất khóa học":
    - /url: /admin/course-proposals
    - img "file-done"
    - text: Duyệt đề xuất khóa học
  - link "book Lớp học":
    - /url: /admin/classes
    - img "book"
    - text: Lớp học
  - text: HỌC BỔNG
  - link "safety-certificate Chiến dịch":
    - /url: /admin/campaigns
    - img "safety-certificate"
    - text: Chiến dịch
  - link "profile Hồ sơ ứng tuyển":
    - /url: /admin/scholarship-applications
    - img "profile"
    - text: Hồ sơ ứng tuyển
  - link "team Đối tác xác minh":
    - /url: /admin/verification-organizations
    - img "team"
    - text: Đối tác xác minh
  - text: TÀI CHÍNH & ĐỐI SOÁT
  - link "bar-chart Tổng quan tài chính":
    - /url: /admin/finance-overview
    - img "bar-chart"
    - text: Tổng quan tài chính
  - link "file-text Lịch sử giao dịch":
    - /url: /admin/transactions
    - img "file-text"
    - text: Lịch sử giao dịch
  - link "audit Hàng đợi đối soát":
    - /url: /admin/reconciliations
    - img "audit"
    - text: Hàng đợi đối soát
  - link "cloud-sync Giám sát giao dịch":
    - /url: /admin/bank-events
    - img "cloud-sync"
    - text: Giám sát giao dịch
  - link "wallet Thanh toán học phí":
    - /url: /admin/payments
    - img "wallet"
    - text: Thanh toán học phí
  - link "pay-circle Rút tiền giáo viên":
    - /url: /admin/payouts
    - img "pay-circle"
    - text: Rút tiền giáo viên
  - link "audit Quản lý hoàn tiền":
    - /url: /admin/refunds
    - img "audit"
    - text: Quản lý hoàn tiền
  - text: VẬN HÀNH
  - link "customer-service Khiếu nại":
    - /url: /admin/reports
    - img "customer-service"
    - text: Khiếu nại
  - link "file-done Điều chỉnh điểm danh":
    - /url: /admin/attendance-corrections
    - img "file-done"
    - text: Điều chỉnh điểm danh
  - link "comment Đánh giá & Bình luận":
    - /url: /admin/reviews
    - img "comment"
    - text: Đánh giá & Bình luận
  - link "bell Thông báo":
    - /url: /admin/notifications
    - img "bell"
    - text: Thông báo
  - link "delete Thùng rác":
    - /url: /admin/trash
    - img "delete"
    - text: Thùng rác
  - img "user"
  - paragraph: Admin Edunity
  - paragraph: admin@edunity.test
  - button "logout":
    - img "logout"
- banner:
  - button "menu-fold":
    - img "menu-fold"
  - img "safety-certificate"
  - text: / Trung tâm Quản trị Edunity
  - img "search"
  - textbox "Tìm kiếm nhanh..."
  - text: Ctrl+K Operational
  - button "bell":
    - img "bell"
  - img "user"
  - text: Admin Edunity Quản trị viên
  - img "down"
- main:
  - navigation:
    - list:
      - listitem:
        - link "home Tổng quan":
          - /url: /admin
          - img "home"
          - text: Tổng quan
      - listitem: Đối tác xác minh hồ sơ học bổng
  - img "bank"
  - heading "Đối tác xác minh hồ sơ học bổng" [level=1]
  - paragraph: Quản lý mạng lưới các cơ quan chính quyền địa phương, trường học, hội khuyến học tham gia xác minh độc lập hồ sơ học sinh.
  - button "reload Làm mới":
    - img "reload"
    - text: Làm mới
  - button "plus Thêm đối tác mới":
    - img "plus"
    - text: Thêm đối tác mới
  - text: Tổng đối tác
  - img "bank"
  - text: 1 Đang hoạt động
  - img "check-circle"
  - text: 1 Chờ xử lý
  - img "clock-circle"
  - text: 0 Ngừng hoạt động
  - img "stop"
  - text: "0"
  - img "filter"
  - text: Bộ lọc Tìm kiếm đối tác
  - img "search"
  - textbox "Tên đối tác, người phụ trách, email..."
  - text: Trạng thái Tất cả trạng thái
  - combobox
  - img "down"
  - text: Loại hình tổ chức Tất cả loại hình
  - combobox
  - img "down"
  - text: Tỉnh / Thành phố
  - textbox "Mã hoặc tên tỉnh..."
  - button "Xóa bộ lọc" [disabled]
  - table:
    - rowgroup:
      - row "Tên đối tác Người phụ trách Nhân sự Hồ sơ được giao Trạng thái Thao tác":
        - columnheader "Tên đối tác"
        - columnheader "Người phụ trách"
        - columnheader "Nhân sự"
        - columnheader "Hồ sơ được giao"
        - columnheader "Trạng thái"
        - columnheader "Thao tác"
    - rowgroup:
      - row "UBND Phường Bến Nghé Chính quyền địa phương (UBND) Nguyễn Văn Đại Diện 028.3822.0000 team 3 nhân sự 1 quản lý · 2 chuyên viên file-done 0 hồ sơ 0 hoàn thành · 0 đang xử lý Đang hoạt động eye pause-circle":
        - cell "UBND Phường Bến Nghé Chính quyền địa phương (UBND)":
          - link "UBND Phường Bến Nghé":
            - /url: /admin/verification-organizations/org-mock-01
          - text: Chính quyền địa phương (UBND)
        - cell "Nguyễn Văn Đại Diện 028.3822.0000"
        - cell "team 3 nhân sự 1 quản lý · 2 chuyên viên":
          - img "team"
          - text: 3 nhân sự 1 quản lý · 2 chuyên viên
        - cell "file-done 0 hồ sơ 0 hoàn thành · 0 đang xử lý":
          - img "file-done"
          - text: 0 hồ sơ 0 hoàn thành · 0 đang xử lý
        - cell "Đang hoạt động"
        - cell "eye pause-circle":
          - button "eye":
            - img "eye"
          - button "pause-circle":
            - img "pause-circle"
  - list:
    - listitem: Tổng số 1 đối tác
    - listitem "Trang Trước":
      - button "left" [disabled]:
        - img "left"
    - listitem "1"
    - listitem "Trang Kế":
      - button "right" [disabled]:
        - img "right"
    - listitem:
      - text: 10 / trang
      - combobox "kích thước trang"
      - img "down"
```

# Test source

```ts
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
  241 |     await page.goto("/admin/verification-organizations");
  242 | 
  243 |     // Header title and descriptions
  244 |     await expect(page.locator("h1")).toContainText("Đối tác xác minh");
  245 |     await expect(page.getByText("UBND Phường Bến Nghé")).toBeVisible();
> 246 |     await expect(page.getByText("VO-202611-001")).toBeVisible();
      |                                                   ^ Error: expect(locator).toBeVisible() failed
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
```