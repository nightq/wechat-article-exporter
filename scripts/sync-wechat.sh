#!/bin/bash
set -e

# ==============================================
# 微信公众号批量同步脚本
# 供 Hermes 定时任务调用
# ==============================================

# 进入项目目录
cd "$(dirname "$0")/.."

# 环境变量配置（可通过 Hermes 环境变量覆盖）
export CHROME_DEBUG_PORT="${CHROME_DEBUG_PORT:-http://localhost:9222}"
export TARGET_URL="${TARGET_URL:-http://localhost:3000}"
export SYNC_COUNT="${SYNC_COUNT:-5}"
export NODE_ENV="${NODE_ENV:-production}"

# 日志前缀
LOG_PREFIX="[WECHAT-SYNC] [$(date '+%Y-%m-%d %H:%M:%S')]"

echo ""
echo "$LOG_PREFIX ========================================"
echo "$LOG_PREFIX 开始执行微信公众号批量同步任务"
echo "$LOG_PREFIX Chrome 调试地址: $CHROME_DEBUG_PORT"
echo "$LOG_PREFIX 目标地址: $TARGET_URL"
echo "$LOG_PREFIX 同步数量: $SYNC_COUNT"
echo "$LOG_PREFIX ========================================"

# 检查 Chrome 是否可连接
echo ""
echo "$LOG_PREFIX 🔍 检查 Chrome 连接状态..."
if ! curl -s "$CHROME_DEBUG_PORT/json/version" > /dev/null 2>&1; then
    echo "$LOG_PREFIX ❌ Chrome 未启动或无法连接！"
    echo "$LOG_PREFIX 请执行以下命令启动 Chrome 调试模式:"
    echo ""
    echo "  MacOS:"
    echo "    /Applications/Google\\ Chrome.app/Contents/MacOS/Google\\ Chrome --remote-debugging-port=9222 &"
    echo ""
    echo "  Windows:"
    echo "    \"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\" --remote-debugging-port=9222"
    echo ""
    echo "  Linux:"
    echo "    google-chrome --remote-debugging-port=9222 &"
    echo ""
    exit 1
fi

echo "$LOG_PREFIX ✅ Chrome 连接正常"

# 检查 Node.js
if ! command -v node &> /dev/null; then
    echo "$LOG_PREFIX ❌ Node.js 未安装"
    exit 1
fi

# 检查 Playwright 是否已安装
if ! node -e "require('playwright')" 2>/dev/null; then
    echo "$LOG_PREFIX ⚠️ Playwright 未安装，正在安装依赖..."
    yarn install 2>&1 | tail -5
fi

# 执行同步
echo ""
echo "$LOG_PREFIX 🚀 开始执行同步脚本..."
node scripts/wechat-sync-playwright.js

EXIT_CODE=$?

echo ""
if [ $EXIT_CODE -eq 0 ]; then
    echo "$LOG_PREFIX ✅ 同步任务执行成功！"
else
    echo "$LOG_PREFIX ❌ 同步任务执行失败，退出码: $EXIT_CODE"
    echo "$LOG_PREFIX 请查看 logs/wechat-sync.log 获取详细信息"
fi

echo "$LOG_PREFIX ========================================"
echo ""
exit $EXIT_CODE
