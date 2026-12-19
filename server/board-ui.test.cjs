'use strict';
// Run with node --test server/board-ui.test.cjs and jsdom available on NODE_PATH.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {JSDOM} = require('jsdom');
const read = name=>readFileSync(join(__dirname,'..',name),'utf8');
const wait = async condition=>{
  for(let n=0;n<100;n++) {
    if(condition()) return;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.fail('Timed out: '+condition);
};
const user = {id:'sitter', username:'小明', expiresAt:Date.now()/1000+600};
const date = new Date(Date.now()+32*3600000).toISOString().slice(0,10);
const cat = {id:'a'.repeat(36),status:'open',details:{service:'cat',petName:'小橘',city:'深圳',
  area:'南山区',slot:'上午',date,budget:50,note:'添粮和换水 <img src=x>'}};
const dog = {id:'b'.repeat(36),status:'open',details:{...cat.details,service:'dog',petName:'小白',area:'福田区',budget:80}};
const complete = {...cat,status:'completed',role:'sitter',
  myReview:{rating:5,body:'沟通顺畅'},receivedReview:{rating:4,body:'细心负责'}};
const pending = {...dog,status:'completed',role:'owner'};
const stats = {active:0,completed:2,reviewable:1};

function setup(t) {
  const w = new JSDOM(read('index.html'), {url:'https://example.test/#orders',runScripts:'outside-only'}).window;
  const $ = q=>w.document.querySelector(q);
  const all = q=>[...w.document.querySelectorAll(q)];
  const errors = [];
  w.addEventListener('error',e=>errors.push(e.message));
  t.after(()=>{w.close();assert.deepEqual(errors,[]);});
  w.HTMLElement.prototype.scrollIntoView = w.scrollTo = ()=>{};
  const state = {approved:true,offered:false,paths:[],fail:false};
  w.fetch=async (path,opts={})=>{
    state.paths.push(path);
    const {pathname,searchParams:q} = new URL(path,w.location.href);
    const name = pathname.slice(5);
    let result = {items:[]};
    if (name==='session') result={user};
    if (name==='me') result={pets:[]};
    if (name==='order-center') result=q.has('summary')?{stats}:
      {stats,published:[pending],services:[complete],completed:[complete,pending]};
    if (name==='requests') {
      if (state.defer) await new Promise(resolve=>state.resume=resolve);
      if (state.fail) return {ok:false,status:503,json:async()=>({message:'服务暂不可用'})};
      const rows = state.approved?[{...cat,hasOffer:state.offered,offerStatus:state.offered?'pending':null},dog]:[];
      const opportunities=rows.filter(r=>(!q.has('service')||r.details.service===q.get('service')) &&
        (!q.has('area')||r.details.area.includes(q.get('area'))) &&
        (!q.has('maxBudget')||r.details.budget<=Number(q.get('maxBudget'))));
      result={isSitter:state.approved,applicationStatus:state.approved?'approved':'pending',city:'深圳',
        families:3,openCount:4,matches:opportunities.length,opportunities};
    }
    if (name==='offers') {state.offer=JSON.parse(opts.body); state.offered=true; result={offer:{requestId:state.offer.requestId,status:'pending'}};}
    if (name==='offers/withdraw') {state.withdraw=JSON.parse(opts.body); state.offered=false; result={id:state.withdraw.id,status:'withdrawn'};}
    return {ok:true,status:200,json:async()=>result};
  };
  w.eval(['neighborhood.js','home.js','members.js','auth.js'].map(read).join('\n;')+'\n;window.center=memberCenter;window.loadApprovedSitters=loadApprovedSitters;');
  return {w,$,all,state};
}

test('大厅筛选、留言申请、撤回、无结果和重置，进入订单记录查看双方评价',async t=>{
  const {w,$,all,state}=setup(t);
  await wait(()=>all('.demand-row').length===2);
  assert.ok($('.paw-dock a[href="#orders"][aria-current]'));
  assert.match($('#board-summary').textContent,/3 个宠物家庭.*4 条/);
  assert.equal($('.demand-note img'),null);
  assert.ok(!state.paths.includes('/api/me'));
  const field=name=>$('#board-filters [name="'+name+'"]');
  const search=()=> $('[data-action="apply-board-filter"]').click();
  field('service').value='cat';
  field('date').value=date;
  field('area').value=' 南山 ';
  field('maxBudget').value='50';
  search();
  await wait(()=>all('.demand-row').length===1);
  const params=new URL(state.paths.at(-1),w.location.href).searchParams;
  assert.deepEqual(Object.fromEntries(params),{board:'1',service:'cat',date,area:'南山',maxBudget:'50'});
  assert.match($('#board-filter-status').textContent,/匹配 1 条/);
  $('[data-action=offer]').click();
  assert.ok($('#editor').open);
  $('#member-form textarea').value='我有三年养猫经验';
  $('#save-member').click();
  await wait(()=>$('[data-action="withdraw-offer"]'));
  assert.deepEqual(state.offer,{message:'我有三年养猫经验',requestId:cat.id,accountId:user.id});
  assert.equal(field('area').value,'南山');
  assert.match($('.demand-row').textContent,/待确认/);
  $('[data-action="withdraw-offer"]').click();
  $('#save-member').click();
  await wait(()=>state.withdraw && $('[data-action="offer"]'));
  assert.equal(state.withdraw.id,cat.id);
  field('maxBudget').value='49';
  search();
  await wait(()=>$('.board-empty'));
  $('[data-action="reset-board-filter"]').click();
  await wait(()=>all('.demand-row').length===2);
  assert.equal(field('area').value,'');
  $('[data-history="reviewable"]').click();
  await wait(()=>$('.history-filters'));
  assert.equal(all('.order-center-row').length,1);
  assert.match($('.order-center-row').textContent,/去评价/);
  $('.history-filters [data-history="all"]').click();
  assert.equal(all('.order-center-row').length,2);
  assert.match($('#member-body').textContent,/细心负责/);
  assert.match($('#member-body').textContent,/沟通顺畅/);
  assert.ok($('.member-tabs [href="#history"][aria-current]'));
});

test('接单审核提示、筛选失败保留结果、晚到的响应不覆盖其他页面',async t=>{
  const {w,$,state}=setup(t);
  await wait(()=>$('#board-filters'));
  state.fail=true;
  $('[data-action="apply-board-filter"]').click();
  await wait(()=>$('#board-filter-status').textContent.includes('服务暂不可用'));
  assert.ok($('.demand-row'));
  state.fail=false;
  state.defer=true;
  $('[data-action="apply-board-filter"]').click();
  await wait(()=>state.resume);
  w.location.hash='#history';
  await wait(()=>$('.history-filters'));
  state.resume();
  state.defer=false;
  state.approved=false;
  $('.order-center-hero [href="#orders"]').click();
  await wait(()=>$('.board-join'));
  assert.match($('.board-join').textContent,/审核中/);
  assert.equal($('.demand-row'),null);
  assert.ok($('.board-join [href="#sitter"]'));
  assert.equal($('#board-filters'),null);
});

test('真实资料入口、咨询快捷问题、刷新保留草稿、未读和暂停恢复',async t=>{
  const {w,$,all}=setup(t);
  Object.defineProperty(w.document,'hidden',{value:false});
  await wait(()=>$('#board-filters'));
  const base=w.fetch, target='c'.repeat(36), thread='d'.repeat(36);
  const messages=[], writes=[];
  let paused=false,noticeId=null;
  w.fetch=async(path,opts={})=>{
    const payload=opts.body && JSON.parse(opts.body);
    let result;
    if (path==='/api/sitters') result={items:[{id:target,name:'小橘姐姐',city:'上海',area:'静安区',catPrice:40,
      days:['周末'],times:['上午'],experience:'擅长照顾胆小的猫咪。'}]};
    else if (path==='/api/sitters?target='+target) result={items:[{id:target,city:'上海',area:'静安区',catPrice:40,
      accepting:false,verification:'inPerson',history:{families:4,repeatFamilies:2,cases:[{service:'cat',visits:3,checkins:2,records:1}]}}]};
    else if (path==='/api/inquiries') {
      writes.push(payload);
      if ('paused' in payload) { paused=payload.paused; result={paused}; }
      else {
        messages.push({id:1,body:payload.body,own:true,createdAt:1000});
        result={thread};
      }
    } else if(path.startsWith('/api/inquiries?')) {
      const q=new URL(path,w.location.href).searchParams;
      if (q.has('list')) return {ok:true,status:200,json:async()=>({items:[]})};
      assert.ok(q.get('thread')===thread || q.get('target')===target);
      result={peer:'小橘姐姐',customer:true,messages:messages.filter(m=>m.id>Number(q.get('after'))),
        paused,available:!paused,thread:messages.length?thread:null,noticeId};
    } else if(path.startsWith('/api/notifications')) {
      if(payload?.id===noticeId) noticeId=null;
      result={unread:noticeId?1:0,items:[{id:15,kind:'inquiry',category:'chat',title:'下单前咨询',body:'小橘姐姐',
        destination:'#conversation/'+thread,createdAt:1150,readAt:noticeId?null:1200}]};
    } else return base(path,opts);
    return {ok:true,status:200,json:async()=>result};
  };
  w.location.hash='#sitters';
  await wait(()=>!$('#top').hidden);
  $('.visit[data-profile]').click();
  assert.equal($('.consult-link'),null);
  $('#panel .dismiss').click();
  await w.loadApprovedSitters();
  $('.visit[data-profile]').click();
  await wait(()=>$('.real-case'));
  assert.match($('.neighbour-bio').textContent,/休息中.*已当面核验/s);
  assert.equal($('#sitter-repeat').textContent,'50%');
  assert.match($('.real-case').textContent,/3 次上门.*2 次打卡/s);
  assert.equal($('.consult-link').hash,'#consult/'+target);
  $('.consult-link').click();
  await wait(()=>$('.inquiry'));
  assert.ok(!$('#panel').open);
  assert.ok($('.paw-dock a[href="#chat"][aria-current]'));
  const field=$('#chat-form textarea');
  $('[data-prompt="1"]').click();
  assert.match(field.value,/费用|收费/);
  assert.equal(writes.length,0);
  $('#chat-form [type=submit]').click();
  await wait(()=>$('.message.mine') && w.location.hash==='#chat/'+thread);
  assert.equal(writes[0].target,target);
  field.value='草稿';
  messages.push({id:2,body:'可以 <img src=x>',own:false,createdAt:1100});
  noticeId=15;
  $('#refresh-inquiry').click();
  await wait(()=>all('.message').length===2 && !noticeId);
  assert.equal($('.message img'),null);
  assert.equal(field.value,'草稿');
  $('#pause-inquiry').click();
  await wait(()=>$('#chat-form').hidden);
  $('#pause-inquiry').click();
  await wait(()=>!$('#chat-form').hidden);
  assert.equal(field.value,'草稿');
  $('.inquiry a[href="#notifications"]').click();
  await wait(()=>$('.notice-list'));
  $('[data-filter=chat]').click();
  await wait(()=>$('[data-filter=chat][aria-pressed=true]'));
  $('[data-notice="15"]').click();
  await wait(()=>all('.inquiry .message').length===2);
});
test('多宠连续上门和跳选日期、查看日历设置上限及服务打卡',async t=>{
  const {w,$,all,state}=setup(t);
  await wait(()=>$('#board-filters'));
  const set=(s,value)=>{const f=$(s); f.value=value; f.dispatchEvent(new w.Event('input',{bubbles:true}));};
  const day=n=>new Date(Date.now()+(8+24*n)*3600000).toISOString().slice(0,10);
  const today=day(0);
  const visits=[{date:today,slot:'上午'},{date:today,slot:'下午'},{date:day(1),slot:'上午'}];
  const order={...cat,status:'matched',details:{...cat.details,date:today,visits},isOwner:false,
    messages:[],events:[],reviews:[],records:[],checkins:[],today,owner:'邻居',sitter:'小明',canReschedule:true,safety:{contact:{label:'家人',phone:'13900000000'},keys:[{step:1,at:1000}],alerts:[]}};
  const base=w.fetch;
  w.fetch=async(path,opts={})=>{
    const payload=opts.body && JSON.parse(opts.body);
    let model;
    if (path==='/api/me') model={application:{status:'approved'},profile:{city:'深圳',nickname:'小明'},
      pets:[{id:'p1',name:'小橘',species:'cat'},{id:'p2',name:'团团',species:'cat'},{id:'p3',name:'小白',species:'dog'}]};
    else if (path==='/api/requests' && payload) model=state.plan=payload;
    else if (path==='/api/calendar' && payload) model=state.availability=payload;
    else if (path.startsWith('/api/calendar?')) model={today,month:path.split('=')[1],estimated:100,days:[],
      visits:visits.slice(0,2).map(v=>({...v,id:order.id,pets:'团团',area:'南山区',budget:50,service:'cat',status:'matched'}))};
    else if (path.startsWith('/api/request-detail?')) model={order:JSON.parse(JSON.stringify(order))};
    else if (path==='/api/checkins') {order.checkins.push({...payload,id:1,createdAt:Date.now()/1000});order.status='in_progress';model={};}
    else return base(path,opts);
    return {status:200,ok:true,json:async()=>model};
  };
  w.location.hash='#new-request';
  await wait(()=>$('#plan-total'));
  assert($('[value=p3]').disabled);
  $('[value=p2]').click();
  set('[name=area]','南山区');
  set('[name=end]',day(6));
  set('[name=budget]','60');
  assert.match($('#plan-total').textContent,/7 天 · 7 次.*420/);
  $('[name=slots][value=下午]').click();
  assert.match($('#plan-total').textContent,/14 次.*840/);
  $('[name=mode][value=select]').click();
  $('#visit-picker [data-day="'+today+'"]').click();
  if(day(3).slice(0,7)!==today.slice(0,7)) $('#visit-picker [data-month="1"]').click();
  $('#visit-picker [data-day="'+day(3)+'"]').click();
  assert.match($('#plan-total').textContent,/2 天 · 4 次.*240/);
  set('[name=tip]','15');
  $('[name=urgent][value=yes]').click();
  assert.match($('#plan-total').textContent,/小费 ¥15.*合计 ¥255/);
  $('#save-member').click();
  await wait(()=>state.plan && !$('#editor').open);
  assert.equal(state.plan.tip,15);
  assert.equal(state.plan.urgent,true);
  assert.deepEqual(state.plan.petIds,['p1','p2']);
  assert.deepEqual(state.plan.visits.map(v=>v.date),[today,today,day(3),day(3)]);
  w.location.hash='#calendar';
  await wait(()=>$('.calendar-task'));
  assert.equal(all('.calendar-task').length,2);
  $('[data-action=edit-availability]').click();
  $('[name=times][value=晚上]').click();
  $('#save-member').click();
  await wait(()=>state.availability && $('.calendar-task'));
  assert.equal(state.availability.capacity,2);
  $('.calendar-task').click();
  await wait(()=>$('.visit-progress'));
  assert.equal($('.guard-phone').getAttribute('href'),'tel:13900000000');
  assert.equal($('[data-action=safe-contact]'),null);
  assert.ok($('[data-action=safe-key]'));
  $('[data-action=safe-alert]').click();
  assert.ok($('#editor').open);
  assert.ok($('#member-form [name=type]').required);
  $('#cancel-edit').click();
  await wait(()=>!$('#member-form').children.length);
  assert.equal(all('[data-action=checkin]').length,2);
  $('[data-action=checkin]').click();
  set('[name=report]','喂食完成');
  $('#save-member').click();
  await wait(()=>$('.visit-row.done'));
  assert.match($('.visit-row.done').textContent,/喂食完成/);
  assert.equal($('.visit-progress progress').value,1);
  assert.equal(all('[data-action=checkin]').length,1);
});

test('我的订单优先展示下一次服务、打卡次数、金额与取消筛选',async t=>{
  const {w,$,all}=setup(t);
  await wait(()=>$('#board-filters'));
  const base=w.fetch;
  const visits=[{date,slot:'上午'},{date,slot:'晚上'}];
  const active={...dog,status:'in_progress',role:'sitter',owner:'宠物主人',details:{...dog.details,visits},checkinCount:1,nextVisit:visits[1]};
  w.fetch=async(path,opts)=>path==='/api/order-center'?{ok:true,json:async()=>({
    stats:{active:1,reviewable:0},published:[{...cat,status:'cancelled',role:'owner'}],services:[active],completed:[]
  })}:base(path,opts);
  w.location.hash='#history';
  await wait(()=>$('.care-identity'));
  assert.equal($('.care-identity h3').textContent,'小白');
  assert.match($('.care-face').src,/order-dog\.svg/);
  assert.match($('.care-content').textContent,/晚上/);
  assert.match($('.care-content').textContent,/1\/2 次/);
  assert.equal($('.care-person').textContent,'宠物主人');
  assert.match($('.care-foot').textContent,/¥160/);
  assert.equal($('.care-foot a').hash,'#order/'+dog.id);
  $('.history-filters [data-history=cancelled]').click();
  assert.equal(all('.order-center-row').length,1);
  assert.match($('.care-state').textContent,/已取消/);
  assert.ok($('.care-links [href="./homes.html#mine"]'));
});

test('寄宿双方的接回、交接和照护记录权限，日期切换回填与版本提交',async t=>{
  const w=new JSDOM(read('homes.html'),{url:'https://example.test/homes.html#mine',runScripts:'outside-only'}).window;
  t.after(()=>w.close());
  w.scrollTo=()=>{};
  const $=q=>w.document.querySelector(q);
  const day=n=>new Date(Date.now()+28800000+n*86400000).toISOString().slice(0,10);
  const booking={id:'a'.repeat(36),hosting:1,arrival:day(-2),departure:day(0),slot:'',status:'confirmed',total:6000,
    checkinAt:1,stayUpdates:[{day:day(-2),id:2,body:'吃了罐头',version:3,hasPhoto:1}],
    details:{kind:'stay',name:'晴天',plan:{name:'独立房间'},count:1,animals:[{name:'雪球',species:'cat'}],title:'小院'}};
  let saved;
  w.fetch=async(path,opts)=>{
    if(path==='/api/homes/stay') saved=JSON.parse(opts.body);
    const data=path==='/api/session'?{user}:{homes:[],bookings:[booking]};
    return {ok:true,json:async()=>data};
  };
  w.eval(read('homes.js'));
  await wait(()=>$('.stay-update-form'));
  assert.ok($('[data-act=handover]'));
  assert.equal($('[data-act=cancel]'),null);
  assert.equal($('[data-act=checkout]'),null);
  assert.match($('.stay-update-photo').src,/stay-photo\?id=2&v=3/);
  const field=$('.stay-update-form [name=day]');
  assert.equal(field.max,day(-1));
  field.value=day(-2);
  field.dispatchEvent(new w.Event('change'));
  assert.equal($('.stay-update-form textarea').value,'吃了罐头');
  $('.stay-update-form [type=submit]').click();
  await wait(()=>saved && $('.booking'));
  assert.equal(saved.version,3);
  assert.equal(saved.day,day(-2));
  booking.hosting=0;
  $('#refresh').click();
  await wait(()=>$('[data-act=checkout]'));
  assert.equal($('.stay-update-form'),null);
  assert.equal($('[data-act=handover]'),null);
  assert.equal($('[data-act=cancel]'),null);
});

test('派单消息定位、底部红点、跳过、开关和提交申请，不重复展示邀请',async t=>{
  const {w,$,all,state}=setup(t);
  await wait(()=>$('#board-filters'));
  const orig=w.fetch,actions=[];
  const q={enabled:true,area:'南山区',prices:{cat:40},days:['周末'],times:['上午'],
    items:[{...cat,source:'auto',noticeId:22,unread:true}]};
  w.fetch=async (path,opts={})=>{
    const b=opts.body && JSON.parse(opts.body);
    let result;
    if(path.startsWith('/api/notifications')){
      if(b?.id===22||b?.ids?.includes(22))q.items[0].unread=false;
      const unread=Number(Boolean(q.items[0]?.unread));
      result={unread,items:q.items.map(x=>({kind:'dispatch',id:x.noticeId,requestId:x.id,
        title:'自动派单',body:'照顾小橘',createdAt:1000,category:'orders',readAt:unread?null:1234})),
        dispatch:{unread,newest:q.items[0]?.noticeId,waiting:q.items.length}};
    }else if(path.startsWith('/api/requests?')){
      result={...(await (await orig(path,opts)).json()),dispatch:q};
    }else if(path==='/api/dispatch'){
      actions.push(b);
      if(b.action==='settings')q.enabled=b.enabled;
      if(b.action==='skip')q.items=[];
      result={dispatch:q};
    }else{
      if(path==='/api/offers')q.items=[];
      return orig(path,opts);
    }
    return {ok:true,status:200,json:async()=>structuredClone(result)};
  };
  w.location.hash='#notifications';
  await wait(()=>$('[data-notice="22"]'));
  assert.equal($('[data-dispatch-count]').hidden,false);
  $('[data-notice="22"]').click();
  await wait(()=>$('.dispatch-card.highlight'));
  assert.equal($('[data-dispatch-count]').hidden,true);
  assert.ok(state.paths.some(p=>p.includes('focus='+cat.id)));
  assert.equal(all('.demand-row').length,2);
  $('[data-action="dispatch-skip"]').click();
  await wait(()=>$('.dispatch-empty'));
  assert.deepEqual(actions[0],{action:'skip',accountId:user.id,requestId:cat.id});
  assert.equal(all('#board-results .demand-row').length,2);
  $('[role="switch"]').click();
  await wait(()=>$('[role="switch"][aria-checked=false]'));
  assert.equal(actions[1].enabled,false);
  $('[data-action=dispatch-pref]').click();
  $('#member-form [name=minimum]').value='70';
  $('#member-form [name=multiple][value=no]').click();
  $('#member-form [name=service]').value='cat';
  $('#save-member').click();
  await wait(()=>actions.length===3 && !$('#editor').open && $('[data-action=dispatch-refresh]'));
  assert.deepEqual(actions[2],{action:'preferences',accountId:user.id,minimum:70,multiday:false,service:'cat'});
  q.items=[{...dog,source:'owner',invitation:'请来照顾小白',unread:true,noticeId:22}];
  $('[data-action="dispatch-refresh"]').click();
  await wait(()=>$('.dispatch-card'));
  assert.match($('.dispatch-card').textContent,/主人点名邀请/);
  $('[data-action="dispatch-read"]').click();
  await wait(()=>!$('[data-action="dispatch-read"]'));
  $('[data-action="dispatch-offer"]').click();
  assert.ok($('#editor').open);
  assert.equal(state.offer,undefined);
  $('#member-form textarea').value='明天可以上门';
  $('#save-member').click();
  await wait(()=>state.offer);
  assert.equal(state.offer.requestId,dog.id);
});

test('线上实名待开通时无采集表单，跳转参数不会伪造认证或混淆面核',async t=>{
  const w=new JSDOM(read('homes.html'),{url:'https://example.test/homes.html?status=verified#safety/online',runScripts:'outside-only'}).window;
  t.after(()=>w.close());
  w.HTMLElement.prototype.scrollIntoView=w.scrollTo=()=>{};
  const $=q=>w.document.querySelector(q);
  let online={status:'unavailable'};
  w.fetch=async path=>({ok:true,json:async()=>path==='/api/session'?{user}:{accountId:user.id,online,identity:{status:'approved'}}});
  w.eval(read('homes.js'));
  await wait(()=>$('#online-identity'));
  assert.match($('#online-identity').textContent,/待开通/);
  assert.ok($('#online-identity button').disabled);
  assert.equal($('#online-identity input'),null);
  assert.ok($('#withdraw'));
  online={status:'ready',provider:'测试服务',version:'1',notice:'https://verify.example.test/privacy'};
  w.location.hash='#safety';
  await wait(()=>$('#online-start'));
  assert.equal($('#online-start input').type,'checkbox');
  assert.equal($('#online-start').checkValidity(),false);
  assert.equal($('#online-start input').checked,false);
});
