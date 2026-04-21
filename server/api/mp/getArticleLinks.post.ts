/**
 * 获取公众号文章链接列表（不包含文章具体内容）
 * 支持传入期望的文章数量参数，默认为 20
 */
import type { ArticleLinkItem } from '~/types/types';
import { getTokenFromStore, getCookieFromStore } from '~/server/utils/CookieStore';
import { proxyMpRequest } from '~/server/utils/proxy-request';
import { checkRateLimit, getRateLimitStatus } from '~/server/utils/rate-limiter';

interface RequestBody {
  fakeid: string;
  count?: number;
}

// 限制最大请求数，避免过度调用
const MAX_REQUESTS = 10;
const BATCH_SIZE = 20;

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
  console.log('========== [getArticleLinks] 请求开始 ==========');

  // 限流检查
  const clientIp = getClientIp(event);
  const rateLimitKey = `getArticleLinks:${clientIp}`;

  if (!checkRateLimit(rateLimitKey)) {
    const status = getRateLimitStatus(rateLimitKey);
    console.warn(`[getArticleLinks] 限流检查失败, IP: ${clientIp}, status:`, status);
    setResponseStatus(event, 429);
    return {
      ret: -1,
      errmsg: '请求过于频繁，请稍后再试',
      articles: [],
      total_count: 0,
    };
  }

  console.log('[getArticleLinks] 客户端 IP:', clientIp);

  const token = await getTokenFromStore(event);
  console.log('[getArticleLinks] token 获取结果:', token ? `find (${token.substring(0, 10)}...)` : 'null');

  if (!token) {
    console.warn('[getArticleLinks] 未找到 token，返回 401');
    setResponseStatus(event, 401);
    return { ret: -1, errmsg: '未登录或登录已过期，请重新扫码登录' };
  }

  const body = await readBody<RequestBody>(event) as RequestBody | undefined;
  if (!body || !body.fakeid) {
    console.warn('[getArticleLinks] 请求验证失败: body 或 fakeid 为空');
    setResponseStatus(event, 400);
    return { ret: -1, errmsg: 'fakeid 不能为空' };
  }
  const fakeid = body.fakeid;
  // 限制最大请求数，避免过度调用
  const count = Math.min(body.count || 20, MAX_REQUESTS * BATCH_SIZE);
  console.log('[getArticleLinks] 收到请求, fakeid:', fakeid, 'count:', count);

  try {
    const articles = await fetchArticleLinks(fakeid, count, event);
    console.log('[getArticleLinks] 文章列表获取完成, count:', articles.length);
    console.log('========== [getArticleLinks] 请求完成 ==========');

    return {
      ret: 0,
      articles,
      total_count: articles.length,
    };
  } catch (e: any) {
    console.error('[getArticleLinks] 请求异常:', e);
    console.error('[getArticleLinks] 异常堆栈:', e.stack);
    console.error('========== [getArticleLinks] 请求失败 ==========');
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
  console.log('[fetchArticleLinks] 开始获取 cookie...');
  const cookies = await getCookieFromStore(event);
  console.log('[fetchArticleLinks] cookie 获取结果:', cookies ? 'found (length: ' + cookies.length + ')' : 'null');

  if (cookies) {
    console.log('[fetchArticleLinks] cookies 内容:', cookies.substring(0, 100) + '...');
  }

  const articles: ArticleLinkItem[] = [];
  let begin = 0;
  let requestCount = 0;

  while (articles.length < count && requestCount < MAX_REQUESTS) {
    console.log(`[fetchArticleLinks] 第 ${requestCount + 1} 次请求微信 API, begin: ${begin}, count: ${BATCH_SIZE}`);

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
      console.error('[fetchArticleLinks] 请求异常:', e);
      return null;
    });

    if (!result) {
      console.log('[fetchArticleLinks] 未收到有效响应，停止请求');
      break;
    }

    if (!result.msg_list) {
      console.log('[fetchArticleLinks] 未收到 msg_list，停止请求');
      break;
    }

    const msgList = JSON.parse(result.msg_list);
    console.log('[fetchArticleLinks] msg_list 解析成功, length:', msgList.length);

    if (msgList.length === 0) {
      console.log('[fetchArticleLinks] msg_list 为空，停止请求');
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
        console.log('[fetchArticleLinks] 跳过无效 item');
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
          console.log(`[fetchArticleLinks] 已获取足够文章 (${count})，停止请求`);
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
    console.log(`[fetchArticleLinks] 继续下一页请求, new begin: ${begin}`);
  }

  console.log(`[fetchArticleLinks] 文章列表获取完成, total count: ${articles.length}`);
  return articles;
}
