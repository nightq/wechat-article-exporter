<script setup lang="ts">
import { request } from '#shared/utils/request';
import type { LoginAccount, ScanLoginResult, StartLoginResult } from '~/types/types';

const modal = useModal();

const qrcodeSrc = ref('');
const loading = ref(false);
const msg = ref('');

const checkTimer = ref<number | null>(null);
const loginSid = ref<string>('');

const loginAccount = useLoginAccount();

onMounted(() => {
  getQrcode();
});

function closeModal() {
  modal.close();

  window.clearTimeout(checkTimer.value!);
  checkTimer.value = null;
}

/**
 * 创建新的登录会话
 *
 * 该请求会在response中设置一个唯一的uuid(cookie)作为会话id
 */
async function newLoginSession() {
  const sid = new Date().getTime().toString() + Math.floor(Math.random() * 100);
  const resp = await request<StartLoginResult>(`/api/web/login/session`, {
    method: 'POST',
    body: { sid },
  });
  if (!resp || !resp.base_resp || resp.base_resp.ret !== 0) {
    throw new Error(`${resp?.base_resp?.err_msg || '获取登录会话失败'}`);
  }
  loginSid.value = sid;
  console.log('[Login] 新登录会话创建成功, sid:', sid);
}

// 获取登录二维码
async function getQrcode() {
  try {
    loading.value = true;
    msg.value = '获取登录二维码';
    await newLoginSession();
    qrcodeSrc.value = `/api/web/login/getqrcode?rnd=${Math.random()}&sid=${loginSid.value}`;
    msg.value = '';

    // 启动计时器开始轮训检查
    _check();
  } catch (e: any) {
    msg.value = e.message;
    qrcodeSrc.value = 'https://placehold.co/320?text=qrcode';
  } finally {
    loading.value = false;
  }
}

function _check() {
  window.clearTimeout(checkTimer.value!);

  if (modal.isOpen.value) {
    checkTimer.value = window.setTimeout(checkQrcodeStatus, 2000);
  }
}

// 检查二维码扫描状态
async function checkQrcodeStatus() {
  const resp = await request<ScanLoginResult>(`/api/web/login/scan?sid=${loginSid.value}`);
  if (resp && resp.base_resp && resp.base_resp.ret === 0) {
    switch (resp.status) {
      case 0:
        _check();
        break;
      case 1:
        // 登录成功
        msg.value = '已确认，正在登录中';
        await bizLogin();
        break;
      case 2:
      case 3:
        // 刷新二维码
        qrcodeSrc.value = `/api/web/login/getqrcode?rnd=${Math.random()}`;
        _check();
        break;
      case 4:
      case 6:
        if (resp.acct_size >= 1) {
          loading.value = true;
          msg.value = '扫码成功，等待确认';
          qrcodeSrc.value = '';
        } else {
          msg.value = '没有可登录账号';
        }
        _check();
        break;
      case 5:
        // 未绑定邮箱，不能扫描登录
        msg.value = '该账号尚未绑定邮箱';
        _check();
        break;
    }
  }
}

async function bizLogin() {
  try {
    loading.value = true;
    const resp = await request<LoginAccount>(`/api/web/login/bizlogin?sid=${loginSid.value}`, {
      method: 'POST',
    });
    if (resp.err) {
      throw new Error(`${resp.err}`);
    }

    msg.value = '登录成功';
    loginAccount.value = resp;

    // 登录成功后自动刷新 cookie 到服务器
    console.log('[Login] 登录成功，开始刷新 cookie...');
    await refreshCookieToServer();

    closeModal();
  } catch (e: any) {
    msg.value = e.message;
  } finally {
    loading.value = false;
  }
}

// 刷新 cookie 到服务器
async function refreshCookieToServer() {
  try {
    // 获取 token
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get('token');

    if (!token) {
      console.warn('[Login] 未找到 token，跳过刷新 cookie');
      return;
    }

    // 获取 cookies
    const rawCookies = document.cookie
      .split(';')
      .map(c => c.trim())
      .filter(c => c);

    // 构建 set-cookie 格式
    const setCookies = rawCookies.map(cookie => {
      const [name, ...valueParts] = cookie.split('=');
      const value = valueParts.join('=');
      const expireDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      return `${name.trim()}=${value}; Path=/; Domain=.weixin.qq.com; Expires=${expireDate.toUTCString()}`;
    });

    console.log('[Login] 正在刷新 cookie 到服务器...');

    // 发送到服务器
    const response = await fetch('/api/mp/refreshCookie', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        token,
        cookies: setCookies,
      }),
    });

    const data = await response.json();

    if (data.ret === 0) {
      // 保存 authKey 到 localStorage
      localStorage.setItem('wechat_mp_auth_key', data.authKey);
      console.log('[Login] ✅ Cookie 刷新成功！AuthKey:', data.authKey.substring(0, 10) + '...');

      // 显示成功提示
      toast.success('Cookie 已同步到服务器');
    } else {
      console.error('[Login] ❌ Cookie 刷新失败:', data.errmsg);
      toast.error('Cookie 同步失败: ' + data.errmsg);
    }
  } catch (error: any) {
    console.error('[Login] ❌ 刷新 cookie 出错:', error.message);
    toast.error('Cookie 同步出错: ' + error.message);
  }
}
</script>

<template>
  <UModal prevent-close>
    <UCard>
      <template #header>
        <h2 class="text-lg font-semibold">登录微信公众号</h2>
        <UButton
          square
          variant="link"
          color="gray"
          icon="i-lucide:x"
          class="absolute right-3 top-3"
          @click="closeModal"
        />
      </template>

      <!-- 二维码图片展示区 -->
      <div class="flex flex-col justify-center items-center mx-auto size-80">
        <UIcon v-if="loading" name="i-lucide:loader" :size="28" class="animate-spin text-slate-500" />
        <p v-if="msg" class="text-rose-500">{{ msg }}</p>
        <img v-if="qrcodeSrc" :src="qrcodeSrc" alt="" class="w-full rounded-md" />
      </div>
    </UCard>
  </UModal>
</template>
