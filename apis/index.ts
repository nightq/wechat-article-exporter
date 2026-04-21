import { request } from '#shared/utils/request';
import { ACCOUNT_LIST_PAGE_SIZE, ARTICLE_LIST_PAGE_SIZE } from '~/config';
import { type MpAccount, updateLastUpdateTime } from '~/store/v2/info';
import { updateArticleCache } from '~/store/v2/article';
import type {
  CommentResponse,
  ParsedCredential,
  ParsedProfileGetMsg,
  ProfileGetMsgResponse,
  SearchBizResponse,
  ArticleLinkItem,
} from '~/types/types';
import type {
  AppMsgEx,
  AppMsgPublishResponse,
  PublishInfo,
  PublishPage,
} from '~/types/types';

const loginAccount = useLoginAccount();
const credentials = useLocalStorage<ParsedCredential[]>('auto-detect-credentials:credentials', []);

/**
 * 获取文章列表
 * @param account
 * @param begin
 * @param keyword
 * @return [文章列表, 是否加载完毕, 文章总数]
 */
export async function getArticleList(
  account: MpAccount,
  begin = 0,
  keyword = ''
): Promise<[AppMsgEx[], boolean, number]> {
  const resp = await request<AppMsgPublishResponse>('/api/web/mp/appmsgpublish', {
    query: {
      id: account.fakeid,
      begin: begin,
      size: ARTICLE_LIST_PAGE_SIZE,
      keyword: keyword,
    },
  });

  if (resp.base_resp.ret === 0) {
    const publish_page: PublishPage = JSON.parse(resp.publish_page);
    const publish_list = (publish_page.publish_list || []).filter(item => !!item.publish_info);

    // 返回的文章数量为0就表示已加载完毕
    const isCompleted = publish_list.length === 0;

    // 更新缓存，注意带有关键字搜索的结果不能写入缓存
    if (!keyword) {
      try {
        await updateArticleCache(account, publish_page);

        if (begin === 0) {
          await updateLastUpdateTime(account.fakeid);
        }
      } catch (e) {
        console.error('写入文章缓存失败:', e);
      }
    }

    const articles = publish_list.flatMap(item => {
      const publish_info: PublishInfo = JSON.parse(item.publish_info);
      return publish_info.appmsgex;
    });
    return [articles, isCompleted, publish_page.total_count];
  } else if (resp.base_resp.ret === 200003) {
    loginAccount.value = null;
    throw new Error('session expired');
  } else {
    throw new Error(`${resp.base_resp.ret}:${resp.base_resp.err_msg}`);
  }
}

/**
 * 搜索公众号
 * @param begin
 * @param keyword
 */
export async function searchAccounts(begin = 0, keyword = ''): Promise<[SearchBizResponse['list'], boolean]> {
  const resp = await request<SearchBizResponse>('/api/web/mp/searchAccounts', {
    query: {
      begin: begin,
      size: ACCOUNT_LIST_PAGE_SIZE,
      keyword: keyword,
    },
  });

  if (resp.base_resp.ret === 0) {
    // 公众号判断是否结束的逻辑与文章不太一样
    // 当第一页的结果就少于5个则结束，否则只有当搜索结果为空才表示结束
    const isCompleted = begin === 0 ? resp.total < ACCOUNT_LIST_PAGE_SIZE : resp.total === 0;

    return [resp.list, isCompleted];
  } else if (resp.base_resp.ret === 200003) {
    loginAccount.value = null;
    throw new Error('session expired');
  } else {
    throw new Error(`${resp.base_resp.ret}:${resp.base_resp.err_msg}`);
  }
}

/**
 * 获取评论
 * @param commentId
 */
export async function getComment(commentId: string) {
  try {
    // 本地设置的 credentials
    const credentials = JSON.parse(window.localStorage.getItem('credentials')!);
    if (!credentials || !credentials.__biz || !credentials.pass_ticket || !credentials.key || !credentials.uin) {
      console.warn('credentials not set');
      return null;
    }
    const response = await request<CommentResponse>('/api/web/misc/comment', {
      query: {
        comment_id: commentId,
        ...credentials,
      },
    });
    if (response.base_resp.ret === 0) {
      return response;
    } else {
      return null;
    }
  } catch (e) {
    console.warn('credentials parse error', e);
    return null;
  }
}

/**
 * 获取公众号文章列表
 * @description 该接口采用微信接口，而非公众号平台接口，因此需要先获取 Credentials
 * @param fakeid
 * @param begin
 */
export async function getArticleListWithCredential(fakeid: string, begin = 0) {
  const targetCredential = credentials.value.find(item => item.biz === fakeid);
  if (!targetCredential) {
    throw new Error('目标公众号的 Credential 未设置');
  }

  const resp = await request<ProfileGetMsgResponse>('/api/web/mp/profile_ext_getmsg', {
    query: {
      id: fakeid,
      begin: begin,
      size: 10,
      uin: targetCredential.uin,
      key: targetCredential.key,
      pass_ticket: targetCredential.pass_ticket,
    },
  });
  if (resp.ret === 0) {
    return JSON.parse(resp.general_msg_list) as ParsedProfileGetMsg[];
  } else {
    throw new Error(`${resp.ret}:${resp.errmsg}`);
  }
}

/**
 * 获取公众号文章链接列表（不包含文章具体内容）
 * @param fakeid 公众号 ID
 * @param count 文章数量，默认 20
 * @returns 文章链接列表
 */
export async function getArticleLinks(fakeid: string, count = 20): Promise<{ articles: ArticleLinkItem[]; total_count: number }> {
  const result = await request<{ ret: number; errmsg?: string; articles: ArticleLinkItem[]; total_count: number }>('/api/mp/getArticleLinks', {
    method: 'POST',
    body: {
      fakeid,
      count,
    },
  });

  if (result.ret !== 0) {
    throw new Error(result.errmsg || `获取文章链接失败: ${result.ret}`);
  }

  return { articles: result.articles, total_count: result.total_count };
}

/**
 * 获取已添加的公众号列表
 * @returns 公众号列表
 */
export async function getMyAccounts(): Promise<{ ret: number; errmsg?: string; accounts: any[]; total: number }> {
  const result = await request<{ ret: number; errmsg?: string; accounts: any[]; total: number }>('/api/mp/getMyAccounts', {
    method: 'POST',
    body: {},
  });

  return result;
}

/**
 * 获取公众号最新文章链接
 * @param fakeid 公众号 ID
 * @param count 文章数量，默认 10
 * @returns 文章链接列表
 */
export async function getLatestArticles(fakeid: string, count = 10): Promise<{ ret: number; errmsg?: string; account?: any; articles: any[]; total_count: number }> {
  const result = await request<{ ret: number; errmsg?: string; account?: any; articles: any[]; total_count: number }>('/api/mp/getLatestArticles', {
    method: 'POST',
    body: {
      fakeid,
      count,
    },
  });

  return result;
}

/**
 * 获取公众号最新文章
 * @param name 公众号名字（必须）
 * @param count 获取文章数量（可选，默认2）
 * @returns 文章列表
 */
export async function getLatest5Articles(name: string, count?: number): Promise<{ ret: number; errmsg?: string; account?: any; articles: any[]; total_count: number }> {
  const result = await request<{ ret: number; errmsg?: string; account?: any; articles: any[]; total_count: number }>('/api/mp/getLatest5Articles', {
    method: 'GET',
    query: {
      name,
      count: count ? count.toString() : undefined,
    },
  });

  return result;
}

/**
 * 同步公众号最新 N 篇文章到第三方内容库
 * @param name 公众号名字
 * @param count 文章数量，默认 5
 * @returns 同步结果
 */
export async function syncToContentDB(name: string, count = 5): Promise<{ ret: number; errmsg?: string; account?: any; synced_count: number; failed_count: number; results: any[] }> {
  const result = await request<{ ret: number; errmsg?: string; account?: any; synced_count: number; failed_count: number; results: any[] }>('/api/mp/syncToContentDB', {
    method: 'POST',
    body: {
      name,
      count,
    },
  });

  return result;
}

/**
 * 获取文章内容和阅读量
 * @param url 文章链接
 * @returns 文章内容和阅读量
 */
export async function getArticleContent(url: string): Promise<{ ret: number; url?: string; status?: string; commentId?: string; article?: any }> {
  const result = await request<{ ret: number; url?: string; status?: string; commentId?: string; article?: any }>('/api/mp/getArticleContent', {
    method: 'POST',
    body: {
      url: encodeURIComponent(url),
    },
  });

  return result;
}
