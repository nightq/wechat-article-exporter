import { StorageSerializers } from '@vueuse/core';
import type { LoginAccount } from '~/types/types';

export default () => {
  return useLocalStorage<LoginAccount>('login', null, {
    serializer: StorageSerializers.object,
    // 监听其他标签页的变更
    listenToStorageChanges: true,
  });
};

// 提供一个立即清除登录状态的函数
export function clearLoginAccount() {
  const loginAccount = useLoginAccount();
  loginAccount.value = null;
}
