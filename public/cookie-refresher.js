/**
 * Cookie 刷新器
 * 定时将浏览器中的有效 cookie 同步到服务器 KV 存储
 * 
 * 使用方法：
 * 1. 在微信公众号后台页面（mp.weixin.qq.com）打开浏览器控制台
 * 2. 复制粘贴此脚本执行
 * 3. 或者将此脚本添加到浏览器扩展/油猴脚本中自动运行
 */

(function() {
  'use strict';

  // 配置
  const CONFIG = {
    // 服务器地址
    SERVER_URL: 'http://localhost:3000',
    // 刷新间隔（毫秒）- 默认 30 分钟
    REFRESH_INTERVAL: 30 * 60 * 1000,
    // 是否自动启动
    AUTO_START: true,
    // 调试模式
    DEBUG: true,
  };

  // 日志函数
  function log(...args) {
    if (CONFIG.DEBUG) {
      console.log('[CookieRefresher]', ...args);
    }
  }

  // 获取当前页面的 token
  function getToken() {
    // 从 URL 中获取 token
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get('token');
    
    if (token) {
      log('从 URL 获取到 token:', token.substring(0, 10) + '...');
      return token;
    }

    // 尝试从 cookie 中获取
    const cookies = document.cookie.split(';');
    for (const cookie of cookies) {
      const [name, value] = cookie.trim().split('=');
      if (name === 'token') {
        log('从 cookie 获取到 token:', value.substring(0, 10) + '...');
        return value;
      }
    }

    log('未找到 token');
    return null;
  }

  // 获取所有 cookie 作为 set-cookie 格式
  function getCookiesAsSetCookie() {
    const cookies = document.cookie.split(';');
    const setCookieFormat = cookies.map(cookie => {
      const [name, ...valueParts] = cookie.trim().split('=');
      const value = valueParts.join('='); // 处理值中包含等号的情况
      
      // 获取 cookie 的其他属性（如果可能）
      // 注意：JavaScript 无法直接读取 HttpOnly、Secure、Expires 等属性
      // 这里我们假设所有 cookie 都是必要的，并添加默认属性
      let setCookieStr = `${name.trim()}=${value}`;
      
      // 添加默认属性
      setCookieStr += '; Path=/';
      setCookieStr += '; Domain=.weixin.qq.com';
      
      // 尝试从本地存储获取过期时间（如果之前保存过）
      const expireKey = `cookie_expire_${name.trim()}`;
      const expireTime = localStorage.getItem(expireKey);
      if (expireTime) {
        const expireDate = new Date(parseInt(expireTime));
        setCookieStr += `; Expires=${expireDate.toUTCString()}`;
      } else {
        // 默认 7 天后过期
        const defaultExpire = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        setCookieStr += `; Expires=${defaultExpire.toUTCString()}`;
      }
      
      return setCookieStr;
    });

    log('获取到', setCookieFormat.length, '个 cookie');
    return setCookieFormat;
  }

  // 刷新 cookie 到服务器
  async function refreshCookie() {
    log('开始刷新 cookie...');

    const token = getToken();
    if (!token) {
      log('错误：未找到 token，请确保您在微信公众号后台页面');
      return { success: false, error: '未找到 token' };
    }

    const cookies = getCookiesAsSetCookie();
    if (cookies.length === 0) {
      log('错误：未找到 cookies');
      return { success: false, error: '未找到 cookies' };
    }

    try {
      const response = await fetch(`${CONFIG.SERVER_URL}/api/mp/refreshCookie`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          token,
          cookies,
        }),
      });

      const data = await response.json();

      if (data.ret === 0) {
        log('✅ Cookie 刷新成功！');
        log('   AuthKey:', data.authKey.substring(0, 10) + '...');
        log('   刷新时间:', data.refreshedAt);
        
        // 保存 authKey 到本地存储
        localStorage.setItem('wechat_mp_auth_key', data.authKey);
        
        return { success: true, authKey: data.authKey };
      } else {
        log('❌ Cookie 刷新失败:', data.errmsg);
        return { success: false, error: data.errmsg };
      }
    } catch (error) {
      log('❌ 请求失败:', error.message);
      return { success: false, error: error.message };
    }
  }

  // 定时刷新
  let refreshTimer = null;

  function startAutoRefresh() {
    if (refreshTimer) {
      clearInterval(refreshTimer);
    }

    log('启动自动刷新，间隔:', CONFIG.REFRESH_INTERVAL / 1000 / 60, '分钟');
    
    // 立即执行一次
    refreshCookie();
    
    // 定时执行
    refreshTimer = setInterval(refreshCookie, CONFIG.REFRESH_INTERVAL);
  }

  function stopAutoRefresh() {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
      log('已停止自动刷新');
    }
  }

  // 暴露到全局
  window.CookieRefresher = {
    refresh: refreshCookie,
    start: startAutoRefresh,
    stop: stopAutoRefresh,
    config: CONFIG,
  };

  // 自动启动
  if (CONFIG.AUTO_START) {
    // 延迟 3 秒启动，确保页面完全加载
    setTimeout(startAutoRefresh, 3000);
  }

  log('Cookie 刷新器已加载');
  log('可用命令:');
  log('  CookieRefresher.refresh() - 立即刷新 cookie');
  log('  CookieRefresher.start()   - 启动自动刷新');
  log('  CookieRefresher.stop()    - 停止自动刷新');
})();
