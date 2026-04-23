<script setup lang="ts">
import { websiteName } from '~/config';

useHead({
  title: `Cookie 同步设置 | ${websiteName}`,
});
</script>

<template>
  <div class="p-6 max-w-4xl mx-auto">
    <h1 class="text-2xl font-bold mb-6">设置</h1>

    <div class="space-y-6">
      <!-- Cookie 同步 -->
      <CookieRefreshButton />

      <!-- 使用说明 -->
      <div class="p-4 bg-gray-50 rounded-lg">
        <h3 class="text-lg font-semibold mb-3">API 使用说明</h3>

        <div class="space-y-4 text-sm">
          <div>
            <p class="font-medium mb-2">获取最新文章：</p>
            <pre class="p-3 bg-gray-800 text-gray-100 rounded overflow-x-auto"><code>curl "http://localhost:3000/api/mp/getLatest5Articles?fakeid=MzA4OTUxMzA0Mg==&name=硅基原住民&count=5" \
  -H "X-Auth-Key: YOUR_AUTH_KEY"</code></pre>
          </div>

          <div>
            <p class="font-medium mb-2">批量同步：</p>
            <pre class="p-3 bg-gray-800 text-gray-100 rounded overflow-x-auto"><code>curl -X POST "http://localhost:3000/api/mp/batchSync" \
  -H "Content-Type: application/json" \
  -H "X-Auth-Key: YOUR_AUTH_KEY" \
  -d '{
    "count": 5,
    "fakeids": ["MzA4OTUxMzA0Mg=="]
  }'</code></pre>
          </div>

          <div class="p-3 bg-yellow-50 rounded text-yellow-800">
            <p class="font-semibold">⚠️ 注意</p>
            <p>API 调用需要使用有效的 AuthKey。如果调用失败，请先在当前页面点击"立即刷新"按钮同步 Cookie。</p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
