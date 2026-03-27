#!/usr/bin/env node

/**
 * 微信公众号 API CLI 工具
 * 自动从 config/public-apis.ts 读取 API 定义
 * 从本地 KV 存储读取微信 cookies 进行认证
 *
 * 用法:
 *   node scripts/wechat-api.ts --help              # 显示所有可用命令
 *   node scripts/wechat-api.ts <command> [args...] # 执行指定命令
 *   node scripts/wechat-api.ts get-auth-key        # 从 KV 存储获取 auth-key
 *
 * 示例:
 *   node scripts/wechat-api.ts search 微信派 0 5
 *   node scripts/wechat-api.ts articles MzA3NzAyMzMyMA== 0 10
 *   node scripts/wechat-api.ts content "https://mp.weixin.qq.com/s/xxx" markdown
 *   node scripts/wechat-api.ts search 微信派 0 5 --auth-key your-auth-key-here
 *
 * 注意: 使用前需要先启动开发服务器
 *   yarn dev
 *   # 然后在浏览器中访问 http://localhost:3000 并登录
 */

import { readFileSync, existsSync, statSync, readdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 懒加载 fs 模块（避免 TypeScript 编译问题）
const fs = {
  readFileSync: readFileSync,
  existsSync: existsSync,
  statSync: statSync,
  readdirSync: readdirSync
};

// 读取 config/public-apis.ts 内容
const configPath = join(__dirname, '..', 'config', 'public-apis.ts');
const configContent = fs.readFileSync(configPath, 'utf-8');

// 简单的字符串解析函数
function extractStringValue(content: string, prefix: string): string | null {
  const regex = new RegExp(`${prefix}\\s*:\\s*'([^']*)'`);
  const match = content.match(regex);
  return match ? match[1].trim() : null;
}

function extractBooleanValue(content: string, prefix: string): boolean {
  const regex = new RegExp(`${prefix}\\s*:\\s*(true|false)`);
  const match = content.match(regex);
  return match ? match[1] === 'true' : false;
}

function extractStringValueWithDefault(content: string, prefix: string): string {
  const regex = new RegExp(`${prefix}\\s*:\\s*'([^']*)'`);
  const match = content.match(regex);
  return match ? match[1] : '';
}

// 提取所有 API 块
function extractApiBlocks(content: string): any[] {
  const apis: any[] = [];

  // 使用正则表达式匹配每个 API 定义块
  const apiRegex = /{\s*name:\s*'([^']+)',\s*description:\s*'([^']+)',\s*url:\s*'([^']+)',\s*method:\s*'(\w+)',/g;

  let match;
  while ((match = apiRegex.exec(content)) !== null) {
    apis.push({
      name: match[1].trim(),
      description: match[2].trim(),
      url: match[3].trim(),
      method: match[4].trim()
    });
  }

  return apis;
}

// 获取 API 的参数
function getApiParams(apiName: string, content: string): any[] {
  const apiPattern = new RegExp(`name:\\s*'${apiName}'.*?params:\\s*\\[([^\\]]+)\\]`, 's');
  const match = content.match(apiPattern);

  if (!match) return [];

  const paramsStr = match[1];
  const params: any[] = [];

  // 分割参数对象
  const paramObjects = paramsStr.match(/{[^}]+}/g);
  if (paramObjects) {
    for (const obj of paramObjects) {
      const name = extractStringValueWithDefault(obj, "name");
      const location = extractStringValueWithDefault(obj, "location");
      const required = extractBooleanValue(obj, "required");
      const defaultVal = extractStringValueWithDefault(obj, "default");

      if (name && location) {
        params.push({
          name,
          required,
          location,
          default: defaultVal !== 'N/A' ? defaultVal : undefined
        });
      }
    }
  }

  return params;
}

// 名称到命令名的映射
const nameToCmd: Record<string, string> = {
  '根据关键字搜索公众号': 'search',
  '根据文章链接搜索公众号': 'searchByUrl',
  '获取文章列表': 'articles',
  '获取文章内容': 'content',
  '查询公众号主体信息 (authorinfo)': 'info',
  // '查询公众号详细信息 (aboutbiz)': 'detail', // 已跳过 - x-wechat-key 密钥过期问题
  '搜索并抓取公众号文章': 'fetch',
  '查询任务进度': 'taskStatus',
  '获取公众号文章链接列表': 'articleLinks',
  '异步更新所有公众号文章': 'updateAll',
  '获取已添加公众号列表': 'listAccounts',
  '获取公众号最新文章链接': 'latestArticles',
  '获取文章内容和阅读量': 'articleDetail',
};

// 获取命令名
function getCommandName(apiName: string): string {
  return nameToCmd[apiName] || 'unknown';
}

// 过滤并转换 API
function transformApis(apis: any[], content: string): any[] {
  return apis.map(api => {
    const cmdName = getCommandName(api.name);
    const params = getApiParams(api.name, content);

    // 只保留 query 类型的参数（URL 查询参数）
    const queryParams = params.filter(p => p.location === 'query');

    return {
      name: cmdName,
      description: api.description,
      endpoint: api.url,
      method: api.method,
      params: queryParams
    };
  }).filter(a => a.name !== 'unknown');
}

// API 配置（从 config/public-apis.ts 动态加载）
const rawApis = extractApiBlocks(configContent);
const apis = transformApis(rawApis, configContent);

const BASE_URL = process.env.WECHAT_API_BASE_URL || 'http://localhost:3000';

/**
 * 从服务端 KV 存储读取微信 cookies
 * KV 存储的结构是: cookie:{uuid} -> { token, cookies[] }
 */
function getCookieFromKvStore(): { token: string | null, cookieStr: string | null, authKey: string | null } {
  const kvBase = process.env.NITRO_KV_BASE || '.data/kv';
  const kvCookieDir = join(__dirname, '..', kvBase, 'cookie');

  if (!fs.existsSync(kvCookieDir)) {
    return { token: null, cookieStr: null, authKey: null };
  }

  const files = fs.readdirSync(kvCookieDir);
  if (files.length === 0) {
    return { token: null, cookieStr: null, authKey: null };
  }

  // 找到最新的 cookie 文件
  let latestFile = files[0];
  let latestTime = fs.statSync(join(kvCookieDir, latestFile)).mtime;

  for (const file of files) {
    const filePath = join(kvCookieDir, file);
    const mtime = fs.statSync(filePath).mtime;
    if (mtime > latestTime) {
      latestTime = mtime;
      latestFile = file;
    }
  }

  // 解析 cookie 文件
  try {
    const filePath = join(kvCookieDir, latestFile);
    const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

    // 验证必需字段
    if (!data || !Array.isArray(data.cookies)) {
      console.error('读取 KV cookie 文件失败: 文件格式不正确');
      return { token: null, cookieStr: null, authKey: null };
    }

    // 格式化 cookie 字符串，过滤掉 EXPIRED 和 auth-key
    const cookieStr = data.cookies
      .filter((c: any) => c.value && c.value !== 'EXPIRED' && c.name !== 'auth-key')
      .map((c: any) => `${c.name}=${c.value}`)
      .join('; ');

    // 获取 auth-key（文件名就是 auth-key）
    const authKey = latestFile;

    return {
      token: data.token || null,
      cookieStr: cookieStr || null,
      authKey: authKey || null
    };
  } catch (error: any) {
    console.error(`读取 KV cookie 文件失败: ${error.message}`);
    return { token: null, cookieStr: null, authKey: null };
  }
}

/**
 * 获取 KV 存储中的 auth-key 列表
 */
function getAuthKeysFromKvStore(): string[] {
  const kvBase = process.env.NITRO_KV_BASE || '.data/kv';
  const kvCookieDir = join(__dirname, '..', kvBase, 'cookie');

  if (!fs.existsSync(kvCookieDir)) {
    return [];
  }

  return fs.readdirSync(kvCookieDir);
}

/**
 * 从浏览器读取 auth-key
 * 仅作为备用方案，实际使用中可能需要手动输入
 */
async function getAuthKeyFromBrowser(): Promise<string | null> {
  const platform = process.platform;

  if (platform === 'darwin') {
    // macOS - 尝试使用 osascript 读取 Chrome cookie
    try {
      const script = `
        use AppleScript version "2.4"
        use scripting additions

        -- 读取 Chrome cookie 文件
        set cookieFile to "-library/Application Support/Google/Chrome/Default/Cookies"
        set home to POSIX path of (path to home folder)
        set fullPath to home & cookieFile

        if (do shell script "test -f " & quoted form of fullPath) is "" then
            -- Cookie 文件存在，尝试读取
            do shell script "sqlite3 " & quoted form of fullPath & " \\\"SELECT value FROM cookies WHERE host_key='localhost' AND name='auth-key' LIMIT 1\\\" 2>/dev/null"
        else
            error "Cookie file not found"
        end if
      `;
      // 这个方法可能无法工作，因为 Chrome cookie 是加密的
      return null;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * 生成命令帮助信息
 */
function generateHelp() {
  const lines = [
    '微信公众号 API CLI 工具',
    '',
    '用法:',
    '  node scripts/wechat-api.ts --help              显示此帮助信息',
    '  node scripts/wechat-api.ts <command> [args...] 执行指定命令',
    '',
    '可用命令:',
  ];

  for (const api of apis) {
    const paramStr = api.params.length > 0
      ? api.params.map(p => `<${p.name}${p.required ? '' : '?'}>`).join(' ')
      : '';
    lines.push(`  ${api.name.padEnd(15)} ${api.description}${paramStr ? '  参数: ' + paramStr : ''}`);
  }

  lines.push('');
  lines.push('辅助命令:');
  lines.push('  get-auth-keys    显示 KV 存储中的所有 auth-key');
  lines.push('  list-accounts    获取已添加的公众号列表');
  lines.push('');
  lines.push('认证:');
  lines.push('  CLI 工具会自动从本地 KV 存储读取微信 cookies 进行认证');
  lines.push('  如果您看到"认证信息无效"错误，请:');
  lines.push('  1. 刷新浏览器页面并重新扫码登录微信公众号');
  lines.push('  2. 等待几秒让服务端同步 cookies 到本地存储');
  lines.push('  3. 检查 .data/kv/cookie/ 目录下是否有新的 cookie 文件');
  lines.push('  4. 运行 "node scripts/wechat-api.ts get-auth-keys" 查看 auth-key 列表');
  lines.push('');
  lines.push('参数:');
  lines.push('  --auth-key <key>  手动指定 auth-key 进行认证');
  lines.push('');
  lines.push('环境变量:');
  lines.push('  WECHAT_API_BASE_URL  API 基础地址（默认: http://localhost:3000）');
  lines.push('');
  lines.push('示例:');
  lines.push('  node scripts/wechat-api.ts search 微信派 0 5');
  lines.push('  node scripts/wechat-api.ts articles MzA3NzAyMzMyMA== 0 10');
  lines.push('  node scripts/wechat-api.ts content "https://mp.weixin.qq.com/s/xxx" markdown');
  lines.push('  node scripts/wechat-api.ts get-auth-keys');
  lines.push('  node scripts/wechat-api.ts list-accounts');
  lines.push('  node scripts/wechat-api.ts latestArticles MzA3NzAyMzMyMA== 10');
  lines.push('  node scripts/wechat-api.ts articleDetail "https://mp.weixin.qq.com/s/xxx"');

  return lines.join('\n');
}

/**
 * 构建请求 URL
 */
function buildUrl(api: any, args: string[]) {
  const query = new URLSearchParams();

  for (let i = 0; i < api.params.length; i++) {
    const param = api.params[i];
    const value = args[i];

    if (value === undefined || value === null) {
      if (param.required) {
        throw new Error(`缺少必需参数: ${param.name}`);
      }
      if (param.default !== undefined) {
        continue;
      }
      continue;
    }

    query.set(param.name, String(value));
  }

  return `${BASE_URL}${api.endpoint}${query.toString() ? '?' + query.toString() : ''}`;
}

/**
 * 显示 auth-key 列表
 */
function showAuthKeys() {
  const authKeys = getAuthKeysFromKvStore();
  const kvBase = process.env.NITRO_KV_BASE || '.data/kv';
  const kvCookieDir = join(__dirname, '..', kvBase, 'cookie');

  console.log('=== KV 存储中的 auth-key 列表 ===');
  console.log(`目录: ${kvCookieDir}`);
  console.log(`共找到 ${authKeys.length} 个 auth-key:\n`);

  for (const authKey of authKeys) {
    console.log(`  ${authKey}`);
  }

  console.log('\n使用方法:');
  console.log('  1. 打开浏览器开发者工具 (F12)');
  console.log('  2. 进入 Application -> Cookies -> http://localhost:3000');
  console.log('  3. 复制 auth-key 的值（应该与上面列表中的一个匹配）');
  console.log('  4. 使用 --auth-key 参数传递给 CLI: --auth-key <auth-key-value>');
}

/**
 * 发送请求
 */
async function sendRequest(api: any, args: string[], authKey?: string) {
  const url = buildUrl(api, args);

  const options: RequestInit = {
    method: api.method,
    credentials: 'include',
  };

  // 从 KV 存储自动读取微信 cookies
  let { cookieStr, token, authKey: kvAuthKey } = getCookieFromKvStore();

  // 如果没有 KV cookie 但提供了 auth-key，尝试直接使用
  if (!cookieStr && authKey) {
    // 从 KV 中查找这个 auth-key 对应的 cookies
    const kvBase = process.env.NITRO_KV_BASE || '.data/kv';
    const kvCookieDir = join(__dirname, '..', kvBase, 'cookie');
    const cookieFile = join(kvCookieDir, authKey);

    if (fs.existsSync(cookieFile)) {
      try {
        const data = JSON.parse(fs.readFileSync(cookieFile, 'utf-8'));
        cookieStr = data.cookies
          .filter((c: any) => c.value && c.value !== 'EXPIRED' && c.name !== 'auth-key')
          .map((c: any) => `${c.name}=${c.value}`)
          .join('; ');
        token = data.token || null;
        kvAuthKey = authKey;
        console.log(`使用提供的 auth-key: ${authKey.substring(0, 8)}...`);
      } catch (error) {
        console.warn(`读取 auth-key 对应的 cookie 文件失败: ${error.message}`);
      }
    } else {
      console.warn(`警告: KV 存储中未找到 auth-key: ${authKey}`);
    }
  }

  console.log('=== 请求信息 ===');
  console.log(`请求 URL: ${url}`);
  console.log(`请求方法: ${api.method}`);

  if (cookieStr) {
    options.headers = {
      ...(options.headers as Record<string, string>),
      'Cookie': cookieStr,
    };
    const cookieCount = cookieStr.split(';').length;
    console.log(`已读取 ${cookieCount} 个微信 cookies`);
  } else {
    console.warn('警告: 未找到微信 cookies');
    console.warn('');
    console.warn('可能的原因:');
    console.warn('  1. 还未在浏览器中登录');
    console.warn('  2. 登录已过期');
    console.warn('  3. KV 存储已被清除');
    console.warn('');
    console.warn('解决方法:');
    console.warn('  1. 刷新浏览器并重新访问 http://localhost:3000');
    console.warn('  2. 扫码登录微信公众号平台');
    console.warn('  3. 等待几秒后，检查 .data/kv/cookie/ 目录');
    console.warn('  4. 运行 "node scripts/wechat-api.ts get-auth-keys" 查看 auth-key 列表');
    console.warn('');
    console.warn('当前 KV 存储状态:');
    const kvBase = process.env.NITRO_KV_BASE || '.data/kv';
    const kvCookieDir = join(__dirname, '..', kvBase, 'cookie');
    if (fs.existsSync(kvCookieDir)) {
      const files = fs.readdirSync(kvCookieDir);
      if (files.length > 0) {
        console.warn(`  KV cookie 目录存在，共有 ${files.length} 个文件:`);
        files.forEach(f => console.warn(`    - ${f}`));
      } else {
        console.warn('  KV cookie 目录存在，但为空');
      }
    } else {
      console.warn(`  KV cookie 目录不存在: ${kvCookieDir}`);
    }
  }

  if (token) {
    console.log('Token: [已设置]');
  }

  // 添加 auth-key cookie 到请求中
  if (kvAuthKey) {
    console.log('Auth-Key: [已设置]');
    // 设置 auth-key cookie
    const currentCookies = options.headers?.['Cookie'] as string;
    const authKeyCookie = `auth-key=${kvAuthKey}`;
    const cookieHeader = currentCookies ? `${currentCookies}; ${authKeyCookie}` : authKeyCookie;
    options.headers = {
      ...(options.headers as Record<string, string>),
      'Cookie': cookieHeader,
    };
  }

  if (api.method === 'POST' && args.length > 0) {
    const body: Record<string, any> = {};
    for (let i = 0; i < api.params.length; i++) {
      const param = api.params[i];
      const value = args[i];
      if (value !== undefined && value !== null) {
        body[param.name] = value;
      }
    }
    if (Object.keys(body).length > 0) {
      options.headers = {
        ...(options.headers as Record<string, string>),
        'Content-Type': 'application/json',
      };
      options.body = JSON.stringify(body);
      console.log(`请求 Body: ${JSON.stringify(body)}`);
    }
  }

  console.log('\n正在发送请求...');

  try {
    const response = await fetch(url, options);

    console.log(`响应状态: ${response.status} ${response.statusText}`);

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    // 检查响应类型
    const contentType = response.headers.get('content-type');
    if (contentType?.includes('application/json')) {
      return await response.json();
    } else {
      return await response.text();
    }
  } catch (error) {
    return { error: error.message, url };
  }
}

/**
 * 解析命令行参数
 */
function parseArgs(args: string[]) {
  if (args.length === 0) {
    return { help: true };
  }

  const cmd = args[0];
  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    return { help: true };
  }

  // 辅助命令
  if (cmd === 'get-auth-keys') {
    return { showAuthKeys: true };
  }
  if (cmd === 'list-accounts') {
    return { listAccounts: true };
  }
  if (cmd === 'latestArticles') {
    return { latestArticles: true };
  }
  if (cmd === 'articleDetail') {
    return { articleDetail: true, args: args.slice(1) };
  }

  // 查找命令
  const api = apis.find(a => a.name === cmd);
  if (!api) {
    return { error: `未知命令: ${cmd}` };
  }

  return { cmd: api, args: args.slice(1) };
}

/**
 * 主函数
 */
async function main() {
  const args = process.argv.slice(2);
  const result = parseArgs(args);

  if (result.showAuthKeys) {
    showAuthKeys();
    process.exit(0);
  }

  if (result.listAccounts) {
    await handleListAccounts();
    process.exit(0);
  }

  if (result.latestArticles) {
    await handleLatestArticles(result.args);
    process.exit(0);
  }

  if (result.articleDetail) {
    await handleArticleDetail(result.args);
    process.exit(0);
  }

  if (result.help) {
    console.log(generateHelp());
    process.exit(0);
  }

  if (result.error) {
    console.error(result.error);
    console.error('\n运行 "node scripts/wechat-api.ts --help" 查看可用命令');
    process.exit(1);
  }

  // 获取手动指定的 auth-key
  const manualAuthKeyIndex = args.indexOf('--auth-key');
  const manualAuthKey = manualAuthKeyIndex >= 0 && manualAuthKeyIndex < args.length - 1
    ? args[manualAuthKeyIndex + 1]
    : undefined;

  // 执行命令
  try {
    const response = await sendRequest(result.cmd, result.args, manualAuthKey);
    console.log('\n=== 响应结果 ===');
    console.log(JSON.stringify(response, null, 2));
  } catch (error) {
    console.error({ error: (error as Error).message });
    process.exit(1);
  }
}

/**
 * 处理 list-accounts 命令
 */
async function handleListAccounts() {
  const url = `${BASE_URL}/api/mp/getMyAccounts`;

  const options: RequestInit = {
    method: 'POST',
    credentials: 'include',
  };

  // 从 KV 存储自动读取微信 cookies
  let { cookieStr, authKey: kvAuthKey } = getCookieFromKvStore();

  if (cookieStr) {
    options.headers = {
      ...(options.headers as Record<string, string>),
      'Cookie': cookieStr,
    };
  }

  // 添加 auth-key cookie
  if (kvAuthKey) {
    const currentCookies = options.headers?.['Cookie'] as string;
    const authKeyCookie = `auth-key=${kvAuthKey}`;
    const cookieHeader = currentCookies ? `${currentCookies}; ${authKeyCookie}` : authKeyCookie;
    options.headers = {
      ...(options.headers as Record<string, string>),
      'Cookie': cookieHeader,
    };
  }

  try {
    console.log('正在获取已添加的公众号列表...');
    const response = await fetch(url, options);

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const data = await response.json();
    console.log(JSON.stringify(data, null, 2));
  } catch (error) {
    console.error({ error: (error as Error).message });
    process.exit(1);
  }
}

/**
 * 处理 latestArticles 命令
 */
async function handleLatestArticles(args: string[]) {
  if (args.length < 1) {
    console.error('错误: 缺少必需参数');
    console.error('用法: node scripts/wechat-api.ts latestArticles <fakeid> [count]');
    process.exit(1);
  }

  const fakeid = args[0];
  const count = args.length > 1 ? parseInt(args[1]) : 10;

  const url = `${BASE_URL}/api/mp/getLatestArticles`;

  const options: RequestInit = {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fakeid, count }),
  };

  // 从 KV 存储自动读取微信 cookies
  let { cookieStr, authKey: kvAuthKey } = getCookieFromKvStore();

  if (cookieStr) {
    options.headers['Cookie'] = cookieStr;
  }

  // 添加 auth-key cookie
  if (kvAuthKey) {
    const currentCookies = options.headers['Cookie'] as string;
    const authKeyCookie = `auth-key=${kvAuthKey}`;
    options.headers['Cookie'] = currentCookies ? `${currentCookies}; ${authKeyCookie}` : authKeyCookie;
  }

  try {
    console.log(`正在获取公众号 ${fakeid} 的最新 ${count} 篇文章链接...`);
    const response = await fetch(url, options);

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const data = await response.json();
    console.log(JSON.stringify(data, null, 2));
  } catch (error) {
    console.error({ error: (error as Error).message });
    process.exit(1);
  }
}

/**
 * 处理 articleDetail 命令
 * 获取文章内容和阅读量
 */
async function handleArticleDetail(args: string[]) {
  if (args.length < 1) {
    console.error('错误: 缺少必需参数');
    console.error('用法: node scripts/wechat-api.ts articleDetail <url>');
    process.exit(1);
  }

  const url = args[0];
  const encodedUrl = encodeURIComponent(url);

  const options: RequestInit = {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ url: encodedUrl }),
  };

  // 从 KV 存储自动读取微信 cookies
  let { cookieStr, authKey: kvAuthKey } = getCookieFromKvStore();

  if (cookieStr) {
    options.headers['Cookie'] = cookieStr;
  }

  // 添加 auth-key cookie
  if (kvAuthKey) {
    const currentCookies = options.headers['Cookie'] as string;
    const authKeyCookie = `auth-key=${kvAuthKey}`;
    options.headers['Cookie'] = currentCookies ? `${currentCookies}; ${authKeyCookie}` : authKeyCookie;
  }

  try {
    console.log(`正在获取文章内容和阅读量: ${url}`);
    const response = await fetch(`${BASE_URL}/api/mp/getArticleContent`, options);

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const data = await response.json();
    console.log(JSON.stringify(data, null, 2));
  } catch (error) {
    console.error({ error: (error as Error).message });
    process.exit(1);
  }
}

main();
