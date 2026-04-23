<script setup lang="ts">
/**
 * 获取最新文章工具
 * 用于在浏览器中获取公众号最新文章
 */

const { data, pending, error, execute } = await useFetch('/api/mp/getLatest5ArticlesBrowser', {
  method: 'GET',
  query: {
    fakeid: 'MzA4OTUxMzA0Mg==',
    name: '硅基原住民',
    count: 5,
  },
  immediate: false,
});

const articles = computed(() => data.value?.articles || []);
const totalCount = computed(() => data.value?.total_count || 0);

async function fetchArticles() {
  await execute();
}

// 页面加载时自动获取
onMounted(() => {
  fetchArticles();
});
</script>

<template>
  <div class="p-6 max-w-4xl mx-auto">
    <h1 class="text-2xl font-bold mb-6">获取公众号最新文章</h1>

    <!-- 状态显示 -->
    <div v-if="pending" class="text-blue-600 mb-4">
      正在获取文章...
    </div>

    <div v-else-if="error" class="text-red-600 mb-4 p-4 bg-red-50 rounded">
      <p class="font-semibold">获取失败</p>
      <p>{{ error.statusMessage || error.message || '未知错误' }}</p>
      <p class="text-sm mt-2 text-gray-600">
        提示：请确保您已在微信公众号后台页面登录
      </p>
    </div>

    <div v-else-if="data" class="mb-4">
      <div v-if="data.ret === 0" class="text-green-600">
        ✅ 成功获取 {{ totalCount }} 篇文章
      </div>
      <div v-else class="text-red-600">
        ❌ {{ data.errmsg }}
      </div>
    </div>

    <!-- 刷新按钮 -->
    <button
      @click="fetchArticles"
      :disabled="pending"
      class="mb-6 px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:bg-gray-400"
    >
      {{ pending ? '获取中...' : '刷新文章' }}
    </button>

    <!-- 文章列表 -->
    <div v-if="articles.length > 0" class="space-y-4">
      <h2 class="text-lg font-semibold">最新文章</h2>

      <div
        v-for="(article, index) in articles"
        :key="article.appmsgid"
        class="border rounded-lg p-4 hover:bg-gray-50"
      >
        <div class="flex items-start gap-4">
          <img
            v-if="article.cover"
            :src="article.cover"
            :alt="article.title"
            class="w-24 h-24 object-cover rounded"
          />
          <div class="flex-1">
            <h3 class="font-semibold text-lg mb-2">
              <a
                :href="article.link"
                target="_blank"
                class="text-blue-600 hover:underline"
              >
                {{ article.title }}
              </a>
            </h3>
            <p class="text-gray-600 text-sm mb-2">{{ article.digest }}</p>
            <div class="text-gray-500 text-xs">
              <span v-if="article.author">作者: {{ article.author }} | </span>
              <span>发布时间: {{ new Date(article.create_time * 1000).toLocaleString() }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-else-if="!pending && !error" class="text-gray-500">
      暂无文章
    </div>
  </div>
</template>
