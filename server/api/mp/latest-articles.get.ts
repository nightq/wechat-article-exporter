/**
 * 获取公众号最新文章 API
 * 从服务端 KV 直接读取，不需要从微信获取
 *
 * 请求方式: GET
 * 路径参数:
 *   - fakeid: 公众号 fakeid（可选，不传则返回所有公众号）
 *
 * 响应:
 * {
 *   "ret": 0,
 *   "data": {
 *     "fakeid": "xxx",
 *     "nickname": "公众号名称",
 *     "articles": [...],
 *     "updatedAt": 1234567890
 *   }
 * }
 * 或返回数组（当不指定 fakeid 时）:
 * {
 *   "ret": 0,
 *   "data": [
 *     { "fakeid": "xxx", "nickname": "...", "articles": [...], "updatedAt": ... },
 *     ...
 *   ]
 * }
 */

import {
  getLatestArticlesFromKV,
  getAllLatestArticlesFromKV,
  getLatestArticlesMeta,
} from '~/server/utils/latest-articles-kv';

export default defineEventHandler(async (event) => {
  // 防止代理服务器缓存
  setHeader(event, 'Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  setHeader(event, 'Pragma', 'no-cache');
  setHeader(event, 'Expires', '0');

  try {
    // 从 query 参数获取 fakeid
    const query = getQuery(event);
    const fakeid = query.fakeid as string | undefined;

    if (fakeid) {
      // 获取指定公众号的最新文章
      const data = await getLatestArticlesFromKV(fakeid);

      if (!data) {
        setResponseStatus(event, 404);
        return {
          ret: -1,
          errmsg: '未找到该公众号的数据',
          data: null,
        };
      }

      return {
        ret: 0,
        data,
      };
    } else {
      // 获取所有公众号的最新文章
      const data = await getAllLatestArticlesFromKV();
      const meta = await getLatestArticlesMeta();

      return {
        ret: 0,
        data,
        meta,
        total: data.length,
      };
    }
  } catch (e: any) {
    console.error('[getLatestArticles] API 异常:', e);
    setResponseStatus(event, 500);
    return {
      ret: -1,
      errmsg: e.message || '获取最新文章失败',
      data: null,
    };
  }
});
