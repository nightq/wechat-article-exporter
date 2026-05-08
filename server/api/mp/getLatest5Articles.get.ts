/**
 * 获取公众号最新 N 篇文章
 * 用于快速同步最新文章，而不是全部历史文章
 *
 * 请求参数：
 * - name: 公众号名字（必须）
 * - count: 获取文章数量（可选，默认5）
 * - authKey: 认证密钥（可选，用于后台任务调用）
 *
 * 请求头：
 * - X-Auth-Key: 认证密钥（可选，优先级高于 query 参数）
 */

import { getRequestHeader } from 'h3';
import { cookieStore, getCookieFromStore, getTokenFromStore } from '~/server/utils/CookieStore';
import { logToFile } from '~/server/utils/log-file';
import { proxyMpRequest } from '~/server/utils/proxy-request';
import { checkRateLimit, getRateLimitStatus } from '~/server/utils/rate-limiter';

interface QueryParams {
  name: string; // 公众号名字（必须）
  count?: number; // 获取文章数量（可选，默认5）
  authKey?: string; // 认证密钥（可选，用于后台任务调用）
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

export default defineEventHandler(async event => {
  console.log('========== [getLatest5Articles] 请求开始 ==========');

  // 防止代理服务器缓存
  setHeader(event, 'Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  setHeader(event, 'Pragma', 'no-cache');
  setHeader(event, 'Expires', '0');

  // 限流检查
  const clientIp = getClientIp(event);
  const rateLimitKey = `getLatest5Articles:${clientIp}`;

  if (!checkRateLimit(rateLimitKey)) {
    const status = getRateLimitStatus(rateLimitKey);
    console.warn(`[getLatest5Articles] 限流检查失败, IP: ${clientIp}, status:`, status);
    setResponseStatus(event, 429);
    return {
      ret: -1,
      errmsg: '请求过于频繁，请稍后再试',
      articles: [],
      total_count: 0,
    };
  }

  console.log('[getLatest5Articles] 客户端 IP:', clientIp);
  logToFile(`[getLatest5Articles] 客户端 IP: ${clientIp}`);

  // 从查询参数获取公众号名字或 fakeid
  const query = getQuery(event);
  const name = query.name as string;
  const fakeid = query.fakeid as string | undefined;
  const count = query.count ? parseInt(query.count as string) : 5;
  const queryAuthKey = query.authKey as string | undefined;

  // 获取认证密钥（优先从 header，其次从 query 参数）
  const headerAuthKey = getRequestHeader(event, 'X-Auth-Key');
  const authKey = headerAuthKey || queryAuthKey;

  if (authKey) {
    console.log('[getLatest5Articles] 使用提供的 authKey:', authKey.substring(0, 10) + '...');
    logToFile(`[getLatest5Articles] 使用提供的 authKey: ${authKey.substring(0, 10)}...`);
  }

  if (!name && !fakeid) {
    console.warn('[getLatest5Articles] 请求验证失败: 公众号名字(name)或fakeid必须提供其一');
    logToFile('[getLatest5Articles] 请求验证失败: 公众号名字(name)或fakeid必须提供其一');
    setResponseStatus(event, 400);
    return { ret: -1, errmsg: '公众号名字(name)或fakeid必须提供其一', articles: [], total_count: 0 };
  }

  console.log('[getLatest5Articles] 收到请求, 公众号名字:', name, 'fakeid:', fakeid, 'count:', count);
  logToFile(`[getLatest5Articles] 收到请求, 公众号名字: ${name}, fakeid: ${fakeid}, count: ${count}`);

  try {
    // 获取登录凭证（优先使用 authKey）
    let token: string | null = null;
    let cookies: string | null = null;

    if (authKey) {
      // 使用提供的 authKey 从 CookieStore 获取凭证
      console.log('[getLatest5Articles] 使用 authKey 获取凭证...');
      logToFile('[getLatest5Articles] 使用 authKey 获取凭证...');
      token = await cookieStore.getToken(authKey);
      cookies = await cookieStore.getCookie(authKey);
      console.log(
        '[getLatest5Articles] authKey 凭证获取结果:',
        token ? `token found (${token.substring(0, 10)}...)` : 'token null',
        cookies ? `cookies found (${cookies.length} chars)` : 'cookies null'
      );
      logToFile(
        `[getLatest5Articles] authKey 凭证获取结果: token=${token ? 'found' : 'null'}, cookies=${cookies ? 'found' : 'null'}`
      );

      // 检查 token 是否有效（简单检查：如果获取到的 token 和之前已知的无效 token 相同，则视为无效）
      // 注意：这里我们无法直接验证 token 是否有效，只能在调用 API 后根据返回结果判断
      // 所以如果 authKey 获取的凭证可能无效，我们会尝试从请求中获取
      if (!token || !cookies) {
        console.log('[getLatest5Articles] authKey 凭证无效，将尝试从请求获取');
        logToFile('[getLatest5Articles] authKey 凭证无效，将尝试从请求获取');
        token = null;
        cookies = null;
      }
    }

    // 如果没有通过 authKey 获取到凭证，尝试从请求中获取
    if (!token) {
      console.log('[getLatest5Articles] 尝试从请求获取 token...');
      logToFile('[getLatest5Articles] 尝试从请求获取 token...');
      token = await getTokenFromStore(event);
      console.log(
        '[getLatest5Articles] 从请求获取 token 结果:',
        token ? `found (${token.substring(0, 10)}...)` : 'null'
      );
      logToFile(`[getLatest5Articles] 从请求获取 token 结果: ${token ? 'found' : 'null'}`);
    }
    if (!cookies) {
      console.log('[getLatest5Articles] 尝试从请求获取 cookies...');
      logToFile('[getLatest5Articles] 尝试从请求获取 cookies...');
      cookies = await getCookieFromStore(event);
      console.log(
        '[getLatest5Articles] 从请求获取 cookies 结果:',
        cookies ? `found (${cookies.length} chars)` : 'null'
      );
      logToFile(
        `[getLatest5Articles] 从请求获取 cookies 结果: ${cookies ? 'found (' + cookies.length + ' chars)' : 'null'}`
      );
    }
    const cookieLen = cookies ? cookies.length : 'null';
    console.log('[getLatest5Articles] cookies:', cookieLen);
    logToFile(`[getLatest5Articles] cookies length: ${cookieLen}`);

    // 检查是否获取到了有效的凭证
    if (!token || !cookies) {
      console.warn('[getLatest5Articles] 未找到有效的登录凭证，返回 401');
      logToFile('[getLatest5Articles] 未找到有效的登录凭证，返回 401');
      setResponseStatus(event, 401);
      return {
        ret: -1,
        errmsg: '未登录或登录已过期，请重新扫码登录',
        articles: [],
        total_count: 0,
      };
    }

    // 获取公众号信息
    let accountInfo: { fakeid: string; nickname: string; round_head_img?: string } | null = null;

    if (fakeid) {
      // 如果提供了 fakeid，直接使用
      console.log('[getLatest5Articles] 使用提供的 fakeid:', fakeid);
      logToFile(`[getLatest5Articles] 使用提供的 fakeid: ${fakeid}`);
      accountInfo = {
        fakeid: fakeid,
        nickname: name || '未知公众号',
      };
    } else if (name) {
      // 否则通过名字搜索
      accountInfo = await getAccountInfoByName(name, token, cookies, event);
    }

    console.log('[getLatest5Articles] 公众号信息获取结果:', accountInfo ? 'found' : 'not found');
    logToFile(`[getLatest5Articles] 公众号信息获取结果: ${accountInfo ? 'found' : 'not found'}`);

    if (!accountInfo) {
      console.warn('[getLatest5Articles] 公众号未找到，返回 404');
      logToFile('[getLatest5Articles] 公众号未找到，返回 404');
      setResponseStatus(event, 404);
      return {
        ret: -1,
        errmsg: '未找到该公众号',
        articles: [],
        total_count: 0,
      };
    }

    console.log('[getLatest5Articles] 公众号信息:', {
      fakeid: accountInfo.fakeid,
      nickname: accountInfo.nickname,
      round_head_img: accountInfo.round_head_img,
    });
    logToFile(`[getLatest5Articles] 公众号信息: fakeid=${accountInfo.fakeid}, nickname=${accountInfo.nickname}`);

    // 获取最新文章（使用 fakeid）
    console.log(
      '[getLatest5Articles] 开始获取文章列表, fakeid:',
      accountInfo.fakeid.substring(0, 20) + '...',
      'count:',
      count
    );
    logToFile(`[getLatest5Articles] 开始获取文章列表, fakeid=${accountInfo.fakeid}, count=${count}`);
    const articles = await fetchLatestArticles(accountInfo.fakeid, count, token, cookies, event);
    console.log('[getLatest5Articles] 文章列表获取结果, count:', articles.length);
    logToFile(`[getLatest5Articles] 文章列表获取结果: ${articles.length}`);

    console.log('========== [getLatest5Articles] 请求完成 ==========');

    return {
      ret: 0,
      account: {
        fakeid: accountInfo.fakeid,
        nickname: accountInfo.nickname,
        round_head_img: accountInfo.round_head_img,
      },
      articles,
      total_count: articles.length,
    };
  } catch (e: any) {
    console.error('[getLatest5Articles] 请求异常:', e);
    console.error('[getLatest5Articles] 异常堆栈:', e.stack);
    console.error('========== [getLatest5Articles] 请求失败 ==========');
    return {
      ret: -1,
      errmsg: e.message || '获取文章失败',
      articles: [],
      total_count: 0,
    };
  }
});

/**
 * 通过公众号名字获取公众号信息（搜索）
 */
async function getAccountInfoByName(name: string, token: string, cookies: string, event: H3Event) {
  const logPrefix = `[getAccountInfoByName] name=${name}`;

  try {
    console.log('[getAccountInfoByName] cookies length:', cookies ? cookies.length : 'null');
    logToFile(`${logPrefix} cookies length=${cookies ? cookies.length : 'null'}`);

    console.log('[getAccountInfoByName] searching:', name);
    const result = await proxyMpRequest({
      event,
      cookie: cookies, // 显式传递 cookies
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

    console.log(
      '[getAccountInfoByName] ret:',
      result.base_resp?.ret,
      'list_len:',
      result.list?.length,
      'total:',
      result.total
    );
    logToFile(`${logPrefix} ret=${result.base_resp?.ret}, list_len=${result.list?.length}, total=${result.total}`);

    if (result.base_resp?.ret === 200003) {
      console.error('[getAccountInfoByName] session expired');
      logToFile(`${logPrefix} session expired`);
      return null;
    }

    if (result.base_resp?.ret !== 0) {
      console.error('[getAccountInfoByName] failed:', result.base_resp);
      logToFile(`${logPrefix} failed: ${JSON.stringify(result.base_resp)}`);
      return null;
    }

    if (result.list && result.list.length > 0) {
      console.log('[getAccountInfoByName] found:', result.list[0]?.nickname);
      logToFile(`${logPrefix} found: ${result.list[0]?.nickname}`);
      return result.list[0];
    } else {
      console.log('[getAccountInfoByName] not found, total:', result.total);
      logToFile(`${logPrefix} not found, total=${result.total}`);
      return null;
    }
  } catch (e: any) {
    console.error('[getAccountInfoByName] error:', e);
    logToFile(`${logPrefix} error: ${String(e)}`);
    return null;
  }
}

/**
 * 获取公众号最新文章列表
 * @param fakeid 公众号 fakeid
 * @param count 获取文章数量
 * @param token 微信 token
 * @param cookies 微信 cookies
 * @param event H3Event
 */
async function fetchLatestArticles(
  fakeid: string,
  count: number,
  token: string,
  cookies: string,
  event: H3Event
): Promise<
  Array<{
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
  }>
> {
  const articles: any[] = [];
  const logPrefix = `[fetchLatestArticles] fakeid=${fakeid}, count=${count}`;

  try {
    console.log(logPrefix, '开始请求');
    logToFile(`${logPrefix} 开始请求`);

    const result = await proxyMpRequest({
      event,
      cookie: cookies, // 显式传递 cookies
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

    console.log('[fetchLatestArticles] 收到响应:');
    console.log('[fetchLatestArticles]   base_resp:', result.base_resp);
    console.log('[fetchLatestArticles]   msg_list:', result.msg_list?.substring(0, 200) + '...' || 'null');
    console.log('[fetchLatestArticles]   can_use_count:', result.can_use_count);
    console.log('[fetchLatestArticles]   publish_page:', result.publish_page ? 'exists' : 'null');
    console.log('[fetchLatestArticles]   完整响应 keys:', Object.keys(result).join(', '));

    logToFile(
      `${logPrefix} 收到响应: ret=${result.base_resp?.ret}, msg_list=${result.msg_list ? 'exists(' + typeof result.msg_list + ')' : 'null'}`
    );
    logToFile(`${logPrefix} 完整响应 keys: ${Object.keys(result).join(', ')}`);

    // 统一获取 msgList，支持 msg_list 和 publish_page 两种格式
    let msgList: any[] = [];

    if (result.msg_list) {
      // 情况1：有 msg_list 字段
      try {
        msgList = JSON.parse(result.msg_list);
        console.log('[fetchLatestArticles] msg_list 解析成功, length:', msgList.length);
        logToFile(`${logPrefix} msg_list 解析成功, length=${msgList.length}`);
      } catch (e) {
        console.error('[fetchLatestArticles] msg_list JSON 解析失败:', e);
        console.log('[fetchLatestArticles] msg_list 原始内容:', result.msg_list.substring(0, 500));
        logToFile(`${logPrefix} msg_list JSON 解析失败: ${String(e)}`);
        return [];
      }
    } else if (result.publish_page) {
      // 情况2：msg_list 为空，尝试使用 publish_page
      console.log('[fetchLatestArticles] 警告: 未收到 msg_list，尝试使用 publish_page');
      logToFile(`${logPrefix} 警告: 未收到 msg_list，尝试使用 publish_page`);
      logToFile(`${logPrefix} publish_page 类型: ${typeof result.publish_page}`);

      try {
        const publishPageData =
          typeof result.publish_page === 'string' ? JSON.parse(result.publish_page) : result.publish_page;

        console.log('[fetchLatestArticles] publish_page 解析结果 keys:', Object.keys(publishPageData).join(', '));
        logToFile(`${logPrefix} publish_page 解析 keys: ${Object.keys(publishPageData).join(', ')}`);

        // publish_page 可能包含 publish_list 字段（微信 API 的实际字段名）
        if (publishPageData.publish_list) {
          msgList = Array.isArray(publishPageData.publish_list)
            ? publishPageData.publish_list
            : [publishPageData.publish_list];
          console.log('[fetchLatestArticles] 从 publish_page.publish_list 获取文章, length:', msgList.length);
          logToFile(`${logPrefix} 从 publish_page.publish_list 获取文章, length=${msgList.length}`);
        } else if (publishPageData.list) {
          // 兼容其他可能的字段名
          msgList = Array.isArray(publishPageData.list) ? publishPageData.list : [publishPageData.list];
          console.log('[fetchLatestArticles] 从 publish_page.list 获取文章, length:', msgList.length);
          logToFile(`${logPrefix} 从 publish_page.list 获取文章, length=${msgList.length}`);
        } else if (publishPageData.msg_list) {
          // 也可能是直接放在 msg_list 字段
          msgList = Array.isArray(publishPageData.msg_list) ? publishPageData.msg_list : [publishPageData.msg_list];
          console.log('[fetchLatestArticles] 从 publish_page.msg_list 获取文章, length:', msgList.length);
          logToFile(`${logPrefix} 从 publish_page.msg_list 获取文章, length=${msgList.length}`);
        }
      } catch (e) {
        console.error('[fetchLatestArticles] publish_page 解析失败:', e);
        logToFile(`${logPrefix} publish_page 解析失败: ${String(e)}`);
      }
    } else {
      // 情况3：msg_list 和 publish_page 都不存在
      console.log('[fetchLatestArticles] 错误: 未收到 msg_list 或 publish_page');
      logToFile(`${logPrefix} 错误: 未收到 msg_list 或 publish_page`);
      logToFile(`${logPrefix} 可用字段: ${Object.keys(result).join(', ')}`);
      return [];
    }

    if (msgList.length === 0) {
      console.log('[fetchLatestArticles] 警告: msg_list 为空数组');
      logToFile(`${logPrefix} 警告: msg_list 为空数组`);
      return [];
    }

    for (const item of msgList) {
      console.log('[fetchLatestArticles] 处理 item, publish_info:', item.publish_info ? 'exists' : 'null');
      logToFile(`${logPrefix} 处理 item, publish_info=${item.publish_info ? 'exists' : 'null'}`);

      const publishInfo = item.publish_info ? JSON.parse(item.publish_info) : null;
      console.log('[fetchLatestArticles] publishInfo:', publishInfo ? 'exists' : 'null');
      logToFile(`${logPrefix} publishInfo=${publishInfo ? 'exists' : 'null'}`);

      if (!publishInfo || !publishInfo.appmsgex) {
        console.log('[fetchLatestArticles] 跳过: 缺少 appmsgex');
        logToFile(`${logPrefix} 跳过: 缺少 appmsgex`);
        continue;
      }

      console.log('[fetchLatestArticles] appmsgex length:', publishInfo.appmsgex.length);
      logToFile(`${logPrefix} appmsgex length=${publishInfo.appmsgex.length}`);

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
    console.error('[fetchLatestArticles] 异常:', e);
    console.error('[fetchLatestArticles] 堆栈:', e.stack);
    logToFile(`${logPrefix} 异常: ${String(e)}`);
    return [];
  }
}
