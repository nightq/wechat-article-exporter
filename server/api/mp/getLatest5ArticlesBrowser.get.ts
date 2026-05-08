/**
 * 获取公众号最新 N 篇文章（浏览器版本）
 * 这个 API 只能从浏览器调用，会使用浏览器中的有效 session
 *
 * 请求参数：
 * - fakeid: 公众号 fakeid（必须）
 * - name: 公众号名字（可选）
 * - count: 获取文章数量（可选，默认5）
 */

import { getCookieFromStore, getTokenFromStore } from '~/server/utils/CookieStore';
import { logToFile } from '~/server/utils/log-file';
import { proxyMpRequest } from '~/server/utils/proxy-request';

export default defineEventHandler(async event => {
  console.log('========== [getLatest5ArticlesBrowser] 请求开始 ==========');
  logToFile('[getLatest5ArticlesBrowser] 收到请求');

  // 从查询参数获取
  const query = getQuery(event);
  const fakeid = query.fakeid as string;
  const name = query.name as string | undefined;
  const count = query.count ? parseInt(query.count as string) : 5;

  if (!fakeid) {
    console.warn('[getLatest5ArticlesBrowser] 缺少 fakeid 参数');
    logToFile('[getLatest5ArticlesBrowser] 缺少 fakeid 参数');
    setResponseStatus(event, 400);
    return {
      ret: -1,
      errmsg: '缺少 fakeid 参数',
      articles: [],
      total_count: 0,
    };
  }

  console.log('[getLatest5ArticlesBrowser] fakeid:', fakeid, 'name:', name, 'count:', count);
  logToFile(`[getLatest5ArticlesBrowser] fakeid: ${fakeid}, name: ${name}, count: ${count}`);

  try {
    // 从浏览器请求中获取凭证（不使用 authKey）
    console.log('[getLatest5ArticlesBrowser] 从浏览器请求获取凭证...');
    logToFile('[getLatest5ArticlesBrowser] 从浏览器请求获取凭证...');

    const token = await getTokenFromStore(event);
    const cookies = await getCookieFromStore(event);

    console.log('[getLatest5ArticlesBrowser] token:', token ? `found (${token.substring(0, 10)}...)` : 'null');
    console.log('[getLatest5ArticlesBrowser] cookies:', cookies ? `found (${cookies.length} chars)` : 'null');
    logToFile(
      `[getLatest5ArticlesBrowser] token: ${token ? 'found' : 'null'}, cookies: ${cookies ? 'found (' + cookies.length + ' chars)' : 'null'}`
    );

    if (!token || !cookies) {
      console.warn('[getLatest5ArticlesBrowser] 未找到有效的登录凭证');
      logToFile('[getLatest5ArticlesBrowser] 未找到有效的登录凭证');
      setResponseStatus(event, 401);
      return {
        ret: -1,
        errmsg: '未登录或登录已过期，请重新扫码登录',
        articles: [],
        total_count: 0,
      };
    }

    // 调用微信 API 获取文章
    console.log('[getLatest5ArticlesBrowser] 调用微信 API...');
    logToFile('[getLatest5ArticlesBrowser] 调用微信 API...');

    const result = await proxyMpRequest({
      event,
      cookie: cookies,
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

    console.log('[getLatest5ArticlesBrowser] API 响应:', result.base_resp);
    logToFile(`[getLatest5ArticlesBrowser] API 响应: ret=${result.base_resp?.ret}`);

    // 检查 session 是否有效
    if (result.base_resp?.ret === 200003) {
      console.warn('[getLatest5ArticlesBrowser] session 已过期');
      logToFile('[getLatest5ArticlesBrowser] session 已过期');
      setResponseStatus(event, 401);
      return {
        ret: -1,
        errmsg: '登录已过期，请重新扫码登录',
        articles: [],
        total_count: 0,
      };
    }

    if (result.base_resp?.ret !== 0) {
      console.error('[getLatest5ArticlesBrowser] API 调用失败:', result.base_resp);
      logToFile(`[getLatest5ArticlesBrowser] API 调用失败: ${JSON.stringify(result.base_resp)}`);
      setResponseStatus(event, 500);
      return {
        ret: -1,
        errmsg: result.base_resp?.err_msg || '获取文章失败',
        articles: [],
        total_count: 0,
      };
    }

    // 解析文章列表
    let msgList: any[] = [];

    if (result.msg_list) {
      try {
        msgList = JSON.parse(result.msg_list);
        console.log('[getLatest5ArticlesBrowser] msg_list 解析成功, length:', msgList.length);
        logToFile(`[getLatest5ArticlesBrowser] msg_list 解析成功, length: ${msgList.length}`);
      } catch (e) {
        console.error('[getLatest5ArticlesBrowser] msg_list 解析失败:', e);
        logToFile(`[getLatest5ArticlesBrowser] msg_list 解析失败: ${String(e)}`);
      }
    } else if (result.publish_page) {
      try {
        const publishPageData =
          typeof result.publish_page === 'string' ? JSON.parse(result.publish_page) : result.publish_page;

        if (publishPageData.publish_list) {
          msgList = Array.isArray(publishPageData.publish_list)
            ? publishPageData.publish_list
            : [publishPageData.publish_list];
          console.log('[getLatest5ArticlesBrowser] 从 publish_page 获取文章, length:', msgList.length);
          logToFile(`[getLatest5ArticlesBrowser] 从 publish_page 获取文章, length: ${msgList.length}`);
        }
      } catch (e) {
        console.error('[getLatest5ArticlesBrowser] publish_page 解析失败:', e);
        logToFile(`[getLatest5ArticlesBrowser] publish_page 解析失败: ${String(e)}`);
      }
    }

    // 提取文章信息
    const articles: any[] = [];

    for (const item of msgList) {
      const publishInfo = item.publish_info ? JSON.parse(item.publish_info) : null;

      if (!publishInfo || !publishInfo.appmsgex) {
        continue;
      }

      for (const article of publishInfo.appmsgex) {
        articles.push({
          title: article.title,
          link: article.link,
          digest: article.digest,
          author: article.author,
          create_time: article.create_time,
          update_time: article.update_time,
          cover: article.cover,
          appmsgid: article.appmsgid,
          itemidx: article.itemidx,
          is_deleted: article.is_deleted || false,
        });

        if (articles.length >= count) {
          break;
        }
      }

      if (articles.length >= count) {
        break;
      }
    }

    console.log('[getLatest5ArticlesBrowser] 成功获取', articles.length, '篇文章');
    logToFile(`[getLatest5ArticlesBrowser] 成功获取 ${articles.length} 篇文章`);

    return {
      ret: 0,
      account: {
        fakeid,
        nickname: name || '未知公众号',
      },
      articles,
      total_count: articles.length,
    };
  } catch (e: any) {
    console.error('[getLatest5ArticlesBrowser] 异常:', e);
    logToFile(`[getLatest5ArticlesBrowser] 异常: ${String(e)}`);
    setResponseStatus(event, 500);
    return {
      ret: -1,
      errmsg: e.message || '获取文章失败',
      articles: [],
      total_count: 0,
    };
  }
});
