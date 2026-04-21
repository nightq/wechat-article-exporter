/**
 * 同步公众号最新 N 篇文章到第三方内容库
 * 将公众号的最新文章同步到 ContentCollectDB 内容库
 *
 * 根据 ai-integration-guide.md 规范实现：
 * - 认证：X-API-Key header
 * - 完整的元数据存储（metadata）
 * - uploadSourcePlatform 无需传入，系统会根据 API Key 自动识别
 * - 顶层 author 字段标识文章作者
 */

import { checkRateLimit, getRateLimitStatus } from '~/server/utils/rate-limiter';
import { getTokenFromStore, getCookieFromStore } from '~/server/utils/CookieStore';
import { proxyMpRequest } from '~/server/utils/proxy-request';
import { logToFile } from '~/server/utils/log-file';

interface RequestBody {
  name: string;
  count?: number;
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

export default defineEventHandler(async (event) => {
  console.log('========== [syncToContentDB] 请求开始 ==========');

  // 防止代理服务器缓存
  setHeader(event, 'Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  setHeader(event, 'Pragma', 'no-cache');
  setHeader(event, 'Expires', '0');

  // 限流检查
  const clientIp = getClientIp(event);
  const rateLimitKey = `syncToContentDB:${clientIp}`;

  if (!checkRateLimit(rateLimitKey)) {
    const status = getRateLimitStatus(rateLimitKey);
    console.warn(`[syncToContentDB] 限流检查失败, IP: ${clientIp}, status:`, status);
    logToFile(`[syncToContentDB] 限流检查失败, IP: ${clientIp}`);
    setResponseStatus(event, 429);
    return {
      ret: -1,
      errmsg: '请求过于频繁，请稍后再试',
      synced_count: 0,
      failed_count: 0,
      results: [],
    };
  }

  console.log('[syncToContentDB] 客户端 IP:', clientIp);
  logToFile(`[syncToContentDB] 客户端 IP: ${clientIp}`);

  const body = await readBody<RequestBody>(event) as RequestBody | undefined;
  if (!body || !body.name) {
    console.warn('[syncToContentDB] 请求验证失败: body 或 name 为空');
    logToFile('[syncToContentDB] 请求验证失败: name 为空');
    setResponseStatus(event, 400);
    return { ret: -1, errmsg: '公众号名字(name)不能为空', synced_count: 0, failed_count: 0, results: [] };
  }
  const { name, count = 5 } = body;
  console.log('[syncToContentDB] 收到请求, name:', name, 'count:', count);
  logToFile(`[syncToContentDB] 收到请求, name: ${name}, count: ${count}`);

  try {
    // 获取登录凭证
    console.log('[syncToContentDB] 开始获取 token...');
    const token = await getTokenFromStore(event);
    console.log('[syncToContentDB] token 获取结果:', token ? `find (${token.substring(0, 10)}...)` : 'null');
    logToFile(`[syncToContentDB] token 获取结果: ${token ? 'found' : 'null'}`);

    if (!token) {
      console.warn('[syncToContentDB] 未找到 token，返回 401');
      logToFile('[syncToContentDB] 未找到 token，返回 401');
      setResponseStatus(event, 401);
      return {
        ret: -1,
        errmsg: '未登录或登录已过期，请重新扫码登录',
        synced_count: 0,
        failed_count: 0,
        results: [],
      };
    }

    // 获取公众号信息
    console.log('[syncToContentDB] 开始获取公众号信息...');
    const accountInfo = await getAccountInfoByName(name, token, event);
    console.log('[syncToContentDB] 公众号信息获取结果:', accountInfo ? 'found' : 'not found');
    logToFile(`[syncToContentDB] 公众号信息获取结果: ${accountInfo ? 'found' : 'not found'}`);

    if (!accountInfo) {
      console.warn('[syncToContentDB] 公众号未找到');
      logToFile('[syncToContentDB] 公众号未找到');
      setResponseStatus(event, 404);
      return {
        ret: -1,
        errmsg: '未找到该公众号',
        synced_count: 0,
        failed_count: 0,
        results: [],
      };
    }

    console.log('[syncToContentDB] 公众号信息:', {
      fakeid: accountInfo.fakeid,
      nickname: accountInfo.nickname,
    });
    logToFile(`[syncToContentDB] 公众号信息: fakeid=${accountInfo.fakeid}, nickname=${accountInfo.nickname}`);

    // 获取最新文章
    console.log('[syncToContentDB] 开始获取文章列表...');
    const articles = await fetchLatestArticles(accountInfo.fakeid, count, token, event);
    console.log('[syncToContentDB] 文章列表获取完成, count:', articles.length);
    logToFile(`[syncToContentDB] 文章列表获取完成: ${articles.length}`);

    // 同步到内容库
    console.log('[syncToContentDB] 开始同步到内容库...');
    const syncResults = await syncArticlesToContentDB(accountInfo, articles);
    console.log('[syncToContentDB] 同步完成, 成功:', syncResults.success_count, '失败:', syncResults.failed_count);
    logToFile(`[syncToContentDB] 同步完成: 成功=${syncResults.success_count}, 失败=${syncResults.failed_count}`);

    console.log('========== [syncToContentDB] 请求完成 ==========');

    return {
      ret: 0,
      account: {
        fakeid: accountInfo.fakeid,
        nickname: accountInfo.nickname,
      },
      synced_count: syncResults.success_count,
      failed_count: syncResults.failed_count,
      results: syncResults.results,
    };
  } catch (e: any) {
    console.error('[syncToContentDB] 请求异常:', e);
    console.error('[syncToContentDB] 异常堆栈:', e.stack);
    logToFile(`[syncToContentDB] 请求异常: ${String(e)}`);
    logToFile(`[syncToContentDB] 异常堆栈: ${e.stack || 'no stack'}`);
    console.error('========== [syncToContentDB] 请求失败 ==========');
    return {
      ret: -1,
      errmsg: e.message || '同步失败',
      synced_count: 0,
      failed_count: 0,
      results: [],
    };
  }
});

/**
 * 通过公众号名字获取公众号信息
 */
async function getAccountInfoByName(name: string, token: string, event: H3Event) {
  const logPrefix = `[getAccountInfoByName] name=${name}`;
  const cookies = await getCookieFromStore(event);

  try {
    console.log(`${logPrefix} 开始请求`);
    const result = await proxyMpRequest({
      event,
      method: 'GET',
      endpoint: 'https://mp.weixin.qq.com/cgi-bin/searchbiz',
      query: {
        action: 'search_biz',
        token: token,
        lang: 'zh_CN',
        f: 'json',
        ajax: '1',
        query: name,
      },
      parseJson: true,
    });

    console.log(`${logPrefix} 微信 API 响应:`, JSON.stringify({
      base_resp: result.base_resp,
      list_length: result.list ? result.list.length : 0,
      total: result.total,
    }));

    if (result.base_resp?.ret === 200003) {
      console.error(`${logPrefix} session 已过期 (ret=200003)，请重新登录`);
      logToFile(`${logPrefix} session 已过期`);
      return null;
    }

    // 修复：正确处理成功情况
    if (result.base_resp && result.base_resp.ret === 0) {
      if (result.list && result.list.length > 0) {
        console.log(`${logPrefix} 成功找到公众号, name:`, result.list[0]?.nickname);
        logToFile(`${logPrefix} found: ${result.list[0]?.nickname}`);
        return result.list[0];
      } else {
        console.log(`${logPrefix} 未在列表中找到公众号, total:`, result.total);
        logToFile(`${logPrefix} not found, total=${result.total}`);
        return null;
      }
    }

    console.error(`${logPrefix} 请求失败, base_resp:`, result.base_resp);
    logToFile(`${logPrefix} failed: ${JSON.stringify(result.base_resp)}`);
    return null;
  } catch (e: any) {
    console.error(`${logPrefix} 请求异常:`, e);
    console.error(`${logPrefix} 异常堆栈:`, e.stack);
    logToFile(`${logPrefix} 异常: ${String(e)}`);
    return null;
  }
}

/**
 * 获取公众号最新文章列表
 */
async function fetchLatestArticles(fakeid: string, count: number, token: string, event: H3Event): Promise<Array<{
  title: string;
  link: string;
  digest?: string;
  author?: string;
  create_time: number;
  update_time: number;
  cover?: string;
  appmsgid: number;
  itemidx: number;
  is_deleted: boolean;
}>> {
  const articles: any[] = [];
  const logPrefix = `[fetchLatestArticles] fakeid=${fakeid}, count=${count}`;

  try {
    console.log(logPrefix, '开始请求')
    const result = await proxyMpRequest({
      event,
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
        ajax: '1',
      },
      parseJson: true,
    }).catch(e => {
      console.error('[fetchLatestArticles] 请求异常:', e)
      return null
    })

    console.log('[fetchLatestArticles] 收到响应:', result ? 'exists' : 'null');

    // 统一获取 msgList，支持 msg_list 和 publish_page 两种格式
    let msgList: any[] = [];

    if (result && result.msg_list) {
      // 情况1：有 msg_list 字段
      try {
        msgList = JSON.parse(result.msg_list);
        console.log('[fetchLatestArticles] msg_list 解析成功, length:', msgList.length);
        logToFile(`${logPrefix} msg_list 解析成功, length=${msgList.length}`);
      } catch (e) {
        console.error('[fetchLatestArticles] msg_list JSON 解析失败:', e);
        logToFile(`${logPrefix} msg_list JSON 解析失败: ${String(e)}`);
        return [];
      }
    } else if (result && result.publish_page) {
      // 情况2：msg_list 为空，尝试使用 publish_page
      console.log('[fetchLatestArticles] 警告: 未收到 msg_list，尝试使用 publish_page');
      logToFile(`${logPrefix} 警告: 未收到 msg_list，尝试使用 publish_page`);
      try {
        const publishPageData = typeof result.publish_page === 'string'
          ? JSON.parse(result.publish_page)
          : result.publish_page;

        // publish_page 可能包含 publish_list 字段（微信 API 的实际字段名）
        if (publishPageData.publish_list) {
          msgList = Array.isArray(publishPageData.publish_list) ? publishPageData.publish_list : [publishPageData.publish_list];
          console.log('[fetchLatestArticles] 从 publish_page.publish_list 获取文章, length:', msgList.length);
        } else if (publishPageData.list) {
          // 兼容其他可能的字段名
          msgList = Array.isArray(publishPageData.list) ? publishPageData.list : [publishPageData.list];
          console.log('[fetchLatestArticles] 从 publish_page.list 获取文章, length:', msgList.length);
        } else if (publishPageData.msg_list) {
          // 也可能是直接放在 msg_list 字段
          msgList = Array.isArray(publishPageData.msg_list) ? publishPageData.msg_list : [publishPageData.msg_list];
          console.log('[fetchLatestArticles] 从 publish_page.msg_list 获取文章, length:', msgList.length);
        }
      } catch (e) {
        console.error('[fetchLatestArticles] publish_page 解析失败:', e);
        logToFile(`${logPrefix} publish_page 解析失败: ${String(e)}`);
      }
    }

    if (msgList.length === 0) {
      console.log('[fetchLatestArticles] 警告: msg_list 为空数组');
      logToFile(`${logPrefix} 警告: msg_list 为空数组`);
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

    console.log('[fetchLatestArticles] 获取文章完成:', articles.length);
    logToFile(`${logPrefix} 获取文章完成: count=${articles.length}`);
    return articles.slice(0, count);
  } catch (e: any) {
    console.error(`[fetchLatestArticles] 请求异常 (fakeid: ${fakeid}):`, e);
    console.error(`[fetchLatestArticles] 异常堆栈:`, e.stack);
    logToFile(`${logPrefix} 异常: ${String(e)}`);
    return [];
  }
}

/**
 * 同步文章到内容库
 * 根据 ai-integration-guide.md 规范实现：
 * - 认证：X-API-Key header
 * - 完整的元数据存储（metadata）
 * - uploadSourcePlatform 无需传入，系统会根据 API Key 自动识别
 * - author 顶层字段标识文章作者
 * - 重试机制
 */
async function syncArticlesToContentDB(accountInfo: any, articles: any[]) {
  const runtimeConfig = useRuntimeConfig();
  const contentDBUrl = runtimeConfig.public.contentDBUrl || 'http://localhost:8080/api';
  const apiKey = runtimeConfig.public.contentDBApiKey || '';

  console.log('[syncArticlesToContentDB] 内容库 URL:', contentDBUrl);
  console.log('[syncArticlesToContentDB] API Key 配置:', apiKey ? '已配置' : '未配置');
  logToFile(`[syncToContentDB] 内容库 URL: ${contentDBUrl}, API Key: ${apiKey ? 'configured' : 'not configured'}`);

  // 构造分类（使用公众号名称作为分类）
  const categoryName = accountInfo.nickname || accountInfo.fakeid || '微信公众号';

  const results: any[] = [];
  let successCount = 0;
  let failedCount = 0;

  // 每个文章的重试次数
  const MAX_RETRY = 3;
  const RETRY_DELAY = 1000; // 毫秒

  for (const article of articles) {
    let retryCount = 0;
    let syncSuccess = false;

    while (retryCount < MAX_RETRY && !syncSuccess) {
      try {
        // 构造发送到内容库的数据
        // 严格按照 ai-integration-guide.md 规范：
        // 1. 认证：X-API-Key header
        // 2. tags 用于内容分类
        // 3. metadata 存储完整元数据
        // 4. uploadSourcePlatform 无需传入，系统会根据 API Key 自动识别
        // 5. author 顶层字段标识文章作者
        const payload = {
          title: article.title,
          content: article.digest || '',
          summary: article.digest || '',
          author: article.author || '未知作者',
          originalUrl: article.link,
          originalPubTime: article.create_time
            ? new Date(article.create_time * 1000).toLocaleString('zh-CN', {
                timeZone: 'Asia/Shanghai',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
              }).replace(/\//g, '-').replace(',', '')
            : undefined,
          tags: ['微信公众号', categoryName, article.author || '未知作者'],
          sourcePlatformId: '微信公众号',
          metadata: {
            // 基础信息
            author: article.author,
            cover: article.cover,
            appmsgid: article.appmsgid,
            itemidx: article.itemidx,
            // 时间信息
            create_time: article.create_time,
            update_time: article.update_time,
            upload_time: Date.now(),
            // 来源信息
            source_fakeid: accountInfo.fakeid,
            source_nickname: accountInfo.nickname,
            // 平台特定信息
            platform: 'wechat',
            platform_account_fakeid: accountInfo.fakeid,
            platform_account_nickname: accountInfo.nickname,
            // 文章特定信息
            is_deleted: article.is_deleted,
            link: article.link,
            // 【AI 生成信息】标识这是从微信公众号同步的内容
            sync_source: 'wechat_article_exporter',
            sync_timestamp: Date.now(),
            sync_version: '1.0',
          },
          status: 'published', // 默认设置为已发布
        };

        console.log(`[syncArticlesToContentDB] 同步文章 (${retryCount + 1}/${MAX_RETRY}): ${article.title.substring(0, 30)}...`);
        logToFile(`[syncToContentDB] 同步文章 (${retryCount + 1}/${MAX_RETRY}): ${article.title.substring(0, 30)}...`);

        // 构造请求头
        const headers: HeadersInit = {
          'Content-Type': 'application/json',
        };

        // 如果配置了 API Key，添加认证头（ContentDB 使用 X-API-Key 头）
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
          syncSuccess = true;
          successCount++;
          results.push({
            title: article.title,
            status: isAlreadyExists ? 'already_exists' : 'success',
            id: response.data?.id || null,
            message: isAlreadyExists ? '内容已存在（跳过）' : '同步成功',
          });
          console.log(`[syncArticlesToContentDB] 成功同步: ${article.title}, ID: ${response.data?.id}${isAlreadyExists ? ' (已存在)' : ''}`);
          logToFile(`[syncToContentDB] 成功: ${article.title}, ID: ${response.data?.id}${isAlreadyExists ? ' (已存在)' : ''}`);
        } else {
          // 如果不是成功响应，记录错误
          const errorMsg = response.error || response.message || '同步失败';
          console.warn(`[syncArticlesToContentDB] 同步失败: ${article.title}, ${errorMsg}`);
          logToFile(`[syncToContentDB] 失败: ${article.title}, ${errorMsg}`);

          // 如果是重试前的最后一次尝试，记录为失败
          if (retryCount >= MAX_RETRY - 1) {
            failedCount++;
            results.push({
              title: article.title,
              status: 'failed',
              id: null,
              message: errorMsg,
            });
          }
        }
      } catch (e: any) {
        console.warn(`[syncArticlesToContentDB] 同步异常 (尝试 ${retryCount + 1}/${MAX_RETRY}): ${article.title},`, e.message);
        logToFile(`[syncToContentDB] 异常 (${retryCount + 1}/${MAX_RETRY}): ${article.title}, ${String(e)}`);

        // 如果是重试前的最后一次尝试，记录为失败
        if (retryCount >= MAX_RETRY - 1) {
          failedCount++;
          results.push({
            title: article.title,
            status: 'failed',
            id: null,
            message: e.message || '同步异常',
          });
        } else {
          // 等待后重试
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY * (retryCount + 1)));
        }
      }
      retryCount++;
    }
  }

  console.log('[syncArticlesToContentDB] 同步完成: 成功', successCount, '失败', failedCount);
  logToFile(`[syncToContentDB] 同步完成: 成功=${successCount}, 失败=${failedCount}`);

  return {
    success_count: successCount,
    failed_count: failedCount,
    results,
  };
}
