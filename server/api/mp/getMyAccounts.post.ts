/**
 * 获取已添加的公众号列表
 */
import { getAllInfo } from '~/server/kv/info';

export default defineEventHandler(async (event) => {
  try {
    const accounts = await getAllInfo();
    return {
      ret: 0,
      accounts,
      total: accounts.length,
    };
  } catch (e: any) {
    console.error('获取公众号列表失败:', e);
    return {
      ret: -1,
      errmsg: e.message || '获取公众号列表失败',
      accounts: [],
      total: 0,
    };
  }
});
