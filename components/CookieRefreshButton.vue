<script setup lang="ts">
/**
 * Cookie 刷新按钮
 * 手动触发刷新浏览器 session 到服务器
 */

const loading = ref(false);
const lastRefresh = ref<string>('');
const authKey = ref<string>('');

onMounted(() => {
  // 加载上次刷新信息
  const last = localStorage.getItem('wechat_mp_last_refresh');
  if (last) {
    lastRefresh.value = new Date(parseInt(last)).toLocaleString();
  }

  const key = localStorage.getItem('wechat_mp_auth_key');
  if (key) {
    authKey.value = key.substring(0, 10) + '...';
  }
});

async function refreshCookie() {
  loading.value = true;

  try {
    // 获取 token
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get('token');

    if (!token) {
      throw new Error('未找到 token，请确保您在微信公众号后台页面并已登录');
    }

    // 获取 cookies
    const rawCookies = document.cookie
      .split(';')
      .map(c => c.trim())
      .filter(c => c);
    if (rawCookies.length === 0) {
      throw new Error('未找到 cookies');
    }

    // 构建 set-cookie 格式
    const setCookies = rawCookies.map(cookie => {
      const [name, ...valueParts] = cookie.split('=');
      const value = valueParts.join('=');
      const expireDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      return `${name.trim()}=${value}; Path=/; Domain=.weixin.qq.com; Expires=${expireDate.toUTCString()}`;
    });

    // 发送到服务器
    const response = await fetch('/api/mp/refreshCookie', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        token,
        cookies: setCookies,
      }),
    });

    const data = await response.json();

    if (data.ret === 0) {
      // 保存信息
      localStorage.setItem('wechat_mp_auth_key', data.authKey);
      localStorage.setItem('wechat_mp_last_refresh', Date.now().toString());

      // 更新显示
      authKey.value = data.authKey.substring(0, 10) + '...';
      lastRefresh.value = new Date().toLocaleString();

      // 显示成功提示
      useToast().add({
        title: 'Cookie 刷新成功',
        description: `AuthKey: ${data.authKey.substring(0, 15)}...`,
        color: 'green',
      });

      // 复制 authKey 到剪贴板
      await navigator.clipboard.writeText(data.authKey);
      useToast().add({
        title: 'AuthKey 已复制到剪贴板',
        color: 'blue',
      });
    } else {
      throw new Error(data.errmsg || '刷新失败');
    }
  } catch (error: any) {
    useToast().add({
      title: 'Cookie 刷新失败',
      description: error.message,
      color: 'red',
    });
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="p-4 bg-white rounded-lg shadow">
    <div class="flex items-center justify-between mb-4">
      <div>
        <h3 class="text-lg font-semibold">Cookie 同步</h3>
        <p class="text-sm text-gray-500">
          将浏览器中的微信登录状态同步到服务器，供 API 调用使用
        </p>
      </div>
      <UButton
        :loading="loading"
        :disabled="loading"
        color="primary"
        @click="refreshCookie"
      >
        <template #leading>
          <UIcon name="i-lucide:refresh-cw" />
        </template>
        {{ loading ? '刷新中...' : '立即刷新' }}
      </UButton>
    </div>

    <div class="space-y-2 text-sm">
      <div class="flex items-center gap-2">
        <span class="text-gray-500">AuthKey:</span>
        <code class="px-2 py-1 bg-gray-100 rounded">{{ authKey || '未刷新' }}</code>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-gray-500">上次刷新:</span>
        <span>{{ lastRefresh || '从未' }}</span>
      </div>
    </div>

    <div class="mt-4 p-3 bg-blue-50 rounded text-sm text-blue-700">
      <p class="font-semibold mb-1">💡 提示</p>
      <ul class="list-disc list-inside space-y-1">
        <li>刷新后会自动保存 AuthKey 到 localStorage</li>
        <li>系统每 30 分钟会自动刷新一次</li>
        <li>AuthKey 可用于调用 getLatest5Articles 等 API</li>
      </ul>
    </div>
  </div>
</template>
