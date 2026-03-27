/**
 * 获取公众号文章链接列表（不包含文章具体内容）
 * 支持传入期望的文章数量参数，默认为 20
 */
import type { ArticleLinkItem } from '~/types/types';
import { getTokenFromStore } from '~/server/utils/CookieStore';
import { proxyMpRequest } from '~/server/utils/proxy-request';
import { checkRateLimit, getRateLimitStatus } from '~/server/utils/rate-limiter';

interface RequestBody {
  fakeid: string;
  count?: number;
}

// 限制最大请求数，避免过度调用
const MAX_REQUESTS = 10;
const BATCH_SIZE = 20;

export default defineEventHandler(async (event) => {
  // 限流检查
  const clientIp = getClientIp(event);
  const rateLimitKey = `getArticleLinks:${clientIp}`;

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

  const token = await getTokenFromStore(event);
  if (!token) {
    setResponseStatus(event, 401);
    return { ret: -1, errmsg: '未登录或登录已过期，请重新扫码登录' };
  }

  const body = await readBody<RequestBody>(event) as RequestBody | undefined;
  if (!body || !body.fakeid) {
    setResponseStatus(event, 400);
    return { ret: -1, errmsg: 'fakeid 不能为空' };
  }
  const fakeid = body.fakeid;
  // 限制最大请求数，避免过度调用
  const count = Math.min(body.count || 20, MAX_REQUESTS * BATCH_SIZE);

  try {
    const articles = await fetchArticleLinks(fakeid, count, event);

    return {
      ret: 0,
      articles,
      total_count: articles.length,
    };
  } catch (e: any) {
    console.error('获取文章链接失败:', e);
    return {
      ret: -1,
      errmsg: e.message || '获取文章链接失败',
    };
  }
});

/**
 * 获取公众号文章链接
 */
async function fetchArticleLinks(
  fakeid: string,
  count: number,
  event: H3Event
): Promise<ArticleLinkItem[]> {
  const articles: ArticleLinkItem[] = [];
  let begin = 0;
  let requestCount = 0;

  while (articles.length < count && requestCount < MAX_REQUESTS) {
    // 使用 proxyMpRequest 调用 appmsgpublish 接口
    const result = await proxyMpRequest({
      event,
      method: 'GET',
      endpoint: 'https://mp.weixin.qq.com/cgi-bin/appmsgpublish',
      query: {
        action: 'getmsg',
        begin: begin,
        count: BATCH_SIZE, // 每次获取 20 篇
        keyword: '',
        token: await getTokenFromStore(event),
        lang: 'zh_CN',
        f: 'json',
        ajax: '1',
      },
      parseJson: true,
    }).catch(e => {
      console.error('获取文章列表失败:', e);
      return null;
    });

    if (!result || !result.msg_list) {
      break;
    }

    const msgList = JSON.parse(result.msg_list);
    if (msgList.length === 0) {
      break;
    }

    // 从 publish_page 中获取 total_count
    if (result.publish_page) {
      const publishPage = JSON.parse(result.publish_page);
      // total_count = publishPage.total_count || 0;
    }

    for (const item of msgList) {
      const publishInfo = item.publish_info ? JSON.parse(item.publish_info) : null;
      if (!publishInfo || !publishInfo.appmsgex) {
        continue;
      }

      const appmsgex = publishInfo.appmsgex;
      for (const msg of appmsgex) {
        // 只返回必要信息，不包含具体内容
        const article: ArticleLinkItem = {
          title: msg.title,
          link: msg.link,
          digest: msg.digest,
          author: msg.author_name,
          create_time: msg.create_time,
          update_time: msg.update_time,
          cover: msg.cover,
          appmsgid: msg.appmsgid,
          itemidx: msg.itemidx,
          is_deleted: msg.is_deleted || false,
        };
        articles.push(article);

        if (articles.length >= count) {
          break;
        }
      }
      if (articles.length >= count) {
        break;
      }
    }

    if (articles.length >= count) {
      break;
    }

    begin = result.next_begin || 0;
    requestCount++;
  }

  return articles;
}
