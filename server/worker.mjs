import { publicReviews, shareReview, moderateShare } from './public-reviews.mjs';
// Cloudflare Workers + D1. 只接受同源请求，不向网页脚本返回会话令牌。
import { sweepDispatch, sweepOverdueCheckins } from './dispatch.mjs';
import { safetyRoute } from './safety.mjs';
import { directory, homeCover, homeRoute } from './homes.mjs';
import { memberRoute } from './members.mjs';
import { adminRoute } from './admin.mjs';
import { orderRoute, sitterRoute } from './orders.mjs';
import * as support from './support.mjs';
import { publicStats } from './public-stats.mjs';
import { paymentRoute, adminPaymentRoute, wechatNotify, sweepPayments } from './payments.mjs';
const COOKIE = '__Host-pudding';
const TTL = 7 * 24 * 3600;
const ROUNDS = 100000; // Workers Web Crypto 的 PBKDF2 上限，另使用独立的 Worker Secret。
const encoder = new TextEncoder();
const strings = {
  input: '请检查账号和密码格式。',
  fail: '账号或密码不正确，请重新输入。',
  unavailable: '账号服务暂时不可用，请稍后重试。',
  limit: '操作过于频繁，请稍等一分钟再试。'
};

function reply(data, status = 200, extra = {}) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      ...extra
    }
  });
}
const error = (message, status) => reply({ message }, status);
const limited = () => reply({ message: strings.limit }, 429, { 'Retry-After': '60' });
const cookie = (value, age) => ({
  'Set-Cookie': COOKIE + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age
});
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const random = bytes => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const digest = async value => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));

async function sessionKey(request) {
  const value = (request.headers.get('cookie') || '').split(';')
    .map(item => item.trim()).find(item => item.startsWith(COOKIE + '='));
  const token = value?.slice(COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(token) ? digest(token) : null;
}

async function passwordMac(password, salt, iterations, pepper, stored) {
  if (!pepper || pepper.length < 32) throw new Error('Missing password secret');
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', iterations, salt: encoder.encode(salt)
  }, key, 256);
  const mac = await crypto.subtle.importKey('raw', encoder.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  if (stored === undefined) return hex(await crypto.subtle.sign('HMAC', mac, bits));
  const signature = Uint8Array.from(stored.match(/../g), pair => parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', mac, signature, bits);
}

async function readBody(request, maxBytes = 4096) {
  if (!request.body || Number(request.headers.get('content-length')) > maxBytes) return null;
  const reader = request.body.getReader();
  const buf = new Uint8Array(maxBytes);
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > buf.length) {
      await reader.cancel();
      return null;
    }
    buf.set(value, offset);
    offset += value.length;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(buf.subarray(0, offset)));
  } catch { return null; }
}

async function route(request, env) {
  const url = new URL(request.url);
  const DB = env.DB;
  const now = Math.floor(Date.now() / 1000);
  const path = url.pathname;
  const origin = request.headers.get('origin');
  if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    return error('请从本站发起请求。', 403);
  }
  if (path==='/api/payments/wechat/notify' && request.method==='POST') return wechatNotify(request,DB,env);
  if (path==='/api/public-reviews') return request.method==='GET'?publicReviews(url,DB,reply):error('请求方法错误。',405);
  if (path==='/api/public-stats') return request.method==='GET'?publicStats(DB,reply):error('请求方法错误。',405);
  if (path === '/api/support' || path === '/api/support-detail' || path === '/api/support-message') {
    if (request.method === 'GET') {
      const key = await sessionKey(request);
      const accountId = key && (await DB.prepare('SELECT account_id AS id FROM sessions WHERE token_hash=? AND expires_at>?').bind(key,now).first())?.id;
      if (!accountId) return reply({accountId:null,items:[]});
      if (path === '/api/support-detail') return support.ticketDetail?.(DB,accountId,url.searchParams.get('id'),reply) ?? error('客服对话暂不可用，请稍后重试。',503);
      return support.myTickets(DB,accountId,reply);
    }
    if (request.method !== 'POST' || origin !== url.origin || !/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return error('请从本站提交客服留言。',403);
    if (!(await env.IP_LIMIT.limit({key:'support:' + (request.headers.get('cf-connecting-ip') || 'local')})).success) return limited();
    const body = await readBody(request, 12000);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return error('请求内容无效或过大。',400);
    let accountId = null;
    const key = await sessionKey(request);
    if (key) accountId = (await DB.prepare('SELECT account_id AS id FROM sessions WHERE token_hash=? AND expires_at>?').bind(key,now).first())?.id || null;
    if (path === '/api/support-message') {
      if (!accountId) return error('请先登录后补充客服工单。',401);
      return support.addTicketMessage?.(DB,accountId,body,reply) ?? error('客服对话暂不可用，请稍后重试。',503);
    }
    return support.createTicket(DB,body,reply,accountId);
  }
  if (path==='/api/homes' || path==='/api/homes/cover') {
    if (request.method!=='GET') return error('请求方法错误。',405);
    return path==='/api/homes' ? directory(url,DB,reply) : homeCover(url,DB,reply);
  }
  const homes = path.startsWith('/api/homes/');
  const safety=path==='/api/safety'||path==='/api/safety/action';
  const member = path==='/api/review-share' || safety || homes || ['/api/me', '/api/profile', '/api/pets', '/api/pets/remove', '/api/application', '/api/application/withdraw', '/api/referral'].includes(path);
  const orders = ['/api/inquiries','/api/calendar','/api/checkins','/api/checkin-photo','/api/requests','/api/request-detail','/api/messages','/api/notifications','/api/notifications/read',
    '/api/offers','/api/dispatch','/api/dispatch/view','/api/requests/raise','/api/care-safety','/api/request-invites','/api/requests/confirm','/api/requests/cancel','/api/requests/start','/api/requests/complete','/api/offers/withdraw',
    '/api/requests/reschedule','/api/requests/reschedule-respond','/api/requests/no-show','/api/requests/withdraw-service',
    '/api/service-records','/api/reviews','/api/reports','/api/order-center','/api/earnings','/api/withdrawals','/api/credit',
    '/api/payments','/api/payments/create','/api/refunds','/api/coupons','/api/coupons/claim'].includes(path);
  const admin = path.startsWith('/api/admin/');
  if (path === '/api/sitters') {
    if (request.method !== 'GET') return error('请求方法错误。',405);
    return sitterRoute(url, DB, reply);
  }
  if (admin || member || orders || (path === '/api/session' && request.method === 'GET')) {
    const key = await sessionKey(request);
    const user = key && await DB.prepare(
      `SELECT a.id, a.display_name AS username, s.expires_at AS expiresAt,
       g.granted_at AS grantedAt, s.started_at AS startedAt
       FROM sessions s JOIN accounts a ON a.id=s.account_id
       LEFT JOIN admin_accounts g ON a.id=g.account_id
       WHERE s.token_hash=? AND s.expires_at>?`
    ).bind(key, now).first();
    if (!member && !admin && !orders) return reply({ user: user ? {
      id:user.id, username:user.username, expiresAt:user.expiresAt,
      isAdmin:user.grantedAt !== null, adminSession:user.grantedAt !== null && user.startedAt >= user.grantedAt
    } : null });
    if (!user) return error('登录已失效，请重新登录。', 401);
    if (admin && user.grantedAt === null) return error('当前账号没有管理员权限。',403);
    if (admin && user.startedAt < user.grantedAt) return error('请重新登录以启用管理员权限。',401);
    const write = admin ? (['/api/admin/dispatch','/api/admin/settlements','/api/admin/withdrawals','/api/admin/payments','/api/admin/refunds','/api/admin/coupons'].includes(path) ? request.method==='POST' : ['/api/admin/share-review','/api/admin/review','/api/admin/report','/api/admin/review-moderate','/api/admin/credit-review','/api/admin/home-review','/api/admin/safety','/api/admin/referral-review','/api/admin/referral-promoter-review','/api/admin/support-action','/api/admin/restriction'].includes(path)) :
      !((homes && (['/api/homes/mine','/api/homes/edit','/api/homes/stay-photo'].includes(path) || (path==='/api/homes/chat' && request.method==='GET') || (path==='/api/homes/closures' && request.method==='GET'))) ||
        path === '/api/safety' || path === '/api/me' || path === '/api/request-detail' || path === '/api/order-center' || path === '/api/earnings' || path === '/api/credit' ||
        path === '/api/checkin-photo' || path === '/api/payments' || path === '/api/coupons' || (path === '/api/refunds' && request.method === 'GET') || (path === '/api/reports' && request.method === 'GET') || (path === '/api/referral' && request.method === 'GET') || (['/api/inquiries','/api/calendar','/api/requests'].includes(path) && request.method === 'GET') ||
        (path === '/api/notifications' && request.method === 'GET'));
    if (request.method !== (write ? 'POST' : 'GET')) return error('请求方法错误。',405);
    if (write && (origin !== url.origin || !/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || ''))) {
      return error('请从本站提交资料。',403);
    }
    if (admin) {
      if (write && !(await env.USER_LIMIT.limit({key:'admin:' + user.id})).success) return limited();
      if (path==='/api/admin/share-review') return moderateShare(DB,user,await readBody(request),reply);
      if (path==='/api/admin/safety') return safetyRoute(path,env,user,await readBody(request),reply);
      if (path==='/api/admin/home-review') return homeRoute(url,DB,user,await readBody(request),reply);
      if (path==='/api/admin/support-action') return support.adminSupport(url,DB,user,await readBody(request),reply);
      if (path==='/api/admin/support') return support.adminSupport(url,DB,user,null,reply);
      if (path==='/api/admin/payments' || path==='/api/admin/refunds') return adminPaymentRoute(url,DB,user,write?await readBody(request):null,reply,env);
      return adminRoute(url, DB, user, write ? await readBody(request) : null, reply);
    }
    const bucket = path==='/api/dispatch/view'?'dispatch-view:':['/api/messages','/api/inquiries'].includes(path) ? 'chat:' : ['/api/service-records','/api/homes/stay'].includes(path) ? 'record:' :
      path === '/api/reviews' ? 'review:' : path === '/api/reports' ? 'report:' : path === '/api/notifications/read' ? 'read:' : 'member:';
    if (write && !(await env.USER_LIMIT.limit({key:bucket + user.id})).success) return limited();
    if (path==='/api/review-share') return shareReview(DB,user.id,await readBody(request),reply);
    if (safety) return safetyRoute(path,env,user,write?await readBody(request):null,reply);
    if (homes) {
      const body=write ? await readBody(request,['/api/homes/publish','/api/homes/stay'].includes(path)?145000:12000) : null;
      if (write && (!body || typeof body!=='object' || Array.isArray(body))) return error('请检查提交内容或照片大小。',400);
      return homeRoute(url,DB,user,body,reply);
    }
    if (orders) {
      const body = write ? await readBody(request,['/api/messages','/api/service-records','/api/checkins'].includes(path) ? 65536 : path==='/api/requests'?20000:12000) : null;
      if (write && (!body || typeof body !== 'object' || Array.isArray(body))) return error('请求内容无效或过大。',400);
      if (path==='/api/payments' || path==='/api/payments/create' || path==='/api/refunds' || path==='/api/coupons' || path==='/api/coupons/claim') return paymentRoute(url,DB,user.id,body,reply,env,request);
      return orderRoute(url, DB, user.id, body, reply);
    }
    return memberRoute(path, DB, user.id, write ? await readBody(request, path === '/api/pets' ? 65536 : 8192) : null, reply, env);
  }
  if (!['/api/logout', '/api/register', '/api/login'].includes(path)) return error('接口不存在。', 404);
  if (request.method !== 'POST') return error('请使用 POST 请求。', 405);
  if (origin !== url.origin) return error('请从本站发起请求。', 403);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return error('仅支持 JSON。', 415);
  }
  if (path === '/api/logout') {
    const key = await sessionKey(request);
    if (key) await DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(key).run();
    return reply({ user: null }, 200, cookie('', 0));
  }
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  if (!(await env.IP_LIMIT.limit({key:ip})).success) return limited();
  const form = await readBody(request);
  if (typeof form?.username !== 'string' || typeof form.password !== 'string') return error(strings.input, 400);
  const display = form.username.normalize('NFKC').trim();
  const name = display.toLowerCase();
  const { password } = form;
  if (!/^[a-z0-9_\u4e00-\u9fff]{3,24}$/.test(name)) return error('账号需为 3–24 个汉字、字母、数字或下划线。', 400);
  if ([...password].length < 10 || [...password].length > 128 || !password.trim()) {
    return error('密码需为 10–128 个字符，不能全为空格。', 400);
  }
  const registering = path === '/api/register';
  if (!(await env.USER_LIMIT.limit({key:name})).success) return limited();
  if (registering && !(await env.SIGNUP_LIMIT.limit({key:ip})).success) return limited();

  const existing = await DB.prepare('SELECT * FROM accounts WHERE username=?').bind(name).first();
  const statements = [];
  let account;
  if (registering) {
    if (existing) return error('这个账号已被使用，请换一个或直接登录。', 409);
    const salt = random(16);
    const hash = await passwordMac(password, salt, ROUNDS, env.AUTH_PEPPER);
    account = { id: crypto.randomUUID(), username: display };
    statements.push(DB.prepare(
      'INSERT INTO accounts (id,username,display_name,password_salt,password_hash,iterations,created_at) VALUES (?,?,?,?,?,?,?)'
    ).bind(account.id, name, display, salt, hash, ROUNDS, now));
    // Starter coupons are claimed in the same transaction as the account.
    // This keeps the welcome pack complete even if registration is retried.
    for (const code of ['WELCOME_CARE_10','HOLIDAY_CARE_20','HOME_EXPERIENCE_9']) {
      statements.push(DB.prepare(`INSERT INTO coupon_claims(coupon_id,account_id)
        SELECT id,? FROM coupons WHERE code=? AND status='active'`).bind(account.id, code));
    }
    const referralCode = typeof form.referralCode === 'string' ? form.referralCode.trim().toUpperCase() : '';
    if (referralCode) {
      if (!/^[A-Z0-9]{6,16}$/.test(referralCode)) return error('推荐码格式无效。',400);
      const promoter = await DB.prepare("SELECT account_id FROM referral_promoters WHERE code=? AND status='approved'").bind(referralCode).first();
      if (!promoter || promoter.account_id === account.id) return error('推荐码无效或已停用。',400);
      statements.push(DB.prepare(`INSERT INTO referral_invites(promoter_id,invitee_id,code)
        VALUES(?,?,?)`).bind(promoter.account_id,account.id,referralCode));
    }
  } else {
    const valid = await passwordMac(password, existing?.password_salt ?? random(16),
      existing?.iterations ?? ROUNDS, env.AUTH_PEPPER, existing?.password_hash ?? '00'.repeat(32));
    if (!existing || !valid) return error(strings.fail, 401);
    if (form.admin === true && !await DB.prepare('SELECT 1 FROM admin_accounts WHERE account_id=?')
      .bind(existing.id).first()) return error('此账号没有管理权限，请使用管理员账号登录。',403);
    account = { id: existing.id, username: existing.display_name };
  }
  const token = random(32);
  const oldKey = await sessionKey(request);
  if (oldKey) statements.push(DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(oldKey));
  statements.push(
    DB.prepare('DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at<=? LIMIT 50)').bind(now),
    DB.prepare('INSERT INTO sessions (token_hash,account_id,expires_at,started_at) VALUES (?,?,?,?)').bind(await digest(token),account.id,now+TTL,now)
  );
  try {
    await DB.batch(statements);
  } catch (err) {
    if (registering && String(err.message).includes('UNIQUE constraint failed: accounts.username')) {
      return error('这个账号已被使用，请换一个或直接登录。', 409);
    }
    throw err;
  }
  return reply({ user: { ...account, expiresAt: now + TTL } }, registering ? 201 : 200, cookie(token, TTL));
}

export default {
  async scheduled(_event,env) { await Promise.all([sweepDispatch(env.DB),sweepPayments(env.DB),sweepOverdueCheckins(env.DB)]); },
  async fetch(request, env) {
    try { return await route(request, env); }
    catch { return error(strings.unavailable, 503); }
  }
};
