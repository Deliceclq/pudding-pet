import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import worker from './worker.mjs';

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('migrations/0001_accounts.sql', import.meta.url), 'utf8'));
  const limit = { limit: async () => ({ success: true }) };
  const env = {
    DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        return {
          bind(...args) {
            return { first: () => statement.get(...args), run: () => statement.run(...args) };
          }
        };
      },
      batch(statements) {
        db.exec('BEGIN');
        try {
          statements.forEach(stmt => stmt.run());
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      }
    },
    AUTH_PEPPER: randomBytes(48).toString('hex'),
    IP_LIMIT: limit, USER_LIMIT: limit, SIGNUP_LIMIT: limit
  };
  const origin = 'https://example.test';
  async function call(action, body, status, cookie = '', source = origin) {
    const request = new Request(origin + '/api/' + action, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Origin: source, Cookie: cookie },
      body: body ? JSON.stringify(body) : undefined
    });
    const res = await worker.fetch(request, env);
    assert.equal(res.status, status, action);
    assert.match(res.headers.get('cache-control'), /no-store/);
    const header = res.headers.get('set-cookie');
    if (header) assert.match(header, /Path=\/; Secure; HttpOnly; SameSite=Lax/);
    return { ...(await res.json()), cookie: header?.split(';')[0] };
  }
  return { call, env, db };
}

test('注册、大小写、跨设备、退出、过期与会话轮换', async t => {
  const { db, call } = setup();
  t.after(() => db.close());
  const profile = { username: '毛球Pet', password: randomBytes(24).toString('hex') };
  const a = await call('register', profile, 201);
  assert.equal(a.user.username, profile.username);
  assert.notEqual(db.prepare('SELECT password_hash FROM accounts').get().password_hash, profile.password);
  assert.notEqual(db.prepare('SELECT token_hash FROM sessions').get().token_hash, a.cookie.split('=')[1]);
  assert.equal((await call('session', null, 200, a.cookie)).user.id, a.user.id);
  const same = { ...profile, username: '毛球pet' };
  await call('register', same, 409);
  await call('login', { ...profile, password: profile.password + '0' }, 401);
  const b = await call('login', same, 200);
  assert.equal(a.user.id, b.user.id);
  assert.notEqual(a.cookie, b.cookie);
  await call('logout', {}, 200, a.cookie);
  assert.equal((await call('session', null, 200, a.cookie)).user, null);
  assert.equal((await call('session', null, 200, b.cookie)).user.id, b.user.id);
  const c = await call('login', same, 200, b.cookie);
  assert.equal((await call('session', null, 200, b.cookie)).user, null);
  db.exec('UPDATE sessions SET expires_at=0');
  assert.equal((await call('session', null, 200, c.cookie)).user, null);
});

test('拒绝跨站请求、无效输入与超限请求', async t => {
  const { db, call, env } = setup();
  t.after(() => db.close());
  const profile = { username: '小布丁', password: randomBytes(24).toString('hex') };
  await call('register', profile, 403, '', 'https://elsewhere.test');
  await call('register', { ...profile, username: '<bad>' }, 400);
  await call('register', { ...profile, password: 'short' }, 400);
  await call('register', { ...profile, password: 'x'.repeat(5000) }, 400);
  env.USER_LIMIT = { limit: async () => ({success: false}) };
  await call('login', profile, 429);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM accounts').get().count, 0);
});
