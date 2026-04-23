/**
 * WeChat MP Cookie 刷新脚本 - 浏览器控制台版本
 * 
 * 使用方法：
 * 1. 在微信公众号后台页面（mp.weixin.qq.com）打开
 * 2. 按 F12 打开开发者工具，切换到 Console 标签
 * 3. 复制下面全部代码，粘贴到控制台，按回车执行
 * 4. 等待提示成功即可
 */

(async function() {
    'use strict';
    
    const SERVER_URL = 'http://localhost:3000';
    
    console.log('🔄 开始刷新 Cookie...');
    
    // 获取 token
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get('token');
    
    if (!token) {
        console.error('❌ 未找到 token，请确保您在微信公众号后台页面');
        console.log('当前 URL:', window.location.href);
        return;
    }
    
    console.log('✅ 找到 token:', token.substring(0, 15) + '...');
    
    // 获取 cookies
    const cookies = document.cookie.split(';').map(c => c.trim()).filter(c => c);
    
    if (cookies.length === 0) {
        console.error('❌ 未找到 cookies');
        return;
    }
    
    console.log('✅ 找到', cookies.length, '个 cookies');
    
    // 构建 set-cookie 格式
    const setCookies = cookies.map(cookie => {
        const [name, ...valueParts] = cookie.split('=');
        const value = valueParts.join('=');
        const expireDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        return `${name.trim()}=${value}; Path=/; Domain=.weixin.qq.com; Expires=${expireDate.toUTCString()}`;
    });
    
    console.log('🔄 正在发送到服务器...');
    
    try {
        const response = await fetch(`${SERVER_URL}/api/mp/refreshCookie`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, cookies: setCookies }),
        });
        
        const data = await response.json();
        
        if (data.ret === 0) {
            localStorage.setItem('wechat_mp_auth_key', data.authKey);
            console.log('✅ Cookie 刷新成功！');
            console.log('   AuthKey:', data.authKey);
            console.log('   刷新时间:', data.refreshedAt);
            console.log('');
            console.log('💡 提示：AuthKey 已保存到 localStorage');
            console.log('   您现在可以使用以下命令获取最新文章：');
            console.log('   curl "http://localhost:3000/api/mp/getLatest5Articles?fakeid=MzA4OTUxMzA0Mg==&name=硅基原住民&count=5" \\');
            console.log('     -H "X-Auth-Key: ' + data.authKey + '"');
        } else {
            console.error('❌ Cookie 刷新失败:', data.errmsg);
        }
    } catch (error) {
        console.error('❌ 请求失败:', error.message);
    }
})();
