#!/bin/bash

# ==============================================
# 微信同步任务健康检查脚本
# 检查最近同步任务的执行状态
# ==============================================

cd "$(dirname "$0")/.."

LOG_FILE="./logs/wechat-sync.log"
EXIT_CODE=0

echo ""
echo "📊 微信同步任务健康检查"
echo "======================================"

if [ ! -f "$LOG_FILE" ]; then
    echo "⚠️  日志文件不存在: $LOG_FILE"
    echo "   可能还未执行过同步任务"
    exit 0
fi

# 统计信息
TOTAL_LINES=$(wc -l < "$LOG_FILE")
SUCCESS_COUNT=$(grep '"level":"info".*同步任务创建成功' "$LOG_FILE" | wc -l)
ERROR_COUNT=$(grep '"level":"error"' "$LOG_FILE" | wc -l)

echo "📈 总日志行数: $TOTAL_LINES"
echo "✅ 成功次数: $SUCCESS_COUNT"
echo "❌ 错误次数: $ERROR_COUNT"
echo ""

# 最近一次成功记录
LAST_SUCCESS=$(grep '"level":"info".*同步任务创建成功' "$LOG_FILE" | tail -1)
if [ -n "$LAST_SUCCESS" ]; then
    SUCCESS_TIME=$(echo "$LAST_SUCCESS" | grep -o '"timestamp":"[^"]*"' | cut -d'"' -f4)
    TASK_ID=$(echo "$LAST_SUCCESS" | grep -o '"taskId":"[^"]*"' | cut -d'"' -f4)
    echo "✅ 最近一次成功:"
    echo "   时间: $SUCCESS_TIME"
    echo "   任务ID: $TASK_ID"
else
    echo "⚠️  未找到成功的同步记录"
    EXIT_CODE=1
fi

echo ""

# 最近一次错误记录
LAST_ERROR=$(grep '"level":"error"' "$LOG_FILE" | tail -1)
if [ -n "$LAST_ERROR" ]; then
    ERROR_TIME=$(echo "$LAST_ERROR" | grep -o '"timestamp":"[^"]*"' | cut -d'"' -f4)
    ERROR_MSG=$(echo "$LAST_ERROR" | grep -o '"message":"[^"]*"' | cut -d'"' -f4)
    echo "❌ 最近一次错误:"
    echo "   时间: $ERROR_TIME"
    echo "   信息: $ERROR_MSG"
    EXIT_CODE=2
fi

echo ""
echo "======================================"

if [ $EXIT_CODE -eq 0 ]; then
    echo "✅ 健康检查通过"
else
    echo "⚠️  健康检查发现问题，请查看详细日志"
fi

echo ""
exit $EXIT_CODE
