# MEMORY

## 端口配置
- 项目固定部署在 **3000 端口**
- 如果 3000 端口被占用，需要先杀掉占用进程再启动
- 启动命令：`PORT=3000 yarn dev`

## 批量导入功能优化
- 批量导入公众号时，先在内存中过滤已存在的账号（毫秒级完成）
- 只对未导入的账号进行搜索，避免重复搜索
- 搜索时的延时逻辑：
  - **`onSelectBatchAccount`**：每个账号添加完成后有 0.5-2.5 秒随机延时
  - **`syncBatchAddedAccounts`**：每个账号之间有 1-4 秒随机延时
  - **`loadSelectedAccountArticle`**（同步所有选中账号）：第一个不延时，后续账号之间有 1-4 秒随机延时

## API 设计原则
- 服务端只提供**基础功能**的 API
- 批量操作和耗时逻辑由**客户端**处理（如批量导入、进度显示等）
- 保持服务端简洁，避免引入异步任务系统

## 新增 API（精简版）
- **`searchAccounts(begin, keyword)`**：搜索公众号
- **`getArticleLinks(fakeid, count)`**：获取文章链接列表（不包含内容）
- **`getLatestAccountsArticles(fakeid, count)`**：获取最新文章链接
- **`getArticleContent(url)`**：抓取单篇文章内容和阅读量
- **`getMyAccounts()`**：获取已添加的公众号列表
