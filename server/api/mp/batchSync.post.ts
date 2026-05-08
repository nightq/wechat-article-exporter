/**
 * 批量同步所有公众号最新文章到内容库
 * ContentDB 主动调用的接口
 *
 * 请求方式: POST
 * 认证: API Key (在请求头 Authorization: Bearer {api_key})
 *
 * 请求参数:
 * {
 *   "count": 5,              // 每个公众号拉取的文章数量（默认5）
 *   "fakeids": [],           // 指定要同步的公众号 fakeid 列表（可选，不传则同步所有）
 *   "autoTrigger": false,    // 是否为自动触发（可选）
 *   "triggerTime": "09:00"   // 触发时间（可选）
 * }
 *
 * 响应:
 * {
 *   "ret": 0,
 *   "taskId": "1234567890-abc123",
 *   "total": 5,              // 总共处理的公众号数量
 *   "synced": 5,             // 成功同步数量
 *   "failed": 0,             // 失败数量
 *   "errmsg": ""             // 错误信息
 * }
 */

import type { H3Event } from 'h3';
import { getCookieFromStore, getTokenFromStore } from '~/server/utils/CookieStore';
import { saveLatestArticlesToKV } from '~/server/utils/latest-articles-kv';
import { logToFile } from '~/server/utils/log-file';
import { checkRateLimit, getRateLimitStatus } from '~/server/utils/rate-limiter';
import {
  addSyncTaskLog,
  addSyncTaskResult,
  createSyncTask,
  getSyncTask,
  updateSyncTask,
  updateTaskHeartbeat,
} from '~/server/utils/sync-task-kv';

// ===== 全局互斥锁：防止多个 batchSync 并发请求导致微信接口频率限制 =====
let batchSyncRunning = false;
let batchSyncQueue: Array<{
  event: H3Event;
  resolve: (value: any) => void;
}> = [];

/**
 * 将请求加入队列，等待前一个任务完成后串行执行
 */
function enqueueBatchSync(event: H3Event): Promise<any> {
  return new Promise(resolve => {
    batchSyncQueue.push({ event, resolve });
    console.log(`[batchSync] 请求已加入队列，当前队列长度: ${batchSyncQueue.length}`);
    logToFile(`[batchSync] 请求已加入队列，当前队列长度: ${batchSyncQueue.length}`);
    // 如果当前没有正在运行的任务，立即开始处理队列
    if (!batchSyncRunning) {
      processBatchSyncQueue();
    }
  });
}

/**
 * 串行处理队列中的请求
 */
async function processBatchSyncQueue(): Promise<void> {
  if (batchSyncQueue.length === 0) {
    batchSyncRunning = false;
    return;
  }

  batchSyncRunning = true;
  const next = batchSyncQueue.shift()!;

  try {
    const result = await handleBatchSync(next.event);
    next.resolve(result);
  } catch (e: any) {
    console.error('[batchSync] 队列任务执行异常:', e);
    logToFile(`[batchSync] 队列任务执行异常: ${String(e)}`);
    next.resolve({
      ret: -1,
      errmsg: `批量同步异常: ${e.message || '未知错误'}`,
    });
  }

  // 延迟 3 秒后处理下一个队列任务，避免微信接口频率限制
  const cooldownDelay = 3000 + Math.floor(Math.random() * 2000); // 3-5 秒
  console.log(`[batchSync] 当前任务完成，等待 ${cooldownDelay}ms 冷却期后处理下一个...`);
  logToFile(`[batchSync] 当前任务完成，等待 ${cooldownDelay}ms 冷却期后处理下一个...`);
  await new Promise(resolve => setTimeout(resolve, cooldownDelay));

  processBatchSyncQueue();
}

interface RequestBody {
  count?: number;
  fakeids?: string[];
  autoTrigger?: boolean;
  triggerTime?: string;
}

interface AccountInfo {
  fakeid: string;
  nickname: string;
  round_head_img?: string;
}

interface Article {
  title: string;
  link: string;
  digest?: string;
  author?: string;
  create_time?: number;
  update_time?: number;
  cover?: string;
  appmsgid?: number;
  itemidx?: number;
  is_deleted?: boolean;
}

// 获取客户端 IP
function getClientIp(event: H3Event): string {
  const forwardedFor = getHeader(event, 'x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0].trim();
  }
  const cfIp = getHeader(event, 'cf-connecting-ip');
  if (cfIp) {
    return cfIp;
  }
  return 'unknown';
}

// 验证 API Key
function validateApiKey(event: H3Event): boolean {
  const runtimeConfig = useRuntimeConfig();
  const apiKey = runtimeConfig.public.contentDBApiKey || '';

  // 如果没有配置 API Key，允许所有请求（用于本地开发）
  if (!apiKey) {
    return true;
  }

  // 检查是否有微信登录 cookie（已登录的用户跳过 API Key 验证）
  const cookies = getCookieFromStore(event);
  if (cookies) {
    return true;
  }

  // 外部调用需要 API Key 认证（支持两种 header）
  const authHeader = getHeader(event, 'Authorization') || '';
  const bearerToken = authHeader.replace('Bearer ', '').trim();
  const xApiKey = (getHeader(event, 'X-API-Key') || '').trim();

  return bearerToken === apiKey || xApiKey === apiKey;
}

// 获取所有已添加的公众号
async function getAllAccounts(event: H3Event): Promise<AccountInfo[]> {
  try {
    // 直接从 KV 存储获取公众号列表，不需要调用微信 API
    const { getAllInfo } = await import('~/server/kv/info');
    const accounts = await getAllInfo();

    return accounts.map((account: any) => ({
      fakeid: account.fakeid,
      nickname: account.nickname || account.name || '',
      round_head_img: account.round_head_img,
    }));
  } catch (e: any) {
    console.error('[getAllAccounts] 获取公众号列表失败:', e);
    throw e;
  }
}

// 根据 fakeids 过滤公众号
function filterAccountsByFakeids(accounts: AccountInfo[], fakeids?: string[]): AccountInfo[] {
  if (!fakeids || fakeids.length === 0) {
    return accounts;
  }
  return accounts.filter(account => fakeids.includes(account.fakeid));
}

// 获取公众号最新文章（最多 count 篇）
async function getLatestArticles(
  fakeid: string,
  nickname: string,
  token: string,
  cookies: string, // 关键修复：显式接收 cookies 字符串
  count: number = 5
): Promise<Article[]> {
  const articles: Article[] = [];
  const logPrefix = `[${nickname}]`;

  try {
    const result = await proxyMpRequest({
      event: undefined as any, // event 不再需要用于获取 cookie
      cookie: cookies, // 关键修复：显式传递 cookies
      method: 'GET',
      endpoint: 'https://mp.weixin.qq.com/cgi-bin/appmsgpublish',
      query: {
        sub: 'list',
        search_field: 'null',
        begin: 0,
        count: count,
        query: '',
        fakeid: fakeid,
        type: '101_1',
        free_publish_type: 1,
        sub_action: 'list_ex',
        token: token,
        lang: 'zh_CN',
        f: 'json',
        ajax: 1,
      },
      parseJson: true,
    });

    console.log(`${logPrefix} 收到响应:`, result ? 'exists' : 'null');
    console.log(`${logPrefix} 响应 base_resp:`, result?.base_resp);
    console.log(`${logPrefix} 响应 msg_list:`, result?.msg_list ? 'exists' : 'null');
    console.log(`${logPrefix} 响应 publish_page:`, result?.publish_page ? 'exists' : 'null');
    console.log(`${logPrefix} 响应所有字段:`, result ? Object.keys(result).join(', ') : 'null');
    logToFile(`${logPrefix} 收到响应: ${result ? 'exists' : 'null'}, base_resp=${JSON.stringify(result?.base_resp)}`);
    logToFile(`${logPrefix} 响应字段: ${result ? Object.keys(result).join(', ') : 'null'}`);

    // 统一获取 msgList，支持 msg_list 和 publish_page 两种格式
    let msgList: any[] = [];

    if (result && result.msg_list) {
      try {
        msgList = JSON.parse(result.msg_list);
        console.log(`${logPrefix} msg_list 解析成功, length:`, msgList.length);
        logToFile(`${logPrefix} msg_list 解析成功, length: ${msgList.length}`);
      } catch (e) {
        console.error(`${logPrefix} msg_list JSON 解析失败:`, e);
        logToFile(`${logPrefix} msg_list JSON 解析失败: ${String(e)}`);
      }
    } else if (result && result.publish_page) {
      // msg_list 为空，尝试使用 publish_page
      console.log(`${logPrefix} 未收到 msg_list，尝试使用 publish_page`);
      logToFile(`${logPrefix} 未收到 msg_list，尝试使用 publish_page`);
      logToFile(`${logPrefix} publish_page 类型: ${typeof result.publish_page}`);

      try {
        const publishPageData =
          typeof result.publish_page === 'string' ? JSON.parse(result.publish_page) : result.publish_page;

        console.log(`${logPrefix} publish_page 解析结果 keys:`, Object.keys(publishPageData).join(', '));
        logToFile(`${logPrefix} publish_page 解析 keys: ${Object.keys(publishPageData).join(', ')}`);

        // publish_page 可能包含 publish_list 字段
        if (publishPageData.publish_list) {
          msgList = Array.isArray(publishPageData.publish_list)
            ? publishPageData.publish_list
            : [publishPageData.publish_list];
          console.log(`${logPrefix} 从 publish_page.publish_list 获取文章, length:`, msgList.length);
          logToFile(`${logPrefix} 从 publish_page.publish_list 获取文章, length: ${msgList.length}`);
        } else if (publishPageData.list) {
          // 兼容其他可能的字段名
          msgList = Array.isArray(publishPageData.list) ? publishPageData.list : [publishPageData.list];
          console.log(`${logPrefix} 从 publish_page.list 获取文章, length:`, msgList.length);
          logToFile(`${logPrefix} 从 publish_page.list 获取文章, length: ${msgList.length}`);
        } else if (publishPageData.msg_list) {
          // 也可能是直接放在 msg_list 字段
          msgList = Array.isArray(publishPageData.msg_list) ? publishPageData.msg_list : [publishPageData.msg_list];
          console.log(`${logPrefix} 从 publish_page.msg_list 获取文章, length:`, msgList.length);
          logToFile(`${logPrefix} 从 publish_page.msg_list 获取文章, length: ${msgList.length}`);
        }
      } catch (e) {
        console.error(`${logPrefix} publish_page 解析失败:`, e);
        logToFile(`${logPrefix} publish_page 解析失败: ${String(e)}`);
      }
    } else {
      console.log(`${logPrefix} 错误: 未收到 msg_list 或 publish_page`);
      logToFile(`${logPrefix} 错误: 未收到 msg_list 或 publish_page`);
      logToFile(`${logPrefix} 可用字段: ${result ? Object.keys(result).join(', ') : 'null'}`);
    }

    if (msgList.length === 0) {
      console.log(`${logPrefix} 警告: msg_list 为空`);
      logToFile(`${logPrefix} 警告: msg_list 为空`);
      return [];
    }

    for (const item of msgList) {
      const publishInfo = item.publish_info ? JSON.parse(item.publish_info) : null;
      if (!publishInfo || !publishInfo.appmsgex) {
        continue;
      }

      for (const msg of publishInfo.appmsgex) {
        articles.push({
          title: msg.title,
          link: msg.link,
          digest: msg.digest,
          author: msg.author_name || msg.author,
          create_time: msg.create_time || msg.update_time,
          update_time: msg.update_time,
          cover: msg.cover,
          appmsgid: msg.appmsgid,
          itemidx: msg.itemidx,
          is_deleted: msg.is_deleted || false,
        });
      }
    }

    console.log(`${logPrefix} 获取文章完成:`, articles.length);
    logToFile(`${logPrefix} 获取文章完成: ${articles.length}`);
    return articles.slice(0, count);
  } catch (e: any) {
    console.error(`${logPrefix} 获取文章异常:`, e);
    logToFile(`${logPrefix} 获取文章异常: ${String(e)}`);
    return [];
  }
}

// 同步文章到内容库
async function syncArticlesToContentDB(
  fakeid: string,
  nickname: string,
  articles: Article[],
  count: number
): Promise<{ success: boolean; synced: number; results: any[] }> {
  const logPrefix = `[${nickname}]`;
  const runtimeConfig = useRuntimeConfig();
  const contentDBUrl = runtimeConfig.public.contentDBUrl || 'http://localhost:8080/api';
  const apiKey = runtimeConfig.public.contentDBApiKey || '';

  console.log(`${logPrefix} 开始同步到内容库:`, contentDBUrl);
  logToFile(`${logPrefix} 开始同步到内容库: ${contentDBUrl}`);

  const results: any[] = [];
  let syncSuccessCount = 0;

  // 串行同步每篇文章
  for (const article of articles) {
    try {
      const payload = {
        title: article.title,
        content: article.digest || '',
        summary: article.digest || '',
        author: article.author || '未知作者',
        originalUrl: article.link,
        originalPubTime: article.create_time
          ? new Date(article.create_time * 1000)
              .toLocaleString('zh-CN', {
                timeZone: 'Asia/Shanghai',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })
              .replace(/\//g, '-')
              .replace(',', '')
          : undefined,
        tags: ['微信公众号', nickname, article.author || '未知作者'],
        sourcePlatformId: '微信公众号',
        metadata: {
          author: article.author,
          cover: article.cover,
          appmsgid: article.appmsgid,
          itemidx: article.itemidx,
          create_time: article.create_time,
          update_time: article.update_time,
          upload_time: Date.now(),
          source_fakeid: fakeid,
          source_nickname: nickname,
          platform: 'wechat',
          platform_account_fakeid: fakeid,
          platform_account_nickname: nickname,
          is_deleted: article.is_deleted,
          link: article.link,
          sync_source: 'wechat_article_exporter',
          sync_timestamp: Date.now(),
          sync_version: '1.0',
        },
        status: 'published',
      };

      console.log(`${logPrefix} 同步文章: ${article.title.substring(0, 30)}...`);
      logToFile(`${logPrefix} 同步文章: ${article.title}`);

      const headers: HeadersInit = {
        'Content-Type': 'application/json',
      };

      if (apiKey) {
        headers['X-API-Key'] = apiKey;
      }

      const response = await $fetch<any>(`${contentDBUrl}/data`, {
        method: 'POST',
        headers,
        body: payload,
        ignoreResponseError: true,
      });

      // 检查是否为已存在（409 冲突）或成功响应
      const isAlreadyExists = response.error && response.error.includes('已存在');
      if (response.success || response.data?.id || isAlreadyExists) {
        console.log(
          `${logPrefix} 成功同步: ${article.title}, ID:`,
          response.data?.id,
          isAlreadyExists ? '(已存在)' : ''
        );
        logToFile(
          `${logPrefix} 成功同步: ${article.title}, ID: ${response.data?.id}${isAlreadyExists ? ' (已存在)' : ''}`
        );
        syncSuccessCount++;
        results.push({
          title: article.title,
          status: isAlreadyExists ? 'already_exists' : 'success',
          id: response.data?.id || null,
          message: isAlreadyExists ? '内容已存在（跳过）' : '同步成功',
        });
      } else {
        const errorMsg = response.error || response.message || '同步失败';
        console.log(`${logPrefix} 同步失败: ${article.title}, ${errorMsg}`);
        logToFile(`${logPrefix} 同步失败: ${article.title}, ${errorMsg}`);
        results.push({
          title: article.title,
          status: 'failed',
          id: null,
          message: errorMsg,
        });
      }
    } catch (e: any) {
      console.error(`${logPrefix} 同步异常: ${article.title},`, e);
      logToFile(`${logPrefix} 同步异常: ${article.title}, ${String(e)}`);
      results.push({
        title: article.title,
        status: 'failed',
        id: null,
        message: e.message,
      });
    }
  }

  console.log(`${logPrefix} 同步完成: ${syncSuccessCount}/${articles.length} 篇文章`);
  logToFile(`${logPrefix} 同步完成: ${syncSuccessCount}/${articles.length} 篇文章`);

  return {
    success: syncSuccessCount > 0,
    synced: syncSuccessCount,
    results,
  };
}

/**
 * 核心批量同步逻辑（被队列串行调用）
 */
async function handleBatchSync(event: H3Event): Promise<any> {
  console.log('========== [batchSync] 请求开始 ==========');
  logToFile('========== [batchSync] 请求开始 ==========');

  // 防止代理服务器缓存
  setHeader(event, 'Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  setHeader(event, 'Pragma', 'no-cache');
  setHeader(event, 'Expires', '0');

  // 限流检查
  const clientIp = getClientIp(event);
  const rateLimitKey = `batchSync:${clientIp}`;

  if (!checkRateLimit(rateLimitKey)) {
    const status = getRateLimitStatus(rateLimitKey);
    console.warn(`[batchSync] 限流检查失败, IP: ${clientIp}, status:`, status);
    logToFile(`[batchSync] 限流检查失败, IP: ${clientIp}`);
    setResponseStatus(event, 429);
    return {
      ret: -1,
      errmsg: '请求过于频繁，请稍后再试',
    };
  }

  console.log('[batchSync] 客户端 IP:', clientIp);
  logToFile(`[batchSync] 客户端 IP: ${clientIp}`);

  // 读取请求参数
  const body = await readBody<RequestBody>(event);
  const count = body?.count || 5;
  const fakeids = body?.fakeids;
  const autoTrigger = body?.autoTrigger || false;
  const triggerTime = body?.triggerTime;

  // 验证 API Key（autoTrigger 为定时任务内部调用，跳过验证）
  if (!autoTrigger && !validateApiKey(event)) {
    console.warn('[batchSync] API Key 验证失败');
    logToFile('[batchSync] API Key 验证失败');
    setResponseStatus(event, 401);
    return {
      ret: -1,
      errmsg: 'API Key 验证失败，请在请求头中添加 Authorization: Bearer ***',
    };
  }

  console.log('[batchSync] API Key 验证通过');
  logToFile('[batchSync] API Key 验证通过');

  try {
    // 获取登录凭证
    console.log('[batchSync] 开始获取 token...');
    logToFile('[batchSync] 开始获取 token...');
    const token = await getTokenFromStore(event);

    // 获取登录 cookie（关键修复：后台任务需要显式传递 cookie）
    console.log('[batchSync] 开始获取 cookies...');
    logToFile('[batchSync] 开始获取 cookies...');
    const cookies = await getCookieFromStore(event);

    if (!token) {
      console.warn('[batchSync] 未找到 token');
      logToFile('[batchSync] 未找到 token');
      setResponseStatus(event, 401);
      return {
        ret: -1,
        errmsg: '未登录或登录已过期，请重新扫码登录',
      };
    }

    if (!cookies) {
      console.warn('[batchSync] 未找到 cookies');
      logToFile('[batchSync] 未找到 cookies');
      setResponseStatus(event, 401);
      return {
        ret: -1,
        errmsg: '未找到登录凭证，请重新扫码登录',
      };
    }

    console.log('[batchSync] token 和 cookies 获取成功');
    logToFile(`[batchSync] token 和 cookies 获取成功, token=${token.substring(0, 10)}...`);

    // 记录使用的 token 到任务中（用于调试）
    event.context.batchSyncToken = token;

    // 获取所有已添加的公众号
    console.log('[batchSync] 开始获取公众号列表...');
    logToFile('[batchSync] 开始获取公众号列表...');
    const allAccounts = await getAllAccounts(event);
    console.log('[batchSync] 公众号总数:', allAccounts.length);
    logToFile(`[batchSync] 公众号总数: ${allAccounts.length}`);

    // 如果指定了 fakeids，则过滤
    const accounts = filterAccountsByFakeids(allAccounts, fakeids);
    console.log('[batchSync] 处理数量:', accounts.length);
    logToFile(`[batchSync] 处理数量: ${accounts.length}`);

    if (accounts.length === 0) {
      console.log('[batchSync] 没有找到公众号');
      logToFile('[batchSync] 没有找到公众号');
      return {
        ret: 0,
        errmsg: '没有找到已添加的公众号',
        taskId: null,
        total: 0,
        synced: 0,
        failed: 0,
      };
    }

    // 创建任务记录
    const task = await createSyncTask({
      total: accounts.length,
      autoTrigger,
      triggerTime,
    });
    console.log('[batchSync] 任务创建成功:', task.id);
    logToFile(`[batchSync] 任务创建成功: ${task.id}`);

    // 立即返回，后台异步执行
    console.log('[batchSync] 立即返回 taskId，后台异步执行');
    logToFile('[batchSync] 立即返回 taskId，后台异步执行');

    // 后台异步执行同步任务（关键修复：传递 cookies 字符串）
    processBatchSyncTask(task.id, accounts, token, cookies, event, count).catch(e => {
      console.error('[batchSync] 后台任务执行异常:', e);
      logToFile(`[batchSync] 后台任务执行异常: ${String(e)}`);
    });

    return {
      ret: 0,
      taskId: task.id,
      total: accounts.length,
      synced: 0,
      failed: 0,
    };
  } catch (e: any) {
    console.error('[batchSync] 请求异常:', e);
    console.error('[batchSync] 异常堆栈:', e.stack);
    console.error('========== [batchSync] 请求失败 ==========');
    logToFile(`[batchSync] 请求异常: ${String(e)}`);

    return {
      ret: -1,
      errmsg: e.message || '批量同步失败',
    };
  }
}

/**
 * 后台异步执行批量同步任务
 */
async function processBatchSyncTask(
  taskId: string,
  accounts: AccountInfo[],
  token: string,
  cookies: string, // 关键修复：显式传递 cookies 字符串
  event: H3Event,
  count: number
): Promise<void> {
  console.log(`[batchSync] 后台任务开始: ${taskId}`);
  logToFile(`[batchSync] 后台任务开始: ${taskId}`);

  // 更新任务状态为运行中
  await updateSyncTask(taskId, {
    status: 'running',
    startedAt: Date.now(),
  });
  await addSyncTaskLog(taskId, `任务开始，共 ${accounts.length} 个公众号`);

  // 串行处理每个公众号
  let syncSuccessCount = 0;
  let syncFailedCount = 0;

  for (let i = 0; i < accounts.length; i++) {
    const account = accounts[i];
    const progress = Math.round(((i + 1) / accounts.length) * 100);

    // 添加延迟（除了第一个）
    if (i > 0) {
      const delay = Math.floor(Math.random() * 10000) + 5000; // 5-15秒
      console.log(`[batchSync] 延迟 ${delay}ms 后处理下一个公众号...`);
      logToFile(`[batchSync] 延迟 ${delay}ms 后处理下一个公众号...`);
      await new Promise(resolve => setTimeout(resolve, delay));
    }

    console.log(`[batchSync] 处理第 ${i + 1}/${accounts.length} 个公众号: ${account.nickname}`);
    logToFile(`[batchSync] 处理第 ${i + 1}/${accounts.length} 个公众号: ${account.nickname}`);

    try {
      // 更新任务进度和心跳
      await updateSyncTask(taskId, {
        progress,
        status: 'running',
      });
      await updateTaskHeartbeat(taskId);
      await addSyncTaskLog(taskId, `开始处理: ${account.nickname}`);

      // 获取最新文章（关键修复：传递 cookies 字符串）
      const articles = await getLatestArticles(
        account.fakeid,
        account.nickname,
        token,
        cookies, // 使用显式传递的 cookies，而不是失效的 event
        count
      );

      if (articles.length === 0) {
        console.log(`[batchSync] ${account.nickname} 没有获取到文章`);
        logToFile(`[batchSync] ${account.nickname} 没有获取到文章`);
        await addSyncTaskLog(taskId, `跳过: ${account.nickname} - 未获取到文章`);

        syncFailedCount++;
        await addSyncTaskResult(
          taskId,
          {
            title: account.nickname,
            status: 'failed',
            message: '未获取到文章',
          },
          progress
        );

        continue;
      }

      console.log(`[batchSync] ${account.nickname} 获取到 ${articles.length} 篇文章`);
      logToFile(`[batchSync] ${account.nickname} 获取到 ${articles.length} 篇文章`);

      // 同步到内容库
      console.log(`[batchSync] 开始同步 ${account.nickname} 到内容库...`);
      logToFile(`[batchSync] 开始同步 ${account.nickname} 到内容库...`);

      const syncResult = await syncArticlesToContentDB(account.fakeid, account.nickname, articles, count);

      if (syncResult.success) {
        syncSuccessCount += syncResult.synced;
        console.log(`[batchSync] ${account.nickname} 同步成功: ${syncResult.synced} 篇`);
        logToFile(`[batchSync] ${account.nickname} 同步成功: ${syncResult.synced} 篇`);
        await addSyncTaskLog(taskId, `成功: ${account.nickname} - 同步 ${syncResult.synced} 篇`);

        // 同时保存到 KV 供对外 API 使用
        await saveLatestArticlesToKV(account.fakeid, account.nickname, articles);
        console.log(`[batchSync] ${account.nickname} 已保存到 KV`);
        logToFile(`[batchSync] ${account.nickname} 已保存到 KV`);

        for (const result of syncResult.results) {
          await addSyncTaskResult(taskId, result, progress);
        }
      } else {
        syncFailedCount++;
        console.log(`[batchSync] ${account.nickname} 同步失败`);
        logToFile(`[batchSync] ${account.nickname} 同步失败`);
        await addSyncTaskLog(taskId, `失败: ${account.nickname} - 同步失败`);

        for (const result of syncResult.results) {
          await addSyncTaskResult(taskId, result, progress);
        }
      }
    } catch (e: any) {
      syncFailedCount++;
      console.error(`[batchSync] ${account.nickname} 处理异常:`, e);
      logToFile(`[batchSync] ${account.nickname} 处理异常: ${String(e)}`);
      await addSyncTaskLog(taskId, `异常: ${account.nickname} - ${e.message}`);

      await addSyncTaskResult(
        taskId,
        {
          title: account.nickname,
          status: 'failed',
          message: e.message || '处理异常',
        },
        progress
      );
    }
  }

  // 任务完成
  const completedAt = Date.now();
  await updateSyncTask(taskId, {
    status: 'completed',
    progress: 100,
    completedAt,
    synced: syncSuccessCount,
    failed: syncFailedCount,
  });
  await addSyncTaskLog(taskId, `任务完成: 成功 ${syncSuccessCount} 个, 失败 ${syncFailedCount} 个`);

  console.log('========== [batchSync] 后台任务完成 ==========');
  console.log('[batchSync] 任务结果:', {
    total: accounts.length,
    synced: syncSuccessCount,
    failed: syncFailedCount,
    taskId,
  });
  logToFile(
    `[batchSync] 后台任务完成: total=${accounts.length}, synced=${syncSuccessCount}, failed=${syncFailedCount}`
  );
}

export default defineEventHandler(async event => {
  return enqueueBatchSync(event);
});
