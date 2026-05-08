/**
 * 抓取单篇文章的内容和阅读量
 * 通过解析文章 HTML 提取阅读量、点赞数等信息
 */

import * as cheerio from 'cheerio';
import { checkRateLimit, getRateLimitStatus } from '~/server/utils/rate-limiter';
import { normalizeHtml, parseCgiDataNew, validateHTMLContent } from '~/shared/utils/html';

interface RequestBody {
  url: string;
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
  // 限流检查
  const clientIp = getClientIp(event);
  const rateLimitKey = `getArticleContent:${clientIp}`;

  if (!checkRateLimit(rateLimitKey)) {
    const status = getRateLimitStatus(rateLimitKey);
    setResponseStatus(event, 429);
    return {
      ret: -1,
      errmsg: '请求过于频繁，请稍后再试',
    };
  }

  // 支持从 query 或 body 中获取 url
  let url: string | undefined;

  // 尝试从 query 参数获取（兼容 GET 请求）
  const query = getQuery(event);
  if (query.url) {
    url = query.url;
  } else {
    // 尝试从 body 中获取（兼容 POST 请求）
    const body = (await readBody(event)) as RequestBody | undefined;
    if (body?.url) {
      url = body.url;
    }
  }

  if (!url) {
    setResponseStatus(event, 400);
    return { ret: -1, errmsg: 'url不能为空' };
  }

  const decodedUrl = decodeURIComponent(url.trim());

  try {
    // 抓取文章 HTML
    const rawHtml = await fetch(decodedUrl, {
      headers: {
        Referer: 'https://mp.weixin.qq.com/',
        Origin: 'https://mp.weixin.qq.com',
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/117.0.0.0 Safari/537.36 WAE/1.0',
      },
    }).then(res => res.text());

    // 验证 HTML 内容
    const [status, commentId] = validateHTMLContent(rawHtml);
    if (status !== 'Success') {
      return {
        ret: -1,
        errmsg: `获取文章失败: ${status}`,
        status,
      };
    }

    // 解析 cgiDataNew 获取阅读量等信息
    const cgiData = await parseCgiDataNew(rawHtml);

    // 从 HTML 中提取基本信息
    const articleInfo = extractArticleInfo(rawHtml);

    return {
      ret: 0,
      url: decodedUrl,
      status: 'Success',
      commentId,
      article: {
        // 基本信息
        title: articleInfo.title,
        author: articleInfo.author,
        description: articleInfo.description,
        date: articleInfo.date,
        cover: articleInfo.cover,

        // 阅读量数据（从 cgiData 中获取）
        readNum: cgiData?.appmsgstat?.readNum || articleInfo.readNum,
        likeNum: cgiData?.appmsgstat?.likeNum || articleInfo.likeNum,
        oldReadNum: cgiData?.appmsgstat?.oldReadNum || articleInfo.oldReadNum,
        oldLikeNum: cgiData?.appmsgstat?.oldLikeNum || articleInfo.oldLikeNum,

        // 标签
        tags: cgiData?.appmsgstat?.tags || [],
      },
    };
  } catch (e: any) {
    console.error('抓取文章失败:', e);
    return {
      ret: -1,
      errmsg: e.message || '抓取文章失败',
    };
  }
});

/**
 * 从 HTML 中提取文章基本信息
 */
function extractArticleInfo(html: string): {
  title: string;
  author: string;
  description: string;
  date: number;
  cover: string;
  readNum?: number;
  likeNum?: number;
  oldReadNum?: number;
  oldLikeNum?: number;
} {
  const result: any = {
    title: '',
    author: '',
    description: '',
    date: 0,
    cover: '',
    readNum: undefined,
    likeNum: undefined,
    oldReadNum: undefined,
    oldLikeNum: undefined,
  };

  try {
    const $ = cheerio.load(html);

    // 提取标题
    result.title = $('#js_article h1').text().trim() || '';

    // 提取作者
    result.author = $('#js_author_name .rich_media_meta').text().trim() || '';

    // 提取摘要
    result.description = $('#js_content .rich_media_excerpt').text().trim() || '';

    // 提取封面图
    result.cover = $('#js_image_parent .rich_media_title img')?.attr('src') || '';

    // 提取日期（从 script 中）
    const dateMatch = html.match(/create_time\s*=\s*(\d+)/);
    if (dateMatch) {
      result.date = parseInt(dateMatch[1], 10);
    }

    // 从 cgiDataNew 中提取阅读量（如果存在）
    const cgiDataNewMatch = html.match(/window\.cgiDataNew\s*=\s*({[^}]+})/);
    if (cgiDataNewMatch) {
      try {
        const cgiData = JSON.parse(cgiDataNewMatch[1]);
        if (cgiData.appmsgstat) {
          result.readNum = cgiData.appmsgstat.readNum || 0;
          result.likeNum = cgiData.appmsgstat.likeNum || 0;
          result.oldReadNum = cgiData.appmsgstat.oldReadNum || 0;
          result.oldLikeNum = cgiData.appmsgstat.oldLikeNum || 0;
        }
      } catch {
        // 解析失败则使用默认值
      }
    }
  } catch (e) {
    console.error('提取文章信息失败:', e);
  }

  return result;
}
