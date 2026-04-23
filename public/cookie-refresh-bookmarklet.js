/**
 * WeChat MP Cookie Refresh Bookmarklet
 * 
 * 使用方法：
 * 1. 在微信公众号后台页面（mp.weixin.qq.com）打开
 * 2. 复制下面整行代码
 * 3. 在浏览器地址栏粘贴并执行（前面加 javascript:）
 * 
 * 或者保存为书签：
 * 1. 创建新书签
 * 2. URL 填写：javascript:(function(){...})()
 * 3. 在公众号后台点击该书签即可刷新 cookie
 */

(function() {
    'use strict';
    
    const SERVER_URL = 'http://localhost:3000';
    
    // 获取 token
    function getToken() {
        const urlParams = new URLSearchParams(window.location.search);
        return urlParams.get('token');
    }
    
    // 获取 cookies
    function getCookies() {
        return document.cookie.split(';').map(c => c.trim()).filter(c => c);
    }
    
    // 刷新 cookie
    async function refreshCookie() {
        const token = getToken();
        if (!token) {
            alert('❌ 未找到 token，请确保您在微信公众号后台页面');
            return;
        }
        
        const cookies = getCookies();
        if (cookies.length === 0) {
            alert('❌ 未找到 cookies');
            return;
        }
        
        // 构建 set-cookie 格式
        const setCookies = cookies.map(cookie => {
            const [name, ...valueParts] = cookie.split('=');
            const value = valueParts.join('=');
            const expireDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
            return `${name.trim()}=${value}; Path=/; Domain=.weixin.qq.com; Expires=${expireDate.toUTCString()}`;
        });
        
        try {
            const response = await fetch(`${SERVER_URL}/api/mp/refreshCookie`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token, cookies: setCookies }),
            });
            
            const data = await response.json();
            
            if (data.ret === 0) {
                localStorage.setItem('wechat_mp_auth_key', data.authKey);
                alert(`✅ Cookie 刷新成功！\n\nAuthKey: ${data.authKey.substring(0, 20)}...\n刷新时间: ${data.refreshedAt}`);
            } else {
                alert(`❌ Cookie 刷新失败: ${data.errmsg}`);
            }
        } catch (error) {
            alert(`❌ 请求失败: ${error.message}`);
        }
    }
    
    // 显示确认对话框
    if (confirm('确定要刷新 Cookie 到服务器吗？')) {
        refreshCookie();
    }
})();
