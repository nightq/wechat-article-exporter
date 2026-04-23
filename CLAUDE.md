# CLAUDE.md

本文件为 Claude Code (claude.ai/code) 在本仓库中工作时提供指导。

## 项目概述

微信公众号文章批量下载导出工具。基于 Nuxt 3（关闭 SSR，纯客户端 SPA）+ Vue 3 Composition API + Nitro 服务端引擎构建。支持导出 HTML/JSON/Excel/TXT/Markdown/DOCX 格式，其中 HTML 格式可 100% 还原文章排版与样式。

## 常用命令

```bash
# 安装依赖（要求 Node >= 22，yarn 1.22.22 通过 corepack 管理）
corepack enable && corepack prepare yarn@1.22.22 --activate
yarn

# 开发
yarn dev          # 启动开发服务器

# 构建与部署
yarn build        # 生产构建（输出到 .output/）
yarn preview      # 构建 Cloudflare Pages 版本并本地预览

# 代码格式化（Biome 为主要格式化工具，linter 已禁用）
yarn format       # biome check --write

# Docker
yarn docker:build
yarn docker:publish
```

## 架构

### 客户端-服务端分离

- **客户端（SPA）：** `app.vue` → `pages/dashboard.vue` 为唯一路由页面，所有 UI 均在客户端运行（SSR 已关闭）。
- **服务端（Nitro）：** `server/api/` 包含约 25 个接口端点，负责代理转发微信公众平台的 API 请求，处理 CORS 和 Cookie 转发。核心代理逻辑在 `server/utils/proxy-request.ts`。

### 核心数据流

1. 用户通过微信公众平台后台扫码登录认证
2. `apis/index.ts` 定义客户端 API 函数，调用 Nitro 代理端点
3. 文章数据获取后经过过滤，通过 Dexie 缓存到 IndexedDB（`store/v2/db.ts`）
4. 下载调度：`utils/download/Downloader.ts` 使用 `p-queue` 管理并发下载
5. 导出：`utils/download/Exporter.ts` 将文章转换为目标格式（Cheerio 处理 HTML、Turndown 转 Markdown、ExcelJS 生成表格、JSZip 打包）

### 关键目录

- `apis/` — 客户端 API 函数定义（getArticleList、getAccountList 等）
- `composables/` — Vue 3 组合式函数：`useDownloader.ts`（下载调度）、`useExporter.ts`（导出逻辑）、`useBatchDownload.ts`（批量下载管理）
- `store/v2/` — 基于 Dexie 的 IndexedDB 缓存（文章、评论、元数据、资源、HTML 内容）
- `utils/download/` — 核心下载/导出类：`Downloader.ts`、`Exporter.ts`、`BaseDownloader.ts`、`ProxyManager.ts`
- `server/api/web/mp/` — 代理微信公众平台请求的 Nitro 端点
- `server/utils/` — 服务端工具：代理请求处理、Cookie 管理、日志
- `shared/utils/` — 客户端与服务端共享代码（HTML 解析、请求工具函数）
- `config/` — 应用常量、公共 API 端点定义、AG Grid 配置
- `types/` — TypeScript 类型定义（AppMsgEx、AccountInfo、credentials、comments 等）

### UI 技术栈

Nuxt UI v2 + TailwindCSS 提供组件和样式。AG Grid Enterprise 用于文章数据表格。Monaco Editor 用于代码/调试视图。

## 代码规范

- Biome 格式化（非 lint）：行宽 120 字符、2 空格缩进、单引号、ES5 尾逗号、带分号
- CSS 使用 4 空格缩进
- Vue 文件：script/style 标签内不额外缩进
- 命名：函数/变量使用 camelCase，组件使用 PascalCase

## 环境变量

复制 `.env.example` 为 `.env`，关键变量：
- `NUXT_AGGRID_LICENSE` — AG Grid 企业版授权密钥
- `NITRO_KV_DRIVER` — 存储驱动（本地/Docker 用 `fs`，Cloudflare 用 `cloudflare-kv-binding`）
- `NITRO_KV_BASE` — KV 数据目录（默认：`.data/kv`）
- `NUXT_DEBUG_MP_REQUEST` — 开启微信代理请求调试（仅开发环境）
- `DEBUG_KEY` — 调试端点认证密钥
- `NUXT_CONTENTDB_URL` — 内容库 API 地址（默认：`http://localhost:8080/api`）
- `NUXT_CONTENTDB_API_KEY` — 内容库 API 认证密钥（可选）

---

## 功能说明

### 同步到内容库

将微信公众号的最新文章同步到第三方内容库 (ContentCollectDB)。

#### 使用方法

1. 在公众号列表页面，点击操作列的蓝色数据库图标按钮
2. 系统将同步最新 5 篇文章到配置的内容库

#### 配置项

在 `.env` 文件中配置内容库地址：

```bash
# 内容库 API 地址
NUXT_CONTENTDB_URL=http://localhost:8080/api

# 内容库 API 认证密钥（如果内容库配置了 API_KEY）
NUXT_CONTENTDB_API_KEY=your-api-key
```

#### 数据格式

同步的文章数据包含以下字段：

| 字段 | 类型 | 说明 |
|------|------|------|
| title | string | 文章标题 |
| content | string | 文章摘要 (digest) |
| originalUrl | string | 原始文章链接 |
| tags | array | 标签数组，包含"微信公众号"和公众号名称 |
| metadata | object | 元数据，包含作者、封面、appmsgid、创建时间等 |

#### API 端点

- **后端 API**: `POST /api/mp/syncToContentDB`
- **前端 API**: `syncToContentDB(name: string, count = 5)`

#### 响应格式

```json
{
  "ret": 0,
  "account": {
    "fakeid": "MzA3NzAyMzMyMA==",
    "nickname": "公众号名称"
  },
  "synced_count": 5,
  "failed_count": 0,
  "results": [
    {
      "title": "文章标题",
      "status": "success",
      "id": 123,
      "message": "同步成功"
    }
  ]
}
```

---

### 批量同步到内容库

批量串行拉取所有已添加公众号的最新文章并同步到 ContentDB，支持任务进度追踪和定时自动触发。

#### 使用方法

**方式一：ContentDB 主动调用 API**

```bash
curl -X POST http://192.168.77.91:3000/api/mp/batchSync \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer your-api-key" \
  -d '{
    "count": 2,
    "autoTrigger": false,
    "triggerTime": "09:00"
  }'
```

**方式二：前端界面触发**

1. 在公众号列表页面，点击"批量同步"按钮
2. 任务将在后台执行，可在"任务历史"中查看进度

#### 配置项

在 `.env` 文件中配置：

```bash
# 内容库 API 地址
NUXT_CONTENTDB_URL=http://localhost:8080/api

# 内容库 API 认证密钥（如果内容库配置了 API_KEY）
NUXT_CONTENTDB_API_KEY=your-api-key

# 批量同步自动触发时间（24小时制，HH:mm 格式）
# 留空则不自动触发
NUXT_BATCH_SYNC_AUTO_TRIGGER_TIME=09:00
```

**⚠️ 定时同步使用说明：**

定时自动同步任务现在通过前端页面定期上报活跃凭证来执行，**不需要手动配置 auth-key**。

使用要求：
1. 扫码登录微信公众号
2. **保持前端页面打开**（或定期刷新）
3. 前端会自动每 5 分钟上报一次活跃凭证
4. 凭证在服务器端缓存 10 分钟

如果定时任务触发时找不到活跃凭证，会输出错误日志提示打开前端页面。

#### 请求参数

| 参数 | 类型 | 必需 | 默认值 | 说明 |
|------|------|------|--------|------|
| count | number | 否 | 2 | 每个公众号拉取的文章数量 |
| fakeids | string[] | 否 | 所有公众号 | 指定要同步的公众号 fakeid 列表 |
| autoTrigger | boolean | 否 | false | 是否为自动触发（用于任务标记） |
| triggerTime | string | 否 | - | 触发时间（HH:mm 格式） |

#### 响应格式

```json
{
  "ret": 0,
  "taskId": "1713052800000-abc123def",
  "total": 5,
  "synced": 10,
  "failed": 0
}
```

#### 任务查询

查询任务进度和结果详情：

```bash
# 查询所有任务
GET /api/mp/getBatchSyncTasks?limit=50

# 查询单个任务
GET /api/mp/getBatchSyncTasks?taskId=1713052800000-abc123def
```

#### 任务状态说明

| 状态 | 说明 |
|------|------|
| pending | 任务已创建，等待处理 |
| running | 任务执行中 |
| completed | 任务已完成 |
| failed | 任务执行失败 |
| cancelled | 任务已取消 |

#### 同步特性

- **串行处理**：逐个处理公众号，避免并发压力
- **随机延迟**：每个公众号之间延迟 5-15 秒
- **进度追踪**：实时更新任务进度和结果
- **日志记录**：详细的操作日志便于调试
- **定时触发**：支持每天指定时间自动执行

#### API 端点

- **批量同步**: `POST /api/mp/batchSync`
- **任务查询**: `GET /api/mp/getBatchSyncTasks`
