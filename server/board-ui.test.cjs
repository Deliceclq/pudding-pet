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
  w.eval(['neighborhood.js','home.js','members.js','auth.js'].map(read).join('\n;')+'\n;window.center=memberCenter;');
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
