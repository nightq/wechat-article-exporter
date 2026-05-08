/**
 * 使用 KV 存储公众号信息（.service 端使用，避免 IndexedDB API 缺失问题）
 */
import type { MpAccount } from '~/store/v2/info';

export type InfoKVKey = string;

// 验证 fakeid 格式（只允许字母、数字、=、+、/）
const FAKEID_REGEX = /^[a-zA-Z0-9=+\/]+$/;

export interface InfoKVValue {
  fakeid: string;
  completed: boolean;
  count: number;
  articles: number;

  // 公众号昵称
  nickname?: string;
  // 公众号头像
  round_head_img?: string;

  // 公众号文章总数
  total_count: number;
  create_time?: number;
  update_time?: number;

  // 最后更新时间
  last_update_time?: number;
}

/**
 * 更新 info 缓存
 * @param mpAccount
 */
export async function updateInfoCache(mpAccount: MpAccount): Promise<boolean> {
  const kv = useStorage('kv');

  // 验证 fakeid 格式
  if (!mpAccount.fakeid || !FAKEID_REGEX.test(mpAccount.fakeid)) {
    console.error('updateInfoCache failed: invalid fakeid format');
    return false;
  }

  const key = `info:${mpAccount.fakeid}`;

  try {
    const existing = await kv.get<InfoKVValue>(key);
    let newEntry: InfoKVValue;

    if (existing) {
      newEntry = {
        ...existing,
        completed: mpAccount.completed ? mpAccount.completed : existing.completed,
        count: existing.count + mpAccount.count,
        articles: existing.articles + mpAccount.articles,
        nickname: mpAccount.nickname || existing.nickname,
        round_head_img: mpAccount.round_head_img || existing.round_head_img,
        total_count: mpAccount.total_count || existing.total_count,
        update_time: Math.round(Date.now() / 1000),
      };
    } else {
      newEntry = {
        fakeid: mpAccount.fakeid,
        completed: mpAccount.completed,
        count: mpAccount.count,
        articles: mpAccount.articles,
        nickname: mpAccount.nickname,
        round_head_img: mpAccount.round_head_img,
        total_count: mpAccount.total_count,
        create_time: Math.round(Date.now() / 1000),
        update_time: Math.round(Date.now() / 1000),
      };
    }

    await kv.set(key, newEntry, {
      expirationTtl: 60 * 60 * 24 * 30, // 30 天过期
    });
    return true;
  } catch (err) {
    console.error('updateInfoCache failed:', err);
    return false;
  }
}

/**
 * 更新最后更新时间
 * @param fakeid
 */
export async function updateLastUpdateTime(fakeid: string): Promise<boolean> {
  const kv = useStorage('kv');

  // 验证 fakeid 格式
  if (!fakeid || !FAKEID_REGEX.test(fakeid)) {
    console.error('updateLastUpdateTime failed: invalid fakeid format');
    return false;
  }

  const key = `info:${fakeid}`;

  try {
    const existing = await kv.get<InfoKVValue>(key);
    if (existing) {
      await kv.set(
        key,
        {
          ...existing,
          last_update_time: Math.round(Date.now() / 1000),
        },
        {
          expirationTtl: 60 * 60 * 24 * 30,
        }
      );
    }
    return true;
  } catch (err) {
    console.error('updateLastUpdateTime failed:', err);
    return false;
  }
}

/**
 * 获取 info 缓存
 * @param fakeid
 */
export async function getInfoCache(fakeid: string): Promise<MpAccount | undefined> {
  const kv = useStorage('kv');

  // 验证 fakeid 格式
  if (!fakeid || !FAKEID_REGEX.test(fakeid)) {
    return undefined;
  }

  const key = `info:${fakeid}`;
  const data = await kv.get<InfoKVValue>(key);
  if (!data) return undefined;

  return {
    fakeid: data.fakeid,
    completed: data.completed,
    count: data.count,
    articles: data.articles,
    nickname: data.nickname,
    round_head_img: data.round_head_img,
    total_count: data.total_count,
    create_time: data.create_time,
    update_time: data.update_time,
    last_update_time: data.last_update_time,
  };
}

/**
 * 获取所有 info 缓存
 */
export async function getAllInfo(): Promise<MpAccount[]> {
  const kv = useStorage('kv');
  // KV 没有遍历 API，需要维护一个索引
  // 这里使用一个特殊 key 来存储 fakeid 列表
  const allKeys = await kv.get<string[]>('info:all_keys');
  if (!allKeys || !Array.isArray(allKeys)) {
    return [];
  }

  const accounts: MpAccount[] = [];
  for (const fakeid of allKeys) {
    // 验证 fakeid 格式
    if (!fakeid || !FAKEID_REGEX.test(fakeid)) {
      continue;
    }
    const key = `info:${fakeid}`;
    const data = await kv.get<InfoKVValue>(key);
    if (data) {
      accounts.push({
        fakeid: data.fakeid,
        completed: data.completed,
        count: data.count,
        articles: data.articles,
        nickname: data.nickname,
        round_head_img: data.round_head_img,
        total_count: data.total_count,
        create_time: data.create_time,
        update_time: data.update_time,
        last_update_time: data.last_update_time,
      });
    }
  }
  return accounts;
}

/**
 * 获取公众号的名称
 * @param fakeid
 */
export async function getAccountNameByFakeid(fakeid: string): Promise<string | null> {
  // 验证 fakeid 格式
  if (!fakeid || !FAKEID_REGEX.test(fakeid)) {
    return null;
  }
  const account = await getInfoCache(fakeid);
  if (!account) {
    return null;
  }
  return account.nickname || null;
}

/**
 * 安全合并公众号信息到 KV（不覆盖已有统计数据）
 * @param mpAccounts
 */
export async function safeUpsertMpAccounts(mpAccounts: MpAccount[]): Promise<void> {
  const kv = useStorage('kv');
  const allKeys = (await kv.get<string[]>('info:all_keys')) || [];

  for (const mpAccount of mpAccounts) {
    if (!mpAccount.fakeid || !FAKEID_REGEX.test(mpAccount.fakeid)) continue;

    const key = `info:${mpAccount.fakeid}`;
    const existing = await kv.get<InfoKVValue>(key);

    let newValue: InfoKVValue;

    if (existing) {
      newValue = {
        ...existing,
        nickname: mpAccount.nickname || existing.nickname,
        round_head_img: mpAccount.round_head_img || existing.round_head_img,
      };
    } else {
      newValue = {
        fakeid: mpAccount.fakeid,
        completed: false,
        count: 0,
        articles: 0,
        total_count: 0,
        nickname: mpAccount.nickname,
        round_head_img: mpAccount.round_head_img,
        create_time: Math.round(Date.now() / 1000),
        update_time: Math.round(Date.now() / 1000),
      };
      if (!allKeys.includes(mpAccount.fakeid)) {
        allKeys.push(mpAccount.fakeid);
      }
    }

    await kv.set(key, newValue, { expirationTtl: 60 * 60 * 24 * 30 });
  }

  await kv.set('info:all_keys', allKeys, { expirationTtl: 60 * 60 * 24 * 30 });
}

/**
 * 批量导入公众号（重置模式，用于手动导入）
 * @param mpAccounts
 */
export async function importMpAccounts(mpAccounts: MpAccount[]): Promise<void> {
  const kv = useStorage('kv');

  // 过滤无效的 fakeid
  const validAccounts = mpAccounts.filter(a => a.fakeid && FAKEID_REGEX.test(a.fakeid));
  if (validAccounts.length === 0) {
    return;
  }

  // 获取现有所有 fakeid 作为索引
  const allKeys = (await kv.get<string[]>('info:all_keys')) || [];
  const newEntries: Record<string, InfoKVValue> = {};

  for (const mpAccount of mpAccounts) {
    // 导入时需要把相关数量置空
    const entry: InfoKVValue = {
      fakeid: mpAccount.fakeid,
      completed: false,
      count: 0,
      articles: 0,
      total_count: 0,
      create_time: undefined,
      update_time: undefined,
      last_update_time: undefined,
    };

    if (mpAccount.nickname) entry.nickname = mpAccount.nickname;
    if (mpAccount.round_head_img) entry.round_head_img = mpAccount.round_head_img;

    newEntries[mpAccount.fakeid] = entry;

    // 添加到索引（去重）
    if (!allKeys.includes(mpAccount.fakeid)) {
      allKeys.push(mpAccount.fakeid);
    }
  }

  // 批量写入
  const tx = kv.transaction();
  for (const [fakeid, entry] of Object.entries(newEntries)) {
    tx.set(`info:${fakeid}`, entry, {
      expirationTtl: 60 * 60 * 24 * 30,
    });
  }
  tx.set('info:all_keys', allKeys, {
    expirationTtl: 60 * 60 * 24 * 30,
  });
  await tx.commit();
}
