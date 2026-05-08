#!/usr/bin/env node

/**
 * 微信公众号批量同步 - Playwright 浏览器自动化版本
 *
 * 功能:
 * 1. 连接到已打开的 Chrome (调试模式)
 * 2. 检查登录状态
 * 3. 执行 batchSync API
 * 4. 输出结构化日志，供 Hermes 监控
 *
 * 前置条件:
 * 1. Chrome 已以 --remote-debugging-port=9222 启动
 * 2. 已在浏览器中登录 http://localhost:3000
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

// 配置
const CONFIG = {
  chromeDebugPort: process.env.CHROME_DEBUG_PORT || 'http://localhost:9222',
  targetUrl: process.env.TARGET_URL || 'http://localhost:3000',
  syncCount: parseInt(process.env.SYNC_COUNT || '5'),
  timeout: parseInt(process.env.TIMEOUT || '30000'),
  logFile: process.env.LOG_FILE || path.join(__dirname, '..', 'logs', 'wechat-sync.log'),
};

// 确保日志目录存在
function ensureLogDir() {
  const logDir = path.dirname(CONFIG.logFile);
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }
}

// 结构化日志
function log(level, message, data = {}) {
  const timestamp = new Date().toISOString();
  const logEntry = {
    timestamp,
    level,
    message,
    ...data,
  };

  // 控制台输出
  const prefix = `[${timestamp}] [${level.toUpperCase()}]`;
  console.log(`${prefix} ${message}`, Object.keys(data).length > 0 ? JSON.stringify(data) : '');

  // 文件输出
  try {
    ensureLogDir();
    fs.appendFileSync(CONFIG.logFile, JSON.stringify(logEntry) + '\n');
  } catch (e) {
    // 静默处理日志写入失败
  }
}

// 主函数
async function main() {
  let browser = null;

  try {
    log('info', '开始执行微信公众号批量同步');

    // 1. 连接到 Chrome
    log('info', `正在连接 Chrome: ${CONFIG.chromeDebugPort}`);
    try {
      browser = await chromium.connectOverCDP(CONFIG.chromeDebugPort, {
        timeout: CONFIG.timeout,
      });
    } catch (e) {
      log('error', `连接 Chrome 失败: ${e.message}`);
      console.log('\n💡 请确保 Chrome 已以调试模式启动:');
      console.log(
        '   Mac: /Applications/Google\\ Chrome.app/Contents/MacOS/Google\\ Chrome --remote-debugging-port=9222'
      );
      console.log(
        '   Windows: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --remote-debugging-port=9222'
      );
      console.log('   Linux: google-chrome --remote-debugging-port=9222');
      process.exit(1);
    }

    log('info', '成功连接到 Chrome');

    // 2. 找到目标页面
    const defaultContext = browser.contexts()[0];
    const pages = await defaultContext.pages();
    const hostname = new URL(CONFIG.targetUrl).hostname;

    let page = pages.find(p => p.url().includes(hostname));

    if (!page) {
      log('warn', '未找到已打开的目标页面，正在新建页面');
      page = await defaultContext.newPage();
      await page.goto(CONFIG.targetUrl, { timeout: CONFIG.timeout });
    } else {
      const title = await page.title();
      log('info', `找到目标页面: ${title || page.url()}`);
      // 确保页面激活
      await page.bringToFront();
    }

    // 3. 检查登录状态
    log('info', '检查登录状态');
    const isLoggedIn = await page.evaluate(() => {
      // 检查是否有登录态的特征
      const hasAuthKey = document.cookie.includes('auth-key');
      const hasLogoutBtn = Array.from(document.querySelectorAll('button')).some(
        btn => btn.textContent.includes('退出') || btn.textContent.includes('logout')
      );
      return hasAuthKey || hasLogoutBtn;
    });

    if (!isLoggedIn) {
      log('error', '检测到未登录，请在浏览器中扫码登录微信公众号');
      // 截图保存，方便排查
      const screenshotPath = path.join(__dirname, '..', 'logs', 'not-logged-in.png');
      await page.screenshot({ path: screenshotPath });
      log('error', `已保存截图: ${screenshotPath}`);
      process.exit(2);
    }

    log('info', '登录状态验证通过');

    // 4. 执行批量同步
    log('info', `开始执行批量同步，每公众号获取 ${CONFIG.syncCount} 篇文章`);
    const result = await page.evaluate(async count => {
      try {
        return await $fetch('/api/mp/batchSync', {
          method: 'POST',
          body: {
            count: count,
            autoTrigger: true,
          },
        });
      } catch (e) {
        return {
          error: e.message,
          status: e.response?.status,
          errmsg: e.data?.errmsg,
        };
      }
    }, CONFIG.syncCount);

    // 5. 处理结果
    if (result.error) {
      log('error', `API 调用失败: ${result.error}`, {
        status: result.status,
        errmsg: result.errmsg,
      });
      const screenshotPath = path.join(__dirname, '..', 'logs', `sync-error-${Date.now()}.png`);
      await page.screenshot({ path: screenshotPath });
      process.exit(3);
    }

    if (result.ret !== 0) {
      log('error', `同步失败: ${result.errmsg || '未知错误'}`, result);
      process.exit(4);
    }

    log('info', '✅ 同步任务创建成功', {
      taskId: result.taskId,
      totalAccounts: result.total,
    });

    // 6. 输出 Hermes 友好的结果格式
    console.log('\n📊 执行结果:');
    console.log(`   任务ID: ${result.taskId}`);
    console.log(`   公众号数量: ${result.total}`);
    console.log(`   状态: 成功创建，后台异步执行中`);

    // 成功退出
    process.exit(0);
  } catch (error) {
    log('error', `执行异常: ${error.message}`, { stack: error.stack });
    process.exit(255);
  } finally {
    if (browser) {
      await browser.disconnect();
    }
  }
}

// 支持直接运行
if (require.main === module) {
  main();
}

module.exports = { main, CONFIG };
