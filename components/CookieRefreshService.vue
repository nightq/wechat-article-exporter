<script setup lang="ts">
/**
 * Cookie 刷新服务
 * 自动将浏览器中的有效 session 同步到服务器
 */

const REFRESH_INTERVAL = 30 * 60 * 1000; // 30 分钟
const STORAGE_KEY = 'wechat_mp_auth_key';
const LAST_REFRESH_KEY = 'wechat_mp_last_refresh';

// 检查是否需要刷新
function shouldRefresh(): boolean {
  const lastRefresh = localStorage.getItem(LAST_REFRESH_KEY);
  if (!lastRefresh) return true;

  const elapsed = Date.now() - parseInt(lastRefresh);
  return elapsed > REFRESH_INTERVAL;
}

// 刷新 cookie
async function refreshCookie() {
  try {
    // 获取 token
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get('token');

    if (!token) {
      console.log('[CookieRefreshService] 未找到 token，跳过刷新');
      return;
    }

    // 获取 cookies
    const rawCookies = document.cookie
      .split(';')
      .map(c => c.trim())
      .filter(c => c);
    if (rawCookies.length === 0) {
      console.log('[CookieRefreshService] 未找到 cookies，跳过刷新');
      return;
    }

    // 构建 set-cookie 格式
    const setCookies = rawCookies.map(cookie => {
      const [name, ...valueParts] = cookie.split('=');
      const value = valueParts.join('=');
      const expireDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      return `${name.trim()}=${value}; Path=/; Domain=.weixin.qq.com; Expires=${expireDate.toUTCString()}`;
    });

    console.log('[CookieRefreshService] 正在刷新 cookie...');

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
      // 保存 authKey
      localStorage.setItem(STORAGE_KEY, data.authKey);
      localStorage.setItem(LAST_REFRESH_KEY, Date.now().toString());
      console.log('[CookieRefreshService] ✅ Cookie 刷新成功！AuthKey:', data.authKey.substring(0, 10) + '...');
    } else {
      console.error('[CookieRefreshService] ❌ Cookie 刷新失败:', data.errmsg);
    }
  } catch (error: any) {
    console.error('[CookieRefreshService] ❌ 刷新出错:', error.message);
  }
}

// 启动定时刷新
let refreshTimer: number | null = null;

function startAutoRefresh() {
  // 立即刷新一次（如果需要）
  if (shouldRefresh()) {
    refreshCookie();
  }

  // 定时刷新
  refreshTimer = window.setInterval(() => {
    if (shouldRefresh()) {
      refreshCookie();
    }
  }, REFRESH_INTERVAL);

  console.log('[CookieRefreshService] 自动刷新已启动，间隔:', REFRESH_INTERVAL / 1000 / 60, '分钟');
}

function stopAutoRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
    console.log('[CookieRefreshService] 自动刷新已停止');
  }
}

// 页面可见性变化时刷新
function handleVisibilityChange() {
  if (!document.hidden && shouldRefresh()) {
    console.log('[CookieRefreshService] 页面重新可见，检查刷新...');
    refreshCookie();
  }
}

// 启动服务
onMounted(() => {
  startAutoRefresh();
  document.addEventListener('visibilitychange', handleVisibilityChange);
});

onUnmounted(() => {
  stopAutoRefresh();
  document.removeEventListener('visibilitychange', handleVisibilityChange);
});

// 暴露到全局
if (typeof window !== 'undefined') {
  (window as any).$cookieRefreshService = {
    refresh: refreshCookie,
    start: startAutoRefresh,
    stop: stopAutoRefresh,
    getAuthKey: () => localStorage.getItem(STORAGE_KEY),
    getLastRefreshTime: () => {
      const last = localStorage.getItem(LAST_REFRESH_KEY);
      return last ? new Date(parseInt(last)).toLocaleString() : '从未刷新';
    },
  };
}
</script>

<template>
  <!-- 这个组件不渲染任何内容 -->
</template>
