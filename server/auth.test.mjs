import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import worker from './worker.mjs';

function setup() {
  const db = new DatabaseSync(':memory:');
  const migrations = new URL('migrations/', import.meta.url);
  for (const name of readdirSync(migrations).filter(name=>/^\d+_.*\.sql$/.test(name)).sort()) {
    db.exec(readFileSync(new URL(name,migrations),'utf8'));
  }
  const limit = { limit: async () => ({ success: true }) };
  const env = {
    DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        return {
          first: () => statement.get(), run: () => statement.run(),
          all: () => ({ results: statement.all() }),
          execute: () => ({ results: statement.all() }),
          bind(...args) {
            return {
              first: () => statement.get(...args), run: () => statement.run(...args),
              all: () => ({ results: statement.all(...args) }),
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
    if (res.headers.get('content-type')==='image/jpeg') {
      assert.match(action,/^(checkin-photo|homes\/stay-photo)/);
      assert((await res.arrayBuffer()).byteLength>100);
      return {};
    }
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
  await call('login', { ...profile, admin:true }, 403);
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

test('新用户注册自动领取三张新手优惠券', async t => {
  const { db, call } = setup();
  t.after(() => db.close());
  const profile = { username:'首单礼包用户', password:randomBytes(24).toString('hex') };
  const registered = await call('register', profile, 201);
  const coupons = await call('coupons', null, 200, registered.cookie);
  assert.equal(coupons.items.length, 3);
  assert.ok(coupons.items.every(item => item.claimed && !item.redeemed));
  assert.deepEqual(new Set(coupons.items.map(item => item.code)), new Set([
    'WELCOME_CARE_10','HOLIDAY_CARE_20','HOME_EXPERIENCE_9'
  ]));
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
  const { db, call, env } = setup();
  t.after(() => db.close());
  const a = await call('register', {username:'蓝莓饼干',password:randomBytes(20).toString('hex')}, 201);
  const b = await call('register', {username:'芝士小猫',password:randomBytes(20).toString('hex')}, 201);
  const as = (member, path, body, code = 200) =>
    call(path,body && { accountId:member.user.id,...body },code,member.cookie);
  return { db, call, a, b, as, env };
}
const pet = { name:'胖橘',species:'cat',birth:'2021-08',sex:'公',breed:'田园猫',weight:5.2,notes:'别让它溜出门' };
const application = {
  name:'毛球', city:'上海', area:'长宁区', radius:4, services:['cat','dog'],
  days:['周末','节假日'], times:['上午','晚上'], catPrice:40, dogPrice:50,
  experience:'照顾家中猫狗多年，擅长与怕生的猫咪相处。',agree:true
};

test('先聊聊不创建订单，审核、身份、暂停和未读均按会话隔离',async t=>{
  const {db,call,a,b,as}=await members(t);
  const c=await call('register',{username:'第三方用户',password:randomBytes(20).toString('hex')},201);
  await as(b,'application',application);
  const {id:target}=db.prepare('SELECT id FROM sitter_applications').get();
  const page='inquiries?target='+target;
  const first={target,body:'春节初二下午能来吗？'};
  await call(page,null,401);
  await as(a,page,null,404);
  await as(a,'inquiries',first,404);
  db.exec("UPDATE sitter_applications SET status='approved',reviewed_at=unixepoch()");
  await as(b,'inquiries',first,409);
  await as(a,'inquiries',{...first,accountId:c.user.id},409);
  await as(a,'inquiries',{target,body:'138 0013 8000'},400);
  await as(a,'inquiries',{target,body:'   '},400);
  await as(a,'inquiries',{target,body:'啊'.repeat(501)},400);
  const empty=await as(a,page);
  assert.equal(empty.peer,application.name);
  assert.equal(empty.thread,null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM care_inquiries').get().n,0);
  const {thread}=await as(a,'inquiries',first,201);
  assert.equal((await as(a,'inquiries',{...first,body:'有两只猫'},201)).thread,thread);
  const chat='inquiries?thread='+thread;
  const sender=await as(a,'notifications?category=chat');
  assert.equal(sender.items[0].destination,'#conversation/'+thread);
  assert.equal(sender.unread,0);
  const inbox=await as(b,'notifications?category=chat');
  assert.equal(inbox.unread,1);
  assert.equal(inbox.items.length,1);
  assert.ok(!JSON.stringify(inbox).includes(first.body));
  const history=await as(b,chat);
  assert.equal(history.messages[0].body,first.body);
  assert.equal(history.messages[0].own,false);
  assert.equal(history.noticeId,inbox.items[0].id);
  assert.ok(!JSON.stringify(history).includes(a.user.username));
  assert.ok(!JSON.stringify(history).includes(a.user.id));
  await as(c,chat,null,404);
  await as(c,'inquiries',{thread,body:'越权'},404);
  await as(c,'inquiries',{thread,paused:true},404);
  assert.equal((await as(c,page)).thread,null);
  await as(a,'inquiries',{thread,body:'多猫怎么收费？'},201);
  assert.equal((await as(b,'notifications/read',{id:history.noticeId})).unread,1);
  const latest=await as(b,chat+'&after='+history.messages.at(-1).id);
  assert.equal(latest.messages.length,1);
  assert.equal((await as(b,'notifications/read',{id:latest.noticeId})).unread,0);
  await as(b,'inquiries',{thread,body:'可以的'},201);
  assert.equal((await as(a,page)).messages.at(-1).own,false);
  assert.equal((await as(a,'notifications?category=chat')).unread,1);
  await as(b,'inquiries',{thread,paused:true});
  assert.equal((await as(a,page)).available,false);
  await as(a,'inquiries',first,409);
  await as(a,'inquiries',{thread,paused:false});
  await as(a,'inquiries',first,409);
  await as(b,'inquiries',{thread,paused:false});
  for(let i=0;i<18;i++) await as(a,'inquiries',{thread,body:'消息'+i},201);
  const recent=await as(b,chat);
  assert.equal(recent.more,true);
  assert.equal(recent.messages.length,20);
  assert.equal((await as(b,chat+'&before='+recent.messages[0].id)).messages.length,2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM care_requests').get().n,0);
  db.exec("UPDATE sitter_applications SET status='rejected'");
  assert.equal((await as(a,chat)).available,false);
  await as(a,'inquiries',{thread,body:'还能发吗'},409);
});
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

test('推荐官申请、邀请码绑定和完成首单奖励审核', async t => {
  const {db,call,a,b,as}=await members(t);
  const c=await call('register',{username:'被推荐用户',password:randomBytes(20).toString('hex')},201);
  await as(a,'referral',{action:'apply'},201);
  const pending=await as(a,'referral');
  assert.equal(pending.promoter.status,'pending');
  db.prepare('INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,1)').run(b.user.id);
  await as(b,'admin/referral-promoter-review',{accountIdTarget:a.user.id,decision:'approved',note:'资料已核验'});
  const promoter=await as(a,'referral');
  assert.equal(promoter.promoter.status,'approved');
  assert.match(promoter.promoter.code,/^PAW[A-Z0-9]+$/);
  await call('register',{username:'错误推荐码用户',password:randomBytes(20).toString('hex'),referralCode:'BAD999'},400);
  const d=await call('register',{username:'真实推荐用户',password:randomBytes(20).toString('hex'),referralCode:promoter.promoter.code},201);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM referral_invites WHERE invitee_id=?').get(d.user.id).n,1);
  const petId=(await as(c,'pets',pet,201)).pet.id;
  const day=dayFromNow(4);
  const fields={petId,service:'cat',city:'上海',area:'徐汇区',date:day,slot:'上午',budget:50,note:'请按时照护'};
  const id=(await as(c,'requests',fields,201)).request.id;
  await as(b,'application',application);
  db.prepare("UPDATE sitter_applications SET status='approved',reviewed_at=unixepoch() WHERE account_id=?").run(b.user.id);
  const offerId=(await as(b,'offers',{requestId:id,message:'可以照护'},201)).offer.id;
  await as(c,'requests/confirm',{requestId:id,offerId});
  await as(b,'requests/start',{id});
  await as(c,'requests/complete',{id});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM referral_rewards WHERE invitee_id=?').get(d.user.id).n,0);
  // 完成订单必须由受邀账号本人产生，补一笔受邀账号订单验证触发器。
  const pet2=(await as(d,'pets',pet,201)).pet.id;
  const second=(await as(d,'requests',{...fields,petId:pet2,date:dayFromNow(5)},201)).request.id;
  const offer2=(await as(b,'offers',{requestId:second,message:'可以照护'},201)).offer.id;
  await as(d,'requests/confirm',{requestId:second,offerId:offer2});
  await as(b,'requests/start',{id:second});
  await as(d,'requests/complete',{id:second});
  const reward=db.prepare('SELECT * FROM referral_rewards WHERE invitee_id=?').get(d.user.id);
  assert.equal(reward.status,'pending');
  const listed=await as(b,'admin/referral-rewards?status=pending');
  assert.equal(listed.total,1);
  await as(b,'admin/referral-review',{id:reward.id,decision:'approved',note:'订单已完成'});
  await as(b,'admin/referral-review',{id:reward.id,decision:'paid',note:'人工已发放'});
  assert.equal((await as(a,'referral')).rewards[0].status,'paid');
  await as(a,'admin/referral-review',{id:reward.id,decision:'paid',note:'越权'},403);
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

test('原密码重新登录启用管理权限，撤销后立即停止访问', async t => {
  const {db,call}=setup();
  t.after(()=>db.close());
  const credentials={username:'站点管理测试',password:randomBytes(22).toString('hex')};
  const old=await call('register',credentials,201);
  db.exec('UPDATE sessions SET started_at=0');
  db.prepare('INSERT INTO admin_accounts(account_id) VALUES(?)').run(old.user.id);
  await call('admin/applications',null,401,old.cookie);
  const current=await call('login',{...credentials,admin:true},200,old.cookie);
  assert.equal((await call('session',null,200,current.cookie)).user.adminSession,true);
  assert.equal((await call('admin/applications',null,200,current.cookie)).total,0);
  await call('admin/applications',null,401,old.cookie);
  db.exec('DELETE FROM admin_accounts');
  await call('admin/users',null,403,current.cookie);
  assert.equal((await call('session',null,200,current.cookie)).user.adminSession,false);
});

test('后台按登录账号授权，阻止匿名访问、旧会话、越权、跨站和自行审核', async t => {
  const {db,call,a,b,as} = await members(t);
  const grant = db.prepare('INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,?)');
  const list='admin/applications';
  await call(list,null,401);
  await as(a,list,null,403);
  await as(b,'admin/users',null,403);
  await as(b,'admin/reviews',null,403);
  await as(b,'admin/review',{accountId:a.user.id},403);
  await as(b,'profile',{nickname:a.user.username,avatar:'cat',isAdmin:true});
  assert.equal((await as(b,'session')).user.isAdmin,false);
  grant.run(a.user.id,1);
  db.exec('UPDATE sessions SET started_at=0');
  assert.equal((await as(a,'session')).user.adminSession,false);
  await as(a,list,null,401);
  db.exec('UPDATE sessions SET started_at=2');
  assert.equal((await as(a,'session')).user.adminSession,true);
  const own=(await as(a,'application',application)).application;
  const approve={id:own.id,decision:'approved',feedback:''};
  await as(a,'admin/review',approve,409);
  await as(a,'admin/review',{...approve,accountId:b.user.id},409);
  await call('admin/review',approve,403,a.cookie,'https://other.test');
  await as(a,'admin/review',null,405);
  await as(a,list,{},405);
  await as(a,list+'?page=-1',null,400);
  await as(a,list+'?status=invalid',null,400);
  await as(a,'admin/invalid',null,404);
  db.exec('DELETE FROM admin_accounts');
  await as(a,list,null,403);
  assert.equal((await as(a,'me')).application.status,'pending');
});

test('审核列表筛选、用户隐私、驳回反馈、重新提交、并发与审核历史', async t => {
  const {db,a,b,as} = await members(t);
  db.prepare('INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,1)').run(a.user.id);
  const list='admin/applications';
  const review='admin/review';
  await as(b,'profile',{nickname:'毛球',avatar:'dog',bio:'私人简介'});
  await as(b,'pets',pet,201);
  const initial=(await as(b,'application',application)).application;
  const users=await as(a,'admin/users?q=毛球');
  assert.equal(users.total,1);
  assert.deepEqual(Object.keys(users.items[0]).sort(),['accountId','createdAt','isAdmin','nickname','pets','restrictionStatus','status','username']);
  assert.equal(users.items[0].pets,1);
  assert.equal((await as(a,'admin/users?q=%25')).total,0);
  assert.equal((await as(a,'admin/users?page=2')).items.length,0);
  const queue=await as(a,list+'?q=长宁');
  assert.deepEqual(queue.stats,{pending:1,approved:0,users:2,pets:1});
  assert.deepEqual(queue.items[0].details,application);
  const approve={id:initial.id,decision:'approved',feedback:''};
  await as(a,review,{...approve,decision:'rejected',feedback:'  '},400);
  await as(a,review,{...approve,feedback:'哈'.repeat(301)},400);
  await as(a,review,{...approve,decision:'pending'},400);
  const newer=(await as(b,'application',{...application,id:initial.id})).application;
  await as(a,review,approve,409);
  await as(b,'application/withdraw',{id:newer.id});
  await as(a,review,{...approve,id:newer.id},409);
  assert.deepEqual((await as(a,list+'?status=withdrawn')).items[0].details,{});
  const again=(await as(b,'application',{...application,id:newer.id})).application;
  const reject={id:again.id,decision:'rejected',feedback:'请补充照护经验'};
  await as(a,review,reject);
  assert.equal((await as(b,'me')).application.feedback,reject.feedback);
  const last=(await as(b,'application',{...application,id:again.id})).application;
  assert.equal((await as(a,list)).items[0].reviewer,null);
  await as(a,review,{...approve,id:last.id});
  await as(a,review,{...reject,id:last.id},409);
  assert.equal((await as(b,'me')).application.status,'approved');
  assert.equal((await as(a,list)).total,0);
  assert.equal((await as(a,list+'?status=approved')).stats.approved,1);
  const history=await as(a,'admin/reviews?q=芝士');
  assert.equal(history.total,2);
  assert.equal(history.items.find(i=>i.id===again.id).feedback,reject.feedback);
  assert(history.items.every(i=>i.reviewer===a.user.username));
});

test('照护需求、接单申请和订单状态流转隔离账号', async t => {
  const {db,a,b,as,call}=await members(t);
  const ownerPet=(await as(a,'pets',{...pet,name:'小橘'},201)).pet;
  await as(b,'application',application);
  db.prepare("UPDATE sitter_applications SET status='approved',reviewed_at=unixepoch() WHERE account_id=?").run(b.user.id);
  assert.equal((await call('sitters',null,200)).total,1);
  const invalid={accountId:a.user.id,petId:ownerPet.id,service:'cat',city:'上海',area:'徐汇区',date:'2099-01-01',slot:'上午',budget:50,note:'测试'};
  await as(a,'requests',invalid,400);
  const day=new Date(Date.now()+8*3600000); day.setUTCDate(day.getUTCDate()+3);
  const date=day.toISOString().slice(0,10);
  const created=(await as(a,'requests',{...invalid,date},201)).request;
  assert.equal(created.status,'open');
  await as(b,'offers',{requestId:created.id,message:'我可以照顾这只猫。'},201);
  await as(b,'offers',{requestId:created.id,message:'重复申请'},409);
  const bdata=await as(b,'requests');
  assert.equal(bdata.opportunities.length,1);
  const owner=await as(a,'requests');
  assert.equal(owner.owned[0].offers.length,1);
  const offer=owner.owned[0].offers[0];
  await as(a,'requests/confirm',{requestId:created.id,offerId:offer.id});
  await as(a,'requests/confirm',{requestId:created.id,offerId:offer.id},409);
  assert.equal((await as(a,'requests')).owned[0].status,'matched');
  await as(a,'requests/start',{id:created.id},409);
  await as(b,'requests/start',{id:created.id});
  await as(b,'requests/start',{id:created.id},409);
  await as(b,'requests/complete',{id:created.id},409);
  await as(a,'requests/complete',{id:created.id});
  assert.equal((await as(a,'requests')).owned[0].status,'completed');
  const otherPet=(await as(b,'pets',{...pet,name:'小白'},201)).pet;
  const other=(await as(b,'requests',{...invalid,accountId:b.user.id,petId:otherPet.id,date},201)).request;
  await as(a,'offers',{requestId:other.id,message:'越权'},403);
  await as(a,'requests/cancel',{id:created.id},409);
  await as(b,'requests/cancel',{id:other.id});
  assert.equal((await as(b,'requests')).owned[0].status,'cancelled');
});

async function orderFixture(t, days = 1) {
  const ctx = await members(t);
  const {db,a,b,as} = ctx;
  const petId = (await as(a,'pets',pet,201)).pet.id;
  await as(b,'application',application);
  db.prepare("UPDATE sitter_applications SET status='approved',reviewed_at=unixepoch() WHERE account_id=?").run(b.user.id);
  const date = new Date(Date.now()+(days*24+8)*3600000).toISOString().slice(0,10);
  const fields = {petId,service:'cat',city:'上海',area:'徐汇区',date,slot:'上午',budget:50,note:'按量添粮'};
  const id = (await as(a,'requests',fields,201)).request.id;
  const apply = async () => (await as(b,'offers',{requestId:id,message:'有养猫经验'},201)).offer.id;
  const confirm = offerId => as(a,'requests/confirm',{requestId:id,offerId});
  return {...ctx,id,fields,apply,confirm,detail:'request-detail?id='+id};
}

test('确认前后订单访问权限、图文、重复未读、已读隔离和完成后只读',async t=>{
  const {db,a,b,as,call,id,fields,apply,confirm,detail} = await orderFixture(t);
  const c = await call('register',{username:'其他喂养师',password:randomBytes(20).toString('hex')},201);
  const msg = {requestId:id,body:'吃完啦！'};
  await call(detail,null,401);
  await as(a,'requests',{...fields,note:'门口 2栋 301室'},400);
  await as(a,'requests',{...fields,note:'超'.repeat(6000)},400);
  await as(a,'messages',msg,409);
  const first = await apply();
  await as(b,detail,null,404);
  const candidate=(await as(a,detail)).order.offers[0];
  assert.equal(candidate.sitter,application.name);
  assert.equal((await as(a,'inquiries?target='+candidate.target)).peer,application.name);
  await as(b,'offers/withdraw',{id});
  assert.equal((await as(a,'notifications')).unread,0);
  const second = await apply();
  await as(a,'requests/confirm',{requestId:id,offerId:first},409);
  await as(c,'application',application);
  db.prepare("UPDATE sitter_applications SET status='approved',reviewed_at=unixepoch() WHERE account_id=?").run(c.user.id);
  await as(c,'offers',{requestId:id},201);
  await confirm(second);
  await as(c,detail,null,404);
  await as(c,'messages',msg,409);
  assert.equal((await as(b,detail)).order.owner,'宠物主人');
  for (const body of ['','  ','联系 138 0000 0000','3单元','门锁密码 3210','a'.repeat(501)]) {
    await as(a,'messages',{...msg,body},400);
  }
  await as(b,'messages',{...msg,photo:'data:text/html,html'},400);
  await as(b,'messages',{...msg,accountId:a.user.id},409);
  const photo = 'data:image/jpeg;base64,'+Buffer.from([255,216,255,...Array(150).fill(0),255,217]).toString('base64');
  await as(b,'messages',{requestId:id,photo},201);
  const notices = await as(a,'notifications');
  assert.equal(notices.unread,2);
  const n = notices.items.find(item=>item.kind==='message');
  await as(b,'notifications/read',{id:n.id,accountId:a.user.id},409);
  await as(b,'notifications/read',{id:n.id});
  assert.equal((await as(a,'notifications')).unread,2);
  const read = {all:true,asOf:notices.asOf,through:notices.through};
  assert.equal((await as(a,'notifications/read',read)).unread,0);
  await as(b,'messages',msg,201);
  assert.equal((await as(a,'notifications/read',{id:n.id})).unread,1);
  assert.equal((await as(a,'notifications/read',read)).unread,1);
  await as(b,'requests/start',{id});
  assert(!(await as(a,'notifications')).items.some(n=>n.kind==='upcoming'));
  await as(a,'messages',{...msg,body:'谢谢！'},201);
  await as(a,'requests/complete',{id});
  await as(a,'messages',msg,409);
  await as(b,'messages',msg,409);
  const history = (await as(b,detail)).order;
  assert.equal(history.messages[0].photo,photo);
  assert.deepEqual(history.messages.map(m=>m.own),[true,true,false]);
  assert((await as(b,'notifications')).items.some(n=>n.kind==='completed'));
});

test('北京时间前一天提醒、跨日隐藏、匹配取消后历史可读',async t=>{
  const {a,b,as,db,id,apply,confirm,fields,detail}=await orderFixture(t,4);
  await confirm(await apply());
  const due = Date.parse(fields.date+'T00:00:00+08:00')/1000-86400;
  const rows = db.prepare("SELECT due_at FROM care_notifications WHERE kind='upcoming'").all();
  assert.deepEqual(rows.map(r=>r.due_at),[due,due]);
  assert.equal((await as(a,'notifications')).unread,0);
  assert.equal((await as(b,'notifications')).unread,1);
  await as(a,'messages',{requestId:id,body:'先换水'},201);
  await as(a,'requests/cancel',{id});
  assert.equal((await as(b,detail)).order.messages[0].body,'先换水');
  assert.equal((await as(b,'requests')).assigned[0].status,'cancelled');
  await as(b,'messages',{requestId:id,body:'收到'},409);
  assert((await as(b,'notifications')).items.some(n=>n.kind==='cancelled'));
  assert.equal(db.prepare("SELECT count(*) n FROM care_notifications WHERE kind='upcoming'").get().n,0);
});

test('消息分页与增量刷新，不漏掉同秒内的新消息',async t=>{
  const {a,b,as,id,apply,confirm,detail}=await orderFixture(t);
  await confirm(await apply());
  for (let i=1;i<=22;i++) await as(b,'messages',{requestId:id,body:String(i)},201);
  const latest=(await as(a,detail)).order;
  assert.equal(latest.more,true);
  assert.equal(latest.messages[0].body,'3');
  assert.equal(latest.messages.at(-1).body,'22');
  const older=(await as(a,detail+'&before='+latest.messages[0].id)).order;
  assert.deepEqual(older.messages.map(m=>m.body),['1','2']);
  assert.equal(older.more,false);
  assert.deepEqual((await as(a,detail+'&after='+latest.messages.at(-2).id)).order.messages.map(m=>m.body),['22']);
});

test('服务记录、双方评价和喂养师收益统计', async t => {
  const {db,a,b,as,id,apply,confirm,detail} = await orderFixture(t,1);
  const outsider = await as(a,'pets',{...pet,name:'另一只'},201);
  const offerId = await apply();
  await confirm(offerId);
  const before = await as(a,detail);
  assert.equal(before.order.records.length,0);
  assert.equal(before.order.canAddRecord,false);
  await as(a,'service-records',{requestId:id,body:'越权记录'},409);
  await as(b,'service-records',{requestId:id,body:'已到达，先添水。'},201);
  await as(b,'service-records',{requestId:id,body:'重复记录'},201);
  assert.equal((await as(a,detail)).order.records.length,2);
  await as(b,'requests/start',{id});
  await as(a,'requests/complete',{id});
  await as(b,'service-records',{requestId:id,body:'完成后不可新增'},409);
  await as(a,'requests/complete',{id},409);
  await as(a,'reviews',{requestId:id,rating:5,tags:['沟通顺畅','照护细致'],body:'照护很细致。'},201);
  await as(a,'reviews',{requestId:id,rating:4},409);
  await as(b,'reviews',{requestId:id,rating:4,tags:['信息完整'],body:'沟通顺利。'},201);
  await as(b,'reviews',{requestId:id,rating:3},409);
  const order = (await as(a,detail)).order;
  assert.equal(order.reviews.length,2);
  assert.equal(order.canReview,false);
  const earnings = await as(b,'earnings');
  assert.equal(earnings.completedCount,1);
  assert.equal(earnings.estimatedIncome,50);
  assert.equal(earnings.pendingCount,0);
  assert.equal((await as(a,'earnings')).completedCount,0);
  await as(a,'reviews',{requestId:id,rating:1,tags:['未知'],body:''},400);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM care_reviews').get().n,2);
});

test('订单举报与管理员处理、评价隐藏和权限隔离', async t => {
  const {db,a,b,as,id,apply,confirm,detail} = await orderFixture(t,1);
  const offerId = await apply();
  await confirm(offerId);
  await as(b,'requests/start',{id});
  await as(a,'requests/complete',{id});
  const review=(await as(a,'reviews',{requestId:id,rating:2,tags:['沟通顺畅'],body:'需要核实'},201)).review;
  await as(a,'reports',{requestId:id,reviewId:review.id,category:'review',body:'评价内容需要核实'},201);
  await as(a,'reports',{requestId:id,reviewId:review.id,category:'review',body:'重复举报'},409);
  await as(b,'reports',{requestId:id,category:'service',body:'服务过程需要核实'},201);
  await as(b,'reports',{requestId:'00000000-0000-0000-0000-000000000000',category:'service',body:'越权'},409);
  const admin=await as(a,'session');
  db.prepare('INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,1)').run(a.user.id);
  db.exec('UPDATE sessions SET started_at=2');
  const reports=await as(a,'admin/reports?status=open');
  assert.equal(reports.total,2);
  const reportId=reports.items[0].id;
  await as(b,'admin/report',{id:reportId,status:'resolved',note:'越权'},403);
  await as(a,'admin/report',{id:reportId,status:'resolved',note:'已联系双方核实'});
  await as(a,'admin/report',{id:reportId,status:'rejected',note:'重复处理'},409);
  await as(a,'admin/review-moderate',{id:review.id,hidden:true,reason:'评价内容需要核实'});
  assert.equal((await as(a,detail)).order.reviews.length,0);
  const history=await as(a,'order-center');
  assert.equal(history.completed[0].myReview,null);
  assert.equal(history.completed[0].reviewed,true);
  assert.equal(history.stats.reviewable,0);
  assert.equal((await as(b,'order-center')).completed[0].receivedReview,null);
  await as(a,'admin/review-moderate',{id:review.id,hidden:false,reason:''});
  assert.equal((await as(a,detail)).order.reviews.length,1);
});

test('取消、改期和爽约记录权限隔离', async t => {
  const {db,a,b,as,id,apply,confirm,detail,fields} = await orderFixture(t,1);
  const offerId=await apply(); await confirm(offerId);
  const next=new Date(Date.now()+8*3600000); next.setUTCDate(next.getUTCDate()+5); const newDate=next.toISOString().slice(0,10);
  await as(a,'requests/reschedule',{id,newDate,newSlot:'晚上',note:'临时调整'},201);
  await as(a,'requests/reschedule',{id,newDate,newSlot:'下午'},409);
  const pending=(await as(a,detail)).order.reschedule; assert.equal(pending.newDate,newDate);
  await as(a,'requests/reschedule-respond',{id,rescheduleId:pending.id,response:'accepted'},409);
  await as(b,'requests/reschedule-respond',{id,rescheduleId:pending.id,response:'accepted'});
  const changed=(await as(a,detail)).order; assert.equal(changed.details.date,newDate); assert.equal(changed.details.slot,'晚上');
  await as(a,'requests/no-show',{id,reason:'对方没有按约到达'},201);
  assert.equal((await as(a,detail)).order.events.some(e=>e.kind==='no_show'),true);
  await as(a,'requests/no-show',{id,reason:'重复记录'},409);
  assert.equal((await as(b,'credit')).rescheduleCount,1);
  assert.equal((await as(b,'credit')).creditScore,80);
  await as(a,'requests/cancel',{id,reason:'行程有变'});
  await as(b,'requests/cancel',{id,reason:'无法按时服务'},409);
  const other=await orderFixture(t,2); await other.confirm(await other.apply());
  await as(a,'requests/cancel',{id:other.id,reason:'越权'},404);
  await as(a,'requests/no-show',{id:'00000000-0000-0000-0000-000000000000',reason:'越权'},404);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM care_order_events WHERE kind='reschedule_accepted'").get().n,1);
});

test('喂养师信用分汇总、标签和公开资料', async t => {
  const {db,a,b,as,call,id,apply,confirm,detail} = await orderFixture(t,1);
  const offerId=await apply(); await confirm(offerId); await as(b,'requests/start',{id}); await as(a,'requests/complete',{id});
  await as(a,'reviews',{requestId:id,rating:5,tags:['认真负责','沟通顺畅'],body:'很好'},201);
  const credit=await as(b,'credit');
  assert.equal(credit.completedCount,1); assert.equal(credit.reviewCount,1); assert.equal(credit.avgRating,5);
  assert.equal(credit.creditScore,83); assert.equal(credit.creditLabel,'表现稳定');
  assert.equal(credit.tagCounts['认真负责'],1);
  const sitters=await call('sitters',null,200);
  assert.equal(sitters.items[0].creditScore,83);
  assert.deepEqual(sitters.items[0].tags,['认真负责','沟通顺畅']);
});

async function matchNext({a,b,as,fields}) {
  const id=(await as(a,'requests',fields,201)).request.id;
  const offerId=(await as(b,'offers',{requestId:id},201)).offer.id;
  await as(a,'requests/confirm',{requestId:id,offerId});
  return id;
}

test('双重身份、隐藏评价、历史评分和公开信息边界',async t=>{
  const ctx=await orderFixture(t);
  const {db,call,as,a,b,apply,confirm,id,detail}=ctx;
  await as(a,'application',{...application,name:'另一个喂养师'});
  db.exec("UPDATE sitter_applications SET status='approved',reviewed_at=unixepoch()");
  await confirm(await apply());
  await as(b,'requests/start',{id});
  await as(a,'requests/complete',{id});
  await as(b,'reviews',{requestId:id,rating:1,tags:['信息完整']},201);
  assert.equal((await as(a,'credit')).reviewCount,0);
  assert.equal((await as(b,detail)).order.sitterCredit,null);
  const first=(await as(a,'reviews',{requestId:id,rating:5,tags:['按时到达','照护细致'],body:'仅限本订单查看'},201)).review;
  const second=await matchNext(ctx);
  await as(b,'requests/start',{id:second});
  await as(a,'requests/complete',{id:second});
  const history=(await as(a,'request-detail?id='+second)).order.sitterCredit;
  assert.equal(history.avgRating,5);
  assert.deepEqual(history.tags,['按时到达','照护细致']);
  assert(!JSON.stringify(history).includes('仅限本订单查看'));
  await as(a,'reviews',{requestId:second,rating:2,tags:['照护细致']},201);
  const publicList=(await call('sitters',null,200)).items;
  const sitter=publicList.find(item=>item.name===application.name);
  assert.equal(sitter.avgRating,3.5);
  assert.equal(sitter.reviewCount,2);
  assert.deepEqual(sitter.tags,['照护细致','按时到达']);
  for (const value of [a.user.id,b.user.id,a.user.username,b.user.username,'仅限本订单查看','reviewerId','accountId'])
    assert(!JSON.stringify(publicList).includes(value));
  db.prepare('INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,1)').run(a.user.id);
  await as(a,'admin/review-moderate',{id:first.id,hidden:true,reason:'内容需核实'});
  assert.equal((await as(a,detail)).order.canReview,false);
  const updated=await as(b,'credit');
  assert.equal(updated.avgRating,2);
  assert.equal(updated.reviewCount,1);
  assert.deepEqual(updated.tagCounts,{'照护细致':1});
});

test('仅核实后计入爽约，不能自审或重复扣分，更正保留处理轨迹',async t=>{
  const {db,call,as,a,b,apply,confirm,id}=await orderFixture(t);
  const admin=await call('register',{username:'信用审核员',password:randomBytes(24).toString('hex')},201);
  await confirm(await apply());
  const event=(await as(a,'requests/no-show',{id,reason:'未按时到达待核实'},201)).event;
  const reverse=(await as(b,'requests/no-show',{id,reason:'主人没有回应'},201)).event;
  db.prepare("INSERT INTO care_order_events(request_id,actor_id,kind,body) VALUES(?,?,'no_show','历史重复记录')").run(id,a.user.id);
  assert.equal((await as(a,'credit')).creditScore,80);
  assert.equal((await as(b,'credit')).creditScore,80);
  const decision={id:event.id,version:0,decision:'count',note:'已核对沟通记录'};
  await as(b,'admin/credits',null,403);
  await as(a,'admin/credit-review',decision,403);
  db.prepare('INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,1),(?,1)').run(a.user.id,admin.user.id);
  await as(a,'admin/credit-review',decision,409);
  await as(admin,'admin/credit-review',{...decision,id:reverse.id},409);
  await as(admin,'admin/credit-review',{...decision,note:''},400);
  const list=(await as(admin,'admin/events?status=no_show&q='+id)).items;
  assert.equal(list.filter(row=>row.canReviewCredit).length,1);
  const review=(await as(admin,'admin/credit-review',decision)).review;
  await as(admin,'admin/credit-review',decision,409);
  assert.equal((await as(b,'credit')).creditScore,65);
  await as(b,'requests/withdraw-service',{id,reason:'无法按时服务'});
  const credit=(await as(admin,'admin/credits')).items[0];
  assert.equal(credit.creditScore,65);
  assert.equal(credit.noShowCount,1);
  assert.equal(credit.cancelledCount,0);
  const events=(await as(admin,'admin/events')).items;
  const reviewed=events.find(row=>row.id===event.id);
  assert.equal(reviewed.reviewer,admin.user.username);
  assert.equal(reviewed.version,review.id);
  assert.equal(reviewed.creditNote,decision.note);
  assert(reviewed.reviewedAt);
  await as(admin,'admin/credit-review',{...decision,version:review.id,decision:'exclude',note:'双方补充说明后更正'});
  assert.equal((await as(b,'credit')).creditScore,72);
  const exit=events.find(row=>row.kind==='cancelled');
  await as(admin,'admin/credit-review',{id:exit.id,version:0,decision:'exclude',note:'双方同意退出'});
  assert.equal((await as(b,'credit')).creditScore,80);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM care_credit_reviews').get().n,3);
  const profile=JSON.stringify((await call('sitters',null,200)).items);
  assert(!profile.includes(decision.note) && !profile.includes(event.body));
});

test('主人取消不影响双方，喂养师退出按订单累计，最低为零',async t=>{
  const ctx=await orderFixture(t);
  const {call,as,a,b,apply,confirm,id}=ctx;
  await confirm(await apply());
  await as(a,'requests/cancel',{id,reason:'行程有变'});
  assert.equal((await as(a,'credit')).creditScore,80);
  assert.equal((await as(b,'credit')).creditScore,80);
  for (let n=0;n<11;n++) await as(b,'requests/withdraw-service',{id:await matchNext(ctx),reason:'无法按时服务'});
  const credit=await as(b,'credit');
  assert.equal(credit.creditScore,0);
  assert.equal(credit.cancelledCount,11);
  assert.equal((await call('sitters',null,200)).items[0].creditScore,0);
});

const dayFromNow=n=>new Date(Date.now()+8*3600000+n*86400000).toISOString().slice(0,10);
const checklist={usage:true,operator:true,food:true,welfare:true,fire:true};
async function family(t) {
  const ctx=await members(t),{call,db,a,b,as}=ctx;
  const admin=await call('register',{username:'家庭审核员',password:randomBytes(22).toString('hex')},201);
  db.prepare('INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,1),(?,1)').run(admin.user.id,a.user.id);
  const cat=(await as(a,'pets',{...pet,character:'亲人',notes:'私有病史',diet:'私有偏好'},201)).pet.id;
  const guestPet=(await as(b,'pets',pet,201)).pet.id;
  const identity=await as(a,'safety/action',{action:'apply',consent:true});
  const challenge=await as(a,'safety/action',{action:'code',id:identity.id,version:1});
  await as(admin,'admin/safety',{action:'approve',id:identity.id,version:1,original:true,match:true,code:challenge.code});
  const qualification={use:'商铺',right:'租赁',business:'已登记',food:'现场制售',until:dayFromNow(90),consent:true};
  const spec={qualification,title:'小橘的桌游局',kind:'cafe',city:'上海',area:'徐汇区',address:'测试路12号302室',
    petIds:[cat],intro:'周末来认识新朋友',rules:'猫咪躲起来时请不要打扰',services:['咖啡','桌游'],capacity:3,
    plans:[{name:'下午茶',cents:2990},{name:'包场',cents:6000,exclusive:true}],start:dayFromNow(1),end:dayFromNow(9),
    slots:['10:00-12:00','14:00-17:00'],agree:true};
  const reserve={arrival:spec.start,name:'访客',slot:spec.slots[0],count:2,plan:0,agree:true,version:2};
  const stay={...spec,kind:'stay',capacity:1,accepted:['cat'],care:'独立房间，需接种疫苗',plans:[{name:'每晚',cents:5000}]};
  const publish=async data=>{
    const {id}=await as(a,'homes/publish',data,201);
    await as(admin,'admin/home-review',{id,version:1,status:'approved',checklist});
    return id;
  };
  return {...ctx,cat,guestPet,spec,stay,reserve,admin,publish};
}

test('家庭发布、管理员审核、公开白名单、暂停、改价重审',async t=>{
  const {call,as,a,b,admin,spec,guestPet}=await family(t);
  await as(a,'homes/publish',{...spec,petIds:[guestPet]},400);
  await as(a,'homes/publish',{...spec,area:spec.address},400);
  await as(a,'homes/publish',{...spec,slots:['12:00-13:30','13:00-14:00']},400);
  const {id}=await as(a,'homes/publish',spec,201);
  await call('homes?id='+id,null,404);
  await as(b,'homes/edit?id='+id,null,404);
  assert.equal((await as(a,'homes/edit?id='+id)).address,spec.address);
  const approval={id,status:'approved',version:1,checklist};
  await as(admin,'admin/home-review',{...approval,checklist:{}},400);
  await as(b,'admin/home-review',approval,403);
  await as(a,'admin/home-review',approval,409);
  assert.equal((await as(admin,'admin/homes')).items[0].details.animals[0].name,pet.name);
  await as(admin,'admin/home-review',approval);
  await as(admin,'admin/home-review',approval,409);
  const listing=await call('homes?id='+id,null,200);
  const list=await call('homes?kind=cafe',null,200);
  assert.equal(list.items.length,1);
  for(const secret of [spec.address,a.user.id,a.user.username,'私有病史','私有偏好','qualification','checklist',spec.petIds[0]])
    assert(!JSON.stringify([list,listing]).includes(secret));
  await as(a,'homes/toggle',{id,version:2});
  await call('homes?id='+id,null,404);
  await as(a,'homes/publish',{...spec,id,version:3,plans:[{name:'交朋友',cents:0}]});
  await call('homes?id='+id,null,404);
  await as(admin,'admin/home-review',{id,status:'rejected',version:4,feedback:'补充规则'});
  assert.equal((await as(a,'homes/mine')).homes[0].feedback,'补充规则');
});

test('猫咖多人预约、包场、余位、私信、确认后地址可见、取消释放名额',async t=>{
  const {call,as,a,b,admin,spec,reserve,publish}=await family(t);
  const id=await publish(spec),data={...reserve,id};
  await as(a,'homes/book',data,409);
  const first=await as(b,'homes/book',{...data,total:1},201);
  assert.equal(first.total,5980);
  await as(b,'homes/book',data,409);
  const second=await as(admin,'homes/book',{...data,plan:1},201);
  assert.equal(second.total,6000);
  const mine=()=>as(b,'homes/mine');
  assert(!JSON.stringify(await mine()).includes(spec.address));
  const chat='homes/chat?id='+first.id;
  await as(b,'homes/chat',{id:first.id,message:'能带桌游吗'},201);
  assert.equal((await as(admin,chat)).items.length,0);
  assert.equal((await as(a,chat)).items[0].body,'能带桌游吗');
  await as(b,'homes/respond',{id:first.id,action:'confirm'},409);
  await as(a,'homes/respond',{id:first.id,action:'confirm'});
  assert.equal((await mine()).bookings[0].address,spec.address);
  assert.equal((await call('homes?id='+id,null,200)).places[0].units,2);
  await as(a,'homes/respond',{id:second.id,action:'confirm'},409);
  await as(a,'homes/publish',{...spec,id,version:2},409);
  await as(b,'homes/respond',{id:first.id,action:'cancel'});
  assert(!JSON.stringify(await mine()).includes(spec.address));
  await as(a,'homes/respond',{id:second.id,action:'confirm'});
  await as(b,'homes/book',data,409);
  await as(b,'homes/book',{...data,slot:spec.slots[1]},201);
  await as(a,'homes/toggle',{id,version:2});
  assert((await mine()).bookings.some(r=>r.status==='declined'));
});

test('寄宿逐晚限额、跨板块冲突、离店日可再接待、完成与评价',async t=>{
  const {as,a,b,admin,db,stay,spec,guestPet,publish,reserve}=await family(t);
  const id=await publish(stay),cafe=await publish(spec);
  const booking={...reserve,id,departure:dayFromNow(4),arrivalTime:'10:30',departureTime:'16:30',note:'疫苗齐全，独立房间',petIds:[guestPet]};
  await as(b,'homes/book',{...booking,arrivalTime:'25:00'},400);
  const first=await as(b,'homes/book',booking,201);
  assert.equal(first.total,15000);
  await as(a,'homes/respond',{id:first.id,action:'confirm'});
  await as(admin,'homes/book',{...reserve,id:cafe,arrival:dayFromNow(3)},409);
  await as(b,'homes/book',{...booking,arrival:dayFromNow(2)},409);
  await as(b,'homes/book',{...booking,arrival:dayFromNow(4),departure:dayFromNow(6)},201);
  await as(b,'homes/respond',{action:'finish',id:first.id},409);
  const act=(who,action,extra={},code=200)=>as(who,'homes/stay',{id:first.id,action,...extra},code);
  const mine=async who=>(await as(who,'homes/mine')).bookings.find(r=>r.id===first.id);
  assert.equal((await mine(b)).details.arrivalTime,'10:30');
  assert.match((await mine(a)).details.stayConditions.policy,/取消/);
  await act(a,'checkin',{},409);
  await act(admin,'checkin',{},404);
  await act(b,'checkin',{},403);
  db.prepare('UPDATE home_bookings SET arrival=? WHERE id=?').run(dayFromNow(-2),first.id);
  await act(a,'checkin');
  await act(a,'checkin',{},409);
  await act(b,'checkout',{},409);
  await as(b,'homes/respond',{action:'cancel',id:first.id},409);
  const photo='data:image/jpeg;base64,'+Buffer.from([255,216,255,...Array(150).fill(0),255,217]).toString('base64');
  const update={day:dayFromNow(-1),body:'喝水正常',photo};
  await act(b,'update',update,403);
  await act(a,'update',{...update,day:dayFromNow(1)},400);
  await act(a,'update',{...update,day:dayFromNow(-3)},409);
  const record=await act(a,'update',update,201);
  await act(a,'update',update,409);
  await act(a,'update',{...update,body:'吃饭正常',photo:'',version:record.version});
  const info=await mine(b);
  assert.equal(info.stayUpdates.length,1);
  assert.equal(info.stayUpdates[0].body,'吃饭正常');
  assert.equal(info.stayUpdates[0].version,2);
  assert.equal(info.stayUpdates[0].hasPhoto,1);
  assert.ok(!JSON.stringify(info).includes('base64'));
  await as(b,'homes/stay-photo?id='+record.id);
  await as(admin,'homes/stay-photo?id='+record.id,null,404);
  await act(a,'handover',{},409);
  db.prepare('UPDATE home_bookings SET departure=? WHERE id=?').run(dayFromNow(0),first.id);
  await act(a,'update',{...update,day:dayFromNow(0)},409);
  await as(b,'homes/respond',{action:'finish',id:first.id},409);
  await act(a,'handover');
  await act(a,'update',{...update,version:2},409);
  assert.ok((await as(b,'notifications?category=orders')).items.some(item=>item.kind==='home_handover'));
  await act(a,'checkout',{},403);
  await act(b,'checkout');
  await act(b,'checkout',{},409);
  assert.ok((await mine(a)).checkoutAt);
  await as(a,'homes/respond',{action:'rate-guest',id:first.id,rating:4,comment:'准时接回'});
  await as(b,'homes/respond',{action:'rate-guest',id:first.id,rating:4},409);
  await as(a,'homes/respond',{action:'rate-guest',id:first.id,rating:4},409);
  assert.equal((await mine(b)).hostComment,'准时接回');
  await as(a,'homes/respond',{action:'rate',id:first.id,rating:5},409);
  await as(b,'homes/respond',{action:'rate',id:first.id,rating:5});
  await as(b,'homes/respond',{action:'rate',id:first.id,rating:1},409);
  assert.equal((await as(a,'homes/mine')).hostCredit.creditScore,83);
  const earnings=()=>as(a,'earnings');
  assert.equal((await earnings()).totalEarnedCents,0);
  const row=(await as(admin,'admin/settlements')).items[0];
  assert.equal(row.status,'unpaid');
  const approve={kind:'home',id:row.id,decision:'approved',note:''};
  await as(admin,'admin/settlements',approve,409);
  const payment=db.prepare("INSERT INTO payment_orders(order_type,order_id,payer_id,payee_id,amount_cents,platform_fee_cents,payee_cents,status) VALUES('home',?,?,?,15000,1500,13500,'released')").run(first.id,b.user.id,a.user.id).lastInsertRowid;
  assert.equal((await earnings()).pendingSettlementCents,13500);
  await as(a,'admin/settlements',approve,409);
  await as(admin,'admin/settlements',approve);
  assert.equal((await earnings()).availableWithdrawalCents,13500);
  const withdraw=(amountCents,code=201)=>as(a,'withdrawals',{amountCents,note:''},code);
  const {withdrawal}=await withdraw(13000);
  await withdraw(501,409);
  const request={id:withdrawal.id,decision:'approved',note:''};
  db.prepare("UPDATE payment_orders SET status='refund_pending' WHERE id=?").run(payment);
  await as(admin,'admin/withdrawals',request,409);
  db.prepare("UPDATE payment_orders SET status='released' WHERE id=?").run(payment);
  await as(a,'admin/withdrawals',request,409);
  await as(admin,'admin/withdrawals',request);
  await as(admin,'admin/withdrawals',{...request,decision:'paid'});
  assert.equal((await earnings()).availableWithdrawalCents,500);
  await withdraw(501,409);
});

test('现场核验码绑定本人、防止自审、撤销下架和资质过期',async t=>{
  const {a,b,admin,as,call,spec,db,publish}=await family(t);
  const id=await publish(spec);
  const old=(await as(a,'safety')).identity;
  const newId=(await as(b,'safety/action',{action:'apply',consent:true})).id;
  await as(b,'safety/action',{action:'apply',consent:true},409);
  const request={id:newId,version:1,action:'code'};
  await as(a,'safety/action',request,409);
  const {code}=await as(b,'safety/action',request);
  const list=await as(admin,'admin/identities');
  assert(!JSON.stringify(list).includes(code));
  const approve={...request,action:'approve',code,original:true,match:true};
  await as(b,'admin/safety',approve,403);
  await as(admin,'admin/safety',{...approve,match:false},400);
  await as(admin,'admin/safety',{...approve,code:'0000000000'},409);
  db.prepare('UPDATE identity_checks SET expires=1 WHERE id=?').run(newId);
  await as(admin,'admin/safety',approve,409);
  await as(admin,'admin/safety',{...approve,action:'arrange',feedback:'到服务台出示证件'});
  assert.equal((await as(b,'safety')).identity.instructions,'到服务台出示证件');
  const next=await as(b,'safety/action',{...request,version:2});
  await as(admin,'admin/safety',{...approve,code:next.code,version:2});
  assert.equal((await as(b,'safety')).identity.status,'approved');
  await as(a,'admin/safety',{id:old.id,version:old.version,action:'revoke',feedback:'本人不能处理'},409);
  await as(admin,'admin/safety',{id:old.id,version:old.version,action:'revoke',feedback:'重新核实'});
  await call('homes?id='+id,null,404);
  assert.equal((await as(a,'homes/mine')).homes[0].status,'rejected');
  const again=await as(a,'homes/publish',spec,201);
  await as(admin,'admin/home-review',{id:again.id,version:1,status:'approved',checklist},409);
  await as(a,'homes/publish',{...spec,qualification:{...spec.qualification,until:dayFromNow(1)}},400);
});

test('安全事件仅限预约双方提交、本人查看、无关管理员处理',async t=>{
  const {a,b,admin,as,call,spec,publish,reserve}=await family(t);
  const id=await publish(spec);
  const booking=await as(b,'homes/book',{...reserve,id},201);
  const event={id:booking.id,action:'incident',category:'环境与食品卫生',body:'需要核查卫生情况'};
  await as(admin,'safety/action',event,409);
  const report=await as(b,'safety/action',event,201);
  await as(b,'safety/action',event,409);
  assert.equal((await as(a,'safety')).incidents.length,0);
  assert.equal((await as(admin,'admin/incidents')).items[0].body,event.body);
  const response={id:report.id,version:1,action:'handling',feedback:'正在核对'};
  await as(a,'admin/safety',response,409);
  await as(admin,'admin/safety',response);
  await as(admin,'admin/safety',response,409);
  await as(admin,'admin/safety',{...response,action:'resolved',feedback:'已核实并反馈',version:2});
  assert.equal((await as(b,'safety')).incidents[0].status,'resolved');
  assert(!JSON.stringify(await call('homes?id='+id,null,200)).includes(event.body));
});

test('公开评价需要本人同意和独立审核，支持撤回、防止旧审批和隐藏后重新展示',async t=>{
  const {db,a,b,call,as,apply,confirm,id,detail}=await orderFixture(t);
  const admin=await call('register',{username:'评价审核员',password:randomBytes(22).toString('hex')},201);
  db.prepare('INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,1),(?,1)').run(admin.user.id,a.user.id);
  await confirm(await apply()); await as(b,'requests/start',{id}); await as(a,'requests/complete',{id});
  const review=(await as(a,'reviews',{requestId:id,rating:4,tags:['按时到达'],body:'很准时'},201)).review;
  const share={source:'care',id:review.id,action:'share',consent:true};
  const feed=async()=> (await call('public-reviews',null,200)).items;
  await as(b,'review-share',share,409);
  await as(a,'review-share',{...share,consent:false},400);
  assert.deepEqual(await feed(),[]);
  await as(a,'review-share',share);
  await as(a,'review-share',share,409);
  const item=(await as(admin,'admin/shares')).items[0];
  const decision={id:item.id,status:'approved'};
  await as(a,'admin/share-review',decision,409);
  await as(b,'admin/share-review',decision,403);
  assert.deepEqual(await feed(),[]);
  await as(admin,'admin/share-review',decision);
  assert.equal((await as(a,detail)).order.reviews[0].shareStatus,'approved');
  assert.equal((await as(b,detail)).order.reviews[0].shareStatus,null);
  const [row]=await feed();
  assert.deepEqual(Object.keys(row).sort(),['body','id','kind','rating','tags','title']);
  assert.equal(row.body,'很准时');
  await as(a,'review-share',{...share,action:'withdraw'});
  assert.deepEqual(await feed(),[]);
  await as(a,'review-share',share);
  await as(admin,'admin/share-review',decision,409);
  await as(admin,'admin/share-review',{...decision,id:(await as(admin,'admin/shares')).items[0].id});
  await as(admin,'admin/review-moderate',{id:review.id,hidden:true,reason:'核实中'});
  assert.deepEqual(await feed(),[]);
});

test('家庭聊天、预约和审核进入同一收件箱，跨账号和延迟回复不误清，公开评价可下架',async t=>{
  const {a,b,admin,as,db,call,spec,publish,reserve}=await family(t);
  const home=await publish(spec);
  const {id}=await as(b,'homes/book',{...reserve,id:home},201);
  const send=()=>as(b,'homes/chat',{id,message:'周末见'},201);
  await send();
  const old=(await as(a,'homes/chat?id='+id)).noticeId;
  await send();
  const chat=(await as(a,'notifications?category=chat')).items;
  assert.equal(chat.length,1);
  assert.equal(chat[0].destination,'homes#chat/'+id);
  await as(b,'notifications/read',{id:chat[0].id});
  await as(a,'notifications/read',{id:old});
  assert.equal((await as(a,'notifications?category=chat')).items[0].readAt,null);
  assert((await as(a,'notifications?category=orders')).items.some(n=>n.kind==='reservation'));
  assert((await as(a,'notifications?category=system')).items.some(n=>n.kind==='home_review'));
  await as(a,'homes/respond',{action:'confirm',id});
  db.prepare('UPDATE home_bookings SET arrival=? WHERE id=?').run(dayFromNow(-1),id);
  await as(b,'homes/respond',{action:'finish',id});
  await as(b,'homes/respond',{action:'rate',id,rating:5,comment:'很愉快'});
  await as(b,'review-share',{source:'home',id,action:'share',consent:true});
  const item=(await as(admin,'admin/shares')).items[0];
  await as(admin,'admin/share-review',{id:item.id,status:'approved'});
  const feed=async()=> (await call('public-reviews?target='+home,null,200)).items;
  assert.equal((await feed())[0].body,'很愉快');
  assert.deepEqual((await call('public-reviews?target='+id,null,200)).items,[]);
  await as(admin,'admin/share-review',{id:item.id,status:'rejected',reason:'含敏感信息'});
  assert.deepEqual(await feed(),[]);
  assert.equal((await as(b,'homes/mine')).bookings[0].shareReason,'含敏感信息');
  assert.equal((await as(a,'homes/mine')).bookings[0].shareReason,null);
});

test('喂养师退出时通知主人，避免误报主人取消',async t=>{
  const {a,b,as,id,apply,confirm}=await orderFixture(t);
  await confirm(await apply());
  await as(b,'requests/withdraw-service',{id,reason:'无法按时服务'});
  assert((await as(a,'notifications')).items.some(n=>n.kind==='sitter_exit'&&n.destination==='#order/'+id));
  assert(!(await as(b,'notifications')).items.some(n=>n.kind==='cancelled'));
});

test('订单中心汇总发布需求、已接服务、完成订单和待评价',async t=>{
  const {a,b,as,id,apply,confirm}=await orderFixture(t);
  await confirm(await apply());
  await as(b,'requests/start',{id});
  await as(a,'requests/complete',{id});
  await as(a,'reviews',{requestId:id,rating:5,tags:['照护细致'],body:'完成得很好'},201);
  const owner=await as(a,'order-center');
  assert.equal(owner.stats.completed,1);
  assert.equal(owner.stats.reviewable,0);
  assert.equal(owner.published[0].role,'owner');
  assert.equal(owner.completed[0].myReview.rating,5);
  const sitter=await as(b,'order-center');
  assert.equal(sitter.stats.active,0);
  assert.equal(sitter.stats.completed,1);
  assert.equal(sitter.stats.reviewable,1);
  assert.equal(sitter.services[0].role,'sitter');
  assert.equal(sitter.services[0].receivedReview.rating,5);
});

test('大厅区分平台家庭、有效需求和个人匹配，筛选不扩大接单权限', async t=>{
  const {db,a,b,as,call,fields,id,apply,confirm}=await orderFixture(t);
  const board='requests?board=1';
  await call(board,null,401);
  const add=async changes=>(await as(a,'requests',{...fields,...changes},201)).request.id;
  const second=await add({date:dayFromNow(3),area:'静安区',budget:80});
  const other=await add({city:'深圳'});
  const dog=(await as(a,'pets',{...pet,name:'旺财',species:'dog'},201)).pet;
  const walk=await add({service:'dog',petId:dog.id,area:'静安区',date:dayFromNow(2)});
  const ownPet=(await as(b,'pets',pet,201)).pet;
  await as(b,'requests',{...fields,petId:ownPet.id},201);
  const expired=await add({});
  db.prepare("UPDATE care_requests SET details=json_set(details,'$.date',?) WHERE id=?").run(dayFromNow(-1),expired);
  await as(a,'requests/cancel',{id:await add({})});
  const visitor=await as(a,board);
  assert.equal(visitor.isSitter,false);
  assert.deepEqual(visitor.opportunities,[]);
  assert.equal(visitor.openCount,5);
  assert.equal(visitor.families,2);
  const visible=await as(b,board);
  assert.equal(visible.matches,3);
  assert.equal(visible.city,'上海');
  assert.equal(visible.owned,undefined);
  assert.equal(visible.assigned,undefined);
  assert.deepEqual(visible.opportunities.map(r=>r.id),[id,walk,second]);
  assert.ok(visible.opportunities.every(r=>!r.details.petId && !r.owner && !r.ownerId));
  const ids=async query=>(await as(b,board+'&'+query)).opportunities.map(r=>r.id);
  assert.deepEqual(await ids('service=cat&area=徐汇&date='+fields.date+'&maxBudget=50'),[id]);
  assert.deepEqual(await ids('area=静安'),[walk,second]);
  assert.deepEqual(await ids('service=dog'),[walk]);
  assert.deepEqual(await ids('maxBudget=49'),[]);
  assert.deepEqual(await ids('date='+dayFromNow(3)),[second]);
  assert.deepEqual(await ids('area=%25'),[]);
  assert.deepEqual(await ids('city=深圳'),[id,walk,second]);
  for(const q of ['service=other','date='+dayFromNow(-1),'date='+dayFromNow(91),'area='+'长'.repeat(41),
    'maxBudget=1.5','maxBudget=0','maxBudget=10000','maxBudget=NaN','offset=-1']) await as(b,board+'&'+q,null,400);
  db.prepare("UPDATE sitter_applications SET details=json_set(details,'$.services',json_array('cat')) WHERE account_id=?").run(b.user.id);
  assert.deepEqual(await ids('service=dog'),[]);
  for(const requestId of [other,expired,walk]) await as(b,'offers',{requestId},409);
  await apply();
  assert.equal((await as(b,board)).opportunities[0].offerStatus,'pending');
  await as(b,'offers/withdraw',{id});
  assert.equal((await as(b,board)).opportunities[0].hasOffer,false);
  await confirm(await apply());
  const after=await as(b,board);
  assert.equal(after.openCount,4);
  assert.deepEqual(after.opportunities.map(r=>r.id),[second]);
  const summary=await as(b,'order-center?summary=1');
  assert.equal(summary.stats.active,1);
  assert.equal(summary.stats.published,1);
  assert.equal(summary.services,undefined);
});

test('接单大厅先筛选再分页，同日发布的需求不重不漏',async t=>{
  const {db,a,b,as,fields}=await orderFixture(t);
  const insert=db.prepare(`INSERT INTO care_requests(id,owner_id,pet_id,details,status,created_at,updated_at)
    VALUES(?,?,?,?,'open',unixepoch(),unixepoch())`);
  for(let i=0;i<27;i++) insert.run(crypto.randomUUID(),a.user.id,fields.petId,
    JSON.stringify({...fields,petName:'小橘',area:i<23?'静安区':'徐汇区'}));
  const path='requests?board=1&area=静安';
  const page=await as(b,path),next=await as(b,path+'&offset=20');
  assert.equal(page.matches,23);
  assert.equal(page.opportunities.length,20);
  assert.equal(page.more,true);
  assert.equal(next.more,false);
  assert.equal(new Set([...page.opportunities,...next.opportunities].map(r=>r.id)).size,23);
  assert.equal((await as(b,path+'&sort=budget')).sort,'budget');
  await as(b,path+'&sort=unknown',null,400);
});

test('超过一百条的订单记录仍可翻页且统计覆盖全部订单',async t=>{
  const {db,a,as,fields}=await orderFixture(t);
  const insert=db.prepare(`INSERT INTO care_requests(id,owner_id,pet_id,details,status,created_at,updated_at)
    VALUES(?,?,?,?,'cancelled',unixepoch(),unixepoch())`);
  for(let i=0;i<102;i++) insert.run(crypto.randomUUID(),a.user.id,fields.petId,JSON.stringify(fields));
  const first=await as(a,'order-center');
  assert.equal(first.more,true);
  const next=await as(a,'order-center?offset='+first.nextOffset);
  assert.equal(next.more,false);
  assert.equal(new Set([...first.published,...next.published].map(r=>r.id)).size,103);
  assert.equal(first.stats.published,1);
});

test('多宠多日计划、整单筛选、签到、改期和逐日提醒',async t=>{
  const {a,b,db,as,fields}=await orderFixture(t);
  const other=(await as(a,'pets',{...pet,name:'团子'},201)).pet.id;
  const today=dayFromNow(0),later=dayFromNow(3),next=dayFromNow(5);
  const first={date:today,slot:'上午'},second={date:later,slot:'晚上'},third={date:today,slot:'下午'};
  const itinerary={...fields,petIds:[fields.petId,other],visits:[second,third,first],totalBudget:1};
  const order=(await as(a,'requests',itinerary,201)).request;
  const id=order.id, detail='request-detail?id='+id;
  assert.deepEqual(order.details.visits,[first,third,second]);
  assert.equal(order.details.totalBudget,150);
  assert.equal(order.details.petName,'胖橘、团子');
  const board=await as(b,'requests?board=1&date='+later);
  assert.deepEqual(board.opportunities.map(r=>r.id),[id]);
  assert(!JSON.stringify(board).includes(other));
  const offerId=(await as(b,'offers',{requestId:id},201)).offer.id;
  const check={requestId:id,...first,report:'吃得很好'};
  await as(b,'checkins',check,409);
  await as(a,'requests/confirm',{requestId:id,offerId});
  const reminders=()=>db.prepare("SELECT due_at FROM member_inbox WHERE kind='visit_due'").all().map(r=>r.due_at);
  const due=day=>Date.parse(day+'T00:00:00+08:00')/1000-86400;
  assert.deepEqual(reminders(),[due(later),due(later)]);
  await as(a,'checkins',check,409);
  await as(b,'checkins',{...check,...second},400);
  await as(b,'checkins',{...check,slot:'晚上'},409);
  await as(b,'checkins',{...check,report:'门锁密码123456'},400);
  await as(b,'checkins',{...check,report:''},400);
  await as(b,'checkins',check,201);
  await as(b,'checkins',check,409);
  await as(a,'requests/complete',{id},409);
  assert.equal((await as(a,detail)).order.checkins[0].report,check.report);
  assert.equal((await as(a,detail)).order.status,'in_progress');
  assert((await as(a,'notifications')).items.some(n=>n.kind==='visit_done' && n.requestId===id));
  const proposal={id,oldDate:today,oldSlot:'上午',newDate:next,newSlot:'晚上'};
  await as(a,'requests/reschedule',proposal,409);
  const move={...proposal,oldDate:later,oldSlot:'晚上'};
  const pending=(await as(a,'requests/reschedule',move,201)).reschedule;
  await as(b,'requests/reschedule-respond',{id,rescheduleId:pending.id,response:'accepted'});
  const updated=(await as(b,detail)).order;
  assert.deepEqual(updated.details.visits,[first,third,{date:next,slot:'晚上'}]);
  assert.deepEqual(reminders(),[due(next),due(next)]);
  assert.equal(updated.checkins.length,1);
  assert.equal((await as(b,'calendar?month='+next.slice(0,7))).visits.find(v=>v.date===next).slot,'晚上');
});

test('整单冲突、每日上限、关闭日期、待确认重查及取消后释放',async t=>{
  const {a,b,as,fields,id,apply,confirm,call}=await orderFixture(t);
  await call('calendar',null,401);
  await as(a,'calendar',null,403);
  await as(b,'calendar?month=bad',null,400);
  const date=fields.date, other=dayFromNow(4),times=['上午','下午','晚上'];
  const configure=(slots,capacity,code=200)=>as(b,'calendar',{date,slots,capacity},code);
  await configure(['上午','上午'],2,400);
  await configure(times,4,400);
  await configure([],0);
  await as(b,'offers',{requestId:id},409);
  assert.match((await as(b,'requests?board=1')).opportunities[0].conflict,/未开放/);
  await configure(times,1);
  const plan=async slots=>(await as(a,'requests',{...fields,visits:[{date:other,slot:'晚上'},...slots.map(slot=>({date,slot}))]},201)).request.id;
  const two=await plan(['上午','下午']),one=await plan(['下午']);
  await as(b,'offers',{requestId:two},409);
  const nextOffer=(await as(b,'offers',{requestId:one},201)).offer.id;
  const primary=await apply();
  await confirm(primary);
  await as(a,'requests/confirm',{requestId:one,offerId:nextOffer},409);
  await configure(['下午'],1,409);
  await configure(times,3);
  await as(b,'offers',{requestId:two},409);
  await as(a,'requests/confirm',{requestId:one,offerId:nextOffer});
  const data=await as(b,'calendar?month='+date.slice(0,7));
  assert.equal(data.visits.filter(v=>v.date===date).length,2);
  assert.equal(data.estimated,data.visits.length*50);
  await configure(times,1,409);
  const pending=await as(a,'requests/reschedule',{id,newDate:date,newSlot:'下午'},201);
  await as(b,'requests/reschedule-respond',{id,rescheduleId:pending.reschedule.id,response:'accepted'},409);
  await as(b,'requests/reschedule-respond',{id,rescheduleId:pending.reschedule.id,response:'rejected'});
  await as(a,'requests/cancel',{id:one});
  await as(a,'requests/cancel',{id});
  assert.equal((await as(b,'calendar?month='+date.slice(0,7))).visits.length,0);
  await as(b,'offers',{requestId:two},201);
});

test('多宠校验、当日分次打卡、照片访问控制、全部打卡后才可完单',async t=>{
  const {a,b,as,call,fields}=await orderFixture(t);
  const date=dayFromNow(0),am={date,slot:'上午'},pm={date,slot:'下午'};
  const other=(await as(b,'pets',pet,201)).pet;
  const dog=(await as(a,'pets',{...pet,species:'dog'},201)).pet;
  await as(a,'requests',{...fields,petIds:[fields.petId,other.id]},409);
  await as(a,'requests',{...fields,petIds:[fields.petId,dog.id]},400);
  for(const visits of [[],[am,am],[{date:dayFromNow(91),slot:'晚上'}],[{date,slot:'凌晨'}],[null]])
    await as(a,'requests',{...fields,visits},400);
  const id=(await as(a,'requests',{...fields,visits:[am,pm]},201)).request.id;
  const offerId=(await as(b,'offers',{requestId:id},201)).offer.id;
  await as(a,'requests/confirm',{requestId:id,offerId});
  const outsider=await call('register',{username:'未接单用户',password:randomBytes(24).toString('hex')},201);
  const check={requestId:id,...am,report:'喂食，添水'};
  await as(outsider,'checkins',check,409);
  await as(b,'checkins',{...check,photo:'not-a-jpeg'},400);
  const photo='data:image/jpeg;base64,'+Buffer.from([255,216,255,...Array(150).fill(0),255,217]).toString('base64');
  const saved=(await as(b,'checkins',{...check,photo},201)).checkin;
  const row=(await as(a,'order-center')).published.find(item=>item.id===id);
  assert.equal(row.checkinCount,1);
  assert.deepEqual(row.nextVisit,pm);
  const path='checkin-photo?id='+saved.id;
  await call(path,null,401);
  await as(outsider,path,null,404);
  await as(a,path);
  await as(b,path);
  await as(a,'requests/complete',{id},409);
  await as(b,'checkins',{...check,...pm},201);
  await as(a,'requests/complete',{id});
  await as(b,'checkins',check,409);
  const detail=(await as(a,'request-detail?id='+id)).order;
  assert.equal(detail.checkins.length,2);
  assert.equal(detail.checkins[0].hasPhoto,1);
  assert(!JSON.stringify(detail).includes(photo));
  assert.equal((await as(b,'earnings')).estimatedIncome,100);
  assert.equal((await as(b,'calendar')).estimated,100);
  assert.equal(detail.canReview,true);
});

test('自动派单仅通知同区合适的喂养师，跳过、暂停、换档与申请互相隔离',async t=>{
  const {a,b,db,as,fields,call}=await orderFixture(t);
  const date=dayFromNow(3),later=dayFromNow(4);
  const settings=(enabled,code=200)=>as(b,'dispatch',{action:'settings',enabled},code);
  const day=(date,slots,capacity=slots.length)=>as(b,'calendar',{date,slots,capacity});
  const available=['上午','下午','晚上'];
  const add=async changes=>(await as(a,'requests',{...fields,area:'长宁',date,...changes},201)).request.id;
  const queue=async()=> (await as(b,'requests?board=1')).dispatch.items;
  const alerts=async()=> (await as(b,'notifications?category=orders')).items.filter(n=>n.kind==='dispatch');
  await as(a,'dispatch',{action:'settings',enabled:true},403);
  await as(b,'dispatch',{action:'settings',enabled:true,accountId:a.user.id},409);
  await call('dispatch',{action:'settings',enabled:true},401);
  await settings('true',400);
  await day(date,available,1);
  await day(later,[],0);
  await add({budget:39});
  await add({area:'闵行区'});
  await add({visits:[{date,slot:'上午'},{date,slot:'下午'}]});
  const multi=await add({visits:[{date,slot:'上午'},{date:later,slot:'下午'}]});
  assert.equal((await alerts()).length,0);
  const id=await add({budget:40});
  assert.deepEqual((await alerts()).map(n=>n.requestId),[id]);
  assert.equal((await as(a,'request-detail?id='+id)).order.offers.length,0);
  await as(b,'request-detail?id='+id,null,404);
  const [first]=await queue();
  assert.equal(first.id,id);
  assert.ok(first.noticeId && !first.details.petId && !first.owner && !first.ownerId);
  await as(b,'notifications/read',{id:first.noticeId});
  assert.equal((await queue())[0].unread,false);
  await day(later,available);
  assert.ok((await queue()).some(item=>item.id===multi));
  await day(later,[]);
  assert.equal((await queue()).length,1);
  await as(b,'dispatch',{action:'skip',requestId:id});
  await as(b,'dispatch',{action:'skip',requestId:id},409);
  assert.deepEqual(await queue(),[]);
  assert.deepEqual(await alerts(),[]);
  await settings(false);
  const ids=[];
  for(let i=0;i<5;i++) ids.push(await add({}));
  assert.deepEqual(await queue(),[]);
  assert.equal((await settings(true)).dispatch.items.length,3);
  assert.equal((await alerts()).length,3);
  const [skipped,applied]=await queue();
  assert.ok(ids.includes(skipped.id));
  const r=await as(b,'dispatch',{action:'skip',requestId:skipped.id});
  assert.equal(r.dispatch.items.length,3);
  assert.ok(r.dispatch.items.every(x=>x.id!==skipped.id));
  const offer=(await as(b,'offers',{requestId:applied.id,message:'方便上门'},201)).offer;
  assert.ok(!(await alerts()).some(x=>x.requestId===applied.id));
  await as(a,'requests/confirm',{requestId:applied.id,offerId:offer.id});
  assert.deepEqual(await alerts(),[]);
  assert.deepEqual(await queue(),[]);
  await as(a,'requests/cancel',{id:applied.id});
  assert.ok((await queue()).length);
  await settings(false);
  assert.deepEqual(await alerts(),[]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM care_offers WHERE status='pending'").get().n,0);
});

test('主人邀请与自动派单分开，只有喂养师本人申请后才能确认',async t=>{
  const {a,b,as,db,fields}=await orderFixture(t);
  const date=dayFromNow(2);
  await as(b,'calendar',{date,slots:['上午'],capacity:1});
  const requestId=(await as(a,'requests',{...fields,date,area:'长宁区'},201)).request.id;
  const sitterId=db.prepare('SELECT id FROM sitter_applications WHERE account_id=?').get(b.user.id).id;
  const invite={requestId,sitterId,message:'能来照顾胖橘吗？'};
  await as(b,'request-invites',invite,409);
  await as(a,'request-invites',invite,201);
  await as(a,'request-invites',invite,409);
  const one=(await as(a,'requests')).owned.find(x=>x.id===requestId);
  assert.deepEqual(one.offers,[]);
  assert.equal(one.recommendedSitters[0].invited,true);
  const notes=(await as(b,'notifications')).items.filter(x=>x.requestId===requestId);
  assert.deepEqual(notes.map(n=>n.kind),['invite']);
  const queue=(await as(b,'dispatch',{action:'settings',enabled:false})).dispatch.items;
  assert.equal(queue[0].invitation,invite.message);
  assert.equal(queue[0].source,'owner');
  await as(a,'requests/confirm',{requestId,offerId:sitterId},409);
  await as(b,'offers',{requestId,message:'可以的'},201);
  await as(b,'offers/withdraw',{id:requestId});
  assert.equal((await as(b,'requests?board=1')).dispatch.items.length,0);
  await as(a,'requests/cancel',{id:requestId});
  assert.ok(!(await as(b,'notifications')).items.some(x=>x.requestId===requestId));
});

test('派单限制人数并在跳过时转给下一个人，取消后移除提醒',async t=>{
  const {db,a,b,as,call,fields}=await orderFixture(t);
  const sitters=[b];
  for(let i=0;i<3;i++) {
    const u=await call('register',{username:'临时喂养员'+i,password:randomBytes(24).toString('hex')},201);
    await as(u,'application',application);
    db.prepare("UPDATE sitter_applications SET status='approved',reviewed_at=unixepoch() WHERE account_id=?").run(u.user.id);
    sitters.push(u);
  }
  const date=dayFromNow(4);
  for(const s of sitters) await as(s,'calendar',{date,slots:['上午'],capacity:1});
  const requestId=(await as(a,'requests',{...fields,area:'长宁区',date},201)).request.id;
  const waiting=()=>db.prepare("SELECT sitter_id FROM care_dispatches WHERE request_id=? AND state='waiting'").all(requestId).map(r=>r.sitter_id);
  const first=waiting();
  assert.equal(first.length,3);
  await as(sitters.find(s=>s.user.id===first[0]),'dispatch',{action:'skip',requestId});
  assert.equal(waiting().length,3);
  assert.ok(waiting().some(id=>!first.includes(id)));
  await as(a,'requests/cancel',{id:requestId});
  assert.deepEqual(waiting(),[]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM care_notifications WHERE kind='dispatch'").get().n,0);
});

test('线上实名默认关闭，必须单独同意并由服务端查证，不能伪造、串号或替代房主面核',async t=>{
  const {env,call,db}=setup();
  t.after(()=>db.close());
  const register=username=>call('register',{username,password:randomBytes(24).toString('hex')},201);
  const a=await register('线上核验甲'),b=await register('线上核验乙');
  const action=(u,data,status=200)=>call('safety/action',{accountId:u.user.id,...data},status,u.cookie);
  const view=async(u=a)=>(await call('safety',null,200,u.cookie)).online;
  const start={action:'online-start',consent:true,provider:'核验服务',version:'v1'};
  assert.deepEqual(await view(),{status:'unavailable'});
  await action(a,start,503);
  assert.equal(db.prepare('SELECT count(*) AS n FROM online_identity_flows').get().n,0);
  let outcome='pending',link='https://verify.example.test/start',mismatch=false;
  const calls=[];
  Object.assign(env,{IDENTITY_NAME:start.provider,IDENTITY_VERSION:'v1',IDENTITY_ORIGIN:'https://verify.example.test',
    IDENTITY_NOTICE:'https://verify.example.test/notice',IDENTITY_PROVIDER:{fetch:async(url,init)=>{
      const payload=JSON.parse(init.body);
      calls.push(payload);
      return Response.json({flowId:mismatch?'wrong':payload.flowId,
        ...url.endsWith('/start')?{url:link}:{status:outcome},privateField:'never-save-this'});
    }}});
  assert.equal((await view()).status,'ready');
  await action(a,{...start,consent:false},400);
  await action(a,{...start,version:'old'},400);
  await action(a,{...start,accountId:b.user.id},409);
  assert.equal(calls.length,0);
  assert.equal((await action(a,start)).url,link);
  const pending=await view();
  assert.equal(pending.status,'pending');
  assert.deepEqual(calls,[{flowId:pending.flowId,version:'v1'}]);
  await action(a,start,409);
  const refresh={action:'online-refresh',flowId:pending.flowId,status:'verified'};
  await action(b,refresh,409);
  assert.equal((await action(a,refresh)).status,'pending');
  outcome='verified';mismatch=true;
  await action(a,refresh,502);
  mismatch=false;
  assert.equal((await action(a,refresh)).status,'verified');
  await action(a,refresh,409);
  await action(a,start,409);
  assert.equal((await call('me',null,200,a.cookie)).online.status,'verified');
  assert.equal((await call('safety',null,200,a.cookie)).identity,null);
  assert.equal((await view(b)).status,'ready');
  for(link of ['http://verify.example.test','https://verify.example.test.evil.test','https://name@verify.example.test','javascript:void(0)']) {
    await action(b,start,502);
    assert.equal((await view(b)).status,'failed');
  }
  link='https://verify.example.test/new';
  await action(b,start);
  const flowId=(await view(b)).flowId;
  db.prepare('UPDATE online_identity_flows SET expires_at=0 WHERE id=?').run(flowId);
  await action(b,{...refresh,flowId},409);
  assert.equal((await view(b)).status,'expired');
  await action(b,start);
  assert.notEqual((await view(b)).flowId,flowId);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM online_identity_flows').all()).includes('never-save-this'));
});

test('常用时间仅匹配周末和所选时段，日历覆盖，账号限制和过期会撤销邀请',async t=>{
  const {a,b,as,fields,db}=await orderFixture(t);
  const weekend=Array.from({length:7},(_,i)=>dayFromNow(i+1)).find(d=>new Date(d).getUTCDay()===6);
  const monday=new Date(Date.parse(weekend)+172800000).toISOString().slice(0,10);
  const add=async (date,slot)=>(await as(a,'requests',{...fields,date,slot,area:'长宁区'},201)).request.id;
  const inbox=async()=> (await as(b,'notifications')).items.filter(n=>n.kind==='dispatch').map(n=>n.requestId);
  const first=await add(weekend,'上午');
  await add(weekend,'下午');
  const other=await add(monday,'上午');
  assert.deepEqual(await inbox(),[first]);
  await as(b,'calendar',{date:monday,slots:['上午'],capacity:1});
  assert.ok((await inbox()).includes(other));
  db.prepare("INSERT INTO account_restrictions(account_id,reason) VALUES(?,'暂停接单')").run(b.user.id);
  assert.deepEqual(await inbox(),[]);
  assert.ok((await as(b,'requests?board=1')).dispatch.blocked);
  await as(b,'offers',{requestId:first},403);
  db.prepare("UPDATE account_restrictions SET status='revoked' WHERE account_id=?").run(b.user.id);
  assert.equal((await as(b,'requests?board=1')).dispatch.items.length,2);
  db.prepare("UPDATE care_requests SET details=json_set(details,'$.date','2000-01-01') WHERE id=?").run(first);
  assert.deepEqual(await inbox(),[other]);
  db.prepare("INSERT INTO account_restrictions(account_id,reason) VALUES(?,'暂停发布')").run(a.user.id);
  assert.deepEqual(await inbox(),[]);
  assert.equal((await as(b,'requests?board=1')).matches,0);
});

test('超时自动转派不重发，浏览按人去重，提醒、点名与已申请互不干扰',async t=>{
  const {db,env,a,b,as,call,fields}=await orderFixture(t);
  const sitters=[b], date=dayFromNow(5);
  for(let i=0;i<5;i++){
    const u=await call('register',{username:'接单员'+i,password:randomBytes(24).toString('hex')},201);
    await as(u,'application',application);
    db.prepare("UPDATE sitter_applications SET status='approved',reviewed_at=unixepoch() WHERE account_id=?").run(u.user.id);
    sitters.push(u);
  }
  for(const u of sitters)await as(u,'calendar',{date,slots:['上午'],capacity:1});
  const id=(await as(a,'requests',{...fields,area:'长宁区',date},201)).request.id;
  const detail=async()=> (await as(a,'request-detail?id='+id)).order.dispatch;
  const waiting=()=>db.prepare("SELECT sitter_id FROM care_dispatches WHERE request_id=? AND state='waiting'").all(id).map(r=>r.sitter_id);
  const first=waiting();
  const s=sitters.find(u=>u.user.id===first[0]);
  const notice=(await as(s,'notifications')).items.find(n=>n.requestId===id);
  await as(s,'notifications/read',{id:notice.id});
  await as(a,'dispatch/view',{ids:[notice.id]});
  assert.equal((await detail()).viewed,0);
  for(let i=0;i<2;i++)await as(s,'dispatch/view',{ids:[notice.id]});
  assert.equal((await detail()).viewed,1);
  const sitterId=db.prepare("SELECT id FROM sitter_applications WHERE account_id=?").get(s.user.id).id;
  await as(a,'request-invites',{requestId:id,sitterId},201);
  db.prepare('UPDATE care_requests SET created_at=unixepoch()-1810 WHERE id=?').run(id);
  db.prepare('UPDATE care_dispatches SET sent_at=unixepoch()-901 WHERE request_id=?').run(id);
  await worker.scheduled({},env);
  await worker.scheduled({},env);
  assert.equal(waiting().length,3);
  assert.deepEqual(waiting().filter(id=>first.includes(id)),[s.user.id]);
  assert.equal((await detail()).invited,5);
  assert.equal((await detail()).delayed,1);
  assert.equal((await as(a,'notifications')).items.filter(n=>n.requestId===id&&n.kind==='dispatch_nudge').length,1);
  const offer=(await as(s,'offers',{requestId:id},201)).offer;
  db.prepare('UPDATE care_dispatches SET sent_at=unixepoch()-901 WHERE request_id=?').run(id);
  await worker.scheduled({},env);
  assert.equal(waiting().length,0);
  assert.equal((await detail()).applicants,1);
  const expired=db.prepare("SELECT a.id FROM care_dispatches d JOIN sitter_applications a ON a.account_id=d.sitter_id WHERE d.request_id=? AND d.state='expired' LIMIT 1").get(id);
  await as(a,'request-invites',{requestId:id,sitterId:expired.id},201);
  assert.equal(waiting().length,1);
  assert.equal((await detail()).invited,5);
  await as(a,'requests/raise',{id,budget:100},409);
  await as(a,'requests/confirm',{requestId:id,offerId:offer.id});
  assert.equal(await detail(),null);
  assert.ok(!(await as(a,'notifications')).items.some(n=>n.requestId===id&&n.kind==='dispatch_nudge'));
});

test('偏好、加急优先和提高预算触发匹配，管理员只能协助邀请符合条件的其他人',async t=>{
  const {a,b,call,as,db,fields}=await orderFixture(t);
  const date=dayFromNow(2), base={...fields,date,area:'长宁区'};
  await as(b,'calendar',{date,slots:['上午','下午'],capacity:2});
  const pref={action:'preferences',minimum:75,service:'cat',multiday:false};
  await as(b,'dispatch',{...pref,minimum:-1},400);
  await as(b,'dispatch',pref);
  const id=(await as(a,'requests',{...base,urgent:true},201)).request.id;
  const multi=(await as(a,'requests',{...base,budget:90,visits:[{date,slot:'上午'},{date,slot:'下午'}]},201)).request.id;
  const board=async()=>as(b,'requests?board=1');
  assert.equal((await board()).dispatch.items.length,0);
  assert.equal((await board()).opportunities[0].id,id);
  await as(b,'requests/raise',{id,budget:81},409);
  await as(a,'requests/raise',{id,budget:49},409);
  await as(a,'requests/raise',{id,budget:80});
  assert.deepEqual((await board()).dispatch.items.map(r=>r.id),[id]);
  await as(b,'dispatch',{...pref,service:'dog'});
  assert.equal((await board()).dispatch.items.length,0);
  await as(b,'admin/dispatch',null,403);
  const admin=await call('register',{username:'匹配协助员',password:randomBytes(24).toString('hex')},201);
  db.prepare("INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,1),(?,1)").run(a.user.id,admin.user.id);
  const candidates=async()=> (await as(admin,'admin/dispatch?id='+multi)).candidates;
  assert.deepEqual(await candidates(),[]);
  db.prepare("UPDATE dispatch_settings SET multiday=1,service='' WHERE sitter_id=?").run(b.user.id);
  const sitterId=(await candidates())[0].id;
  await as(a,'admin/dispatch',{id:multi,sitterId},409);
  await as(admin,'admin/dispatch',{id:multi,sitterId},201);
  await as(admin,'admin/dispatch',{id:multi,sitterId},409);
  assert.ok((await board()).dispatch.items.find(r=>r.id===multi).assisted);
  const offer=(await as(b,'offers',{requestId:multi},201)).offer;
  await as(a,'requests/confirm',{requestId:multi,offerId:offer.id});
  const result=await as(admin,'admin/dispatch?status=all&q=长宁');
  assert.equal(result.total,1);
  assert.equal(result.metrics.matched,1);
  assert.equal(result.metrics.dispatched,2);
  assert.equal(result.items[0].invited,1);
});

test('整单小费只加一次，支付和完单结算免佣，部分退款后金额一致',async t=>{
  const {db,a,b,as,fields}=await orderFixture(t,0);
  for(const tip of [-1,1.1,'9',1000])await as(a,'requests',{...fields,tip},400);
  const visits=['上午','下午'].map(slot=>({slot,date:fields.date}));
  const {request}=await as(a,'requests',{...fields,tip:15,visits},201);
  assert.equal(request.details.totalBudget,115);
  const id=request.id;
  const offer=(await as(b,'offers',{requestId:id},201)).offer;
  await as(a,'requests/confirm',{requestId:id,offerId:offer.id});
  const {payment}=await as(a,'payments/create',{orderType:'care',orderId:id});
  assert.deepEqual([payment.amountCents,payment.payeeCents,payment.platformFeeCents],[11500,10500,1000]);
  const calendar=await as(b,'calendar?month='+fields.date.slice(0,7));
  assert.equal(calendar.estimated,115);
  assert.deepEqual(calendar.visits.map(v=>v.tip),[15,0]);
  db.prepare("UPDATE payment_orders SET status='held' WHERE id=?").run(payment.id);
  for(const visit of visits)await as(b,'checkins',{requestId:id,report:'服务结束',...visit},201);
  await as(a,'requests/complete',{id});
  const ledger=()=>db.prepare("SELECT * FROM service_ledger WHERE request_id=?").get(id);
  assert.equal(ledger().sitter_cents,10500);
  assert.equal(ledger().status,'pending');
  db.prepare("INSERT INTO payment_refunds(payment_id,requester_id,amount_cents,reason,status) VALUES(?,?,2000,'测试退款','processed')").run(payment.id,a.user.id);
  assert.equal(ledger().sitter_cents,8550);
  assert.equal(ledger().platform_fee_cents,950);
});

test('待支付超时自动失效并可重新发起',async t=>{
  const {db,env,a,b,as,fields}=await orderFixture(t,0);
  const id=(await as(a,'requests',{...fields,tip:0},201)).request.id;
  const offer=(await as(b,'offers',{requestId:id},201)).offer;
  await as(a,'requests/confirm',{requestId:id,offerId:offer.id});
  const first=(await as(a,'payments/create',{orderType:'care',orderId:id})).payment;
  db.prepare("UPDATE payment_orders SET created_at=unixepoch()-1900 WHERE id=?").run(first.id);
  await worker.scheduled({},env);
  assert.equal(db.prepare('SELECT status FROM payment_orders WHERE id=?').get(first.id).status,'failed');
  assert.ok((await as(a,'notifications')).items.some(n=>n.kind==='payment_failed'));
  const retry=(await as(a,'payments/create',{orderType:'care',orderId:id})).payment;
  assert.equal(retry.status,'pending');
});

test('联系人隔离、宠物异常双向提醒、钥匙交接不可越权或跳步，取消后删除紧急电话',async t=>{
  const {db,a,b,as,call,id,apply,confirm,detail}=await orderFixture(t);
  const c=await call('register',{username:'安全核查员',password:randomBytes(24).toString('hex')},201);
  const safety=(u,body,status)=>as(u,'care-safety',{requestId:id,...body},status);
  const contact={action:'contact',phone:'13900000000',label:'家人',consent:true};
  await safety(a,contact,409);
  await confirm(await apply());
  await safety(a,{...contact,consent:false},400);
  await safety(b,contact,409);
  await safety(a,contact);
  assert.equal((await as(b,detail)).order.safety.contact.phone,contact.phone);
  for(const path of ['requests','order-center','notifications','requests?board=1'])
    assert.ok(!JSON.stringify(await as(b,path)).includes(contact.phone));
  await as(c,detail,null,404);
  const key=(u,step,status)=>safety(u,{action:'key',step},status);
  await key(c,1,409);
  await key(a,1);
  await key(a,2,409);
  await key(b,3,409);
  await key(b,2);
  const alert={action:'alert',type:'受伤或误食',message:'发现误食，已前往医院'};
  await safety(c,alert,409);
  await safety(b,{...alert,message:contact.phone},400);
  await safety(b,alert);
  await safety(b,alert,409);
  assert.ok((await as(a,'notifications')).items.some(n=>n.kind==='pet_alert'&&n.requestId===id));
  db.prepare('INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,1)').run(c.user.id);
  const reports=await as(c,'admin/reports?status=open');
  assert.equal(reports.items[0].category,'safety');
  assert.equal(reports.items[0].petAlert,alert.type);
  db.prepare('INSERT INTO admin_accounts(account_id,granted_at) VALUES(?,1)').run(a.user.id);
  await as(a,'admin/report',{id:reports.items[0].id,status:'resolved',note:'当事人处理'},409);
  await as(c,'admin/report',{id:reports.items[0].id,status:'resolved',note:'已联系双方'});
  assert.equal((await as(a,detail)).order.safety.alerts[0].status,'resolved');
  await as(a,'requests/cancel',{id});
  assert.equal(db.prepare('SELECT count(*) AS n FROM care_contacts').get().n,0);
  await safety(a,contact,409);
  await key(b,3);
  await key(a,4);
  assert.equal((await as(b,detail)).order.safety.keys.length,4);
});

test('主页按完单家庭统计复购，服务案例不公开姓名和订单内容，认证标识可撤回',async t=>{
  const ctx=await orderFixture(t), {db,a,b,call,as,apply,confirm,id}=ctx;
  await confirm(await apply());
  for(let i=0;i<2;i++){
    const order=i?await matchNext(ctx):id;
    await as(b,'requests/start',{id:order});
    await as(b,'service-records',{requestId:order,body:'私人记录请勿公开'},201);
    await as(a,'requests/complete',{id:order});
  }
  const target=(await call('sitters',null,200)).items[0].id;
  const profile=async()=> (await call('sitters?target='+target,null,200)).items[0];
  const p=await profile();
  assert.equal(p.history.repeatFamilies,1);
  assert.equal(p.history.families,1);
  assert.equal(p.history.cases.length,2);
  assert.equal(p.history.cases[0].records,1);
  for(const field of [id,a.user.id,b.user.id,'私人记录请勿公开',a.user.username])assert.ok(!JSON.stringify(p).includes(field));
  const action={action:'public-identity',show:true,consent:true};
  await as(b,'care-safety',action,409);
  db.prepare("INSERT INTO identity_checks(id,member,status) VALUES(?,?,'approved')").run(crypto.randomUUID(),b.user.id);
  assert.equal((await profile()).verification,null);
  await as(b,'care-safety',action);
  assert.equal((await profile()).verification,'inPerson');
  db.prepare("UPDATE identity_checks SET status='rejected' WHERE member=?").run(b.user.id);
  assert.equal((await profile()).verification,null);
  db.prepare("INSERT INTO identity_checks(id,member,status) VALUES(?,?,'approved')").run(crypto.randomUUID(),b.user.id);
  assert.equal((await profile()).verification,null);
  await as(b,'care-safety',action);
  await as(b,'care-safety',{...action,show:false});
  assert.equal((await profile()).verification,null);
});
