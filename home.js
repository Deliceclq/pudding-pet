'use strict';

// Older mobile webviews may expose <dialog> without showModal or close.
for (const dialog of document.querySelectorAll('dialog')) {
  if (typeof dialog.showModal === 'function' && typeof dialog.close === 'function') continue;
  dialog.classList.add('legacy-dialog');
  dialog.setAttribute('role','dialog');
  dialog.setAttribute('aria-modal','true');
  dialog.showModal = () => {
    dialog.open = true;
    dialog.setAttribute('open','');
    document.body.classList.add('legacy-modal');
    dialog.scrollTop = 0;
  };
  dialog.close = () => {
    if (!dialog.open) return;
    dialog.open = false;
    dialog.removeAttribute('open');
    document.body.classList.remove('legacy-modal');
    dialog.dispatchEvent(new Event('close'));
  };
}

const $ = selector => document.querySelector(selector);
const panel = $('#panel');
const cards = $('#cards');
const content = $('#content');

const services = {
  cat: { name: '上门喂猫', plan: '清洗食碗，按量添粮换水，清理猫砂。等猫咪主动靠近后再陪玩，离开前检查门窗并拍照反馈。' },
  dog: { name: '上门遛狗', plan: '检查胸背和牵引绳，按熟悉的路线散步，随手清理便便。回家擦爪、补水，记录活动情况。' }
};

// 每行依次为城市、商圈、昵称、照片、介绍、特长、评分、服务次数、距离、喂猫和遛狗单价、休息日。
let people = [
  ['上海','徐汇区','柚子姐姐','ginger','慢慢等，胆小的猫咪也会主动蹭过来。','擅长怕生猫',4.98,186,0.8,39,0,1],
  ['上海','静安区','阿木同学','walk','陪狗狗走熟悉的路，留点时间闻花草。','大犬经验',4.96,143,1.2,0,49,2],
  ['上海','长宁区','小满和豆包','white','养了两猫一狗，熟悉每只毛孩的小习惯。','多宠家庭',5,208,1.6,45,55,4],
  ['上海','黄浦区','奶糖不加糖','corgi','出门玩得尽兴，回家擦干净小爪子。','耐心陪伴',4.93,92,2.3,0,42,0],
  ['上海','徐汇区','饭团妈妈','lounge','把每餐吃了多少、喝了多少都记下来。','细致记录',4.99,245,1.9,35,0,5],
  ['上海','普陀区','可乐饲养员','dog','喜欢抓拍毛孩子们放松自在的瞬间。','宠物摄影',4.95,156,3.1,40,48,3],
  ['杭州','西湖区','栗子同学','sleep','让猫咪按自己的节奏，放松地吃饭午睡。','安静陪伴',4.97,67,1.1,36,0,2],
  ['杭州','拱墅区','冬冬','sunny','放慢脚步，陪年纪大的狗狗慢慢走。','老年犬照护',4.99,164,2.8,0,52,4],
  ['杭州','滨江区','橙子姐姐','kitten','陪玩、梳毛，照顾好家里的大小朋友。','多宠家庭',4.96,109,0.9,38,45,0],
  ['北京','海淀区','麦麦','tabby','从轻声打招呼开始，给猫咪一点空间。','擅长怕生猫',5,122,0.7,42,0,6],
  ['北京','东城区','球球哥哥','shiba','按狗狗的体力安排散步和休息时间。','小犬经验',4.91,85,2.4,0,43,1],
  ['北京','朝阳区','小圆和泡芙','retriever','上门前逐项确认，按家里的习惯照顾。','细致记录',4.98,215,1.7,39,50,4],
].map(([city,area,name,id,bio,tag,rating,count,km,cat,dog,off]) =>
  ({ city,area,name,id,bio,tag,rating,count,km,cat,dog,off }));
const cities = [...new Set([...people.map(p => p.city),'深圳'])];
const cityKey='paw-neighborhood.city';
let preferredCity='';
try{preferredCity=localStorage.getItem(cityKey)||'';}catch{}
if(preferredCity && preferredCity.length<=24 && !cities.includes(preferredCity))cities.push(preferredCity);
const find = id => people.find(p => p.id === id);
const state = { city: cities.includes(preferredCity)?preferredCity:cities[0], kind: 'all', date: '', sort: 'default' };
const html = value => String(value == null ? '' : value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
async function loadApprovedSitters() {
  if (location.hostname.endsWith('.github.io') || location.protocol==='file:') return;
  try {
    const response = await fetch('/api/sitters',{cache:'no-store'});
    if (!response.ok) return;
    const {items} = await response.json();
    people = items.map(p=>({...p,target:p.id,id:'live-'+p.id.slice(0,8),live:true,tag:p.creditLabel || '审核通过',
      cat:p.catPrice||0,dog:p.dogPrice||0,bio:p.experience})).concat(people.filter(p=>!p.live));
    for (const p of items) if (!cities.includes(p.city)) cities.push(p.city);
    loadFavorites();
    render();
    updateLikes();
  } catch { /* 首页仍可使用示例数据。 */ }
}
const guestKey = 'pudding.pet.favorites.v1';
let storageKey = guestKey;
const favorites = new Set();
function loadFavorites() {
  favorites.clear();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved)) saved.filter(find).forEach(id => favorites.add(id));
  } catch { /* 禁用存储时，本次打开仍可使用收藏。 */ }
}
loadFavorites();
window.addEventListener('pudding-account', event => {
  const key = event.detail ? guestKey + '.' + event.detail : guestKey;
  if (storageKey === key) return;
  if (panel.open && content.querySelector('[data-fav],.empty')) panel.close();
  storageKey = key;
  loadFavorites();
  updateLikes();
});

const icon = id => `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
const available = (p,date) => {
  if (!date) return true;
  const day = new Date(date+'T12:00:00').getDay();
  return p.live ? p.days.includes(day===0 || day===6 ? '周末' : '工作日') || p.days.includes('节假日') : day!==p.off;
};
const kinds = p => Object.keys(services).filter(key => p[key]);
const price = p => state.kind === 'all' ? Math.min(...kinds(p).map(k => p[k])) : p[state.kind];
const dateLabel = day => `${Number(day.slice(5,7))}月${Number(day.slice(8))}日`;
const offDay = p => '周' + '日一二三四五六'[p.off];
function dayString(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(),date.getMonth()+1,date.getDate()].map(n => String(n).padStart(2,'0')).join('-');
}

function meta(p) {
  if (p.live) return `<div class="meta live-meta"><strong>${p.creditScore == null?'信用分暂无':'信用分 '+Number(p.creditScore)+' · '+html(p.creditLabel||'')}</strong>
    <span>${p.avgRating == null?'暂无评分':Number(p.avgRating).toFixed(2)+' 分'} · ${p.reviewCount??0} 条评价</span>
    <span>完成 ${p.completedCount??0} 单${p.reliabilityRate == null ? '' : ' · 履约率 '+Number(p.reliabilityRate)+'%'}</span></div>`;
  return `<div class="meta"><span class="score" aria-label="评分 ${p.rating.toFixed(2)} 分">${icon('star').repeat(5)}${p.rating.toFixed(2)}</span>
    <span>服务 ${p.count} 次</span></div>`;
}

function tags(p) {
  return `<div class="tags">${kinds(p).map(k => `<span>${services[k].name}</span>`).join('')}<span class="special">${html(p.tag)}</span>${p.live?'':'<span>示例</span>'}</div>`;
}

function card(p, index) {
  const photo = p.live ? './images/logo.svg' : './images/' + p.id + '.jpg';
  return `<article class="card">
    <button type="button" class="photo" tabindex="-1" data-profile="${p.id}" aria-label="查看${html(p.name)}资料">
      <img src="${photo}" width="870" height="510" ${index > 2 ? 'loading="lazy"' : ''} alt="">
    </button>
    <button class="like" data-fav="${p.id}" aria-label="收藏${html(p.name)}" aria-pressed="${favorites.has(p.id)}">${icon('heart')}</button>
    <div class="info">
      <div class="row"><h3>${html(p.name)}</h3>
        <span class="distance">${icon('pin')}${html(p.area)} · ${p.live?'服务半径 '+p.radius:p.km} km</span>
      </div>
      ${meta(p)}
      ${p.live?`<div class="proof-tags"><span>${p.accepting===false?'休息中':'在线接单'}</span>${p.verification?'<span>✓ '+(p.verification==='online'?'线上实名已核验':'已当面核验')+'</span>':''}</div>`:''}
      <p class="blurb">${html(p.bio)}</p>
      ${tags(p)}
      ${p.live && p.tags?.length ? `<p class="credit-line">${p.tags.map(html).join(' · ')}</p>` : ''}
      <div class="row price-row">
        <span class="rate"><b><small>¥</small>${price(p)}</b> / 次${state.kind === 'all' && p.cat && p.dog ? '起' : ''}</span>
        <button class="visit" data-profile="${p.id}" aria-label="进入主页，${html(p.name)}">进入主页${icon('arrow')}</button>
      </div>
    </div>
  </article>`;
}

const samples=[
  ['cafe','橘子负责发牌，偶尔赖账','上海','徐汇区','ginger','桌游 · 手冲咖啡',2990],
  ['cafe','窗边留了一个猫位','杭州','西湖区','white','阅读 · 茶饮',0],
  ['cafe','和奶盖一起拉花','北京','朝阳区','tabby','手冲咖啡 · 猫玩具',3900],
  ['stay','有阳光的猫咪单间','上海','长宁区','sleep','独立房间 · 每日照片',5800],
  ['stay','小短腿的散步假期','杭州','拱墅区','corgi','遛狗 · 视频报平安',7900],
  ['stay','晚安，毛孩子','北京','海淀区','lounge','每日照片 · 夜间陪伴',6800]
].map(([kind,title,city,area,img,service,cents],i)=>({kind,id:'demo-'+i,demo:true,img:'./images/'+img+'.jpg',
  details:{title,city,area,services:[service],plans:[{cents}]}}));
let homes=[],keyphrase='',directoryFailed=false;
const searchField=$('#local-search input');
const matches=values=>!keyphrase||values.join(' ').toLowerCase().includes(keyphrase);
function localCard(h){
  const d=h.details,stay=h.kind==='stay',plan=d.plans.reduce((a,b)=>a.cents<b.cents?a:b);
  const image=h.img||(h.photo?'/api/homes/cover?id='+h.id+'&v='+h.version:'./images/'+(stay?'stay-pup':'coffee-cat')+'.svg');
  return `<a href="./homes.html#visit/${html(h.id)}" class="local-place">
    <img src="${html(image)}" alt=""><div>
    <small>${stay?'家庭寄宿':'去我家撸猫'} · ${html(d.area)}${h.demo?' <em>示例</em>':''}</small>
    <h3>${html(d.title)}</h3><p>${html(d.services.slice(0,3).join(' · '))}</p>
    <strong>${plan.cents?'¥'+plan.cents/100+(stay?' / 只 / 晚':plan.exclusive?' / 包场':' / 人'):'免费'}${d.plans.length>1?'起':''}</strong></div></a>`;
}
function renderHomes(sitterCount){
  const results=['stay','cafe'].flatMap(k=>{
    const local=homes.filter(h=>h.kind===k&&h.details.city===state.city);
    return local.length?local:samples.filter(h=>h.kind===k&&h.details.city===state.city);
  }).filter(({kind,details:d})=>matches([d.city,d.area,d.title,d.services.join(' '),kind==='stay'?'家庭寄宿':'家庭猫咖 去我家撸猫']));
  $('#local-homes').innerHTML=results.slice(0,keyphrase?12:4).map(localCard).join('')||
    '<div class="local-empty">暂无符合条件的家庭 · <button data-publish>发布服务</button>　<a href="./homes.html#stay">浏览其他城区 →</a></div>';
  const publish=$('#local-homes [data-publish]');
  if(publish)publish.onclick=()=>$('nav [data-publish]').click();
  $('#local-status').textContent=(directoryFailed?'家庭服务未能全部加载。':'')+
    (keyphrase?`${state.city} · 找到 ${results.length} 个家庭和 ${sitterCount} 位喂养师（含标注的示例）`:'');
  $('#discover-title span').textContent=state.city;
}
async function loadHomes(){
  if(location.hostname.endsWith('.github.io')||location.protocol==='file:')return;
  const results=await Promise.allSettled(['stay','cafe'].map(async k=>{
    const response=await fetch('/api/homes?kind='+k,{cache:'no-store'});
    if(!response.ok)throw Error();
    return (await response.json()).items;
  }));
  homes=results.flatMap(r=>r.value||[]);
  directoryFailed=results.some(r=>r.status==='rejected');
  for(const {details} of homes)if(!cities.includes(details.city))cities.push(details.city);
  render();
}
searchField.oninput=()=>{keyphrase=searchField.value.trim().toLowerCase();render();};
$('#local-search').onsubmit=e=>{
  e.preventDefault();searchField.blur();searchField.oninput();
  if(!$('#local-homes .local-place') && $('#cards .card'))$('#sitters').scrollIntoView();
  else $('#discover').scrollIntoView();
};
function render() {
  $('#city span').textContent = state.city;
  document.querySelectorAll('.types button').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.kind === state.kind));
  });
  $('#when span').textContent = state.date ? dateLabel(state.date) : '服务日期';
  $('#when').classList.toggle('active', !!state.date);
  const select = $('#sort');
  select.value = state.sort;
  $('.filters label span').textContent = select.selectedOptions[0].textContent;
  const local=people.filter(p=>p.city===state.city);
  const list = local.filter(p => (!local.some(q=>q.live)||p.live) && (state.kind === 'all' || p[state.kind]) && available(p,state.date) &&
    matches([p.city,p.area,p.name,p.bio,p.tag,...kinds(p).map(k=>services[k].name)]));
  renderHomes(list.length);
  const sorts = {
    favorite: (a,b) => Number(favorites.has(b.id))-Number(favorites.has(a.id)) || Number(!!b.live)-Number(!!a.live) ||
      (b.avgRating ?? b.rating ?? 0) - (a.avgRating ?? a.rating ?? 0) || (b.completedCount ?? b.count ?? 0) - (a.completedCount ?? a.count ?? 0),
    rating: (a,b) => Number(!!b.live)-Number(!!a.live) || (b.avgRating ?? b.rating ?? 0) - (a.avgRating ?? a.rating ?? 0),
    credit: (a,b) => (b.creditScore ?? -1) - (a.creditScore ?? -1),
    distance: (a,b) => (a.live ? Infinity : a.km) - (b.live ? Infinity : b.km),
    price: (a,b) => price(a) - price(b)
  };
  if (sorts[state.sort]) list.sort(sorts[state.sort]);
  $('.section-head .notice').textContent = list.some(p=>p.live)?'已审核':list.length?'示例资料':'暂无匹配';
  cards.innerHTML = list.map(card).join('') || '<div class="empty"><p>没有匹配的喂养师</p><button class="secondary" data-clear-all>重置筛选</button>　<a href="#new-request">发布照护需求 →</a></div>';
}

function openPanel(title, html) {
  $('#panel-title').textContent = title;
  content.innerHTML = html;
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
  $('#panel .dismiss').focus({preventScroll: true});
}

let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 1800);
}

function updateLikes() {
  const saved = $('#saved');
  if (saved) {
    saved.querySelector('b').hidden = favorites.size === 0;
    saved.querySelector('b').textContent = favorites.size;
  }
  document.querySelectorAll('[data-fav]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(favorites.has(btn.dataset.fav)));
  });
}

function showSaved() {
  const entries = [...favorites].map(id => {
    const p = find(id);
    return `<div class="entry"><button data-profile="${p.id}"><img src="${p.live ? './images/logo.svg' : './images/' + p.id + '.jpg'}" alt="">
      <span>${html(p.name)}<small>${html(p.city)} · ${html(p.area)}</small></span></button>
      <button data-fav="${p.id}" aria-label="移除${html(p.name)}">移除</button></div>`;
  }).join('');
  openPanel('我的收藏', entries || '<p class="empty">点击喂养师照片上的爱心，就能收藏到这里。</p><button class="primary" data-browse>去找喂养师</button>');
}

function sitterBanner(p) {
  return `<div class="neighbour-bio">
    <img src="./images/order-${p.avatar==='dog'||(!p.cat&&p.dog)?'dog':'cat'}.svg" alt="">
    <div><strong>${html(p.city)} · ${html(p.area)}</strong><small>服务半径 ${Number(p.radius)||'—'} 公里 · ${p.accepting===false?'休息中':'在线接单'}</small>
      <div class="proof-tags"><span>✓ 喂养师审核通过</span>${p.verification?`<span>✓ ${p.verification==='online'?'线上实名已核验':'已当面核验'}</span>`:''}</div>
    </div>
  </div>`;
}
function repeatRate(h){
  return !h?'—':h.families?Math.round(100*h.repeatFamilies/h.families)+'%':'待积累';
}
function caseHistory(h){
  const rate=repeatRate(h);
  return `<div class="repeat-metric"><div><strong>${rate}</strong> 家庭复购率</div>
      <span>${h.families} 个家庭中，${h.repeatFamilies} 个完成过至少 2 单</span></div>
    <h3>近期服务案例</h3>
    ${h.cases.length?h.cases.map(c=>`<div class="real-case">
      <img src="./images/order-${c.service==='dog'?'dog':'cat'}.svg" alt="">
      <div><strong>${services[c.service].name} · ${c.visits} 次上门</strong>
        <small>${c.checkins} 次打卡 · ${c.records} 条照护记录</small></div><b>已完成</b></div>`).join(''):
      '<p>还没有完成的服务。可以先聊聊养宠经验和照护习惯。</p>'}`;
}
async function loadSitterProfile(id,box){
  try {
    const response=await fetch('/api/sitters?target='+encodeURIComponent(id),{cache:'no-store'});
    if(!response.ok)throw new Error();
    const {items}=await response.json(),item=items[0];
    if(!box.isConnected||!panel.open)return;
    if(!item || item.id!==id)throw new Error();
    if(box.id==='sitter-loading') {
      showProfile({...item,live:true,id:'live-'+id.slice(0,8),target:id,tag:item.creditLabel,cat:item.catPrice,dog:item.dogPrice,bio:item.experience},item.history);
    } else {
      const banner=content.querySelector('.neighbour-bio');
      if(banner)banner.outerHTML=sitterBanner({...item,cat:item.catPrice,dog:item.dogPrice});
      content.querySelector('#sitter-repeat').textContent=repeatRate(item.history);
      box.innerHTML=caseHistory(item.history);
    }
  } catch {
    if(box.isConnected)box.textContent='服务资料暂时无法读取，请稍后再试。';
  }
}
function showSitterById(id){
  const p=people.find(item=>item.target===id);
  if(p)return showProfile(p);
  openPanel('喂养师主页','<div id="sitter-loading">正在加载服务资料…</div>');
  loadSitterProfile(id,$('#sitter-loading'));
}
function showProfile(p,history) {
  const photo = p.live ? './images/logo.svg' : './images/' + p.id + '.jpg';
  openPanel(p.name, `
    ${p.live ? sitterBanner(p) :
      `<img class="dialog-pic" src="${photo}" alt="">
      <div class="row">${meta(p)}<span class="distance">${html(p.city)} · ${html(p.area)}</span></div>`}
    ${p.live?`<a class="consult-link" href="#consult/${html(p.target)}">${icon('bubble')}先聊聊<span>问档期、问价格 ${icon('arrow')}</span></a>`:''}
    ${p.live?`<section class="sitter-performance"><h3>服务表现</h3><div class="performance-grid"><div><strong>${p.creditScore == null ? '—' : Number(p.creditScore)}</strong><span>${html(p.creditLabel||'信用分')}</span></div><div><strong>${p.avgRating == null ? '—' : Number(p.avgRating).toFixed(2)}</strong><span>均分 · ${p.reviewCount||0} 条</span></div><div><strong>${p.completedCount??0}</strong><span>完成订单</span></div><div><strong>${p.serviceCount??p.completedCount??0}</strong><span>累计接单</span></div><div><strong>${p.reliabilityRate == null ? '待积累' : Number(p.reliabilityRate)+'%'}</strong><span>履约表现</span></div><div><strong id="sitter-repeat">${repeatRate(history)}</strong><span>家庭复购率</span></div></div>${p.tags?.length?`<p class="performance-tags">常见评价　${p.tags.map(html).join(' · ')}</p>`:'<p class="performance-note">完成服务后，主人评价会逐步形成公开表现。</p>'}</section>`:''}
    ${p.live?'<h3>我的照护经验</h3>':''}<p>${html(p.bio)}</p>${tags(p)}
    ${kinds(p).map(k => `<h3>${services[k].name} · ¥${p[k]} / 次</h3><p>${services[k].plan}</p>`).join('')}
    ${p.live ? `<p>可服务时间 · ${html(p.days.join('、'))} · ${html(p.times.join('、'))}</p>
      <div id="case-history">${history?caseHistory(history):'正在加载服务案例…'}</div>` : ''}
    ${p.live?'<div id="sitter-reviews"></div>':''}
    <p class="tips">${p.live?'每次约 30 分钟。实际档期以接单确认为准，发布的需求对同城匹配的喂养师可见。':'这是示例资料，可预览服务流程。'}</p>
    <div class="panel-actions"><button class="secondary" data-fav="${p.id}" aria-pressed="${favorites.has(p.id)}">${favorites.has(p.id) ? '已收藏' : '收藏'}</button>
    ${p.live?'<a class="primary" href="#new-request">发布照护需求</a>':`<button class="primary" data-plan="${p.id}">预约预览${icon('arrow')}</button>`}</div>`);
  if(p.live){
    window.neighborhood?.reviews($('#sitter-reviews'),p.target);
    if(!history)loadSitterProfile(p.target,$('#case-history'));
  }
}

function dateField(date) {
  return `<label for="date">服务日期</label><input type="date" id="date" min="${dayString()}" max="${dayString(60)}" required value="${date}">`;
}

function chooseDate() {
  openPanel('选择服务日期', `
    <form id="date-filter">
      <p>查看未来 60 天内可提供服务的喂养师。</p>
      ${dateField(state.date || dayString())}
      <div class="panel-actions"><button type="button" class="secondary" data-reset>不限日期</button>
        <button class="primary">确认日期</button></div>
    </form>`);
  $('#date-filter').onsubmit = event => {
    event.preventDefault();
    state.date = $('#date').value;
    panel.close();
    render();
  };
}

function plan(p, preset = {}) {
  const selected = preset.kind || (p[state.kind] ? state.kind : kinds(p)[0]);
  const date = preset.date || state.date || dayString();
  const times = ['上午 08:00–11:00','午后 13:00–16:00','傍晚 17:00–20:00'];
  openPanel('预约预览', `
    <form id="preview">
      <p>${html(p.name)} · ${html(p.city)}${html(p.area)} · 每次 30 分钟</p>
      <label for="service">服务项目</label>
      <select id="service">${kinds(p).map(k => `<option value="${k}">${services[k].name}</option>`).join('')}</select>
      ${dateField(date)}
      <label for="slot">上门时段</label>
      <select id="slot">${times.map(t => `<option>${t}</option>`).join('')}</select>
      <div class="row">预估费用<span class="rate"><b id="amount"></b> / 次</span></div>
      <p class="tips" id="availability" aria-live="polite"></p>
      <button class="primary" type="submit">查看预约清单</button>
    </form>`);
  $('#service').value = selected;
  $('#slot').value = preset.time || times[0];
  function quote() {
    const day = $('#date').value;
    const free = available(p, day);
    $('#amount').textContent = '¥' + p[$('#service').value];
    $('#availability').textContent = free ? '仅预览，不提交订单或扣费。' : `${html(p.name)}每${offDay(p)}休息，请改选其他日期。`;
    $('#preview button').disabled = !free;
  }
  $('#preview').oninput = quote;
  $('#preview').onchange = quote;
  quote();
  $('#preview').onsubmit = event => {
    event.preventDefault();
    const kind = $('#service').value;
    const date = $('#date').value;
    const time = times[$('#slot').selectedIndex];
    if (!available(p,date)) return;
    openPanel('预约清单', `
      <p>${html(p.city)} · ${html(p.area)} · ${html(p.name)}</p>
      <h3>${services[kind].name} · 30 分钟 · ¥${p[kind]}</h3>
      <p class="detail">${date.split('-').join(' / ')}　${time}</p>
      <p>${services[kind].plan}</p>
      <p class="tips">这是演示清单，未提交订单，也不会安排上门。</p>
      <div class="panel-actions"><button class="secondary" id="edit">修改</button>
        <button class="primary" data-close>完成预览</button></div>`);
    $('#edit').onclick = () => plan(p, {kind,date,time});
  };
}

function guide() {
  openPanel('服务指南', `
    <p>每次上门约 30 分钟，费用按喂养师和服务类型计算。</p>
    <h3>上门喂猫</h3><p>${services.cat.plan}</p>
    <h3>上门遛狗</h3><p>${services.dog.plan}</p>
    <h3>如何预约</h3>
    <p>在「照护需求」里选择宠物，发布日期、区域和预算。确认喂养师后，在订单详情里沟通上门安排、查看照护照片，并在服务结束后确认完成。</p>
    <p class="tips">到消息中心查看聊天、订单和审核结果。示例资料仅供预览，本站暂不支持在线支付。</p>
    <button class="primary" data-browse>去找喂养师</button>`);
}

function initActivityWall() {
  const wall = $('.activity-wall');
  if (!wall) return;
  const ticker = wall.querySelector('.activity-ticker');
  const count = wall.querySelector('[data-activity-count]');
  const prev = wall.querySelector('[data-activity-prev]');
  const next = wall.querySelector('[data-activity-next]');
  const toggle = wall.querySelector('[data-activity-toggle]');
  if (!ticker || !count || !prev || !next || !toggle) return;
  let items = [], index = 0, paused = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const labels = {cat:'上门喂猫',dog:'上门遛狗',stay:'家庭寄宿',cafe:'去我家撸猫'};
  const renderActivity = () => {
    if (!items.length) {
      ticker.innerHTML = '<p class="activity-empty">暂时还没有公开评价，完成订单后可申请匿名展示。</p>';
      count.textContent = '0 / 0';
      prev.disabled = next.disabled = toggle.disabled = true;
      return;
    }
    const item = items[index];
    const rating = item.rating ? ` · ${item.rating} 星` : '';
    ticker.innerHTML = `<article class="activity-item"><span class="activity-avatar">${html((item.title || '爪').slice(0,1))}</span><div><p><b>匿名评价</b><span>${html(labels[item.kind] || '宠物服务')}${rating}</span></p><blockquote>${html(item.body)}</blockquote><small>${html(item.title || '爪邻里订单')} · 已审核公开</small></div></article>`;
    count.textContent = `${index + 1} / ${items.length}`;
    prev.disabled = next.disabled = items.length < 2;
    toggle.disabled = false;
    toggle.textContent = paused ? '播放' : '暂停';
    toggle.setAttribute('aria-label', paused ? '播放评价轮播' : '暂停评价轮播');
  };
  const move = delta => { if (!items.length) return; index = (index + items.length + delta) % items.length; renderActivity(); };
  prev.onclick = () => { paused = true; move(-1); };
  next.onclick = () => { paused = true; move(1); };
  toggle.onclick = () => { paused = !paused; renderActivity(); };
  renderActivity();
  setInterval(() => {
    if (!paused && !document.hidden && !wall.matches(':hover') && items.length > 1) move(1);
  }, 5200);
  const status = wall.querySelector('[data-activity-status]');
  fetch('/api/public-stats', {cache:'no-store'}).then(response => {
    if (!response.ok) throw Error();
    return response.json();
  }).then(result => {
    const stats = result.stats || {};
    wall.querySelector('[data-demo-stat="pets"]').textContent = Number(stats.servedPets || 0).toLocaleString('zh-CN');
    wall.querySelector('[data-demo-stat="orders"]').textContent = Number(stats.completedOrders || 0).toLocaleString('zh-CN');
    wall.querySelector('[data-demo-stat="reviews"]').textContent = Number(stats.totalApprovedReviews || 0).toLocaleString('zh-CN');
    items = Array.isArray(result.reviews) ? result.reviews.filter(item => item.body) : [];
    index = 0;
    if (status) status.textContent = '实时数据';
    renderActivity();
  }).catch(() => {
    if (status) status.textContent = '统计暂不可用';
    ticker.innerHTML = '<p class="activity-empty">暂时无法读取实时数据，请稍后刷新。</p>';
    count.textContent = '—';
  });
}

$('#guide').onclick = guide;
$('#steps').onclick = guide;
window.pawNeighborhoodFavorites = showSaved;
if ($('#saved')) $('#saved').onclick = showSaved;
$('#when').onclick = chooseDate;
$('#sort').onchange = event => {
  state.sort = event.target.value;
  render();
};
$('#city').onclick = () => openPanel('切换城市', `
  <p>选择要查看的服务城市。</p>
  <div class="locations">${cities.map(c => `<button data-city="${html(c)}" aria-pressed="${c === state.city}">${html(c)}</button>`).join('')}</div>`);
$('#panel .dismiss').onclick = () => panel.close();
panel.addEventListener('click', event => {
  if (event.target !== panel) return;
  const box = panel.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) panel.close();
});

document.addEventListener('click', event => {
  const btn = event.target.closest('button');
  if (!btn) return;
  const data = btn.dataset;
  if (data.kind) {
    if(btn.closest('.hero'))keyphrase=searchField.value='';
    state.kind = data.kind;
    render();
    if (btn.closest('.hero')) $('#sitters').scrollIntoView();
  } else if (data.city) {
    state.city = data.city;
    try{localStorage.setItem(cityKey,state.city);}catch{}
    keyphrase=searchField.value='';
    panel.close();
    render();
    toast(`已切换至${state.city}`);
  } else if ('clearAll' in data){
    keyphrase=searchField.value=state.date='';
    state.kind='all';render();
  } else if ('reset' in data) {
    state.date = '';
    if (panel.open) panel.close();
    render();
  } else if (data.sitterHome) {
    showSitterById(data.sitterHome);
  } else if (data.profile) {
    showProfile(find(data.profile));
  } else if (data.plan) {
    plan(find(data.plan));
  } else if (data.fav) {
    const id = data.fav;
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    try { localStorage.setItem(storageKey, JSON.stringify([...favorites])); } catch {}
    updateLikes();
    if (btn.closest('.entry')) showSaved();
    else if (panel.open) btn.textContent = favorites.has(id) ? '已收藏' : '收藏';
    else toast(favorites.has(id) ? '已加入我的收藏' : '已取消收藏');
  } else if ('browse' in data) {
    panel.close();
    if ($('#top').hidden) location.hash = '#sitters';
    else $('#sitters').scrollIntoView();
  } else if ('close' in data) {
    panel.close();
  }
});

render();
updateLikes();
initActivityWall();
loadApprovedSitters();
loadHomes();
