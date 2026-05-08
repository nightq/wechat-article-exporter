/**
 * Health check endpoint
 * GET /api/health
 */
export default defineEventHandler(() => {
  return {
    status: 'ok',
    service: 'wechat-article-exporter',
    port: process.env.PORT || 3004,
    timestamp: new Date().toISOString(),
  };
});
