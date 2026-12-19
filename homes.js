'use strict';
(() => {
  const page=document.querySelector('#page');
  const $=s=>document.querySelector(s);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clock=()=>new Date(Date.now()+28800000).toISOString();
  const day=(n=0,date=clock().slice(0,10))=>new Date(Date.parse(date)+86400000*n).toISOString().slice(0,10);
  const short=s=>s.slice(5).replace('-','月')+'日';
  const cash=n=>n?'¥'+(n/100).toFixed(2).replace(/\.?0+$/,''):'免费';
  const labels={safety:'安全保障中心',cafe:'去我家撸猫',stay:'家庭寄宿',cat:'猫咪',dog:'狗狗',other:'其他',approved:'开放中',paused:'已暂停',pending:'待确认',confirmed:'已确认',cancelled:'已取消',declined:'未接待',completed:'已完成',rejected:'未通过'};
  const opts={cafe:['手冲咖啡','桌游','零食','茶饮','投影','拍照','猫玩具','安静阅读','游戏机'],stay:['独立房间','封窗防逃','遛狗','每日照片','视频报平安','可喂药','接送','夜间陪伴']};
  const stayFacilities=['空调','电梯','宠物活动区','独立猫砂区','附近有公园','无烟家庭'];
  const stayPreferences=['接受幼宠','接受老年宠物','接受未绝育宠物','接受大型犬','接受需喂药宠物'];
  const cityList=['深圳','上海','杭州','北京'];
  const cityRegions={
    '深圳':['南山区','福田区','罗湖区','宝安区','龙岗区','龙华区','盐田区','坪山区','光明区','大鹏新区'],
    '上海':['徐汇区','静安区','长宁区','黄浦区','普陀区','虹口区','杨浦区','浦东新区','闵行区','宝山区','嘉定区','金山区','松江区','青浦区','奉贤区','崇明区'],
    '杭州':['西湖区','拱墅区','上城区','滨江区','萧山区','余杭区','临平区','钱塘区','富阳区','临安区'],
    '北京':['海淀区','朝阳区','东城区','西城区','丰台区','石景山区','通州区','顺义区','昌平区','大兴区','房山区','门头沟区','怀柔区','平谷区','密云区','延庆区']
  };
  const cityOptions=(selected='')=>{
    const values=selected&&!cityList.includes(selected)?[selected,...cityList]:cityList;
    return `<option value="">请选择城市</option>${values.map(city=>`<option value="${esc(city)}" ${city===selected?'selected':''}>${esc(city)}</option>`).join('')}`;
  };
  const citySelect=(name,label,selected='')=>`<label>${label}<select name="${name}" required>${cityOptions(selected)}</select></label>`;
  const areaSelect=(name,label,city,selected='')=>`<label>${label}<select name="${name}" required>${(cityRegions[city]||[]).concat(selected&&!cityRegions[city]?.includes(selected)?[selected]:[]).map(area=>`<option value="${esc(area)}" ${area===selected?'selected':''}>${esc(area)}</option>`).join('')}</select></label>`;
  const art=k=>'./images/'+(k==='stay'?'stay-pup':'coffee-cat')+'.svg';
  const nameOf=k=>k==='stay'?'发布寄宿家庭':'开放我家撸猫';
  const login=()=> './login.html?page=homes&next='+encodeURIComponent(location.hash||'#cafe');
  const back=(where,text)=>`<a class="back" href="#${where}">← ${text}</a>`;
  const btn=(text,href,style='btn')=>`<a class="${style}" href="${esc(href)}">${esc(text)}</a>`;
  const tags=values=>`<div class="tags">${values.map(s=>`<span>${esc(s)}</span>`).join('')}</div>`;
  const price=(p,cafe)=>cash(p.cents)+(p.cents?(cafe?p.exclusive?' / 包场':' / 人':' / 只 / 晚'):'');
  const petsText=p=>[p.name,p.breed||labels[p.species],p.character].filter(Boolean).join(' · ');
  const range=d=>short(d.start)+(d.start===d.end?'':' – '+short(d.end));
  const photo=r=>r.cover|| (r.photo?'/api/homes/cover?id='+r.id+'&v='+r.version:art(r.kind));
  const msg=text=>{const t=$('#toast');t.textContent=text;t.hidden=false;clearTimeout(t.timer);t.timer=setTimeout(()=>t.hidden=true,3600);};
  let user=null,rev=0,timer;
  const preview=location.hostname.endsWith('.github.io')||location.protocol==='file:';
  if (preview) { location.replace('https://pudding-pet.pudding-pet.workers.dev/homes.html'+location.hash); return; }
  async function api(path,body) {
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),18000);
    try {
      const r=await fetch('/api/'+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',signal:controller.signal,
        headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify({...body,accountId:user?.id}):undefined});
      const data=await r.json();
      if (r.status===401) { page.replaceChildren();location.assign(login()); }
      if (!r.ok) throw new Error(data.message||'请求失败，请重试。');
      if (data.accountId && data.accountId!==user?.id) throw new Error('账号已变化，请刷新。');
      return data;
    } finally { clearTimeout(timeout); }
  }
  function bind(form,work) {
    form.onsubmit=async e=>{
      e.preventDefault();
      const send=form.querySelector('[type=submit]'),error=form.querySelector('[role=alert]');
      if (send.disabled) return;
      send.disabled=true;error.textContent='';
      try { await work(new FormData(form)); }
      catch(err){ error.textContent=err.message; error.scrollIntoView({block:'nearest'}); }
      finally{send.disabled=false;}
    };
  }

  const demo=[
    ['cafe','橘子负责发牌，偶尔赖账','上海','徐汇区','ginger',['桌游','手冲咖啡','零食'],2990,
      '橘子喜欢坐在牌堆上，花生负责巡桌。第一局先和它们打招呼，再来一场轻松的桌游。',['橘子','花生','年糕']],
    ['cafe','窗边留了一个猫位','杭州','西湖区','white',['安静阅读','茶饮','拍照'],0,
      '带一本没读完的书来吧。阳光透过纱帘时，白桃通常会来陪你翻几页。',['白桃','阿布']],
    ['cafe','和奶盖一起拉花','北京','朝阳区','tabby',['手冲咖啡','猫玩具','拍照'],3900,
      '喝一杯热拿铁，看看奶盖能不能认出自己。猫咪午睡时，请让它自然醒。',['奶盖','可可']],
    ['stay','有阳光的猫咪单间','上海','长宁区','sleep',['独立房间','封窗防逃','每日照片'],5800,
      '南向小房间只接待一个家庭，备有独立猫砂盆和躲藏箱。请带上熟悉的小毯子。',['cat']],
    ['stay','小短腿的散步假期','杭州','拱墅区','corgi',['遛狗','视频报平安','夜间陪伴'],7900,
      '家附近有安静的林间步道，早晚各遛一次。出门全程牵引，回家擦脚梳毛。',['dog']],
    ['stay','晚安，毛孩子','北京','海淀区','lounge',['每日照片','夜间陪伴','接送'],6800,
      '有人居家办公，白天也能陪伴。猫狗分区，每晚记录进食和活动。',['cat','dog']]
  ].map(([kind,title,city,area,img,services,cents,intro,values],i)=>{
    const cafe=kind==='cafe';
    return {kind,id:'demo-'+i,demo:true,cover:'./images/'+img+'.jpg',places:[],details:{
      title,city,area,services,intro,start:day(1),end:day(14),capacity:cafe?4:2,
      plans:[{name:cafe?'一起玩一场':'安心过夜',cents},...(cafe&&cents?[{name:'好友包场',exclusive:true,cents:cents*3}]:[])],
      accepted:cafe?[]:values,slots:cafe?['13:30-16:00','16:30-19:00']:[],
      animals:cafe?values.map((name,j)=>({name,species:'cat',breed:['田园猫','英短','布偶'][j],character:['喜欢蹭手心','慢热，爱追羽毛','只可远观'][j]})):[],
      rules:cafe?'请勿强抱、追逐或自行投喂。请穿袜子，不带其他宠物到访。':'请自备主粮，提前沟通作息和过敏情况。',
      care:'需完成基础免疫和驱虫。接待前确认健康情况，分区照护。'
    }};
  });
  function card(r) {
    const d=r.details,cafe=r.kind==='cafe',p=d.plans.reduce((a,b)=>b.cents<a.cents?b:a);
    return `<a class="card" href="#visit/${r.id}">
      <div class="image"><img loading="lazy" alt="" src="${esc(photo(r))}"><small>${r.demo?'示例 · 可试算':r.score?'★ '+r.score:'新开放'}</small></div>
      <div class="pad"><div class="meta">${esc(d.city)} · ${esc(d.area)}　 ${range(d)}</div>
      <h3>${esc(d.title)}</h3><p>${cafe?esc(d.animals.slice(0,3).map(p=>p.name).join('、'))+' 等 '+d.animals.length+' 只猫':d.accepted.map(k=>labels[k]).join(' / ')+' · 最多 '+d.capacity+' 只'}</p>
      ${!cafe&&[d.space,d.presence,d.otherPets].filter(Boolean).length?tags([d.space,d.presence,d.otherPets].filter(Boolean)):''}
      ${tags(d.services.slice(0,4))}<div class="line"><b>${price(p,cafe)}${d.plans.length>1?' 起':''}</b><strong>${cafe?'看场次':'看档期'} →</strong></div></div></a>`;
  }
  function directory(kind,items) {
    const cafe=kind==='cafe',samples=demo.filter(r=>r.kind===kind);
    const rows=items.length?items:samples;
    page.innerHTML=`<section class="hero">
      <div><small>${cafe?'爪邻里猫友会　/　家庭猫咖':'爪邻里安心住　/　按晚预约'}</small>
      <h1>${cafe?'去我家撸猫':'家庭寄宿'}</h1>
      <p>${cafe?'桌游少一位？猫已经占好了座。':'给毛孩子挑一个能安心睡着的家。'}</p>
      <div class="actions">${btn(nameOf(kind)+' ＋','#new/'+kind)}
      ${cafe?'<button class="ghost" id="lucky">抽一只今日猫友 ↗</button>':''}</div></div>
      <img src="${art(kind)}" alt=""></section>
      <div class="filters"><select id="city" aria-label="城市"><option value="">全部城市</option>${[...new Set(rows.map(r=>r.details.city))].map(c=>`<option>${esc(c)}</option>`).join('')}</select>
      <label>${cafe?'到访':'入住'} <input id="date" type="date" min="${day()}" max="${day(180)}"></label>
      <select id="feature" aria-label="偏好"><option value="">${cafe?'想玩什么':'宠物类型'}</option>${(cafe?[...new Set(rows.flatMap(r=>r.details.services)),'免费']:['猫咪','狗狗']).map(s=>`<option>${esc(s)}</option>`).join('')}</select>
      <button id="clear">重置</button></div>
      <div class="heading"><h2>${cafe?'去哪儿吸猫':'找个度假小窝'}</h2><span id="count"></span></div>
      ${items.length?'':'<p class="tip">还没有开放的家庭。先逛逛示例，试算费用，或成为第一位房主。</p>'}
      <div class="grid" id="cards"></div>`;
    let visible;
    function filter(){
      const city=$('#city').value,when=$('#date').value,f=$('#feature').value;
      visible=rows.filter(({details:d,closedDays=[]})=>(!city||city===d.city)&&(!when||(when>=d.start&&(cafe?when<=d.end:when<d.end)&&!closedDays.includes(when)))&&
        (!f||(cafe?(f==='免费'?d.plans.some(p=>!p.cents):d.services.includes(f)):d.accepted.some(k=>labels[k]===f))));
      $('#count').textContent=visible.length+' 家'+(items.length?'':'示例');
      $('#cards').innerHTML=visible.map(card).join('')||'<p>暂时没有符合条件的家庭，换个日期或偏好试试。</p>';
    }
    page.querySelectorAll('input,select').forEach(el=>el.onchange=filter);
    $('#clear').onclick=()=>directory(kind,items);
    $('#cards').onclick=e=>{ if(e.target.closest('a')) selectedDate=$('#date').value; };
    if(cafe) $('#lucky').onclick=()=>{
      if(!visible.length) return msg('先放宽筛选条件吧');
      const r=visible[Math.floor(Math.random()*visible.length)],cats=r.details.animals;
      const cat=cats[Math.floor(Math.random()*cats.length)];
      selectedDate=$('#date').value;
      location.hash='visit/'+r.id;
      msg('抽到了「'+cat.name+'」！'+(cat.character||'先让它闻闻你的手吧'));
    };
    filter();
  }
  let selectedDate='';
  const petChoices=(pets,chosen=[])=>pets.length?`<div class="checks">${pets.map(p=>`<label><input name="petIds" type="checkbox" value="${p.id}" ${chosen.some(a=>a.name===p.name&&a.species===p.species)?'checked':''}>${esc(p.name)} · ${labels[p.species]}</label>`).join('')}</div>`:'<p class="tip">暂无匹配的宠物档案。<a href="./#pets">去添加宠物 →</a></p>';
  function visit(r,pets) {
    const d=r.details,cafe=r.kind==='cafe',closedDays=new Set(r.closedDays||[]),min=d.start>day()?d.start:day(),max=cafe?d.end:day(-1,d.end);
    const start=selectedDate>=min&&selectedDate<=max?selectedDate:min;
    selectedDate='';
    const readOnly=r.demo||!user;
    page.innerHTML=back(r.kind,labels[r.kind])+`<div class="split">
      <article class="box story"><img class="cover" src="${esc(photo(r))}" alt="">
        <div class="pad"><div class="meta">${esc(d.city)} · ${esc(d.area)}　${r.demo?'示例家庭':r.reviews?'★ '+r.score+' · '+r.reviews+' 条评分':'新开放'}</div>
        <h1>${esc(d.title)}</h1>${r.demo?'':'<a href="#safety">✓ 房主已面核 · 场地资料已审核</a>'}<p>${esc(d.intro)}</p>${tags(d.services)}
        ${!cafe?`<h2>可接待${d.accepted.map(k=>labels[k]).join('、')}</h2><p>${esc(d.care)}</p>${[d.space,d.presence,d.household,d.otherPets].filter(Boolean).length?`<h2>住家与照护条件</h2><div class="stay-facts">${[d.space,d.presence,d.household,d.otherPets].filter(Boolean).map(x=>`<span>${esc(x)}</span>`).join('')}</div>`:''}${d.facilities?.length?`<p><strong>环境设施</strong>　${d.facilities.map(esc).join(' · ')}</p>`:''}${d.preferences?.length?`<p><strong>接待偏好</strong>　${d.preferences.map(esc).join(' · ')}</p>`:''}${d.emergency?`<p><strong>异常处理</strong>　${esc(d.emergency)}</p>`:''}`:''}
        ${d.animals.length?`<h2>${cafe?'今天谁来迎宾':'家里的原住民'}</h2><div class="animals">${d.animals.map((p,i)=>`<div><img src="./images/${p.species==='dog'?'stay-pup':'coffee-cat'}.svg" alt=""><div><strong>${esc(p.name)}</strong> · ${esc(p.breed||labels[p.species])}<p>${esc(p.character||'请先征得房主同意再互动')}</p></div></div>`).join('')}</div>`:''}
        <h2>${cafe?'和猫咪的约定':'入住约定'}</h2><p>${esc(d.rules)}</p>
        ${!cafe?creditLine(r.hostCredit):''}
        <div id="visitor-reviews"></div>
        <p class="tip">预约确认后才向预约人显示详细住址。资料审核不等于资质认证。请先核对环境、健康情况和接待安排，留意宠物过敏与抓咬风险。</p></div></article>
      <form class="box pad" id="reserve"><h2>${cafe?'挑一场猫咪聚会':'安排入住'}</h2>
       <p>${range(d)} · ${cafe?'每场最多 '+d.capacity+' 人':'每晚最多 '+d.capacity+' 只'}</p>
       ${!cafe&&closedDays.size?`<p class="calendar-note">临时关闭日期：${[...closedDays].filter(x=>x>=d.start&&x<d.end).slice(0,8).join('、')}${[...closedDays].filter(x=>x>=d.start&&x<d.end).length>8?' 等':''}</p>`:''}
      <div class="pair"><label>${cafe?'到访日期':'入住日期'}<input name="arrival" type="date" min="${min}" max="${max}" value="${start}" required></label>
      ${cafe?`<label>到访人数<input type="number" name="count" min="1" max="${d.capacity}" value="1" required></label>`:`<label>离店日期<input type="date" name="departure" min="${day(1,start)}" max="${d.end}" value="${day(1,start)}" required></label>`}</div>
      ${cafe?'':`<div class="pair"><label>预计入住时间<input type="time" name="arrivalTime"></label><label>预计离店时间<input type="time" name="departureTime"></label></div>
        <small>时间选填，按北京时间安排。请与房主确认接送细节。</small>
        <p><strong>接送安排</strong>　${esc(d.handoff||'预约后与房主商量')}</p>
        ${d.policy?`<p class="tip"><strong>取消与退款</strong>　${esc(d.policy)}</p>`:''}`}
      <div id="slots"></div>
      ${cafe?'':readOnly?`<label>寄宿数量<input name="count" type="number" min="1" max="${d.capacity}" value="1" required></label>`:`<h3>入住宠物</h3>${petChoices(pets.filter(p=>d.accepted.includes(p.species)))}`}
      <fieldset><legend>收费标准</legend>${d.plans.map((p,i)=>`<label class="option"><input type="radio" name="plan" value="${i}" ${i===0?'checked':''}>${esc(p.name)}<b>${price(p,cafe)}</b></label>`).join('')}</fieldset>
      ${readOnly?'':`<label>怎么称呼你<input name="name" maxlength="24" required></label>
      <label>${cafe?'给房主留言（选填）':'疫苗、驱虫与照护需求'}<textarea name="note" rows="2" maxlength="300" ${cafe?'':'required minlength="3"'}></textarea></label>
      <label class="agree"><input type="checkbox" required>我已阅读并同意接待约定，所填信息真实。</label>`}
      <div class="line"><strong id="units"></strong><b id="total"></b></div>
      <p class="tip">${r.demo?'示例仅用于试算，不会产生预约。':'提交后等待房主确认。确认后可发起在线支付，实际收款以支付渠道结果为准。'}</p>
      <p role="alert"></p>${r.demo?btn(nameOf(r.kind),'#new/'+r.kind):!user?btn('登录后预约',login()):'<button class="btn" type="submit">申请预约</button>'}
      </form></div>`;
    if(!r.demo)window.neighborhood?.reviews($('#visitor-reviews'),r.id);
    const form=$('#reserve'),f=form.elements;
    const left=(date,slot)=>d.capacity-r.places.filter(b=>b.arrival<=date&&b.departure>date&&b.slot===slot).reduce((n,b)=>n+b.units,0);
    function update(){
      const date=f.arrival.value;
      if(!date)return;
      const unavailable=closedDays.has(date);
      const p=d.plans[Number(f.plan.value)],count=f.count?Number(f.count.value):form.querySelectorAll('[name=petIds]:checked').length;
      let nights=1;
      if(cafe){
        const old=f.slot?.value;
        $('#slots').innerHTML=d.slots.map(s=>{
          const n=left(date,s),past=date+'T'+s.slice(0,5)<=clock().slice(0,16);
          const disabled=past||n<(p.exclusive?d.capacity:count);
          return `<label class="option"><input name="slot" type="radio" required value="${s}" ${disabled?'disabled':old===s?'checked':''}>${s}<small>${past?'已开始':n?'余 '+n+' 位':'已约满'}</small></label>`;
        }).join('');
        if(!form.querySelector('[name=slot]:checked')){const first=form.querySelector('[name=slot]:enabled');if(first)first.checked=true;}
      } else {
        if(date<min||date>max)return;
        f.departure.min=day(1,date);
        if(f.departure.value<=date) f.departure.value=day(1,date);
        nights=(Date.parse(f.departure.value)-Date.parse(date))/86400000;
        const n=Math.min(...Array.from({length:Math.min(180,nights)},(_,i)=>left(day(i,date),'')));
        const closed=[...Array(nights)].map((_,i)=>day(i,date)).filter(x=>closedDays.has(x));
        $('#slots').textContent=unavailable||closed.length?'所选日期包含临时关闭日期，请更换入住时间':'所选日期每晚可住 '+n+' 只';
      }
      $('#units').textContent=cafe?count+' 人 · 1 场':count+' 只 · '+nights+' 晚';
      $('#total').textContent=count?cash(p.cents*(p.exclusive?1:count)*nights):'请选择宠物';
    }
    form.onchange=e=>{ if(!['slot','name','note'].includes(e.target.name)&&e.target.name)update(); };
    update();
    if (readOnly) {form.onsubmit=e=>e.preventDefault();return;}
    bind(form,async data=>{
      if(!cafe&&[...Array((Date.parse(data.get('departure'))-Date.parse(data.get('arrival')))/86400000)].some((_,i)=>closedDays.has(day(i,data.get('arrival'))))) throw new Error('所选日期包含房主临时关闭的日期，请换一个时间。');
      if(cafe&&!data.get('slot'))throw new Error('该日没有符合条件的场次，请调整人数、套餐或日期。');
      if(!cafe&&!data.getAll('petIds').length)throw new Error('请先选择入住宠物。');
      await api('homes/book',{...Object.fromEntries(data),id:r.id,version:r.version,plan:Number(data.get('plan')),
        count:Number(data.get('count')),petIds:data.getAll('petIds'),agree:true});
      msg('预约已送达，等待房主确认');location.hash='mine';
    });
  }

  async function compress(file) {
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type) || file.size>12*1024*1024) throw new Error('请选用 12 MB 内的 JPG、PNG 或 WebP 照片。');
    const image=new Image(),url=URL.createObjectURL(file);
    try {
      image.src=url;await image.decode();
      const canvas=document.createElement('canvas');
      for(const width of [960,760,560,400]){
        const k=Math.min(1,width/Math.max(image.width,image.height));
        canvas.width=image.width*k;canvas.height=image.height*k;
        canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
        const jpg=canvas.toDataURL('image/jpeg',.78);
        if(jpg.length<=120000)return jpg;
      }
      throw new Error('图片过大，请换一张更小的环境照片。');
    } finally { URL.revokeObjectURL(url); }
  }
  function publish(kind,me,edit) {
    const cafe=kind==='cafe',d=edit?.details||{},pets=me.pets.filter(p=>!cafe||p.species==='cat');
    const field=(label,k,max,placeholder='',min=1)=>`<label>${label}<input name="${k}" value="${esc(k==='address'?edit?.address:d[k]??(k==='city'?me.profile?.city:''))}" placeholder="${placeholder}" required minlength="${min}" maxlength="${max}"></label>`;
    const area=(label,k,min,max,placeholder)=>`<label>${label}<textarea rows="3" name="${k}" required minlength="${min}" maxlength="${max}" placeholder="${placeholder}">${esc(d[k])}</textarea></label>`;
    const q=edit?.qualification||{};
    const choice=(label,name,options)=>`<label>${label}<select name="${name}" required>
      <option value="">请选择</option>${options.map(x=>`<option ${x===q[name]?'selected':''}>${x}</option>`).join('')}</select></label>`;
    const remove='<button type="button" class="remove" aria-label="移除">×</button>';
    const slot=(s='')=>`<div class="slot"><input aria-label="开始时间" type="time" required value="${s.slice(0,5)}"><span>至</span><input aria-label="结束时间" type="time" required value="${s.slice(6)}">${remove}</div>`;
    const plan=(p={})=>`<div class="plan"><label>${cafe?'套餐名':'服务名'}<input required maxlength="24" placeholder="咖啡和桌游" value="${esc(p.name)}"></label>
      <label>${cafe?'金额':'每只每晚'}（元）<input required type="number" min="0" max="9999" step="0.01" value="${p.cents==null?'':p.cents/100}"></label>
      ${cafe?`<label>计费<select><option>按人</option><option ${p.exclusive?'selected':''}>包场</option></select></label>${remove}`:''}</div>`;
    page.innerHTML=`<div class="narrow">${back(edit?'mine':kind,edit?'我的发布':labels[kind])}
      <div class="heading"><h1>${nameOf(kind)}</h1><img width="104" alt="" src="${art(kind)}"></div>
      <form id="publish" autocomplete="off">
      <section class="box pad"><h2>01　给你家起个名字</h2>
      ${field('展示名称','title',32,cafe?'例　橘子和它的桌游搭子':'例　小狗的花园假期')}
      <div class="pair">${citySelect('city','所在城市',d.city||me.profile?.city)}${areaSelect('area','公开区域',d.city||me.profile?.city,d.area)}</div>
      ${field('详细地址 · 仅确认的预约人可见','address',120,'街道、小区和门牌，不要填写门禁密码',4)}
      ${area('房主寄语','intro',5,500,cafe?'猫咪的小脾气、你想和猫友们一起做什么？':'介绍居住环境、白天陪伴时间和照护经验')}
      <label>环境封面（选填）<input type="file" accept="image/jpeg,image/png,image/webp" id="upload"></label>
      <img id="preview" class="cover" alt="封面预览" src="${esc(edit?.cover||art(kind))}">
      <button id="erase" type="button">使用默认插画</button><p id="photo-error"></p>
      <p class="tip">封面和介绍会公开。请避开人脸、门牌、快递单等个人信息。</p></section>
      <section class="box pad"><h2>02　${cafe?'谁来当猫店长？':'接待条件与照护'}</h2>
      ${cafe?'':`<h3>可接待的宠物</h3><div class="checks">${['cat','dog'].map(s=>`<label><input type="checkbox" name="accepted" value="${s}" ${d.accepted?.includes(s)?'checked':''}>${labels[s]}</label>`).join('')}</div>
        ${area('疫苗、驱虫、隔离与相处要求','care',4,300,'是否独立房间、疫苗证明、可接待的体型和性格')}
        <div class="pair"><label>宠物活动空间<select name="space"><option value="">未填写</option>${['独立房间','公共空间','独立房间+公共活动区'].map(x=>`<option ${d.space===x?'selected':''}>${x}</option>`).join('')}</select></label><label>陪伴时间<select name="presence"><option value="">未填写</option>${['全天有人','白天有人','仅早晚在家'].map(x=>`<option ${d.presence===x?'selected':''}>${x}</option>`).join('')}</select></label></div>
        <div class="pair"><label>家中成员<select name="household"><option value="">未填写</option>${['无儿童或老人','有儿童','有老人','有儿童和老人'].map(x=>`<option ${d.household===x?'selected':''}>${x}</option>`).join('')}</select></label><label>其他宠物<select name="otherPets"><option value="">未填写</option>${['无其他宠物','有猫','有狗','有其他宠物'].map(x=>`<option ${d.otherPets===x?'selected':''}>${x}</option>`).join('')}</select></label></div>
        <label>接送安排（选填）<textarea name="handoff" maxlength="240" rows="2" placeholder="可接送的区域、时间、是否另收费，请勿填写具体门牌">${esc(d.handoff)}</textarea></label>
        <h3>家里的原住民（选填）</h3>`}
      <div id="pets-choice">${pets.length||cafe?petChoices(pets,d.animals):''}</div>
      <p>仅公开所选宠物的名字、类型、品种和性格。<a href="./#pets" target="_blank" rel="noopener">管理宠物 ↗</a> <button id="reload-pets" type="button">刷新档案</button></p>
      <h3>我能提供</h3>
      <div class="checks">${opts[kind].map(s=>`<label><input type="checkbox" name="services" value="${s}" ${d.services?.includes(s)?'checked':''}>${s}</label>`).join('')}</div>
      <label>其他服务（选填，用顿号分隔）<input name="more" maxlength="100" value="${esc(d.services?.filter(s=>!opts[kind].includes(s)).join('、'))}"></label>
      ${cafe?'':`<h3>环境设施</h3><div class="checks">${stayFacilities.map(x=>`<label><input type="checkbox" name="stayFacilities" value="${x}" ${d.facilities?.includes(x)?'checked':''}>${x}</label>`).join('')}</div><h3>接待偏好</h3><div class="checks">${stayPreferences.map(x=>`<label><input type="checkbox" name="stayPreferences" value="${x}" ${d.preferences?.includes(x)?'checked':''}>${x}</label>`).join('')}</div><label>异常或紧急情况怎么处理（选填）<textarea rows="2" name="emergency" maxlength="300" placeholder="例如联系谁、是否同意送医、如何通知主人">${esc(d.emergency||'')}</textarea></label>`}
      ${area('接待约定','rules',3,300,cafe?'请勿强抱，猫咪休息时不互动，零食是否包含在套餐里？':'自备主粮、接送时间、就医安排、退订规则等')}</section>
      <section class="box pad"><h2>03　开放时间与收费</h2>
      <div class="pair"><label>${cafe?'开放首日':'最早入住'}<input type="date" name="start" min="${day()}" max="${day(180)}" required value="${d.start>=day()?d.start:day(1)}"></label>
      <label>${cafe?'开放末日':'最晚离店'}<input type="date" name="end" min="${day()}" max="${day(180)}" required value="${d.end>=day()?d.end:day(cafe?1:7)}"></label></div>
      ${cafe?`<h3>每天开放的场次 · 北京时间</h3><div id="times">${(d.slots||['14:00-17:00']).map(slot).join('')}</div>
        <button type="button" id="add-slot">＋ 添加场次</button><p>只开放一天时，首日和末日选同一天。</p>`:''}
      <label>${cafe?'每场最多接待人数':'每晚最多接待宠物数'}<input name="capacity" type="number" required min="1" max="${cafe?16:8}" value="${d.capacity||(cafe?4:1)}"></label>
      <div id="plans">${(d.plans||[{name:cafe?'撸猫体验':'安心寄宿'}]).map(plan).join('')}</div>
      ${cafe?'<button type="button" id="add-plan">＋ 添加套餐</button>':''}
      <p>填 0 即免费。${cafe?'包场会占用整场名额，按套餐总价收取。':'按宠物数量和入住晚数计费。'}费用由双方自行协商结算。</p></section>
      <section class="box pad"><h2>04　房主与场地资质</h2>
        <p>开放前须完成 <a href="#safety" target="_blank" rel="noopener">房主实名核验 ↗</a>。以下信息仅供后台核查，现场请出示适用的原件，无需上传证件。</p>
        <div class="pair">${choice('产权证载用途','use',['商铺','商务公寓','办公','住宅','其他'])}
        ${choice('使用依据','right',['自有','租赁','授权使用'])}
        ${choice('经营主体登记','business',['已登记','依法无需登记','待确认'])}
        ${choice('食品与饮品','food',['不提供食品','预包装食品','现场制售'])}</div>
        <label>授权、租约和适用证照的最早到期日<input name="until" type="date" min="${day()}" max="9999-12-31" required value="${esc(q.until)}"></label>
        <p>没有固定到期日时，请填本次开放末日。商务公寓请先核实该单元的批准用途是否允许对外接待和实际经营项目。</p>
        <label class="agree"><input type="checkbox" required>我有权使用该场地，并会提供场地证明和适用的许可、备案资料供管理员核实。</label>
      </section>
      <section class="box pad"><h2>发布前，请先核实</h2>
      <p>住宅改作经营性用房须遵守法律法规和管理规约，并经有利害关系的业主一致同意。请向属地部门核实场地、经营登记、消防和动物防疫要求。</p>
      ${cafe?'<p>制售咖啡等自制饮品通常需要食品经营许可，仅销售预包装食品通常需备案。套餐附送也请先确认当地规定。勿让宠物进入食品加工区。</p>':''}
      <p>平台只审核发布资料，审核通过不代表已取得经营许可。请先确认防逃、抓咬伤处置及责任保障安排。</p>
      <label class="agree"><input type="checkbox" required>我已确认住所允许接待，遵守当地经营、食品安全和物业规定，为宠物保留独立休息区，保证信息真实并同意人工审核。</label>
      <p class="tip">修改发布需要重新审核。房主确认预约后，访客可查看详细地址。</p>
      <p role="alert"></p><button class="btn" type="submit">提交家庭审核</button></section></form></div>`;
    let cover=edit?.cover||'';
    const form=$('#publish'),send=form.querySelector('[type=submit]');
    const city=form.elements.city, areaField=form.elements.area;
    function updateAreas(){
      const areas=cityRegions[city.value]||[];
      const values=areas.concat(d.area&&!areas.includes(d.area)?[d.area]:[]);
      areaField.innerHTML=values.map(area=>`<option value="${esc(area)}">${esc(area)}</option>`).join('');
      if (!areas.length) areaField.innerHTML='<option value="">请先选择城市</option>';
      areaField.disabled=!areas.length;
      if (areas.includes(d.area)) areaField.value=d.area;
    }
    city.onchange=updateAreas;
    updateAreas();
    $('#upload').onchange=async e=>{
      const file=e.target.files[0]; if(!file)return;
      send.disabled=$('#erase').disabled=e.target.disabled=true;
      try { cover=await compress(file);$('#preview').src=cover;$('#photo-error').textContent=''; }
      catch(err){$('#photo-error').textContent=err.message;}
      finally {send.disabled=$('#erase').disabled=e.target.disabled=false;e.target.value='';}
    };
    $('#erase').onclick=()=>{cover='';$('#preview').src=art(kind);};
    $('#reload-pets').onclick=async()=>{
      try {
        const ids=new FormData(form).getAll('petIds');
        const next=(await api('me')).pets.filter(p=>!cafe||p.species==='cat');
        $('#pets-choice').innerHTML=petChoices(next,next.filter(p=>ids.includes(p.id)));
      } catch(err){msg(err.message);}
    };
    form.onclick=e=>{
      if(e.target.matches('.remove')){
        const row=e.target.parentNode;
        if(row.parentNode.children.length>1)row.remove();else msg('请至少保留一项');
      }
    };
    if(cafe){
      $('#add-slot').onclick=()=>$('#times').children.length<6?$('#times').insertAdjacentHTML('beforeend',slot()):msg('每天最多 6 场');
      $('#add-plan').onclick=()=>$('#plans').children.length<5?$('#plans').insertAdjacentHTML('beforeend',plan()):msg('最多 5 个套餐');
    }
    bind(form,async data=>{
      const values=Object.fromEntries(data);
      const qualification={consent:true};
      for(const key of ['use','right','business','food','until']){qualification[key]=values[key];delete values[key];}
      delete values.more;
      const slots=[...form.querySelectorAll('.slot')].map(row=>[...row.querySelectorAll('input')].map(el=>el.value).join('-'));
      const plans=[...form.querySelectorAll('.plan')].map(row=>{
        const [n,m]=row.querySelectorAll('input');
        return {name:n.value,cents:Math.round(Number(m.value)*100),exclusive:row.querySelector('select')?.selectedIndex===1};
      });
      const services=data.getAll('services').concat(data.get('more').split(/[、,，]/).map(s=>s.trim()).filter(Boolean));
      values.facilities=data.getAll('stayFacilities'); values.preferences=data.getAll('stayPreferences');
      await api('homes/publish',{...values,id:edit?.id,version:edit?.version,kind,slots,plans,services,qualification,capacity:Number(values.capacity),
        petIds:data.getAll('petIds'),accepted:data.getAll('accepted'),cover,agree:true});
      msg('已提交，审核结果可在我的发布中查看');location.hash='mine';
    });
  }

  const action=(key,label,style='ghost')=>`<button class="${style}" data-act="${key}">${label}</button>`;
  const timeLabel=seconds=>seconds?new Date(Number(seconds)*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
  const creditLine=c=>c?`<p class="tip">寄宿信用分 <strong>${c.creditScore}</strong> · ${esc(c.creditLabel)} · 已接待 ${c.completedCount} 单${c.reviewCount?' · '+c.avgRating+' 星（'+c.reviewCount+' 条评价）':''}</p>`:'';
  function stayTimeline(r) {
    if (r.details.kind!=='stay') return '';
    const updates=r.stayUpdates||[], active=r.status==='confirmed';
    const editable=active && r.hosting && r.checkinAt && !r.handoverAt;
    const last=day()<r.departure?day():day(-1,r.departure);
    const stages=[['提交预约',r.details.requestedAt],['房主接单',r.confirmedAt],['确认入住',r.checkinAt],['登记离店',r.handoverAt],['确认接回',r.checkoutAt]];
    const terminal=['declined','cancelled'].includes(r.status);
    if(terminal)stages.push([r.status==='declined'?'房主婉拒':r.cancelledBy==='host'?'房主取消':r.cancelledBy==='guest'?'预约人取消':'已取消',r.updatedAt]);
    if(r.status==='completed'&&!r.checkoutAt)stages.push(['已完成',r.updatedAt]);
    const progress=terminal?labels[r.status]:r.status==='completed'?'寄宿已完成':!active?'等待房主接单':
      !r.checkinAt?(r.hosting?'宠物到家后，请确认入住':'等待房主确认入住'):
      day()>=r.departure?(r.hosting?(r.handoverAt?'已交接，等待主人确认接回':'交接后可登记离店，等待主人确认接回'):'接回宠物后，请确认接回'):'寄宿中 · 已记录 '+updates.length+' 天';
    return `<div class="stay-progress">${esc(progress)}</div>
      <details class="stay-log" ${editable?'open':''}><summary>寄宿进度与照护记录 · ${updates.length} 条</summary>
        <ol class="stay-events">${stages.filter(([,ts])=>ts).map(([label,ts])=>`<li>${label}<time>${timeLabel(ts)}</time></li>`).join('')}</ol>
        ${editable?`<form class="stay-update-form">
          <label>照护日期<input type="date" name="day" min="${r.arrival}" max="${last}" value="${last}" required></label>
          <label>当天情况<textarea name="body" rows="2" maxlength="500" placeholder="吃了多少、情绪怎么样、今天玩了什么？" required></textarea></label>
          <label>照护照片（选填）<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>
          <small data-photo-tip></small><p role="alert"></p><button class="btn" type="submit">保存当天记录</button></form>`:''}
        ${[...updates].reverse().map(x=>`<div class="stay-update"><div class="heading"><strong>${esc(x.day)}</strong><small>更新于 ${timeLabel(x.updatedAt||x.createdAt)}</small></div><p>${esc(x.body)}</p>
          ${x.hasPhoto?`<a href="/api/homes/stay-photo?id=${x.id}" target="_blank" rel="noopener"><img class="stay-update-photo" loading="lazy" src="/api/homes/stay-photo?id=${x.id}&amp;v=${x.version}" alt="${esc(x.day)}照护照片"></a>`:''}</div>`).join('')}
      </details>`;
  }
  function houseTerms(d) {
    const s=d.stayConditions;
    const facts=s?[s.space,s.presence,s.household,s.otherPets,...(s.facilities||[]),...(s.preferences||[])].filter(Boolean):[];
    return `<details class="stay-log"><summary>预约详情与接待约定</summary>
      <p>${esc(d.name)}${d.note?' 留言　'+esc(d.note):''}</p>
      ${d.animals.map(p=>`<p>${esc(petsText(p))}</p>`).join('')}
      <p>${esc(d.rules)} ${esc(d.care)}</p>
      ${s?`${facts.length?tags(facts):''}
        ${s.capacity?`<p>最多 ${s.capacity} 只 · ${(s.accepted||[]).map(k=>labels[k]).join('、')}</p>`:''}
        ${[['提供服务',s.services?.join('、')],['原住民',s.residents?.map(petsText).join('、')],['接送安排',s.handoff],['异常处理',s.emergency],['取消与退款',s.policy]]
          .filter(([,v])=>v).map(([k,v])=>`<p><strong>${k}</strong>　${esc(v)}</p>`).join('')}`:''}
      </details>`;
  }
  function ratingForm(host=false) {
    return `<form class="rate" data-rating="${host?'rate-guest':'rate'}">
      <label>${host?'评价预约人':'评价本次接待'}<select name="rating">${[5,4,3,2,1].map(n=>`<option value="${n}">${n} 星</option>`).join('')}</select></label>
      <label>${host?'仅双方可见':'文字默认不公开，提交后可申请匿名展示'}<input name="comment" maxlength="300"></label>
      <p role="alert"></p><button type="submit" class="btn">提交评价</button></form>`;
  }
  function booking(r) {
    const d=r.details,active=r.status==='confirmed',waiting=r.status==='pending',cafe=d.kind==='cafe';
    const started=clock().slice(0,16)>=r.arrival+'T'+r.slot.slice(0,5);
    const ended=cafe?clock().slice(0,16)>=r.arrival+'T'+r.slot.slice(6):day()>=r.departure;
    const face=d.animals[0]?.species==='dog'?'dog':'cat';
    const state=!cafe&&active?(r.checkinAt?(ended?'待接回':'已入住'):'待入住'):labels[r.status];
    return `<article class="box pad booking" data-id="${r.id}">
      <div class="booking-head"><img src="./images/order-${face}.svg" alt=""><div>
      <h3>${esc(cafe?d.title:d.animals.map(p=>p.name).join('、'))}</h3><small>${labels[d.kind]} · ${r.hosting?'我接待':'我预约'}</small></div><b>${state}</b></div>
      <div class="booking-place">
        <strong>${cafe?esc(r.arrival+' '+r.slot):`入住　${r.arrival} ${esc(d.arrivalTime)}<br>离店　${r.departure} ${esc(d.departureTime)}`}</strong>
        <p>${cafe?'':esc(d.title)+' · '}${esc(d.city)} · ${esc(d.area)} ${r.address?' · '+esc(r.address):''}</p>
        ${r.hosting?'<small>预约人 · '+esc(d.name)+' · '+(r.visitorVerified?'已当面核验':'未核验')+'</small>':''}
      </div>
      <div class="booking-price">${esc(d.plan.name)} · ${d.count} ${cafe?'人':'只'} <b>${cash(r.total)}</b></div>
      ${houseTerms(d)}
      ${stayTimeline(r)}
      <div class="actions">
      ${!r.hosting&&active&&r.total>0&&(!r.paymentStatus||['pending','failed'].includes(r.paymentStatus))?action('pay','在线支付','btn'):''}
      ${r.paymentStatus?`<span class="payment-state" data-payment-id="${r.paymentId||''}" data-amount-cents="${r.paymentAmountCents||0}">${({pending:'待支付',paid:'已支付',held:'平台托管中',released:'已释放托管',refund_pending:'退款审核中',partially_refunded:'部分退款',refunded:'已退款',failed:'支付失败',cancelled:'已取消'}[r.paymentStatus]||esc(r.paymentStatus))}</span>`:''}
      ${!r.hosting&&r.paymentId&&r.paymentAmountCents>0&&['paid','held','released','partially_refunded'].includes(r.paymentStatus)?action('refund-home','申请退款'):''}
      ${waiting&&r.hosting?action('confirm','确认接待','btn')+action('decline','婉拒'):''}
      ${active&&!cafe&&!r.checkinAt&&r.hosting&&r.arrival<=day()?action('checkin',ended?'补登记入住':'确认入住','btn'):''}
      ${active&&!cafe&&r.checkinAt&&!r.handoverAt&&r.hosting&&ended?action('handover','登记离店','btn'):''}
      ${active&&!cafe&&r.checkinAt&&!r.hosting&&ended?action('checkout','确认接回','btn'):''}
      ${waiting&&!r.hosting||active&&(cafe?!started:!r.checkinAt)?action('cancel','取消预约'):''}
      ${active&&ended&&cafe?action('finish','确认完成','btn'):''}
      ${btn(r.lastMessage?'查看消息':'站内沟通','#chat/'+r.id,'ghost')}${btn('安全反馈','#help/'+r.id,'ghost')}</div>
      ${r.rating?`<p>预约人评价　${'★'.repeat(r.rating)}　${esc(r.comment)}</p>${!r.hosting&&r.comment?window.neighborhood?.shareButton('home',r)||'':''}`:r.status==='completed'&&!r.hosting?ratingForm():''}
      ${r.hostRating?`<p>房主评价（仅双方可见）　${'★'.repeat(r.hostRating)}　${esc(r.hostComment)}</p>`:!cafe&&r.hosting&&r.status==='completed'?ratingForm(true):''}
    </article>`;
  }

  function homeCalendar(home,bookings) {
    const d=home.details,from=d.start>day()?d.start:day(),days=[];
    for(let cursor=from;cursor<d.end;cursor=day(1,cursor)) days.push(cursor);
    const visible=days.slice(0,90),closed=new Set(home.closedDays||[]);
    const cells=visible.map(value=>{
      const occupied=bookings.some(r=>r.homeId===home.id&&['pending','confirmed'].includes(r.status)&&r.arrival<=value&&r.departure>value);
      const isClosed=closed.has(value);
      return `<button type="button" class="calendar-day ${isClosed?'is-closed':''} ${occupied?'is-booked':''}" data-calendar-day="${value}" ${occupied&&!isClosed?'disabled':''}><b>${short(value)}</b><small>${isClosed?'已关闭':occupied?'已有预约':'可接待'}</small></button>`;
    }).join('');
    return `<details class="home-calendar"><summary>接待日历 · ${closed.size} 个临时关闭日</summary><p class="tip">点击日期可临时关闭或恢复接待。已有待确认或已确认预约的日期需要先处理预约。</p><div class="calendar-grid">${cells}</div>${days.length>visible.length?'<small>日历先展示未来 90 天。</small>':''}</details>`;
  }
  function manage({homes,bookings,hostCredit}) {
    const total=bookings.filter(r=>r.hosting&&r.status==='completed').reduce((sum,r)=>sum+r.total,0);
    page.innerHTML=`<div class="narrow"><div class="heading"><h1>预约与发布</h1><button id="refresh">刷新</button></div>
      <div class="actions">${btn('开放我家撸猫 ＋','#new/cafe')}${btn('接待寄宿 ＋','#new/stay','ghost')}</div>
      <p class="tip"><a href="#safety">办理实名核验与查看安全反馈 →</a></p>
      <h2>我的预约与接待</h2><a href="./#history">查看上门照护订单 →</a>
      ${creditLine(hostCredit)}
      ${total?`<p>已完成接待的订单总额 ¥${(total/100).toFixed(2)}（含未付款）</p>`:''}
      ${hostCredit?'<a href="./#earnings">寄宿收益与提现 →</a>':''}
      ${bookings.map(booking).join('')||'<div class="box pad">还没有预约。<a href="#cafe">去找猫朋友 →</a></div>'}
      <h2>我的发布</h2>${homes.map(r=>{
        const d=r.details,locked=bookings.some(b=>b.homeId===r.id&&['pending','confirmed'].includes(b.status));
        const calendar=r.kind==='stay'&&['approved','paused'].includes(r.status)&&r.reviewed?homeCalendar(r,bookings):'';
        return `<article data-id="${r.id}" class="box pad"><div class="heading"><small>${labels[r.kind]}</small>
          <b>${r.status==='pending'?'待审核':r.status==='approved'&&(!r.reviewed||d.end<day())?'未开放 · 请更新资料':labels[r.status]}</b></div><h3>${esc(d.title)}</h3>
          <p>${range(d)} · ${esc(d.city)} · ${esc(d.area)}</p>
          ${r.feedback?`<p class="tip">审核意见　${esc(r.feedback)}</p>`:''}
          <div class="actions">${r.status==='approved'&&r.reviewed&&d.end>=day()?btn('查看主页','#visit/'+r.id,'ghost')+action('toggle','暂停开放'):r.status==='paused'?action('toggle','恢复开放'):''}
          ${locked?'处理完预约后可修改':btn('编辑并重审','#edit/'+r.id,'ghost')}</div>${calendar}</article>`;
      }).join('')||'<div class="box pad">还没有发布，欢迎开放你家！</div>'}</div>`;
    $('#refresh').onclick=route;
    page.querySelectorAll('[data-calendar-day]').forEach(button=>button.onclick=async()=>{
      const home=homes.find(h=>h.id===button.closest('article').dataset.id),dayValue=button.dataset.calendarDay;
      const closing=!home.closedDays.includes(dayValue);
      const reason=closing?(window.prompt('可填写临时关闭原因（选填）')||''):'';
      button.disabled=true;
      try { const result=await api('homes/closures',{id:home.id,day:dayValue,action:closing?'close':'open',reason,version:home.version}); msg(closing?'已关闭该接待日':'已恢复该接待日'); route(); }
      catch(e){msg(e.message);button.disabled=false;}
    });
    page.querySelectorAll('[data-act]').forEach(button=>button.onclick=async()=>{
      const id=button.closest('article').dataset.id,key=button.dataset.act,home=homes.find(h=>h.id===id);
      if(key==='pay'){
        button.disabled=true;
        try { const result=await api('payments/create',{orderType:'home',orderId:id}); msg(result.message||'支付单已创建'); if(result.paymentReady) location.href=result.payUrl; else route(); }
        catch(e){msg(e.message);button.disabled=false;}
        return;
      }
      if(key==='refund-home'){
        const reason=window.prompt('请填写退款原因');
        if(!reason?.trim())return;
        button.disabled=true;
        try { await api('refunds',{paymentId:Number(button.closest('article').querySelector('[data-payment-id]')?.dataset.paymentId||0),amountCents:Number(button.closest('article').querySelector('[data-amount-cents]')?.dataset.amountCents||0),reason}); msg('退款申请已提交'); route(); }
        catch(e){msg(e.message);button.disabled=false;}
        return;
      }
      const tip=key==='confirm'?'确认后，预约人可查看你的详细地址。':key==='checkin'?'确认宠物已经安全入住并开始照护？':key==='checkout'?'请在实际接回后确认，订单将完成并按支付状态处理结算。':key==='handover'?'请确认已交还宠物。登记后不能再修改照护记录。':key==='cancel'?'已付款订单需另行申请退款。':home?.status==='approved'?'暂停后未确认的预约将被婉拒，已确认预约保留。':'';
      if(!window.confirm(button.textContent+'？'+tip))return;
      button.disabled=true;
      try {
        if(key==='toggle')await api('homes/toggle',{id,version:home.version});
        else if(['checkin','handover','checkout'].includes(key))await api('homes/stay',{id,action:key});
        else await api('homes/respond',{id,action:key});
        msg('已更新');route();
      } catch(e){msg(e.message);button.disabled=false;}
    });
    page.querySelectorAll('[data-share]').forEach(button=>button.onclick=()=>window.neighborhood.submitShare(button,api,route,msg));
    page.querySelectorAll('.rate').forEach(form=>bind(form,async data=>{
      await api('homes/respond',{action:form.dataset.rating,id:form.closest('article').dataset.id,rating:Number(data.get('rating')),comment:data.get('comment')});
      msg('感谢你的评价');route();
    }));
    page.querySelectorAll('.stay-update-form').forEach(form=>{
      const id=form.closest('article').dataset.id;
      const records=bookings.find(r=>r.id===id).stayUpdates||[];
      const fill=()=>{
        const x=records.find(r=>r.day===form.elements.day.value);
        form.elements.body.value=x?.body||'';
        form.elements.photo.value='';
        form.querySelector('[data-photo-tip]').textContent=x?.hasPhoto?'已有照片，未选择新照片时保留原图。':'照片仅限预约双方查看。';
        form.querySelector('[type=submit]').textContent=x?'更新当天记录':'保存当天记录';
        form.dataset.version=String(x?.version||0);
      };
      form.elements.day.onchange=fill;
      fill();
      bind(form,async data=>{
        const file=data.get('photo'),version=Number(form.dataset.version);
        const photo=file?.size?await compress(file):'';
        await api('homes/stay',{id,version,action:'update',day:data.get('day'),body:data.get('body'),photo});
        msg('当天照护记录已保存');route();
      });
    });
  }
  function chat(r) {
    page.innerHTML=`<div class="narrow">${back('mine','预约与发布')}<div class="box pad"><h2>${esc(r.details.title)}</h2>
      <p>${r.arrival} · ${labels[r.status]} · ${r.hosting?'与 '+esc(r.details.name)+' 沟通':'和房主沟通'}</p>
      <div id="messages" aria-live="polite"></div>
      ${['pending','confirmed'].includes(r.status)?`<form id="chat"><textarea name="message" placeholder="说说到访安排，请勿发送门禁、密码或联系方式" rows="3" maxlength="500" required></textarea>
        <p role="alert"></p><button type="submit" class="btn">发送消息</button></form>`:'预约已结束，消息仅可查看。'}</div></div>`;
    const log=$('#messages');
    let latest=-1;
    async function refresh(){
      const {items,noticeId}=await api('homes/chat?id='+r.id);
      if(!log.isConnected)return;
      if(noticeId&&!document.hidden)window.neighborhood?.homeInbox(api,user,noticeId);
      const last=items.at(-1)?.id||0;
      if(last<=latest)return;
      latest=last;
      log.innerHTML=items.map(m=>`<p class="${m.own?'self':''}"><small>${m.own?'我':r.hosting?'预约人':'房主'} · ${new Date(m.created*1000).toLocaleString('zh-CN')}</small>${esc(m.body)}</p>`).join('')||'打个招呼，确认接待细节吧。';
      log.scrollTop=log.scrollHeight;
    }
    if($('#chat')) bind($('#chat'),async data=>{
      await api('homes/chat',{id:r.id,message:data.get('message')});
      $('#chat').reset();await refresh();
    });
    timer=setInterval(()=>{if(!document.hidden)refresh().catch(()=>{});},10000);
    return refresh();
  }
  function onlineCard(online) {
    const s=online?.status||'unavailable';
    const labels={ready:'待核验',pending:'核验中',starting:'正在发起',verified:'已通过',failed:'未通过',expired:'已过期',unavailable:'待开通'};
    const intro={unavailable:'线上核验服务尚未开通。请勿向客服或其他用户发送身份证号、证件照片或人脸照片。',
      verified:'服务商已确认本次身份核验结果。只有你能查看办理记录。审核通过的喂养师可在个人中心选择是否公开核验标识。',
      pending:'请在服务商页面完成核验，返回后点下方按钮查询。核验链接 15 分钟内有效，过期后可重新发起。',
      starting:'正在准备核验链接，请稍后刷新进度。'};
    return `<section class="box pad" id="online-identity">
      <div class="heading"><h2>线上实名认证</h2><b>${labels[s]}</b></div>
      <p>${intro[s]||'你将前往服务商页面完成身份核验。爪邻里只保存办理记录和结果，不接收证件号、照片或人脸信息。'}</p>
      <p class="tip">喂养师可自愿核验，不影响接单。开放寄宿或家庭猫咖仍需办理下方的房主面核。</p>
      ${!user?btn('登录查看核验状态',login()):s==='unavailable'?'<button class="btn" disabled>线上核验待开通</button>':
        s==='verified'?'':s==='pending'||s==='starting'?'<button class="btn" id="online-refresh">刷新核验结果</button>':
        `<form id="online-start">
          <p>服务由 ${esc(online.provider)} 提供，开始前请阅读 <a target="_blank" rel="noopener noreferrer" href="${esc(online.notice)}">核验与个人信息处理说明 ↗</a></p>
          <label class="agree"><input type="checkbox" name="consent" required>我同意由该服务商核验本人身份，并授权爪邻里查询核验结果、保存本次授权和核验记录。</label>
          <p role="alert"></p><button class="btn" type="submit">前往服务商核验</button>
        </form>`}
    </section>`;
  }
  function safety(data,booking) {
    const identity=data?.identity;
    const pending=identity?.status==='pending',approved=identity?.status==='approved';
    const name={pending:'待核验',approved:'已当面核验',rejected:'未通过或已撤销',withdrawn:'已撤回'};
    const progress={pending:'待处理',handling:'处理中',resolved:'已回复'};
    page.innerHTML=`<div class="narrow">
      <section class="hero"><div><small>爪邻里 · 平安赴约</small><h1>安全保障中心</h1>
        <p>遇到危险先离开现场，紧急情况请直接求助。</p>
        <div class="actions"><a class="btn" href="tel:110">报警 110</a><a class="ghost" href="tel:120">急救 120</a></div>
      </div><img src="./images/stay-pup.svg" alt=""></section>
      ${booking?`<form id="help" class="box pad">
        <h2>反馈预约问题</h2><p>${esc(booking.details.title)} · ${booking.arrival}</p>
        <label>问题类型<select name="category">${[...(booking.details.kind==='stay'?['交接迟到','未按时接回','宠物不适']:[]),'抓咬与人身安全','宠物健康或走失','环境与食品卫生','隐私与骚扰','资质或收费争议','其他'].map(x=>'<option>'+x+'</option>').join('')}</select></label>
        <label>发生了什么？<textarea name="body" rows="4" required minlength="4" maxlength="500" placeholder="简述时间、经过和希望如何处理。请勿填写门牌、电话、证件号或病历。"></textarea></label>
        <p>仅你与平台管理员可见。平台无法提供即时救援。</p>
        <p role="alert"></p><button class="btn" type="submit">提交反馈</button>
      </form>`:''}
      <section class="box pad"><h2>上门服务安全</h2>
        <p>确认接单后，在订单详情中设置紧急联系人、核对钥匙交接或上报宠物异常。遇到急症请先联系宠物医院和主人，平台无法提供即时救援。</p>
        <a class="btn" href="./#history">查看我的订单 →</a>
      </section>
      ${onlineCard(data?.online)}
      <section class="box pad"><div class="heading"><h2>房主当面核验</h2><b>${name[identity?.status]||'未核验'}</b></div>
        <p>房主需通过核验才能开放，访客可自愿申请。管理员会在此发送面核安排。见面时请出示本人有效证件原件和现场动态码。</p>
        <p class="tip">本流程只记录申请、核验结果、审核人和时间等办理信息。请勿在线发送证件、人脸照片或真实姓名。人工核验不等于联网认证。</p>
        ${identity?.instructions?`<p><strong>面核安排</strong>　${esc(identity.instructions)}</p>`:''}
        ${identity?.feedback?`<p>处理反馈　${esc(identity.feedback)}</p>`:''}
        ${!user?btn('登录后申请',login()):pending||approved?`<div class="actions">
          ${pending?'<button id="code" class="btn">生成现场动态码</button><button class="ghost" id="check">刷新进度</button>':''}
          <button id="withdraw">${approved?'撤销核验':'撤回申请'}</button></div><output id="proof" aria-live="polite"></output>`:
          `<form id="identity"><label class="agree"><input required type="checkbox">我同意平台人工核对本人身份，保存办理记录，并在通过后向预约对方展示核验状态。</label>
          <p role="alert"></p><button class="btn" type="submit">申请当面核验</button></form>`}
      </section>
      <section class="box pad"><h2>出发前的三件小事</h2>
        <p>① 与房主在站内确认到访人数、价格、过敏风险和照护要求。拒绝陌生收款码和不明押金。</p>
        <p>② 告诉可信亲友行程。不要分享门禁、证件和支付密码。未成年人请由监护人陪同。</p>
        <p>③ 寄宿前核对疫苗、隔离、防逃和紧急就医安排。不要强抱猫咪。若被抓咬，及时清洗伤口，尽快到犬伤门诊评估。</p>
        <p class="tip">平台未提供保险、赔付承诺或急救服务。房主个人核验与场地资料审核不能替代政府许可。</p>
      </section>
      <section class="box pad"><h2>我的安全反馈</h2><p>从对应的家庭预约发起反馈，处理进度会显示在这里。</p>
        <div class="actions">${btn('选择预约','#mine')}${btn('上门订单纠纷','./#requests','ghost')}</div>
        ${(data?.incidents||[]).map(r=>`<div class="line"><strong>${esc(r.title)} · ${esc(r.category)}</strong><small>${progress[r.status]}</small></div>
          <p>${esc(r.body)}</p>${r.feedback?`<p class="tip">平台回复　${esc(r.feedback)}</p>`:''}`).join('')}
      </section></div>`;
    const online=data?.online,serial=rev;
    if($('#online-start'))bind($('#online-start'),async f=>{
      const result=await api('safety/action',{action:'online-start',consent:f.has('consent'),
        version:online.version,provider:online.provider});
      if(serial===rev)location.assign(result.url);
    });
    if($('#online-refresh'))$('#online-refresh').onclick=async e=>{
      const button=e.currentTarget;
      button.disabled=true;
      try {
        if(online.status==='pending') {
          const result=await api('safety/action',{action:'online-refresh',flowId:online.flowId});
          if(serial===rev && result.status==='pending')msg('服务商还未返回最终结果，请稍后再查。');
        }
      } catch(err){if(serial===rev)msg(err.message);}
      finally{if(serial===rev)route();}
    };
    if($('#identity'))bind($('#identity'),async()=>{await api('safety/action',{action:'apply',consent:true});route();});
    if($('#help'))bind($('#help'),async f=>{
      await api('safety/action',{action:'incident',id:booking.id,...Object.fromEntries(f)});
      msg('已提交，进度可在安全保障中心查看');location.hash='safety';
    });
    if($('#check'))$('#check').onclick=route;
    for(const action of ['code','withdraw']){
      const button=$('#'+action);
      if(!button)continue;
      button.onclick=async()=>{
        if(action==='withdraw'&&!confirm(approved?'撤销将下架已核验家庭并婉拒未确认的预约，已确认预约保留。确认撤销？':'确认撤回申请？'))return;
        const serial=rev;
        button.disabled=true;
        try{
          const r=await api('safety/action',{action,id:identity.id,version:identity.version});
          if(serial!==rev)return;
          if(action==='withdraw')return route();
          clearInterval(timer);
          const tick=()=>{
            const left=r.expires-Math.floor(Date.now()/1000);
            $('#proof').textContent=left>0?r.code+'　剩余 '+left+' 秒，仅当面出示给管理员。':'动态码已失效，请重新生成。';
            if(left<=0)clearInterval(timer);
          };
          timer=setInterval(tick,1000);tick();
        }catch(e){msg(e.message);}finally{button.disabled=false;}
      };
    }
  }
  function theme(kind) {
    document.body.className=kind;
    page.className='wrap '+kind;
    document.querySelectorAll('nav a').forEach(a=>{if(a.hash==='#'+kind)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
    document.title=(labels[kind]||'预约与发布')+' · 爪邻里';
  }
  async function route() {
    const serial=++rev;
    clearInterval(timer);
    const [path,id]=(location.hash.slice(1)||'cafe').split('/');
    page.innerHTML='<p>正在加载…</p>';window.scrollTo(0,0);
    try {
      const session=await api('session');
      if(serial!==rev)return;
      user=session.user;
      window.neighborhood?.homeInbox(api,user);
      $('#account').textContent=user?'个人中心':'登录';
      $('#account').href=user?'./#me':login();
      if(['new','edit','mine','chat','help'].includes(path)&&!user){location.replace(login());return;}
      if(path==='safety'||path==='help'){
        const data=user?await api('safety'):null;
        const booking=path==='help'?(await api('homes/mine')).bookings.find(b=>b.id===id):null;
        if(serial===rev){
          theme('safety');safety(data,booking);
          if(path==='safety' && id==='online')$('#online-identity').scrollIntoView({block:'start'});
        }
      } else if(path==='visit'){
        const r=demo.find(x=>x.id===id)||await api('homes?id='+encodeURIComponent(id));
        const pets=r.kind==='stay'&&user&&!r.demo?(await api('me')).pets:[];
        if(serial===rev){theme(r.kind);visit(r,pets);}
      }else if(path==='new'||path==='edit'){
        const me=await api('me');
        const edit=path==='edit'?await api('homes/edit?id='+encodeURIComponent(id)):null;
        const kind=edit?.kind||(id==='stay'?'stay':'cafe');
        if(serial===rev){theme(kind);publish(kind,me,edit);}
      }else if(path==='mine'||path==='chat'){
        const data=await api('homes/mine');
        if(serial!==rev)return;
        theme('mine');
        const r=data.bookings.find(b=>b.id===id);
        if(path==='chat'&&r)await chat(r);else {
          manage(data);
          if(r) page.querySelector('article[data-id="'+r.id+'"]')?.scrollIntoView({block:'center'});
        }
      }else {
        const kind=path==='stay'?'stay':'cafe';
        const {items}=await api('homes?kind='+kind);
        if(serial===rev){theme(kind);directory(kind,items);}
      }
    } catch(err) {
      if(serial!==rev)return;
      page.innerHTML=`<div class="box pad"><p role="alert">${esc(err.message)}</p><button id="retry">重试</button> · <a href="./">返回首页</a></div>`;
      $('#retry').onclick=route;
    }
  }
  window.addEventListener('hashchange',route);
  window.addEventListener('pagehide',()=>{rev++;clearInterval(timer);page.replaceChildren();});
  window.addEventListener('pageshow',e=>{if(e.persisted)route();});
  document.addEventListener('visibilitychange',async()=>{
    if(document.hidden)return;
    try{if((await api('session')).user?.id!==user?.id)route();}catch{}
  });
  route();
})();
