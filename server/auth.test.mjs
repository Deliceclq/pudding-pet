import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import worker from './worker.mjs';

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('migrations/0001_accounts.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('migrations/0002_members.sql', import.meta.url), 'utf8'));
  const limit = { limit: async () => ({ success: true }) };
  const env = {
    DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        return {
          bind(...args) {
            return {
              first: () => statement.get(...args), run: () => statement.run(...args),
              execute: () => ({ results: statement.all(...args) })
            };
          }
        };
      },
      batch(statements) {
        db.exec('BEGIN');
        try {
          const result = statements.map(stmt => stmt.execute());
          db.exec('COMMIT');
          return result;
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

async function members(t) {
  const { db, call } = setup();
  t.after(() => db.close());
  const a = await call('register', {username:'蓝莓饼干',password:randomBytes(20).toString('hex')}, 201);
  const b = await call('register', {username:'芝士小猫',password:randomBytes(20).toString('hex')}, 201);
  const as = (member, path, body, code = 200) =>
    call(path,body && { accountId:member.user.id,...body },code,member.cookie);
  return { db, call, a, b, as };
}
const pet = { name:'胖橘',species:'cat',birth:'2021-08',sex:'公',breed:'田园猫',weight:5.2,notes:'别让它溜出门' };
const application = {
  name:'毛球', city:'上海', area:'长宁区', radius:4, services:['cat','dog'],
  days:['周末','节假日'], times:['上午','晚上'], catPrice:40, dogPrice:50,
  experience:'照顾家中猫狗多年，擅长与怕生的猫咪相处。',agree:true
};

test('账号私密资料、宠物增删改查和并发更新', async t => {
  const {call,a,b,as} = await members(t);
  await call('me',null,401);
  await call('pets',pet,401);
  await call('profile',{nickname:'其他用户'},403,a.cookie,'https://other.example');
  const profile = {nickname:'小圆',city:'杭州',avatar:'paw',bio:'两只猫一只狗'};
  await as(a,'profile',profile);
  await as(a,'profile',{...profile,nickname:'  '},400);
  await as(b,'profile',{...profile,accountId:a.user.id},409);
  const first = (await as(a,'pets',pet,201)).pet;
  const second = (await as(a,'pets',{...pet,name:'小白',species:'dog'},201)).pet;
  assert.notEqual(first.id,second.id);
  const saved = await as(a,'me');
  assert.deepEqual(saved.profile,profile);
  assert.equal(saved.pets.length,2);
  const other = await as(b,'me');
  assert.equal(other.profile,null);
  assert.equal(other.pets.length,0);
  await as(b,'pets',first,409);
  await as(b,'pets/remove',first,409);
  await as(a,'pets',{...first,photo:'data:image/svg+xml,x'},400);
  await as(a,'pets',{...first,birth:'2100-01'},400);
  await as(a,'pets',{...first,weight:-1},400);
  const changed = (await as(a,'pets',{...first,diet:'分两餐喂'})).pet;
  assert.equal(changed.version,2);
  await as(a,'pets',first,409);
  await as(a,'pets/remove',first,409);
  assert.equal((await as(a,'me')).pets.find(row => row.id === first.id).diet,'分两餐喂');
  await as(a,'pets/remove',changed);
  assert.equal((await as(a,'me')).pets.length,1);
  await call('logout',{},200,a.cookie);
  await as(a,'me',null,401);
});

test('申请修改、撤回、重提及人工审核，禁止跨账号操作和自行通过', async t => {
  const {db,a,b,as} = await members(t);
  for (const patch of [{status:'approved'},{days:[]},{times:['随时']},{catPrice:0},{services:[]},{agree:false}]) {
    await as(a,'application',{...application,...patch},400);
  }
  const first = (await as(a,'application',application)).application;
  assert.equal(first.status,'pending');
  assert.deepEqual(first.details,application);
  assert.equal((await as(b,'me')).application,null);
  await as(b,'application/withdraw',{id:first.id},409);
  await as(a,'application',application,409);
  const second = (await as(a,'application',{...application,id:first.id,services:['cat']})).application;
  assert.notEqual(first.id,second.id);
  assert.equal(second.details.dogPrice,null);
  await as(a,'application/withdraw',{id:first.id},409);
  await as(a,'application/withdraw',{id:second.id});
  assert.deepEqual((await as(a,'me')).application.details,{});
  const third = (await as(a,'application',{...application,id:second.id})).application;
  const review = db.prepare("UPDATE sitter_applications SET status=?,feedback=?,reviewed_at=unixepoch() WHERE id=? AND status='pending'");
  assert.equal(review.run('approved','',second.id).changes,0);
  review.run('rejected','请说明经验',third.id);
  assert.equal((await as(a,'me')).application.feedback,'请说明经验');
  const last = (await as(a,'application',{...application,id:third.id})).application;
  review.run('approved','已复核',last.id);
  assert.equal((await as(a,'me')).application.status,'approved');
  await as(a,'application/withdraw',{id:last.id},409);
  await as(a,'application',{...application,id:last.id},409);
  await as(a,'pets',pet,201);
  db.prepare('DELETE FROM accounts WHERE id=?').run(a.user.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sitter_applications').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pets').get().n,0);
});
