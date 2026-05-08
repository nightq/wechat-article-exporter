#!/bin/bash

# ==============================================
# Mac 系统启动 Chrome 调试模式
# ==============================================

echo "🚀 正在启动 Chrome 调试模式..."
echo ""

# 检查 Chrome 是否已经在运行
CHROME_PID=$(pgrep "Google Chrome" | head -1)

if [ -n "$CHROME_PID" ]; then
    echo "⚠️  Chrome 已经在运行 (PID: $CHROME_PID)"
    echo "   请先关闭 Chrome，然后重新运行此脚本"
    echo ""
    echo "   或者执行: killall 'Google Chrome'"
    exit 1
fi

# 启动 Chrome 调试模式
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
    --remote-debugging-port=9222 \
    --no-first-run \
    --no-default-browser-check \
    --disable-extensions \
    http://localhost:3000 &

CHROME_PID=$!

echo "✅ Chrome 已启动，PID: $CHROME_PID"
echo "   调试端口: 9222"
echo "   自动打开: http://localhost:3000"
echo ""
echo "📝 请在浏览器中扫码登录微信公众号"
echo ""
echo "💡 验证 Chrome 调试模式是否正常:"
echo "   curl http://localhost:9222/json/version"
echo ""

# 等待几秒后验证
sleep 3

if curl -s http://localhost:9222/json/version > /dev/null 2>&1; then
    echo "✅ Chrome 调试模式验证成功"
else
    echo "❌ Chrome 调试模式验证失败，请检查"
fi

echo ""
