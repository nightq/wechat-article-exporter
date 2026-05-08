/**
 * 获取公众号最新 N 篇文章链接
 * 注意：此接口仅获取文章链接和基本信息，不包含文章具体内容
 */

import { getCookieFromStore, getTokenFromStore } from '~/server/utils/CookieStore';
import { proxyMpRequest } from '~/server/utils/proxy-request';
import { checkRateLimit, getRateLimitStatus } from '~/server/utils/rate-limiter';

interface RequestBody {
  fakeid: string;
  count: number;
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
  console.log('========== [getLatestArticles] 请求开始 ==========');

  // 防止代理服务器缓存
  setHeader(event, 'Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  setHeader(event, 'Pragma', 'no-cache');
  setHeader(event, 'Expires', '0');

  // 限流检查
  const clientIp = getClientIp(event);
  const rateLimitKey = `getLatestArticles:${clientIp}`;

  if (!checkRateLimit(rateLimitKey)) {
    const status = getRateLimitStatus(rateLimitKey);
    console.warn(`[getLatestArticles] 限流检查失败, IP: ${clientIp}, status:`, status);
    setResponseStatus(event, 429);
    return {
      ret: -1,
      errmsg: '请求过于频繁，请稍后再试',
      articles: [],
      total_count: 0,
    };
  }

  console.log('[getLatestArticles] 客户端 IP:', clientIp);

  const body = (await readBody<RequestBody>(event)) as RequestBody | undefined;
  if (!body || !body.fakeid) {
    console.warn('[getLatestArticles] 请求验证失败: body 或 fakeid 为空');
    setResponseStatus(event, 400);
    return { ret: -1, errmsg: 'fakeid 不能为空', articles: [], total_count: 0 };
  }
  const { fakeid, count = 10 } = body;
  console.log('[getLatestArticles] 收到请求, fakeid:', fakeid, 'count:', count);

  try {
    // 获取登录凭证
    console.log('[getLatestArticles] 开始获取 token...');
    const token = await getTokenFromStore(event);
    console.log('[getLatestArticles] token 获取结果:', token ? `find (${token.substring(0, 10)}...)` : 'null');

    if (!token) {
      console.warn('[getLatestArticles] 未找到 token，返回 401');
      setResponseStatus(event, 401);
      return {
        ret: -1,
        errmsg: '未登录或登录已过期，请重新扫码登录',
        articles: [],
        total_count: 0,
      };
    }

    // 获取公众号信息
    console.log('[getLatestArticles] 开始获取公众号信息, fakeid:', fakeid);
    const accountInfo = await getAccountInfoByFakeid(fakeid, token, event);
    console.log('[getLatestArticles] 公众号信息获取结果:', accountInfo ? 'found' : 'not found');

    if (!accountInfo) {
      console.warn('[getLatestArticles] 公众号未找到，返回 404');
      setResponseStatus(event, 404);
      return {
        ret: -1,
        errmsg: '未找到该公众号',
        articles: [],
        total_count: 0,
      };
    }

    console.log('[getLatestArticles] 公众号信息:', {
      fakeid: accountInfo.fakeid,
      nickname: accountInfo.nickname,
      round_head_img: accountInfo.round_head_img,
    });

    // 获取文章列表
    console.log('[getLatestArticles] 开始获取文章列表, count:', count);
    const articles = await fetchLatestArticles(fakeid, count, token, event);
    console.log('[getLatestArticles] 文章列表获取结果, count:', articles.length);

    console.log('========== [getLatestArticles] 请求完成 ==========');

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
    console.error('[getLatestArticles] 请求异常:', e);
    console.error('[getLatestArticles] 异常堆栈:', e.stack);
    console.error('========== [getLatestArticles] 请求失败 ==========');
    return {
      ret: -1,
      errmsg: e.message || '获取文章失败',
      articles: [],
      total_count: 0,
    };
  }
});

/**
 * 通过 fakeid 获取公众号信息
 */
async function getAccountInfoByFakeid(fakeid: string, token: string, event: H3Event) {
  console.log('[getAccountInfoByFakeid] 开始获取 cookie...');
  const cookies = await getCookieFromStore(event);
  console.log('[getAccountInfoByFakeid] cookie 获取结果:', cookies ? 'found (length: ' + cookies.length + ')' : 'null');

  if (cookies) {
    console.log('[getAccountInfoByFakeid] cookies 内容:', cookies.substring(0, 100) + '...');
  }

  try {
    console.log('[getAccountInfoByFakeid] 请求微信 API, fakeid:', fakeid, 'token:', token.substring(0, 10) + '...');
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
        query: fakeid,
      },
      parseJson: true,
    });

    console.log(
      '[getAccountInfoByFakeid] 微信 API 响应:',
      JSON.stringify({
        base_resp: result.base_resp,
        list_length: result.list ? result.list.length : 0,
        total: result.total,
      })
    );

    if (result.base_resp?.ret === 200003) {
      console.error('[getAccountInfoByFakeid] session 已过期 (ret=200003)，请重新登录');
      return null;
    }

    // 修复：正确处理成功情况
    if (result.base_resp && result.base_resp.ret === 0) {
      if (result.list && result.list.length > 0) {
        console.log('[getAccountInfoByFakeid] 成功找到公众号, name:', result.list[0]?.nickname);
        return result.list[0];
      } else {
        console.log('[getAccountInfoByFakeid] 未在列表中找到公众号, total:', result.total);
        return null;
      }
    }

    console.error('[getAccountInfoByFakeid] 请求失败, base_resp:', result.base_resp);
    return null;
  } catch (e: any) {
    console.error(`[getAccountInfoByFakeid] 请求异常 (fakeid: ${fakeid}):`, e);
    console.error(`[getAccountInfoByFakeid] 异常堆栈:`, e.stack);
    return null;
  }
}

/**
 * 获取公众号最新文章列表
 */
async function fetchLatestArticles(
  fakeid: string,
  count: number,
  token: string,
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
  console.log('[fetchLatestArticles] 开始获取 cookie...');
  const cookies = await getCookieFromStore(event);
  console.log('[fetchLatestArticles] cookie 获取结果:', cookies ? 'found (length: ' + cookies.length + ')' : 'null');

  if (cookies) {
    console.log('[fetchLatestArticles] cookies 内容:', cookies.substring(0, 100) + '...');
  }

  const articles: any[] = [];

  try {
    // 使用 proxyMpRequest 调用 appmsgpublish 接口
    console.log('[fetchLatestArticles] 请求微信 appmsgpublish API...');
    const result = await proxyMpRequest({
      event,
      method: 'GET',
      endpoint: 'https://mp.weixin.qq.com/cgi-bin/appmsgpublish',
      query: {
        action: 'getmsg',
        begin: 0,
        count: count,
        keyword: '',
        token: token,
        lang: 'zh_CN',
        f: 'json',
        ajax: '1',
      },
      parseJson: true,
    }).catch(e => {
      console.error('[fetchLatestArticles] 请求异常:', e);
      return null;
    });

    if (!result) {
      console.log('[fetchLatestArticles] 未收到有效响应，返回空数组');
      return [];
    }

    console.log(
      '[fetchLatestArticles] 微信 API 响应:',
      JSON.stringify({
        msg_list: result.msg_list ? 'found' : 'null',
        next_begin: result.next_begin,
        can_use_count: result.can_use_count,
        publish_page: result.publish_page ? 'found' : 'null',
      })
    );

    if (!result.msg_list) {
      console.log('[fetchLatestArticles] 未收到 msg_list，返回空数组');
      return [];
    }

    const msgList = JSON.parse(result.msg_list);
    console.log('[fetchLatestArticles] msg_list 解析成功, length:', msgList.length);

    for (const item of msgList) {
      const publishInfo = item.publish_info ? JSON.parse(item.publish_info) : null;
      if (!publishInfo || !publishInfo.appmsgex) {
        console.log('[fetchLatestArticles] 跳过无效 item:');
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

    console.log('[fetchLatestArticles] 文章列表获取完成, count:', articles.length);
    return articles.slice(0, count);
  } catch (e: any) {
    console.error(`[fetchLatestArticles] 请求异常 (fakeid: ${fakeid}):`, e);
    console.error(`[fetchLatestArticles] 异常堆栈:`, e.stack);
    return [];
  }
}
