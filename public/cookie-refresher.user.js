// ==UserScript==
// @name         WeChat MP Cookie Refresher
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  自动将微信公众号后台的 cookie 同步到本地服务器
// @author       You
// @match        https://mp.weixin.qq.com/*
// @grant        GM_xmlhttpRequest
// @connect      localhost
// ==/UserScript==

(function() {
    'use strict';

    // 配置
    const CONFIG = {
        SERVER_URL: 'http://localhost:3000',
        REFRESH_INTERVAL: 30 * 60 * 1000, // 30 分钟
        DEBUG: true,
    };

    function log(...args) {
        if (CONFIG.DEBUG) {
            console.log('[CookieRefresher]', ...args);
        }
    }

    // 从 URL 获取 token
    function getToken() {
        const urlParams = new URLSearchParams(window.location.search);
        return urlParams.get('token');
    }

    // 从页面脚本获取完整的 cookie 信息
    function getPageCookies() {
        // 尝试从页面全局变量获取
        if (window.wx && window.wx.data && window.wx.data.t) {
            return {
                token: window.wx.data.t,
                cookies: document.cookie.split(';').map(c => c.trim()).filter(c => c)
            };
        }

        // 从 URL 获取 token
        const token = getToken();
        if (token) {
            return {
                token,
                cookies: document.cookie.split(';').map(c => c.trim()).filter(c => c)
            };
        }

        return null;
    }

    // 刷新 cookie
    async function refreshCookie() {
        const cookieData = getPageCookies();

        if (!cookieData || !cookieData.token) {
            log('未找到 token，跳过刷新');
            return;
        }

        log('正在刷新 cookie...');

        // 构建 set-cookie 格式
        const setCookies = cookieData.cookies.map(cookie => {
            const [name, ...valueParts] = cookie.split('=');
            const value = valueParts.join('=');
            // 添加默认过期时间（7天）
            const expireDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
            return `${name.trim()}=${value}; Path=/; Domain=.weixin.qq.com; Expires=${expireDate.toUTCString()}`;
        });

        try {
            const response = await fetch(`${CONFIG.SERVER_URL}/api/mp/refreshCookie`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    token: cookieData.token,
                    cookies: setCookies,
                }),
            });

            const data = await response.json();

            if (data.ret === 0) {
                log('✅ Cookie 刷新成功！AuthKey:', data.authKey.substring(0, 10) + '...');
                localStorage.setItem('wechat_mp_auth_key', data.authKey);

                // 显示通知
                showNotification('Cookie 刷新成功', `AuthKey: ${data.authKey.substring(0, 10)}...`);
            } else {
                log('❌ Cookie 刷新失败:', data.errmsg);
            }
        } catch (error) {
            log('❌ 请求失败:', error.message);
        }
    }

    // 显示通知
    function showNotification(title, message) {
        if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(title, { body: message });
        } else {
            // 使用页面内通知
            const div = document.createElement('div');
            div.style.cssText = `
                position: fixed;
                top: 20px;
                right: 20px;
                background: #07c160;
                color: white;
                padding: 15px 20px;
                border-radius: 4px;
                z-index: 999999;
                font-size: 14px;
                box-shadow: 0 2px 8px rgba(0,0,0,0.2);
            `;
            div.innerHTML = `<strong>${title}</strong><br>${message}`;
            document.body.appendChild(div);
            setTimeout(() => div.remove(), 5000);
        }
    }

    // 启动
    function init() {
        log('Cookie Refresher 已启动');

        // 请求通知权限
        if ('Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission();
        }

        // 立即刷新一次
        setTimeout(refreshCookie, 5000);

        // 定时刷新
        setInterval(refreshCookie, CONFIG.REFRESH_INTERVAL);

        // 添加页面可见性检测，页面重新可见时刷新
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) {
                log('页面重新可见，刷新 cookie');
                refreshCookie();
            }
        });
    }

    // 等待页面加载完成
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
