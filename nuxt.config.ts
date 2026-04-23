// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-10-30',
  devtools: {
    enabled: false,
  },
  // 强制使用指定端口，如果端口被占用则直接报错退出，而不是自动切换
  devServer: {
    port: 3000,
    strictPort: true,
    host: '0.0.0.0',  // 监听所有网络接口，支持通过 IP 地址访问
  },
  modules: ['@vueuse/nuxt', '@nuxt/ui', 'nuxt-monaco-editor', '@sentry/nuxt/module', 'nuxt-umami'],
  ssr: false,
  runtimeConfig: {
    debugMpRequest: false,
    public: {
      sentry: {
        dsn: process.env.NUXT_SENTRY_DSN,
      },
      // 内容库 API 配置（用于同步公众号文章到第三方内容库）
      contentDBUrl: process.env.NUXT_CONTENTDB_URL || 'http://localhost:8080/api',
      contentDBApiKey: process.env.NUXT_CONTENTDB_API_KEY || '',
      // 调试日志页面访问密钥
      debugKey: process.env.DEBUG_KEY || '',
      debugLogKey: process.env.DEBUG_LOG_KEY || 'debug123',
      // 批量同步任务配置
      // 每天自动触发的时间（24小时制，格式：HH:mm），例如 "09:00" 表示每天早上9点
      // 留空则不自动触发
      batchSyncAutoTriggerTime: process.env.NUXT_BATCH_SYNC_AUTO_TRIGGER_TIME || '',
      // 注意：定时任务现在通过前端页面定期上报的活跃凭证来执行
      // 不需要手动配置 auth-key，只需保持前端页面打开即可
    },
  },
  app: {
    head: {
      meta: [
        {
          name: 'referrer',
          content: 'no-referrer',
        },
      ],
      script: [
        {
          src: '/vendors/html-docx-js@0.3.1/html-docx.js',
          defer: true,
        },
      ],
    },
  },
  sourcemap: {
    client: 'hidden',
  },
  nitro: {
    minify: process.env.NODE_ENV === 'production',
    storage: {
      kv: {
        driver: process.env.NITRO_KV_DRIVER || 'memory',
        base: process.env.NITRO_KV_BASE,
      },
    },
  },
  monacoEditor: {
    locale: 'en',
    componentName: {
      codeEditor: 'MonacoEditor', // 普通编辑器组件名
      diffEditor: 'MonacoDiffEditor', // 差异编辑器组件名
    },
  },

  // https://docs.sentry.io/platforms/javascript/guides/nuxt/manual-setup/
  sentry: {
    org: process.env.NUXT_SENTRY_ORG,
    project: process.env.NUXT_SENTRY_PROJECT,
    authToken: process.env.NUXT_SENTRY_AUTH_TOKEN,
    telemetry: false,
  },

  // https://umami.nuxt.dev/api/configuration
  umami: {
    enabled: true,
    id: process.env.NUXT_UMAMI_ID,
    host: process.env.NUXT_UMAMI_HOST,
    domains: ['down.mptext.top'],
    ignoreLocalhost: true,
    autoTrack: true,
    logErrors: true,
  },
});
