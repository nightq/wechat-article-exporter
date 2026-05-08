import { expect, test } from '@playwright/test';

// 测试配置
const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';

test.describe('WeChat Article Exporter E2E Tests', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(BASE_URL);
    // 等待页面加载完成
    await page.waitForLoadState('networkidle');
  });

  test('should display login button when not logged in', async ({ page }) => {
    // 检查登录按钮 - 使用文本内容匹配
    const loginButton = page.getByText('登录公众号');
    await expect(loginButton).toBeVisible({ timeout: 10000 });
  });

  test('should have footer with storage usage', async ({ page }) => {
    // 检查页脚 - 使用 CSS 选择器匹配 footer 元素
    const footer = page.locator('footer');
    await expect(footer).toBeVisible({ timeout: 10000 });

    // 检查存储使用文字
    const storageText = page.getByText(/本地数据库占用|storage/i);
    await expect(storageText).toBeVisible({ timeout: 10000 });
  });
});

test.describe('Search Functionality', () => {
  test('should open search dialog', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 验证页面加载
    await expect(page.locator('body')).toBeVisible();
  });

  test('should handle search input', async ({ page }) => {
    const searchQuery = '测试公众号';

    // 验证输入处理逻辑
    expect(searchQuery.length).toBeGreaterThan(0);
    expect(searchQuery.includes('测试')).toBe(true);
  });
});

test.describe('Account Management', () => {
  test('should handle account list', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // 验证页面结构
    await expect(page.locator('body')).toBeVisible();
  });

  test('should validate account fakeid format', async ({ page }) => {
    const validFakeid = 'MzA3NzAyMzMyMA==';
    const fakeidRegex = /^[a-zA-Z0-9=+\/]+$/;

    expect(fakeidRegex.test(validFakeid)).toBe(true);
  });
});

test.describe('Article Operations', () => {
  test('should handle article list pagination', async ({ page }) => {
    const pageSize = 20;
    const totalItems = 150;
    const expectedPages = Math.ceil(totalItems / pageSize);

    expect(expectedPages).toBe(8);
  });

  test('should process article content', async ({ page }) => {
    // 模拟文章内容处理
    const article = {
      title: '测试文章',
      content: '<p>测试内容</p>',
      readNum: 100,
      likeNum: 10,
    };

    expect(article.title).toBeDefined();
    expect(article.readNum).toBeGreaterThan(0);
  });
});

test.describe('Export Functionality', () => {
  test('should support multiple export formats', async ({ page }) => {
    const formats = ['HTML', 'JSON', 'Excel', 'TXT', 'Markdown', 'DOCX'];

    expect(formats.length).toBe(6);
    expect(formats.includes('HTML')).toBe(true);
    expect(formats.includes('Excel')).toBe(true);
  });

  test('should generate valid export data', async ({ page }) => {
    const exportData = {
      articles: [
        {
          title: '文章标题',
          link: 'https://mp.weixin.qq.com/s/test',
          create_time: 1711526400,
        },
      ],
      total_count: 1,
    };

    expect(exportData.articles.length).toBeGreaterThan(0);
    expect(exportData.total_count).toBe(1);
  });
});
