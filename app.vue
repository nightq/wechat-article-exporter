<template>
  <div :class="isDev ? 'debug-screens' : ''" class="flex flex-col h-screen">
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>

    <UNotifications />
    <UModals />

    <!-- Cookie 刷新服务 - 自动同步浏览器 session 到服务器 -->
    <CookieRefreshService />
  </div>
</template>

<script setup lang="ts">
import { ModuleRegistry } from 'ag-grid-community';
import { AllCommunityModule } from 'ag-grid-community';
import { isDev } from '~/config';
import { isChromeBrowser } from '~/utils';

ModuleRegistry.registerModules([AllCommunityModule]);

if (!isChromeBrowser()) {
  alert('为了更好的用户体验，推荐使用 Chrome 浏览器。');
}

// 启动活跃凭证定期上报（供定时同步任务使用）
import { startActiveAuthReporting } from '~/composables/useActiveAuthReporter';
onMounted(() => {
  startActiveAuthReporting();
});
</script>

<style>
@import 'style.css';
</style>
