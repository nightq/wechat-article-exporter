import { proxyMpRequest } from '~/server/utils/proxy-request';
import { getCookieFromResponse } from '~/server/utils/CookieStore';

interface SessionRequestBody {
  sid?: string;
}

export default defineEventHandler(async event => {
  const body = await readBody<SessionRequestBody>(event);
  const sid = body.sid || new Date().getTime().toString() + Math.floor(Math.random() * 100);

  const payload: Record<string, string | number> = {
    userlang: 'zh_CN',
    redirect_url: '',
    login_type: 3,
    sessionid: sid,
    token: '',
    lang: 'zh_CN',
    f: 'json',
    ajax: 1,
  };

  const response = await proxyMpRequest({
    event: event,
    method: 'POST',
    endpoint: 'https://mp.weixin.qq.com/cgi-bin/bizlogin',
    query: {
      action: 'startlogin',
    },
    body: payload,
    action: 'start_login', // 有这个标志就会把微信原始响应中的 uuid 这个 set-cookie 传递给客户端，以便后续扫码登录用
  });

  // 确保 uuid cookie 被正确返回给客户端
  if (response instanceof Response) {
    const uuidCookie = getCookieFromResponse('uuid', response);
    console.log('[startlogin] uuid cookie:', uuidCookie ? 'ok' : 'missing');
  }

  return response;
});
