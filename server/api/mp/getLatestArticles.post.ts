/**
 * 获取公众号最新 N 篇文章链接
 * 注意：此接口仅获取文章链接和基本信息，不包含文章具体内容
 */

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

export default defineEventHandler(async (event) => {
  // 限流检查
  const clientIp = getClientIp(event);
  const rateLimitKey = `getLatestArticles:${clientIp}`;

  if (!checkRateLimit(rateLimitKey)) {
    const status = getRateLimitStatus(rateLimitKey);
    setResponseStatus(event, 429);
    return {
      ret: -1,
      errmsg: '请求过于频繁，请稍后再试',
      articles: [],
      total_count: 0,
    };
  }

  const body = await readBody<RequestBody>(event) as RequestBody | undefined;
  if (!body || !body.fakeid) {
    setResponseStatus(event, 400);
    return { ret: -1, errmsg: 'fakeid 不能为空', articles: [], total_count: 0 };
  }
  const { fakeid, count = 10 } = body;

  try {
    // 获取登录凭证
    const token = await getTokenFromStore(event);
    if (!token) {
      setResponseStatus(event, 401);
      return {
        ret: -1,
        errmsg: '未登录或登录已过期，请重新扫码登录',
        articles: [],
        total_count: 0,
      };
    }

    // 获取公众号信息
    const accountInfo = await getAccountInfoByFakeid(fakeid, token, event);
    if (!accountInfo) {
      setResponseStatus(event, 404);
      return {
        ret: -1,
        errmsg: '未找到该公众号',
        articles: [],
        total_count: 0,
      };
    }

    // 获取文章列表
    const articles = await fetchLatestArticles(fakeid, count, token, event);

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
    console.error(`获取公众号 ${fakeid} 最新文章失败:`, e);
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
  const cookies = getCookiesFromRequest(event);

  try {
    const result = await $fetch<any>('https://mp.weixin.qq.com/cgi-bin/searchbiz', {
      method: 'GET',
      params: {
        action: 'search_biz',
        token: token,
        lang: 'zh_CN',
        f: 'json',
        ajax: '1',
        query: fakeid,
      },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/117.0.0.0 Safari/537.36 WAE/1.0',
        Cookie: cookies,
      },
      ignoreResponseError: true,
    });

    if (result.base_resp && result.base_resp.ret === 0 && result.list.length > 0) {
      return result.list[0];
    }
    return null;
  } catch (e: any) {
    console.error(`获取公众号信息失败 (fakeid: ${fakeid}):`, e);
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
  const cookies = getCookiesFromRequest(event);
  const articles: any[] = [];

  try {
    // 使用 appmsgpublish 接口获取文章列表
    const result = await $fetch<{
      msg_list: string;
      next_begin: number;
      can_use_count: number;
      publish_page?: string;
    }>('https://mp.weixin.qq.com/cgi-bin/appmsgpublish', {
      method: 'GET',
      params: {
        action: 'getmsg',
        begin: 0,
        count: count,
        keyword: '',
        token: token,
        lang: 'zh_CN',
        f: 'json',
        ajax: '1',
      },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/117.0.0.0 Safari/537.36 WAE/1.0',
        Cookie: cookies,
      },
      ignoreResponseError: true,
    });

    if (!result.msg_list) {
      return [];
    }

    const msgList = JSON.parse(result.msg_list);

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

    return articles.slice(0, count);
  } catch (e: any) {
    console.error(`获取文章列表失败 (fakeid: ${fakeid}):`, e);
    return [];
  }
}
