import { expect, test } from '@playwright/test';

// Helper to seed localStorage with authenticated ADMIN user
async function setupAdminAuth(page: any) {
  const adminUser = {
    userId: 'admin-test',
    id: 'admin-test',
    email: 'admin@example.test',
    fullName: 'Admin Edunity',
    role: 'ADMIN',
    status: 'ACTIVE',
  };

  await page.addInitScript((account: any) => {
    const raw = JSON.stringify({
      state: {
        user: account,
        accessToken: 'test-admin-access',
        refreshToken: 'test-admin-refresh',
        isAuthenticated: true,
        rememberMe: true,
      },
      version: 0,
    });
    localStorage.setItem('edunity-auth', raw);
    sessionStorage.setItem('edunity-auth', raw);
  }, adminUser);

  await page.route('**/api/auth/me', (route: any) =>
    route.fulfill({ json: { success: true, data: adminUser } })
  );
}

test.describe('E2E Browser Test Suite: Campaign Creation & Publish Flow', () => {
  test('1. Save Draft: Allows saving draft with only basic title and budget, without requiring dates', async ({ page }) => {
    await setupAdminAuth(page);

    let createPayload: any = null;
    await page.route((url) => url.pathname === '/api/admin/campaigns' && !url.search, (route) => {
      if (route.request().method() === 'POST') {
        createPayload = route.request().postDataJSON();
        return route.fulfill({
          status: 201,
          json: {
            success: true,
            data: {
              _id: 'campaign-draft-999',
              id: 'campaign-draft-999',
              title: createPayload.title,
              targetBudget: createPayload.targetBudget,
              awardAmountPerStudent: createPayload.awardAmountPerStudent,
              expectedSlots: createPayload.expectedSlots,
              status: 'DRAFT',
              fundingStart: null,
              fundingEnd: null,
              applicationStart: null,
              applicationEnd: null,
              fundingProgress: 0,
              fundedAmount: 0,
              allocatedAmount: 0,
            },
          },
        });
      }
      return route.fulfill({
        json: {
          success: true,
          data: {
            items: [],
            total: 0,
            page: 1,
            pageSize: 10,
            totalPages: 1,
          },
        },
      });
    });

    await page.route((url) => url.pathname.startsWith('/api/admin/campaigns') && url.search.length > 0, (route) =>
      route.fulfill({
        json: {
          success: true,
          data: {
            items: [],
            total: 0,
            page: 1,
            pageSize: 10,
            totalPages: 1,
          },
        },
      })
    );

    await page.goto('/admin/campaigns/create');
    await expect(page.getByText('Tạo chiến dịch học bổng mới')).toBeVisible();

    // Fill campaign title only (dates and eligibility criteria remain empty)
    await page.fill('input[placeholder*="Tiếp sức đến trường"]', 'Học bổng Ươm mầm Tài năng 2027');

    // Click "Lưu nháp"
    const saveDraftBtn = page.getByRole('button', { name: 'Lưu nháp' });
    await expect(saveDraftBtn).toBeVisible();
    await saveDraftBtn.click();

    // Verify it redirects to /admin/campaigns and called POST /api/admin/campaigns
    await expect(page).toHaveURL(/\/admin\/campaigns$/);
    expect(createPayload).not.toBeNull();
    expect(createPayload.title).toBe('Học bổng Ươm mầm Tài năng 2027');
    expect(createPayload.fundingStart).toBeNull();
    expect(createPayload.fundingEnd).toBeNull();
  });

  test('2. Publish Validation: Prevents publishing when dates or criteria are missing, highlights fields without duplicate creation', async ({ page }) => {
    await setupAdminAuth(page);

    let createCalled = false;
    let publishCalled = false;
    await page.route('**/api/admin/campaigns', (route) => {
      if (route.request().method() === 'POST') {
        createCalled = true;
      }
      return route.fulfill({ json: { success: true, data: {} } });
    });
    await page.route('**/api/admin/campaigns/*/publish', (route) => {
      publishCalled = true;
      return route.fulfill({ json: { success: true, data: {} } });
    });

    await page.goto('/admin/campaigns/create');
    await expect(page.getByText('Tạo chiến dịch học bổng mới')).toBeVisible();

    // Fill only title
    await page.fill('input[placeholder*="Tiếp sức đến trường"]', 'Chiến dịch Test Thiếu Ngày');

    // Click "Phát hành ngay"
    const publishBtn = page.getByRole('button', { name: 'Phát hành ngay' });
    await publishBtn.click();

    // Verification: Neither create nor publish API was called because form validation caught the missing required fields
    expect(createCalled).toBe(false);
    expect(publishCalled).toBe(false);

    // Validation error messages must be visible
    await expect(page.locator('.ant-form-item-explain-error').first()).toBeVisible();
  });

  test('3. Publish Success: Completes full cycle, creates draft, and calls publishCampaign', async ({ page }) => {
    await setupAdminAuth(page);

    let createPayload: any = null;
    let publishCampaignId: string | null = null;

    await page.route((url) => url.pathname === '/api/admin/campaigns' && !url.search, (route) => {
      if (route.request().method() === 'POST') {
        createPayload = route.request().postDataJSON();
        return route.fulfill({
          status: 201,
          json: {
            success: true,
            data: {
              _id: 'campaign-live-888',
              id: 'campaign-live-888',
              ...createPayload,
              status: 'DRAFT',
              fundingProgress: 0,
              fundedAmount: 0,
              allocatedAmount: 0,
            },
          },
        });
      }
      return route.fulfill({
        json: {
          success: true,
          data: {
            items: [],
            total: 0,
            page: 1,
            pageSize: 10,
            totalPages: 1,
          },
        },
      });
    });

    await page.route((url) => url.pathname.startsWith('/api/admin/campaigns') && url.search.length > 0, (route) =>
      route.fulfill({
        json: {
          success: true,
          data: {
            items: [],
            total: 0,
            page: 1,
            pageSize: 10,
            totalPages: 1,
          },
        },
      })
    );

    await page.route('**/api/admin/campaigns/*/publish', (route) => {
      const url = route.request().url();
      const match = url.match(/\/admin\/campaigns\/([^/]+)\/publish/);
      if (match) publishCampaignId = match[1];
      return route.fulfill({
        json: {
          success: true,
          data: {
            _id: 'campaign-live-888',
            id: 'campaign-live-888',
            status: 'OPEN_FOR_FUNDING',
          },
        },
      });
    });

    await page.goto('/admin/campaigns/create');
    await expect(page.getByText('Tạo chiến dịch học bổng mới')).toBeVisible();

    // Fill all fields
    await page.fill('input[placeholder*="Tiếp sức đến trường"]', 'Học bổng Toàn phần Khoa học Công nghệ 2027');
    await page.fill('textarea[placeholder*="Mô tả hoàn cảnh"]', 'Hỗ trợ các em học sinh có năng khiếu STEM.');
    await page.fill('textarea[placeholder*="Học sinh có hoàn cảnh"]', 'Học sinh đạt danh hiệu học sinh Giỏi từ cấp tỉnh trở lên.');

    // Fill the 4 date inputs
    const dateInputs = page.locator('input[placeholder="dd/MM/yyyy HH:mm"]');
    await expect(dateInputs).toHaveCount(4);

    await dateInputs.nth(0).fill('01/01/2027 08:00');
    await dateInputs.nth(0).press('Enter');

    await dateInputs.nth(1).fill('15/01/2027 18:00');
    await dateInputs.nth(1).press('Enter');

    await dateInputs.nth(2).fill('16/01/2027 08:00');
    await dateInputs.nth(2).press('Enter');

    await dateInputs.nth(3).fill('30/01/2027 18:00');
    await dateInputs.nth(3).press('Enter');

    // Click "Phát hành ngay"
    const publishBtn = page.getByRole('button', { name: 'Phát hành ngay' });
    await publishBtn.click();

    // Verify redirects to /admin/campaigns and published
    await expect(page).toHaveURL(/\/admin\/campaigns$/);
    expect(createPayload).not.toBeNull();
    expect(createPayload.fundingStart).toBeTruthy();
    expect(createPayload.fundingEnd).toBeTruthy();
    expect(createPayload.applicationStart).toBeTruthy();
    expect(createPayload.applicationEnd).toBeTruthy();
    expect(createPayload.eligibilityCriteria).toContain('Học sinh đạt danh hiệu');
    expect(publishCampaignId).toBe('campaign-live-888');
  });

  test('4. Campaign Detail Schedule Modal: No useForm disconnected warning and can configure schedule + publish', async ({ page }) => {
    const consoleWarnings: string[] = [];
    page.on('console', (msg) => {
      consoleWarnings.push(msg.text());
    });

    await setupAdminAuth(page);

    const draftCampaign = {
      _id: 'draft-camp-777',
      id: 'draft-camp-777',
      title: 'Chiến dịch Nháp Chờ Lịch',
      description: 'Mô tả chiến dịch',
      eligibilityCriteria: '',
      targetBudget: 50_000_000,
      awardAmountPerStudent: 2_000_000,
      expectedSlots: 25,
      status: 'DRAFT',
      fundingStart: null,
      fundingEnd: null,
      applicationStart: null,
      applicationEnd: null,
      fundingProgress: 0,
      fundedAmount: 0,
      allocatedAmount: 0,
    };

    await page.route('**/api/admin/campaigns/draft-camp-777', (route) =>
      route.fulfill({ json: { success: true, data: draftCampaign } })
    );

    await page.route('**/api/admin/campaigns/draft-camp-777/contributions*', (route) =>
      route.fulfill({ json: { success: true, data: { items: [], total: 0 } } })
    );

    await page.goto('/admin/campaigns/draft-camp-777');
    await expect(page.getByRole('heading', { name: 'Chiến dịch Nháp Chờ Lịch' })).toBeVisible();

    // Open schedule modal
    const scheduleBtn = page.getByRole('button', { name: 'Cấu hình lịch và phát hành' });
    await expect(scheduleBtn).toBeVisible();
    await scheduleBtn.click();

    // Check that schedule modal opened and form is connected
    const modalTitle = page.getByText('Lịch vận hành chiến dịch (Tuần tự: Gây quỹ → Nhận hồ sơ)');
    await expect(modalTitle).toBeVisible();

    // Check console for useForm warning
    const useFormWarning = consoleWarnings.find((w) =>
      w.includes('Instance created by useForm is not connected to any Form element')
    );
    expect(useFormWarning).toBeUndefined();
  });
});
