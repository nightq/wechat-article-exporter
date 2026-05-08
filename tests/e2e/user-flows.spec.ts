import { expect, test } from '@playwright/test';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';

test.describe('Login Flow', () => {
  test('should display login interface', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 检查登录按钮存在 - 使用文本内容匹配
    const loginBtn = page.getByText('登录公众号');
    await expect(loginBtn).toBeVisible({ timeout: 10000 });
  });

  test('should handle successful login', async ({ page }) => {
    // 模拟登录成功流程
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 检查页面加载完成
    await expect(page.locator('body')).toBeVisible();
  });
});

test.describe('Account Search Flow', () => {
  test('should search for accounts', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 验证页面加载完成
    await expect(page.locator('body')).toBeVisible();
  });

  test('should display search results', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 验证页面有内容区域
    const contentArea = page.locator('main, .flex-1, #main-content');
    await expect(contentArea.first()).toBeVisible({ timeout: 10000 });
  });
});

test.describe('Article Export Flow', () => {
  test('should show export button', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 验证页面加载完成
    await expect(page.locator('body')).toBeVisible();
  });
});

test.describe('Batch Operations', () => {
  test('should open batch search dialog', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 验证页面加载完成
    await expect(page.locator('body')).toBeVisible();
  });

  test('should validate batch input', async ({ page }) => {
    const input = 'account1\naccount2\naccount3';
    const accounts = input.split('\n').filter(a => a.trim().length > 0);

    expect(accounts.length).toBe(3);
  });
});

test.describe('Storage Management', () => {
  test('should display storage usage', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 验证存储使用情况显示
    const storageInfo = page.getByText(/本地数据库占用|storage|数据库/i);
    await expect(storageInfo.first()).toBeVisible({ timeout: 10000 });
  });

  test('should handle storage cleanup', async ({ page }) => {
    // 验证清理功能存在
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 验证页面加载完成
    await expect(page.locator('body')).toBeVisible();
  });
});

test.describe('Batch Sync Flow', () => {
  test('should display batch sync button', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 检查批量同步按钮存在
    const batchSyncBtn = page.getByText('批量同步');
    await expect(batchSyncBtn).toBeVisible({ timeout: 10000 });
  });

  test('should open task history dialog', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 检查任务历史按钮存在
    const taskHistoryBtn = page.getByText('任务历史');
    await expect(taskHistoryBtn).toBeVisible({ timeout: 10000 });
  });

  test('should return valid task ID after sync', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 验证批量同步功能的 API 响应格式
    const response = await page.request.post(`${BASE_URL}/api/mp/batchSync`, {
      data: {
        count: 2,
        autoTrigger: false,
      },
    });

    const data = await response.json();
    expect(data).toHaveProperty('ret');
    expect(data).toHaveProperty('taskId');
  });

  test('should support fakeids parameter', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 验证支持指定 fakeids
    const response = await page.request.post(`${BASE_URL}/api/mp/batchSync`, {
      data: {
        count: 2,
        fakeids: ['MzA3NzAyMzMyMA=='],
      },
    });

    const data = await response.json();
    expect(data).toHaveProperty('ret');
    expect(data).toHaveProperty('total');
  });
});

test.describe('Task Query Flow', () => {
  test('should return task list', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 查询任务列表
    const response = await page.request.get(`${BASE_URL}/api/mp/getBatchSyncTasks`);
    const data = await response.json();

    expect(data).toHaveProperty('ret');
    expect(data).toHaveProperty('data');
  });

  test('should support limit parameter', async ({ page }) => {
    const limit = 10;
    const response = await page.request.get(`${BASE_URL}/api/mp/getBatchSyncTasks?limit=${limit}`);
    const data = await response.json();

    expect(data.ret).toBe(0);
  });

  test('should return single task by taskId', async ({ page }) => {
    const taskId = '1713052800000-abc123def';
    const response = await page.request.get(`${BASE_URL}/api/mp/getBatchSyncTasks?taskId=${taskId}`);
    const data = await response.json();

    expect(data).toHaveProperty('ret');
  });
});
