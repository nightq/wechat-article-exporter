/**
 * WeChat MP Cookie 刷新器 - 完整版
 * 
 * 使用方法：
 * 1. 在微信公众号后台页面（mp.weixin.qq.com）登录后
 * 2. 按 F12 打开开发者工具，切换到 Console 标签
 * 3. 复制下面全部代码，粘贴到控制台，按回车执行
 * 4. 等待提示成功即可
 */

(async function() {
    'use strict';
    
    const SERVER_URL = 'http://localhost:3000';
    
    console.log('🔄 WeChat MP Cookie 刷新器');
    console.log('==========================');
    
    // 步骤 1: 获取 Token
    console.log('\n📍 步骤 1: 获取 Token...');
    
    // 方法 A: 从 URL 获取
    const urlParams = new URLSearchParams(window.location.search);
    let token = urlParams.get('token');
    
    if (token) {
        console.log('✅ 从 URL 获取到 token:', token);
    } else {
        // 方法 B: 从页面全局变量获取
        if (window.wx && window.wx.data && window.wx.data.t) {
            token = window.wx.data.t;
            console.log('✅ 从 wx.data.t 获取到 token:', token);
        }
        
        // 方法 C: 从 cookie 获取
        if (!token) {
            const cookies = document.cookie.split(';');
            for (const cookie of cookies) {
                const [name, value] = cookie.trim().split('=');
                if (name === 'token') {
                    token = value;
                    console.log('✅ 从 cookie 获取到 token:', token);
                    break;
                }
            }
        }
    }
    
    if (!token) {
        console.error('❌ 错误：未找到 token');
        console.log('当前 URL:', window.location.href);
        console.log('请确保您在微信公众号后台页面并已登录');
        return;
    }
    
    // 步骤 2: 获取 Cookies
    console.log('\n📍 步骤 2: 获取 Cookies...');
    
    const rawCookies = document.cookie.split(';').map(c => c.trim()).filter(c => c);
    console.log('✅ 找到', rawCookies.length, '个 cookies');
    
    if (rawCookies.length === 0) {
        console.error('❌ 错误：未找到 cookies');
        return;
    }
    
    // 显示关键 cookies
    const keyCookies = ['token', 'uuid', 'slave_sid', 'data_ticket', 'bizuin'];
    console.log('\n关键 cookies:');
    for (const cookie of rawCookies) {
        const [name] = cookie.split('=');
        if (keyCookies.includes(name)) {
            console.log('  ✅', name);
        }
    }
    
    // 步骤 3: 构建 set-cookie 格式
    console.log('\n📍 步骤 3: 构建 set-cookie 格式...');
    
    const setCookies = rawCookies.map(cookie => {
        const [name, ...valueParts] = cookie.split('=');
        const value = valueParts.join('=');
        
        // 设置过期时间为 7 天后
        const expireDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        
        // 构建 set-cookie 字符串
        let setCookieStr = `${name.trim()}=${value}`;
        setCookieStr += '; Path=/';
        setCookieStr += '; Domain=.weixin.qq.com';
        setCookieStr += `; Expires=${expireDate.toUTCString()}`;
        
        return setCookieStr;
    });
    
    console.log('✅ 构建完成', setCookies.length, '个 set-cookie');
    
    // 步骤 4: 发送到服务器
    console.log('\n📍 步骤 4: 发送到服务器...');
    console.log('服务器地址:', SERVER_URL);
    
    try {
        const response = await fetch(`${SERVER_URL}/api/mp/refreshCookie`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                token: token,
                cookies: setCookies,
            }),
        });
        
        const data = await response.json();
        
        if (data.ret === 0) {
            // 保存 authKey
            localStorage.setItem('wechat_mp_auth_key', data.authKey);
            
            console.log('\n✅✅✅ Cookie 刷新成功！✅✅✅');
            console.log('\n结果:');
            console.log('  AuthKey:', data.authKey);
            console.log('  刷新时间:', new Date(data.refreshedAt).toLocaleString());
            console.log('  已保存到 localStorage');
            
            console.log('\n💡 现在您可以使用以下命令获取文章：');
            console.log(`\n  curl "http://localhost:3000/api/mp/getLatest5Articles?fakeid=MzA4OTUxMzA0Mg==&name=硅基原住民&count=5" \\\n    -H "X-Auth-Key: ${data.authKey}"`);
            
            console.log('\n📝 或者使用 Python:');
            console.log(`
import requests

response = requests.get(
    'http://localhost:3000/api/mp/getLatest5Articles',
    params={
        'fakeid': 'MzA4OTUxMzA0Mg==',
        'name': '硅基原住民',
        'count': 5
    },
    headers={'X-Auth-Key': '${data.authKey}'}
)
print(response.json())
`);
            
            // 返回结果供调用者使用
            return {
                success: true,
                authKey: data.authKey,
                token: token,
            };
            
        } else {
            console.error('\n❌ Cookie 刷新失败:', data.errmsg);
            return {
                success: false,
                error: data.errmsg,
            };
        }
    } catch (error) {
        console.error('\n❌ 请求失败:', error.message);
        console.log('\n可能的原因：');
        console.log('  1. 服务器未启动（npm run dev）');
        console.log('  2. 服务器地址错误');
        console.log('  3. 网络连接问题');
        return {
            success: false,
            error: error.message,
        };
    }
})();
