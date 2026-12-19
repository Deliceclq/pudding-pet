'use strict';
window.neighborhood = (() => {
  const $=q=>document.querySelector(q);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const home=!!$('#top'), root=home?'':'./', places=home?'./homes.html':'';
  const labels={cat:'上门喂猫',dog:'上门遛狗',cafe:'去我家撸猫',stay:'家庭寄宿'};
  const glyphs={
    home:'M3 10L12 2l9 8v9q0 2-2 2H5q-2 0-2-2ZM9 21v-6q3-4 6 0v6',
    discover:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM16 8l-2.5 5.5L8 16l2.5-5.5Z',
    publish:'M5 12h14M12 5v14',
    inbox:'M21 11.5c0 5-4 8.5-9 8.5q-2 0-4-1l-5 2 1-5a9 9 0 1 1 17-4.5ZM8 11h.1m3.9 0h.1m3.9 0h.1',
    chat:'M21 11.5c0 5-4 8.5-9 8.5q-2 0-4-1l-5 2 1-5a9 9 0 1 1 17-4.5ZM8 11h.1m3.9 0h.1m3.9 0h.1',
    orders:'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
    me:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21q0-7 8-7t8 7Z'
  };
  const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyphs[name]}"/></svg>`;
  const link=(key,name,hash)=>`<a href="${root}#${hash}" data-tab="${key}">${icon(key)}${name}${key==='orders'?'<b data-dispatch-count hidden></b>':''}</a>`;
  document.body.insertAdjacentHTML('beforeend',`
    <div class="paw-dock" role="navigation" aria-label="底部导航">
      ${link('home','首页','top')}${link('orders','接单','orders')}
      <button type="button" data-publish aria-haspopup="dialog">${icon('publish')}发布</button>
      ${link('chat','聊天','chat')}${link('me','我的','me')}
    </div>
    <dialog id="create-sheet" aria-labelledby="create-title">
      <div><h2 id="create-title">今天想做什么？</h2><button aria-label="关闭发布菜单">×</button></div>
      <a href="${root}#new-request"><strong>发布照护需求</strong><small>选一只宠物，约人上门喂猫或遛狗</small></a>
      <a href="${root}#sitter"><strong>成为喂养师</strong><small>空闲时帮邻居照顾猫狗，按次接单</small></a>
      <a href="${places}#new/stay"><strong>接待寄宿</strong><small>介绍家里的环境、可住日期和每晚价格</small></a>
      <a href="${places}#new/cafe"><strong>邀请大家来撸猫</strong><small>发布合规场地、开放时间和活动安排</small></a>
    </dialog>`);
  document.body.insertAdjacentHTML('beforeend',`
    <button type="button" class="support-fab" id="support-fab" aria-label="联系官方客服"><span>◌</span>官方客服</button>
    <dialog id="support-sheet" aria-labelledby="support-title">
      <div class="support-head"><div><p class="support-kicker">爪邻里服务中心</p><h2 id="support-title">联系官方客服</h2></div><button type="button" class="support-close" aria-label="关闭客服窗口">×</button></div>
      <p class="support-intro">遇到登录、订单、服务或安全问题，都可以留言。工作日会尽快处理。</p>
      <form id="support-form" method="post">
        <label>问题类型<select name="category"><option>使用问题</option><option>订单帮助</option><option>账号登录</option><option>安全反馈</option><option>合作建议</option><option>其他</option></select></label>
        <label>问题标题<input name="subject" maxlength="80" required minlength="2" placeholder="例如：订单页面打不开"></label>
        <label>问题描述<textarea name="body" rows="5" maxlength="1200" required minlength="5" placeholder="请描述遇到的情况，避免填写密码、门锁密码或详细住址"></textarea></label>
        <div class="support-double"><label>你的称呼<input name="name" maxlength="40" placeholder="可选"></label><label>方便联系的方式<input name="contact" maxlength="100" placeholder="可选"></label></div>
        <p class="support-note">平台不会通过客服索要密码或要求私下转账。</p><p class="support-error" role="alert"></p>
        <button class="support-submit" type="submit">提交给官方客服</button>
      </form>
      <p class="support-success" hidden>留言已收到，我们会在后台处理。你可以继续浏览爪邻里。</p>
    </dialog>`);
  const supportFab=$('#support-fab'), supportSheet=$('#support-sheet'), supportForm=$('#support-form');
  const supportClose=()=>supportSheet.close?supportSheet.close():supportSheet.removeAttribute('open');
  supportFab.onclick=()=>{supportForm.hidden=false;supportSheet.querySelector('.support-success').hidden=true;supportSheet.showModal?supportSheet.showModal():supportSheet.setAttribute('open','');};
  supportSheet.querySelector('.support-close').onclick=supportClose;
  supportSheet.onclick=event=>{if(event.target===supportSheet)supportClose();};
  supportForm.onsubmit=async event=>{
    event.preventDefault();
    const button=supportForm.querySelector('button[type=submit]'),error=supportForm.querySelector('.support-error');
    const fields=new FormData(supportForm); button.disabled=true;error.textContent='';
    try{
      const response=await fetch('/api/support',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(fields))});
      const result=await response.json();
      if(!response.ok)throw new Error(result.message||'提交失败，请稍后重试。');
      supportForm.reset();supportForm.hidden=true;supportSheet.querySelector('.support-success').hidden=false;
    }catch(error){supportForm.querySelector('.support-error').textContent=error.message;}
    finally{button.disabled=false;}
  };
  const sheet=$('#create-sheet');
  const close=()=>sheet.close?sheet.close():sheet.removeAttribute('open');
  sheet.onclick=e=>{if(e.target.closest('a,button')||e.target===sheet) close();};
  document.querySelectorAll('[data-publish]').forEach(b=>b.onclick=()=>{
    if(sheet.showModal)sheet.showModal();else sheet.setAttribute('open','');
  });
  function highlight(){
    const hash=location.hash;
    const key=home?(!hash||hash==='#top'?'home':['#orders','#calendar'].includes(hash)?'orders':['#discover','#sitters'].includes(hash)?'discover':/^#notifications$/.test(hash)?'me':/^#(chat(?:\/|$)|consult\/|conversation\/)/.test(hash)?'chat':'me'):
      /^#(mine|edit|new|help|safety)/.test(hash)?'me':/^#chat(?:\/|$)/.test(hash)?'chat':'discover';
    document.querySelectorAll('[data-tab]').forEach(a=>{
      if(a.dataset.tab===key)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
    });
    if(sheet.open)close();
  }
  window.addEventListener('hashchange',highlight);
  highlight();

  let badgeVersion=0, badgeTimer;
  async function homeInbox(api,user,id) {
    const version=++badgeVersion;
    clearTimeout(badgeTimer);
    const badge=$('.paw-dock [data-dispatch-count]');
    if(!user){badge.hidden=true;return;}
    try{
      const result=await api(id?'notifications/read':'notifications?category=orders',id?{id}:undefined);
      if(version!==badgeVersion)return;
      const count=result.dispatch?.unread||0;
      badge.hidden=!count;
      badge.textContent=count>99?'99+':count;
    }catch{ /* The booking page remains usable if notifications are offline. */ }
    if(version===badgeVersion)badgeTimer=setTimeout(()=>homeInbox(api,user),30000);
  }

  function shareButton(source,r) {
    const state=r.shareStatus, withdraw=['approved','pending'].includes(state);
    return `<div class="review-choice"><span>${({pending:'公开审核中',approved:'已同意公开',rejected:'未公开 · '+esc(r.shareReason),withdrawn:'已撤回公开申请'})[state]||'评价文字仅订单内可见'}</span>
      ${state==='rejected'?'':`<button type="button" data-source="${source}" data-review-id="${esc(r.id)}" data-share="${withdraw?'withdraw':'share'}">${withdraw?'撤回公开':'申请匿名公开'}</button>`}</div>`;
  }
  async function submitShare(button,api,refresh,notify){
    const {source,reviewId,share:action}=button.dataset;
    const share=action==='share';
    if(!confirm(share?'确认文字不含个人信息？审核通过后，任何访客都可在首页和服务详情看到评价原文、评分、标签和服务名称，不显示你的账号。可随时撤回。':'撤回后将不再向访客展示，原订单仍保留评价。确认撤回？'))return;
    button.disabled=true;
    try{
      await api('review-share',{source,id:source==='care'?Number(reviewId):reviewId,action,consent:share});
      await refresh();
      notify(share?'已提交公开审核':'已撤回公开申请');
      if(home)loadFeed();
    }catch(error){notify(error.message);}
    finally{button.disabled=false;}
  }

  async function getReviews(params){
    const r=await fetch('/api/public-reviews?'+new URLSearchParams(params),{cache:'no-store'});
    if(!r.ok)throw Error();
    return r.json();
  }
  const quote=r=>`<article class="paw-quote">
    <div><b aria-label="${r.rating} 星">${'★'.repeat(r.rating)}${'☆'.repeat(5-r.rating)}</b>
    <small>${labels[r.kind]} · 匿名评价</small></div>
    <p>${esc(r.body)}</p><small>${esc(r.title)}${r.tags.length?'　·　'+r.tags.map(esc).join(' / '):''}</small></article>`;
  function reviews(box,target){
    box.innerHTML='<h3>邻里评价</h3><button type="button" class="quote-more">查看公开评价</button>';
    const more=box.querySelector('button');
    let before;
    more.onclick=async()=>{
      more.disabled=true;
      try{
        const result=await getReviews(before?{target,before}:{target});
        more.insertAdjacentHTML('beforebegin',result.items.map(quote).join('')||'<p>暂时还没有公开评价。</p>');
        before=result.items.at(-1)?.id;
        if(result.more)more.textContent='查看更多评价';else more.remove();
      }catch{more.textContent='评价暂时无法加载，点击重试';}
      finally{more.disabled=false;}
    };
    more.click();
  }
  let timer,feedVersion=0;
  async function loadFeed(){
    const box=$('#review-feed'),version=++feedVersion;
    if(!box)return;
    clearInterval(timer);
    try{
      const preview=location.hostname.endsWith('.github.io')||location.protocol==='file:';
      const {items}=preview?{items:[]}:await getReviews({});
      if(version!==feedVersion)return;
      if(!items.length){
        box.innerHTML=preview?'<a href="https://pudding-pet.pudding-pet.workers.dev/#discover">前往正式站查看真实订单评价 →</a>':
          '<p>还没有公开评价。完成一次照护或预约后，可以把体验匿名分享给邻居。</p>';
        return;
      }
      let index=0,paused=!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      box.innerHTML=`<div class="quote-slide"></div><div class="quote-controls" ${items.length===1?'hidden':''}>
        <button aria-label="上一条">←</button><span></span><button aria-label="下一条">→</button><button></button></div>`;
      const [prev,next,pause]=box.querySelectorAll('button');
      function show(delta){
        index=(index+items.length+delta)%items.length;
        box.querySelector('.quote-slide').innerHTML=quote(items[index]);
        box.querySelector('.quote-controls span').textContent=(index+1)+' / '+items.length;
        pause.textContent=paused?'播放':'暂停';
      }
      prev.onclick=()=>{paused=true;show(-1);};
      next.onclick=()=>{paused=true;show(1);};
      pause.onclick=()=>{paused=!paused;show(0);};
      show(0);
      if(items.length>1)timer=setInterval(()=>{
        if(!paused&&!document.hidden&&!$('#top').hidden&&!box.matches(':hover')&&!window.getSelection()?.toString())show(1);
      },6500);
    }catch{
      box.innerHTML='<button class="quote-more">暂时无法加载评价，点击重试</button>';
      box.querySelector('button').onclick=loadFeed;
    }
  }
  if(home){
    loadFeed();
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadFeed();});
  }
  return {shareButton,submitShare,reviews,homeInbox};
})();
