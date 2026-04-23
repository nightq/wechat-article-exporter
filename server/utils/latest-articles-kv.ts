/**
 * 保存公众号最新文章到 KV 存储
 * 用于对外提供 API 读取最新文章
 */

const LATEST_ARTICLES_KEY_PREFIX = 'latest_articles:';
const LATEST_ARTICLES_META_KEY = 'latest_articles_meta';

interface Article {
  title: string;
  link: string;
  digest?: string;
  author?: string;
  create_time?: number;
  update_time?: number;
  cover?: string;
  appmsgid?: number;
  itemidx?: number;
  is_deleted?: boolean;
}

interface SavedArticle {
  title: string;
  link: string;
  digest: string;
  author: string;
  createTime: number;
  updateTime: number;
  cover: string;
  appmsgid: number;
  itemidx: number;
  fakeid: string;
  nickname: string;
  savedAt: number;
}

interface AccountLatestArticles {
  fakeid: string;
  nickname: string;
  articles: SavedArticle[];
  updatedAt: number;
}

/**
 * 保存公众号最新文章到 KV
 */
export async function saveLatestArticlesToKV(
  fakeid: string,
  nickname: string,
  articles: Article[]
): Promise<void> {
  const kv = useStorage('kv');

  try {
    const savedArticles: SavedArticle[] = articles.map(article => ({
      title: article.title,
      link: article.link,
      digest: article.digest || '',
      author: article.author || '未知作者',
      createTime: article.create_time || 0,
      updateTime: article.update_time || 0,
      cover: article.cover || '',
      appmsgid: article.appmsgid || 0,
      itemidx: article.itemidx || 0,
      fakeid,
      nickname,
      savedAt: Date.now(),
    }));

    const data: AccountLatestArticles = {
      fakeid,
      nickname,
      articles: savedArticles,
      updatedAt: Date.now(),
    };

    const key = `${LATEST_ARTICLES_KEY_PREFIX}${fakeid}`;
    await kv.set(key, data);

    // 更新元数据索引
    await updateMetaIndex(fakeid, nickname);

    console.log(`[saveLatestArticles] 已保存 ${nickname} 的 ${articles.length} 篇文章到 KV`);
  } catch (e: any) {
    console.error(`[saveLatestArticles] 保存失败:`, e);
  }
}

/**
 * 更新元数据索引
 */
async function updateMetaIndex(fakeid: string, nickname: string): Promise<void> {
  const kv = useStorage('kv');

  try {
    const metaKey = LATEST_ARTICLES_META_KEY;
    const existing = await kv.get<Record<string, { nickname: string; updatedAt: number }>>(metaKey);
    let meta: Record<string, { nickname: string; updatedAt: number }> = existing || {};

    meta[fakeid] = {
      nickname,
      updatedAt: Date.now(),
    };

    await kv.set(metaKey, meta);
  } catch (e: any) {
    console.error('[updateMetaIndex] 更新元数据失败:', e);
  }
}

/**
 * 获取指定公众号的最新文章
 */
export async function getLatestArticlesFromKV(
  fakeid: string
): Promise<AccountLatestArticles | null> {
  const kv = useStorage('kv');

  try {
    const key = `${LATEST_ARTICLES_KEY_PREFIX}${fakeid}`;
    const data = await kv.get<AccountLatestArticles>(key);

    return data || null;
  } catch (e: any) {
    console.error(`[getLatestArticles] 获取失败:`, e);
    return null;
  }
}

/**
 * 获取所有公众号的最新文章
 */
export async function getAllLatestArticlesFromKV(): Promise<AccountLatestArticles[]> {
  const kv = useStorage('kv');

  try {
    // 获取元数据索引
    const metaKey = LATEST_ARTICLES_META_KEY;
    const meta = await kv.get<Record<string, { nickname: string; updatedAt: number }>>(metaKey);

    if (!meta) {
      return [];
    }

    const results: AccountLatestArticles[] = [];

    for (const fakeid of Object.keys(meta)) {
      const data = await getLatestArticlesFromKV(fakeid);
      if (data) {
        results.push(data);
      }
    }

    return results;
  } catch (e: any) {
    console.error('[getAllLatestArticles] 获取失败:', e);
    return [];
  }
}

/**
 * 获取元数据索引（用于列出所有有数据的公众号）
 */
export async function getLatestArticlesMeta(): Promise<Record<string, { nickname: string; updatedAt: number }>> {
  const kv = useStorage('kv');

  try {
    const metaKey = LATEST_ARTICLES_META_KEY;
    const data = await kv.get<Record<string, { nickname: string; updatedAt: number }>>(metaKey);

    return data || {};
  } catch (e: any) {
    console.error('[getLatestArticlesMeta] 获取失败:', e);
    return {};
  }
}
