'use strict';

(() => {
  if (location.hostname.endsWith('.github.io') || location.protocol === 'file:') {
    location.replace('https://pudding-pet.pudding-pet.workers.dev/admin');
    return;
  }
  const get = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
  const date = seconds => seconds ? new Intl.DateTimeFormat('zh-CN',{
    timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }).format(seconds*1000) : '—';
  const labels = {paused:'已暂停',pending:'待审核', approved:'已通过', rejected:'已驳回', withdrawn:'已撤回', paid:'已人工打款', cancelled:'已取消', held:'托管中', released:'已释放', refund_pending:'退款审核中', partially_refunded:'部分退款', refunded:'已退款', failed:'失败', processed:'已处理'};
  const titles = {dispatch:'派单管理',dashboard:'运营看板',shares:'公开评价',identities:'实名核验',incidents:'安全反馈',homes:'家庭审核',applications:'喂养师审核',users:'用户列表',reviews:'审核记录',reports:'订单纠纷',events:'订单异常',exceptions:'异常订单中心',credits:'信用明细',settlements:'结算台账',payments:'支付托管',refunds:'退款申请',withdrawals:'提现申请', 'referral-promoters':'推荐官审核','referral-rewards':'推广奖励',coupons:'优惠券',support:'客服工单'};
  const tips = {
    dispatch:'派单邀请 15 分钟未响应时尝试转派。仅显示首个服务日期未过的待接订单。',
    shares:'仅展示用户主动申请公开的评价。请核对文字中是否有住址、门禁、姓名、联系方式等隐私。通过后将展示在首页和服务详情。',
    identities:'请先发送面核安排。当面核对有效证件原件、姓名、本人和动态码，不要拍照或抄录证件。',
    incidents:'处理家庭预约安全问题。意见仅向提交人显示。紧急情况请优先报警或联系急救。',
    homes:'请核实房主身份、场所用途、接待条件及适用的营业或食品经营资质，确认公开内容不含住址和联系方式。下架会婉拒未确认的预约，已确认预约保留。',
    applications:'审核意见会展示给申请人。通过后将公开喂养师服务资料，接单仍需本人申请。',
    users:'仅展示账号基本信息和宠物数量。宠物照片、饮食和照护提醒仅本人可见。',
    reviews:'保留每次审核的结果和反馈。申请人重新提交后，可在喂养师审核中处理新申请。',
    reports:'查看订单纠纷和评价举报，处理结果会保留在订单记录中。',events:'主人提交的爽约记录需核实后才扣分。喂养师主动退出默认计入，可排除或更正。',exceptions:'集中查看逾期打卡、举报、改期和爽约。处理前请核对订单沟通与服务记录，结果会保留在原订单中。',credits:'点击「订单异常」可核实责任。仅统计已计入信用的退出和爽约，双方同意的改期不扣分。',
    payments:'查看支付单和托管状态。支付网关未配置时不会收款，管理员操作只更新内部台账。',refunds:'审核退款申请。退款处理需在实际支付渠道完成后，再标记为已处理。',withdrawals:'查看喂养师提交的提现申请。平台只记录申请和人工处理状态，不会自动转账。确认线下打款后再标记为已人工打款。',
    'referral-promoters':'审核推荐官申请。通过后才会公开推荐码，推荐关系只允许一层。','referral-rewards':'审核好友完成首单产生的奖励。审核通过后人工发放，再标记为已发放。',support:'查看用户提交的客服留言。回复会保留在工单中，安全反馈仍建议同时走安全保障中心。'
  };
  const columns = {
    dispatch:['宠物与服务','区域','首次上门','每次预算','邀请 / 查看 / 申请','已等待','操作'],
    shares:['服务','评分','评价','申请时间','状态','操作'],
    identities:['申请账号','申请时间','状态','审核人','操作'],
    incidents:['提交账号','家庭','类别','状态','更新时间','操作'],
    homes:['家庭名称','类型','区域','更新时间','状态','操作'],
    applications:['申请人','服务区域','服务及报价','提交时间','状态','操作'],
    users:['登录账号','昵称','账号类型','宠物数量','喂养师申请','限制状态','注册时间','操作'],
    reviews:['申请账号','审核结果','审核意见','审核人','审核时间'],
    reports:['举报人','订单与宠物','举报类型','举报说明','状态','提交时间','操作'],
    exceptions:['异常类型','订单与宠物','参与人','服务时段','异常说明','状态','操作'],
    events:['提交人','订单与宠物','事件','说明','发生时间','信用处理'],
    credits:['喂养师','信用分','完成','评价','平均评分','退出','爽约','改期','操作'],
    settlements:['服务订单','主人','服务方','退款后金额','平台服务费','服务方应结','状态','操作'],
    withdrawals:['申请账号','提现金额','状态','申请时间','处理时间','操作'],
    payments:['付款人','收款人','订单类型','金额','状态','申请时间','操作'],
    refunds:['申请人','支付单','退款金额','原因','状态','申请时间','操作'],
     'referral-promoters':['账号','推荐码','状态','提交时间','审核意见','操作'],coupons:['优惠码','标题','类型','面额','状态','领取数','操作'],
    'referral-rewards':['推荐官','推荐码','好友','奖励','状态','提交时间','操作'],support:['提交人','问题类型','标题','描述','状态','更新时间','操作']
  };
  const panel = get('detail');
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('pudding-account') : null;
  let user, expiry, toastTimer, active, choice;
  let sessionVersion=0, listVersion=0, sending=false;
  let view='applications', status='pending', page=1, query='', items=[];
  const reportLabels={service:'服务纠纷',privacy:'隐私问题',safety:'安全问题',review:'评价举报',other:'其他'};
  const reportStatuses={open:'待处理',resolved:'已处理',rejected:'已驳回',all:'全部'};
  const eventLabels={cancelled:'取消订单',reschedule_requested:'申请改期',reschedule_accepted:'同意改期',reschedule_rejected:'拒绝改期',no_show:'爽约记录'};

  async function request(action, body) {
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),18000);
    try {
      const response = await fetch('/api/'+action,{
        method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',redirect:'error',
        headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,
        signal:controller.signal
      });
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error(result.message || '请求失败，请重试。'),{code:response.status});
      return result;
    } catch (error) {
      if (typeof error.code === 'number' && error.code >= 400) throw error;
      throw new Error('暂时无法确认结果，请检查网络并刷新。');
    } finally { clearTimeout(timeout); }
  }

  function toast(message) {
    get('toast').textContent=message;
    get('toast').hidden=false;
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>{ get('toast').hidden=true; },3200);
  }

  function clearDetail() {
    if (panel.open) panel.close();
    get('content').replaceChildren();
    get('feedback').value='';
    for (const name of ['review','report-review','credit-review']) get(name).hidden=true;
    get('credit-note').value='';
    get('credit-error').textContent='';
    get('credit-confirm').hidden=true;
    get('question').textContent='';
    get('error').textContent='';
    get('report-error').textContent='';
    choice=null;
    active=null;
  }
  function lock(message, offline=false) {
    user=null;
    listVersion++;
    clearTimeout(expiry);
    clearDetail();
    items=[];
    get('workspace').hidden=true;
    get('gate').hidden=false;
    get('auth').hidden=offline;
    get('retry').hidden=!offline;
    get('message').textContent=message;
    get('identity').textContent='';
    get('results').replaceChildren();
    get('query').value=query='';
    get('password').value='';
    get('auth-error').textContent='';
    get('toast').hidden=true;
    get('pages').hidden=true;
    document.querySelectorAll('.stats strong').forEach(el=>{el.textContent='—';});
    get('badge').hidden=true;
    get('report-badge').hidden=true;
  }

  async function session(force=false) {
    const current=++sessionVersion;
    try {
      const {user:next}=await request('session');
      if (current!==sessionVersion) return;
      if (!next?.adminSession) {
        lock(!next ? '请使用已授权的爪邻里账号登录。' : next.isAdmin ?
          '管理员权限已开通，请重新登录。' : '当前账号没有管理权限，请切换到管理员账号。');
        return;
      }
      if (user?.id===next.id && !force) return;
      lock('');
      user=next;
      get('gate').hidden=true;
      get('workspace').hidden=false;
      get('identity').textContent=user.username;
      get('username').value='';
      expiry=setTimeout(()=>session(true),Math.max(2000,user.expiresAt*1000-Date.now()+1000));
      navigate('applications');
    } catch (error) {
      if (current===sessionVersion) lock(error.message,true);
    }
  }
  get('retry').onclick=()=>session(true);
  get('auth').onsubmit=async event=>{
    event.preventDefault();
    const btn=get('submit-login');
    if (btn.disabled) return;
    ++sessionVersion;
    btn.disabled=true;
    btn.textContent='正在登录…';
    get('auth-error').textContent='';
    try {
      await request('login',{username:get('username').value.trim(),password:get('password').value,admin:true});
      channel?.postMessage('changed');
      await session(true);
      if (!user && !get('auth').hidden) get('auth-error').textContent='请允许本站使用 Cookie 后再试。';
    } catch (error) { get('auth-error').textContent=error.message; }
    finally {
      get('password').value='';
      btn.disabled=false;
      btn.textContent='登录管理后台';
    }
  };
  get('logout').onclick=async()=>{
    get('logout').disabled=true;
    ++sessionVersion;
    try {
      await request('logout',{});
      lock('已退出登录。');
      channel?.postMessage('changed');
    } catch (error) { lock('未能确认退出，请重新连接后重试。',true); }
    finally { get('logout').disabled=false; }
  };
  if (channel) channel.onmessage=()=>session(true);
  window.addEventListener('pagehide',()=>{ ++sessionVersion; lock('正在确认登录状态…',true); });
  window.addEventListener('pageshow',event=>{if (event.persisted) session(true);});
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden && user) session(); });

  const badge = key => labels[key] ? '<span class="pill '+key+'">'+labels[key]+'</span>' : '未申请';
  function fees(d) {
    if (!d?.services) return '—';
    return d.services.map(k=>(k==='cat'?'喂猫':'遛狗')+' ¥'+d[k+'Price']).join(' · ');
  }
  function creditStatus(row) {
    if (!row.creditEvent) return '不计分';
    if (row.decision==='exclude') return '已排除';
    if (row.decision==='count') return '已认定责任';
    return row.kind==='no_show'?'待核实':'默认计入';
  }
  function cells(row,index) {
    const inspect='<button class="inspect" data-index="'+index+'">查看处理</button>';
    if(view==='dispatch')return [esc(row.pet)+' · '+(row.service==='cat'?'喂猫':'遛狗')+(row.urgent?' <b>加急</b>':''),
      esc(row.city)+' '+esc(row.area),esc(row.day)+' '+esc(row.slot)+' · 共 '+row.visits+' 次','¥'+row.budget,
      [row.invited,row.viewed,row.applicants].join(' / '),Math.floor(row.age/60)+' 分钟',
      row.applicants?'待主人确认':`<button class="inspect" data-index="${index}">协助匹配</button>`];
    if(view==='shares')return [esc(row.title),row.rating+' 星',esc(row.body),date(row.submittedAt),badge(row.status),inspect];
    if(view==='identities')return [esc(row.username),date(row.created),badge(row.status),esc(row.reviewer||'—'),inspect];
    if(view==='incidents')return [esc(row.username),esc(row.title),esc(row.category),caseLabels[row.status],date(row.updated),inspect];
    if (view==='homes') return [esc(row.details.title)+'<small>'+esc(row.username)+'</small>',
      row.kind==='cafe'?'去我家撸猫':'家庭寄宿',esc(row.details.city+' · '+row.details.area),date(row.submittedAt),
      badge(row.status),'<button class="inspect" data-index="'+index+'">查看审核</button>'];
    if (view==='users') return [esc(row.username),esc(row.nickname||'—'),row.isAdmin?'管理员':'普通用户',
      row.pets+' 只',badge(row.status),row.restrictionStatus?'<span class="pill rejected">已限制</span>':'正常',date(row.createdAt),'<button class="inspect" data-index="'+index+'">管理限制</button>'];
    if (view==='reviews') return [esc(row.username),badge(row.status),esc(row.feedback||'—'),esc(row.reviewer||'历史记录'),date(row.reviewedAt)];
    if (view==='reports') return [esc(row.reporter),esc((row.petName||'订单')+' · '+(row.service==='cat'?'喂猫':'遛狗')),row.petAlert?'<strong class="pill open">宠物异常</strong>':esc(reportLabels[row.category]||row.category),esc(row.body),'<span class="pill '+row.status+'">'+reportStatuses[row.status]+'</span>',date(row.createdAt),'<button class="inspect" data-index="'+index+'">查看处理</button>'];
    if (view==='exceptions') {
      const kind={overdue_checkin:'逾期未打卡',report:row.petAlert?'宠物异常':'待处理举报',reschedule:'待响应改期',no_show:'爽约记录'}[row.anomalyType]||row.anomalyType;
      const status=row.anomalyType==='report'?(reportStatuses[row.status]||row.status):row.anomalyType==='reschedule'?'等待对方响应':row.anomalyType==='overdue_checkin'?'待核实':'待核实';
      return [esc(kind),esc((row.petName||'订单')+' · '+(row.service==='cat'?'喂猫':'遛狗'))+'<small>'+esc(row.requestId)+'</small>',esc([row.owner,row.sitter].filter(Boolean).join(' / ')),esc((row.serviceDate||'')+' '+(row.slot||'')),esc(row.body||row.extra||'—'),'<span class="pill open">'+esc(status)+'</span>','<button class="inspect" data-index="'+index+'">查看处理</button>'];
    }
    if (view==='events') return [esc(row.actor),esc((row.petName||'订单')+' · '+(row.service==='cat'?'喂猫':'遛狗'))+
      '<small>喂养师 '+esc(row.sitter||'未确认')+'</small>',esc(eventLabels[row.kind]||row.kind),esc(row.body),date(row.createdAt),
      row.creditEvent ? '<button class="inspect" data-index="'+index+'">'+creditStatus(row)+' · '+(row.canReviewCredit?'处理':'查看')+'</button>' : '不计分'];
    if (view==='credits') return [esc(row.name||row.username)+'<small>'+esc(row.username)+' · '+esc(row.city)+'</small>',
      '<strong>'+row.creditScore+'</strong><small>'+esc(row.creditLabel)+'</small>',row.completedCount+' 单',row.reviewCount+' 条',
      row.avgRating == null ? '—' : Number(row.avgRating).toFixed(2),row.cancelledCount+' 次',row.noShowCount+' 次',row.rescheduleCount+' 次',
      '<button class="inspect" data-index="'+index+'">订单异常</button>'];
    if (view==='settlements') return [esc(row.service+' · '+(row.petName||row.requestId)),esc(row.owner),esc(row.sitter),'¥'+(row.grossCents/100).toFixed(2),'¥'+(row.platformFeeCents/100).toFixed(2),'¥'+(row.sitterCents/100).toFixed(2),settlementBadge(row.status),'<button class="inspect" data-index="'+index+'">查看处理</button>'];
    if (view==='payments') return [esc(row.payer),esc(row.payee||'—'),row.orderType==='care'?'上门照护':'家庭预约','¥'+(row.amountCents/100).toFixed(2),badge(row.status),date(row.createdAt),'<button class="inspect" data-index="'+index+'">查看处理</button>'];
    if (view==='refunds') return [esc(row.requester),String(row.paymentId),'¥'+(row.amountCents/100).toFixed(2),esc(row.reason),badge(row.status),date(row.createdAt),'<button class="inspect" data-index="'+index+'">查看处理</button>'];
    if (view==='withdrawals') return [esc(row.username),'¥'+(row.amountCents/100).toFixed(2),badge(row.status),date(row.createdAt),date(row.reviewedAt||row.paidAt),'<button class="inspect" data-index="'+index+'">查看处理</button>'];
    if (view==='referral-promoters') return [esc(row.username),'<strong>'+esc(row.code)+'</strong>',badge(row.status),date(row.submittedAt),esc(row.feedback||'—'),'<button class="inspect" data-index="'+index+'">查看处理</button>'];
    if (view==='referral-rewards') return [esc(row.username),esc(row.code),esc(row.invitee), '¥'+(row.amountCents/100).toFixed(2),badge(row.status),date(row.createdAt),'<button class="inspect" data-index="'+index+'">查看处理</button>'];
    if (view==='coupons') return [esc(row.code),esc(row.title),row.kind==='percent'?'折扣':'满减',row.kind==='percent'?row.value+' 折':'¥'+(row.value/100).toFixed(2),badge(row.status),String(row.claimed),'<button class="inspect" data-index="'+index+'">管理</button>'];
    if (view==='support') return [esc(row.username),esc(row.category),esc(row.subject),esc(row.body),'<span class="pill '+row.status+'">'+({pending:'待处理',handling:'处理中',resolved:'已解决'}[row.status]||row.status)+'</span>',date(row.updatedAt),'<button class="inspect" data-index="'+index+'">查看处理</button>'];
    const d=row.details;
    const reviewable=row.status==='pending' && row.username!==user.username;
    return [
      '<strong>'+esc(d.name||row.username)+'</strong>'+(d.name?'<small>'+esc(row.username)+'</small>':''),
      d.city?esc(d.city+' · '+d.area):'—',esc(fees(d)),date(row.submittedAt),badge(row.status),
      '<button class="inspect" data-index="'+index+'">'+(reviewable?'去审核':'查看详情')+'</button>'
    ];
  }
  function draw(result) {
    if(view==='dispatch')dispatchMetrics(result.metrics);
    const headers=columns[view];
    items=result.items;
    for (const name of ['pending','approved','users','pets']) get('stat-'+name).textContent=result.stats[name];
    get('badge').hidden=!result.stats.pending;
    get('badge').textContent=result.stats.pending;
    if (view==='support') { const open=result.items.filter(item=>item.status==='pending').length; get('support-badge').hidden=!open; get('support-badge').textContent=open; }
    if (view==='reports') { const open=result.items.filter(item=>item.status==='open').length; get('report-badge').hidden=!open; get('report-badge').textContent=open; }
    const last=Math.max(1,Math.ceil(result.total/result.size));
    if (page>last) {page=last; load();return;}
    get('pages').hidden=!items.length;
    get('prev').disabled=page<=1;
    get('next').disabled=page>=last;
    get('count').textContent='共 '+result.total+' 条';
    get('page').textContent=page+' / '+last;
    if (!items.length) {
    const msg=query?'没有匹配的结果':view==='reviews'?'还没有审核记录':view==='reports'?'暂无订单纠纷':view==='events'?'暂无订单异常记录':view==='exceptions'?'暂无待处理异常':view==='credits'?'暂无信用明细':
        view==='applications' && status==='pending'?'暂无待审核申请':'暂无相关记录';
      get('results').innerHTML='<div class="empty"><img src="./images/friends.svg" alt=""><strong>'+msg+'</strong>'+
        (query?'<button class="inspect" id="clear">清空搜索</button>':view==='applications' && status==='pending'?
        '<p>新申请提交后，点击刷新即可查看。</p>':'')+'</div>';
      return;
    }
    const head=headers.map(label=>'<th scope="col">'+label+'</th>').join('');
    const rows=items.map((item,i)=>'<tr>'+cells(item,i).map((cell,j)=>
      '<td data-label="'+headers[j]+'"><div>'+cell+'</div></td>').join('')+'</tr>').join('');
    get('results').innerHTML='<table aria-label="'+titles[view]+'"><thead><tr>'+head+'</tr></thead><tbody>'+rows+'</tbody></table>';
  }
  function drawDashboard(result) {
    const stats=result.stats||{};
    document.querySelectorAll('[data-dashboard]').forEach(el=>{
      const key=el.dataset.dashboard, value=stats[key];
      el.textContent=key==='averageRating'?(value==null?'—':Number(value).toFixed(2)):(Number(value||0).toLocaleString('zh-CN'));
    });
    const rate=get('dashboard').querySelector('[data-dashboard-label="completionRate"]');
    if(rate)rate.textContent='完成率 '+Number(stats.completionRate||0)+'%';
    const box=get('dashboard-cities');
    box.innerHTML=(result.cities||[]).length?(result.cities.map(row=>'<p><span>'+esc(row.city)+'</span><b>'+Number(row.total||0)+'</b></p>').join('')):'<p>暂时还没有订单数据</p>';
  }
  document.querySelectorAll('[data-exception]').forEach(button=>button.onclick=()=>navigate('exceptions',button.dataset.exception));

  async function load() {
    if (!user) return;
    if(view==='dashboard') return loadDashboard();
    const current=++listVersion;
    get('pages').hidden=true;
    get('results').innerHTML='<p class="empty">正在读取…</p>';
    try {
      const params=new URLSearchParams(view==='exceptions'?{type:status,page,q:query}:{status,page,q:query});
      const result=await request('admin/'+(view==='exceptions'?'order-exceptions':view)+'?'+params);
      if (current!==listVersion) return;
      if (result.accountId!==user?.id) return session(true);
      draw(result);
    } catch (error) {
      if (current!==listVersion) return;
      if ([401,403].includes(error.code)) return lock(error.message);
      get('results').innerHTML='<p class="empty">'+esc(error.message)+' 请点击刷新重试。</p>';
    }
  }
  async function loadDashboard() {
    if(!user)return;
    get('dashboard-cities').innerHTML='<p>正在读取…</p>';
    try { const result=await request('admin/dashboard'); if(result.accountId!==user?.id)return session(true); drawDashboard(result); }
    catch(error){ get('dashboard-cities').innerHTML='<p>'+esc(error.message)+' 请点击刷新重试。</p>'; }
  }
  function navigate(next,filter='pending',keepQuery=false) {
    view=next;
    status=filter;
    page=1;
    if (!keepQuery) query=get('query').value='';
    get('dispatch-metrics').hidden=view!=='dispatch';
    get('new-coupon').hidden=view!=='coupons';
    get('dispatch-metrics').replaceChildren();
    get('query').placeholder={dispatch:'订单编号、宠物或区域',shares:'服务名称或评价文字',identities:'申请账号',incidents:'账号、家庭、类别或预约编号',homes:'账号、家庭名称或城市',applications:'账号、称呼或服务区域',users:'登录账号或昵称',reviews:'申请账号或审核人',reports:'举报人、订单或说明',events:'参与者、宠物或说明',exceptions:'订单、宠物或参与人',credits:'账号、称呼或城市',support:'标题、描述、称呼或联系方式'}[view];
    get('title').textContent=titles[view];
    get('hint').textContent=tips[view]+' 时间按北京时间显示。';
     get('filters').hidden=view==='dashboard'||view==='coupons'||(view!=='shares' && view!=='identities' && view!=='incidents' && view!=='homes' && view!=='applications' && view!=='reports' && view!=='events' && view!=='exceptions' && view!=='settlements' && view!=='payments' && view!=='refunds' && view!=='withdrawals' && view!=='support' && !view.startsWith('referral-'));
    get('list').hidden=view==='dashboard';
    get('dashboard').hidden=view!=='dashboard';
    document.querySelectorAll('#filters button').forEach(b=>{
      const withdrawalLabels={pending:'待审核',approved:'待人工打款',paid:'已人工打款',rejected:'已驳回',cancelled:'已取消',all:'全部'};
      const withdrawalStates=Object.keys(withdrawalLabels), paymentLabels={pending:'待支付',paid:'已支付',held:'托管中',released:'已释放',refund_pending:'退款审核中',partially_refunded:'部分退款',refunded:'已退款',failed:'失败',cancelled:'已取消',all:'全部'}, refundLabels={pending:'待审核',approved:'已批准',rejected:'已驳回',processed:'已处理',cancelled:'已取消',all:'全部'};
      const standardStates=['pending','approved','rejected','withdrawn','all'];
      const label=view==='reports'?reportStatuses[b.dataset.status]:view==='events'?(eventLabels[b.dataset.status]||'全部'):
        view==='exceptions'?({all:'全部',overdue_checkin:'逾期未打卡',report:'待处理举报',reschedule:'待响应改期',no_show:'爽约记录'}[b.dataset.status]||''):
        view==='support'?({pending:'待处理',handling:'处理中',resolved:'已解决',all:'全部'}[b.dataset.status]||''):
        view==='withdrawals'?withdrawalLabels[b.dataset.status]:view==='payments'?paymentLabels[b.dataset.status]:view==='refunds'?refundLabels[b.dataset.status]:({pending:'待审核',approved:'已通过',rejected:'已驳回',withdrawn:'已撤回',paid:'已发放',all:'全部'}[b.dataset.status]);
      b.textContent=label||'';
      b.hidden=view==='dashboard'||view==='settlements'||
        (view==='withdrawals'&&!withdrawalStates.includes(b.dataset.status)) ||
        (view==='payments'&&!Object.keys(paymentLabels).includes(b.dataset.status)) ||
        (view==='refunds'&&!Object.keys(refundLabels).includes(b.dataset.status)) ||
        (view==='homes'&&b.dataset.status==='withdrawn') ||
        (view==='exceptions'&&!['all','overdue_checkin','report','reschedule','no_show'].includes(b.dataset.status)) ||
        (view==='reports'&&!['open','resolved','rejected','all'].includes(b.dataset.status)) ||
        (view==='events'&&!['all','cancelled','reschedule_requested','reschedule_accepted','reschedule_rejected','no_show'].includes(b.dataset.status)) ||
        (view==='support'&&!['pending','handling','resolved','all'].includes(b.dataset.status)) ||
        (view==='referral-promoters'&&!['pending','approved','rejected','withdrawn','all'].includes(b.dataset.status)) ||
        (view==='referral-rewards'&&!['pending','approved','rejected','paid','all'].includes(b.dataset.status)) ||
        (!['reports','events','exceptions','settlements','payments','refunds','withdrawals','support','referral-promoters','referral-rewards','coupons'].includes(view)&&!standardStates.includes(b.dataset.status));
    });
    if(view==='dispatch'){
      get('filters').hidden=false;
      document.querySelectorAll('#filters button').forEach(b=>{
        const label={pending:'超时无人申请',all:'全部待接'}[b.dataset.status];
        b.hidden=!label;b.textContent=label||'';
      });
    }
    if(view==='incidents'){
      document.querySelectorAll('#filters button').forEach(b=>{
        const options={...caseLabels,all:'全部'};
        b.hidden=!options[b.dataset.status];
        b.textContent=options[b.dataset.status]||'';
      });
    }
    document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
    document.querySelectorAll('#filters button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.status===status)));
    load();
  }
  document.querySelectorAll('[data-view]').forEach(b=>{ b.onclick=()=>navigate(b.dataset.view,b.dataset.view==='reports'?'open':b.dataset.view==='events'||b.dataset.view==='exceptions'||b.dataset.view==='settlements'?'all':b.dataset.view==='withdrawals'||b.dataset.view==='refunds'?'pending':b.dataset.view==='payments'?'all':b.dataset.status); });
  document.querySelectorAll('#filters button').forEach(b=>{ b.onclick=()=>navigate(view,b.dataset.status,true); });
  function search() {query=get('query').value.trim();page=1;load();}
  get('search').onsubmit=event=>{event.preventDefault();search();};
  get('query').oninput=()=>{if (!get('query').value && query) search();};
  get('refresh').onclick=()=>{if(get('query').value.trim()!==query) search(); else load();};
  get('new-coupon').onclick=()=>newCoupon();
  get('prev').onclick=()=>{page--;load();};
  get('next').onclick=()=>{page++;load();};
  get('dashboard-refresh').onclick=()=>{if(view==='dashboard')loadDashboard();};

  function confirmDecision(decision) {
    choice=decision;
    const reject=decision==='rejected';
    get('error').textContent='';
    get('feedback').readOnly=!!decision;
    get('review').querySelector('.decisions').hidden=!!decision;
    get('confirm').hidden=!decision;
    if (decision) {
      get('question').textContent='确认'+(reject?(active.status==='pending'?'驳回':'下架'):'通过')+'「'+(active.details.title||active.details.name)+'」？结果将立即对申请人可见。';
      get('send').textContent=reject?(active.status==='pending'?'确认驳回':'确认下架'):'确认通过';
      get('send').className=reject?'reject':'primary';
      get('confirm').scrollIntoView({block:'nearest'});
    }
  }
  function dispatchMetrics(m){
    const value=m.dispatched?Math.round(100*m.matched/m.dispatched)+'%':'—';
    const elapsed=m.seconds==null?'—':m.seconds<60?m.seconds+' 秒':Math.round(m.seconds/60)+' 分';
    get('dispatch-metrics').innerHTML=`<div class="dashboard-grid">
      ${[['待接需求',m.open],['超 30 分钟无人申请',m.delayed],['派单成功率',value],['平均接单用时',elapsed]]
        .map(([k,v])=>`<article><span>${k}</span><strong>${v}</strong></article>`).join('')}</div>
      <p class="note">近 30 天发过邀请的 ${m.dispatched} 单中，${m.matched} 单已由主人确认人选。用时从发布算到确认，含后续取消的订单。</p>`;
  }
  async function assist(row){
    active=row;
    get('detail-title').textContent='协助匹配';
    get('content').innerHTML=`<div class="applicant"><strong>${esc(row.pet)} · ${row.service==='cat'?'喂猫':'遛狗'}</strong>¥${row.budget}/次</div>
      <p>${esc(row.city)} · ${esc(row.area)} · ${esc(row.day)} 起，共 ${row.visits} 次</p>
      <p class="note">只邀请符合整单档期、报价和接单偏好的同区喂养师。系统会记录经办管理员，双方仍需自行确认。</p>
      <div id="assist-list">正在核对档期…</div>`;
    panel.showModal();panel.scrollTop=0;
    const list=get('assist-list');
    try{
      const result=await request('admin/dispatch?id='+encodeURIComponent(row.id));
      if(active!==row||result.accountId!==user?.id)return;
      list.innerHTML=result.candidates.length?result.candidates.map((c,i)=>`<div class="assist-item"><strong>${esc(c.name)}</strong>
        <span>${esc(c.area)} · ¥${c.price}/次</span><button class="inspect" data-candidate="${i}">发送邀请</button></div>`).join(''):
        '<p>暂无可邀请人选。已有申请、邀请名额已满、本人参与或无合适人选时，无法补邀。</p>';
      list.onclick=async e=>{
        const btn=e.target.closest('[data-candidate]');
        if(!btn||sending||active!==row)return;
        const c=result.candidates[btn.dataset.candidate];
        if(!confirm('确认以平台名义邀请「'+c.name+'」查看这笔需求？'))return;
        sending=btn.disabled=get('dismiss').disabled=true;
        try {
          await request('admin/dispatch',{id:row.id,sitterId:c.id,accountId:user.id});
          if(active===row){clearDetail();toast('已发送平台协助邀请');load();}
        }catch(error){if(active===row)toast(error.message);}
        finally{sending=btn.disabled=get('dismiss').disabled=false;}
      };
    }catch(error){if(active===row)list.textContent=error.message;}
  }
  function show(row) {
    if (!row || sending) return;
    if(view==='dispatch')return assist(row);
    if(view==='shares')return showShare(row);
    if(view==='identities'||view==='incidents')return showSafety(row);
    if(view==='exceptions')return showException(row);
    if(view==='users')return showUserRestriction(row);
    if(view==='settlements')return showSettlement(row);
    if(view==='payments')return showPayment(row);
    if(view==='refunds')return showRefund(row);
    if(view==='withdrawals')return showWithdrawal(row);
    if (view==='credits') {
      get('query').value=query=row.username;
      return navigate('events','all',true);
    }
    get('detail-title').textContent=({reports:'订单纠纷',events:'核实信用记录'})[view]||'喂养师申请';
    get('review').querySelector('[data-decision="approved"]').hidden=false;
    get('review').querySelector('[data-decision="rejected"]').textContent='驳回申请';
    if (view==='homes') return showHome(row);
    if (view==='events') return showCredit(row);
    if (view==='reports') return showReport(row);
    if (view==='support') return showSupport(row);
    if (view==='referral-promoters') return showReferralPromoter(row);
    if (view==='referral-rewards') return showReferralReward(row);
    if (view==='coupons') return showCoupon(row);
    active=row;
    const d=row.details;
    const own=row.username===user.username;
    const field=(label,value)=>'<dt>'+label+'</dt><dd>'+esc(value)+'</dd>';
    get('content').innerHTML='<div class="applicant"><strong>'+esc(d.name||row.username)+'</strong>'+badge(row.status)+'</div><dl>'+
      field('登录账号',row.username)+field('提交时间',date(row.submittedAt))+
      (d.services ? field('服务范围',d.city+' · '+d.area+' · '+d.radius+' 公里内')+field('每次报价',fees(d)+'（约 30 分钟）')+
        field('方便上门',d.days.join('、')+' · '+d.times.join('、'))+field('照护经验',d.experience) :
        field('申请资料','已撤回，申请内容已清除。'))+
      (row.reviewedAt?field('审核人',row.reviewer||'历史记录')+field('审核时间',date(row.reviewedAt))+
      field('审核意见',row.feedback||'未填写'):'')+'</dl>'+
      (own && row.status==='pending'?'<p class="note">不能审核自己的申请，请由其他管理员处理。</p>':'');
    get('review').hidden=own || row.status!=='pending';
    confirmDecision(null);
    panel.showModal();
    panel.scrollTop=0;
  }
  function showException(row) {
    active=row;
    if (row.anomalyType==='report') return showReport({...row,reporter:row.actor,category:row.category,adminNote:row.adminNote});
    if (row.anomalyType==='no_show') return showCredit({...row,kind:'no_show'});
    const field=(label,value)=>'<dt>'+label+'</dt><dd>'+esc(value||'—')+'</dd>';
    const kind={overdue_checkin:'逾期未打卡',reschedule:'待响应改期'}[row.anomalyType]||'异常订单';
    get('detail-title').textContent=kind;
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.petName||'订单')+'</strong><span class="pill open">待处理</span></div><dl>'+field('订单编号',row.requestId)+field('主人',row.owner)+field('喂养师',row.sitter)+field('服务日期',(row.serviceDate||'')+' '+(row.slot||''))+field('异常说明',row.body||row.extra)+field('记录时间',date(row.createdAt))+'</dl>'+ (row.anomalyType==='overdue_checkin'?'<p class="note">请先联系订单双方确认是否已完成服务。确认后可在订单详情补录服务打卡，异常订单中心会在打卡后自动消失。</p>':'<p class="note">请在订单详情查看双方沟通和改期安排，处理结果会写入订单事件。</p>');
    get('review').hidden=true; get('report-review').hidden=true; get('credit-review').hidden=true; panel.showModal();panel.scrollTop=0;
  }
  function showUserRestriction(row) {
    active=row;
    get('detail-title').textContent='账号限制';
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.username)+'</strong></div><dl><dt>昵称</dt><dd>'+esc(row.nickname||'—')+'</dd><dt>当前状态</dt><dd>'+ (row.restrictionStatus?'已限制':'正常')+'</dd></dl><form id="restriction-form"><label>限制原因<textarea name="reason" maxlength="300" rows="3" placeholder="说明限制原因，至少 2 个字"></textarea></label><label>限制时长<select name="days"><option value="7">7 天</option><option value="30">30 天</option><option value="0">长期</option></select></label><p role="alert"></p><div class="decisions">'+(row.restrictionStatus?'<button type="button" class="outline" data-revoke>解除限制</button>':'')+'<button class="primary" type="submit">保存限制</button></div></form>';
    get('review').hidden=true;get('report-review').hidden=true;get('credit-review').hidden=true;panel.showModal();panel.scrollTop=0;
    const form=get('restriction-form'), error=form.querySelector('[role=alert]');
    form.querySelector('[data-revoke]')?.addEventListener('click',async()=>{if(sending)return;sending=true;try{await request('admin/restriction',{accountId:user.id,target:row.accountId,action:'revoke'});clearDetail();toast('账号限制已解除');load();}catch(e){error.textContent=e.message;}finally{sending=false;}});
    form.onsubmit=async event=>{event.preventDefault();if(sending)return;const reason=form.elements.reason.value.trim();if(reason.length<2){error.textContent='请填写至少 2 个字的限制原因。';return;}const days=Number(form.elements.days.value);sending=true;try{await request('admin/restriction',{accountId:user.id,target:row.accountId,action:'block',reason,expiresAt:days?Math.floor(Date.now()/1000)+days*86400:null});clearDetail();toast('账号限制已保存');load();}catch(e){error.textContent=e.message;}finally{sending=false;}};
  }
  function settlementBadge(status) {
    const names={unpaid:'收款待确认',pending:'待审核',held:'暂缓结算',approved:'可提现',refunding:'退款中',cancelled:'已取消',paid:'已发放'};
    return '<span class="pill '+esc(status)+'">'+esc(names[status]||status)+'</span>';
  }
  function showSettlement(row) {
    active=row;
    const field=(label,value)=>'<dt>'+label+'</dt><dd>'+esc(value||'—')+'</dd>';
    get('detail-title').textContent=row.service+' · 结算台账';
    const actions=row.participant?'不能审核自己参与的订单。':
      ['pending','held'].includes(row.status)?(row.status==='pending'?'<button class="outline" data-settlement="held">暂缓结算</button>':'')+
      '<button class="primary" data-settlement="approved">确认可结算</button>':'';
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.petName||row.requestId)+'</strong>'+settlementBadge(row.status)+'</div><dl>'+
      field('订单编号',row.requestId)+field('主人',row.owner)+field(row.kind==='home'?'寄宿房主':'喂养师',row.sitter)+
      field('退款后金额','¥'+(row.grossCents/100).toFixed(2))+field('平台服务费','¥'+(row.platformFeeCents/100).toFixed(2))+
      field('服务方应结','¥'+(row.sitterCents/100).toFixed(2))+field('创建时间',date(row.createdAt))+field('处理备注',row.note)+
      '</dl><p class="note">仅确认收款且无进行中退款的订单可结算。审核通过后由服务方申请提现，在提现申请中登记人工打款。</p><div class="decisions">'+actions+'</div>';
    get('review').hidden=true;get('report-review').hidden=true;get('credit-review').hidden=true;panel.showModal();panel.scrollTop=0;
    get('content').querySelectorAll('[data-settlement]').forEach(btn=>btn.onclick=async()=>{if(sending)return;sending=btn.disabled=true;try{await request('admin/settlements',{accountId:user.id,kind:row.kind,id:row.id,decision:btn.dataset.settlement,note:''});clearDetail();toast('结算台账已更新');load();}catch(e){toast(e.message);btn.disabled=false;}finally{sending=false;}});
  }
  function showWithdrawal(row) {
    active=row;
    const state={pending:'待审核',approved:'待人工打款',paid:'已人工打款',rejected:'已驳回',cancelled:'已取消'};
    get('detail-title').textContent='提现申请';
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.username)+'</strong><span class="pill '+row.status+'">'+state[row.status]+'</span></div><dl><dt>提现金额</dt><dd>¥'+(row.amountCents/100).toFixed(2)+'</dd><dt>申请时间</dt><dd>'+date(row.createdAt)+'</dd><dt>处理备注</dt><dd>'+esc(row.note||'—')+'</dd></dl><p class="note">请核对服务方的线下收款信息后再进行人工打款。平台不会在此页面自动转账。</p>'+(row.status==='pending'?'<label>处理备注<textarea id="withdrawal-note" maxlength="300" rows="3"></textarea></label><div class="decisions"><button class="reject" data-withdrawal="rejected">驳回申请</button><button class="primary" data-withdrawal="approved">批准提现</button></div>':row.status==='approved'?'<button class="primary" data-withdrawal="paid">标记已人工打款</button>':'');
    get('review').hidden=true;get('report-review').hidden=true;get('credit-review').hidden=true;panel.showModal();panel.scrollTop=0;
    get('content').querySelectorAll('[data-withdrawal]').forEach(btn=>btn.onclick=async()=>{if(sending)return;sending=btn.disabled=true;try{await request('admin/withdrawals',{accountId:user.id,id:row.id,decision:btn.dataset.withdrawal,note:get('withdrawal-note')?.value.trim()||''});clearDetail();toast('提现申请已处理');load();}catch(e){toast(e.message);btn.disabled=false;}finally{sending=false;}});
  }
  function showPayment(row) {
    active=row; get('detail-title').textContent='支付与托管';
    const states={pending:'待支付',paid:'已支付',held:'平台托管中',released:'已释放',refund_pending:'退款审核中',partially_refunded:'部分退款',refunded:'已退款',failed:'失败',cancelled:'已取消'};
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.payer)+'</strong><span class="pill '+row.status+'">'+(states[row.status]||row.status)+'</span></div><dl><dt>订单编号</dt><dd>'+esc(row.orderId)+'</dd><dt>付款人</dt><dd>'+esc(row.payer)+'</dd><dt>收款人</dt><dd>'+esc(row.payee||'—')+'</dd><dt>支付金额</dt><dd>¥'+(row.amountCents/100).toFixed(2)+'</dd><dt>平台服务费</dt><dd>¥'+(row.platformFeeCents/100).toFixed(2)+'</dd></dl><p class="note">支付单和托管状态是内部记录。实际收款、退款和分账必须在已配置的支付渠道完成。</p>'+(row.status==='paid'?'<button class="primary" data-payment="hold">转入平台托管</button>':row.status==='held'?'<button class="primary" data-payment="release">释放给服务方</button>':'');
    get('review').hidden=true;get('report-review').hidden=true;get('credit-review').hidden=true;panel.showModal();panel.scrollTop=0;
    get('content').querySelectorAll('[data-payment]').forEach(btn=>btn.onclick=async()=>{if(sending)return;sending=btn.disabled=true;try{await request('admin/payments',{accountId:user.id,id:row.id,action:btn.dataset.payment,note:''});clearDetail();toast('支付托管状态已更新');load();}catch(e){toast(e.message);btn.disabled=false;}finally{sending=false;}});
  }
  function showRefund(row) {
    active=row; get('detail-title').textContent='退款申请';
    const states={pending:'待审核',approved:'已批准',rejected:'已驳回',processed:'已处理',cancelled:'已取消'};
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.requester)+'</strong><span class="pill '+row.status+'">'+(states[row.status]||row.status)+'</span></div><dl><dt>支付单</dt><dd>'+row.paymentId+'</dd><dt>退款金额</dt><dd>¥'+(row.amountCents/100).toFixed(2)+'</dd><dt>原因</dt><dd>'+esc(row.reason)+'</dd></dl><p class="note">请先在实际支付渠道核实退款结果，再点击“已处理”。</p>'+(row.status==='pending'?'<div class="decisions"><button class="reject" data-refund="rejected">驳回</button><button class="primary" data-refund="approved">批准退款</button></div>':row.status==='approved'?'<button class="primary" data-refund="processed">标记已处理</button>':'');
    get('review').hidden=true;get('report-review').hidden=true;get('credit-review').hidden=true;panel.showModal();panel.scrollTop=0;
    get('content').querySelectorAll('[data-refund]').forEach(btn=>btn.onclick=async()=>{if(sending)return;sending=btn.disabled=true;try{await request('admin/refunds',{accountId:user.id,id:row.id,action:btn.dataset.refund,note:''});clearDetail();toast('退款申请已处理');load();}catch(e){toast(e.message);btn.disabled=false;}finally{sending=false;}});
  }
  function showReferralPromoter(row) {
    active=row; get('detail-title').textContent='推荐官申请';
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.username)+'</strong>'+badge(row.status)+'</div><dl>'+
      '<dt>推荐码</dt><dd>'+esc(row.code)+'</dd><dt>提交时间</dt><dd>'+date(row.submittedAt)+'</dd><dt>审核意见</dt><dd>'+esc(row.feedback||'—')+'</dd></dl>'+
      (row.status==='pending'?'<label>审核说明<textarea id="referral-note" maxlength="300" rows="3"></textarea></label><div class="decisions"><button class="reject" data-referral-promoter="rejected">驳回</button><button class="primary" data-referral-promoter="approved">通过</button></div>':'');
    get('review').hidden=true; panel.showModal(); panel.scrollTop=0;
    get('content').querySelectorAll('[data-referral-promoter]').forEach(btn=>btn.onclick=async()=>{
      const note=get('referral-note')?.value.trim()||''; sending=btn.disabled=true;
      try{await request('admin/referral-promoter-review',{accountId:user.id,accountIdTarget:row.accountId,decision:btn.dataset.referralPromoter,note});clearDetail();toast('推荐官申请已处理');load();}
      catch(e){toast(e.message);btn.disabled=false;} finally{sending=false;}
    });
  }
  function showReferralReward(row) {
    active=row; get('detail-title').textContent='推广奖励';
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.username)+' · '+esc(row.invitee)+'</strong>'+badge(row.status)+'</div><dl>'+
      '<dt>推荐码</dt><dd>'+esc(row.code)+'</dd><dt>奖励金额</dt><dd>¥'+(row.amountCents/100).toFixed(2)+'</dd><dt>提交时间</dt><dd>'+date(row.createdAt)+'</dd><dt>备注</dt><dd>'+esc(row.note||'—')+'</dd></dl>'+
      (row.status==='pending'?'<label>审核说明<textarea id="reward-note" maxlength="300" rows="3"></textarea></label><div class="decisions"><button class="reject" data-reward="rejected">驳回</button><button class="primary" data-reward="approved">通过审核</button></div>':row.status==='approved'?'<button class="primary" data-reward="paid">标记已人工发放</button>':'');
    get('review').hidden=true; panel.showModal(); panel.scrollTop=0;
    get('content').querySelectorAll('[data-reward]').forEach(btn=>btn.onclick=async()=>{
      const note=get('reward-note')?.value.trim()||''; sending=btn.disabled=true;
      try{await request('admin/referral-review',{accountId:user.id,id:row.id,decision:btn.dataset.reward,note});clearDetail();toast('推广奖励已处理');load();}
      catch(e){toast(e.message);btn.disabled=false;} finally{sending=false;}
    });
  }
  function showCoupon(row) {
    active=row; get('detail-title').textContent='优惠券';
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.title)+'</strong>'+badge(row.status)+'</div><dl><dt>优惠码</dt><dd>'+esc(row.code)+'</dd><dt>面额</dt><dd>'+(row.kind==='percent'?row.value+' 折':'¥'+(row.value/100).toFixed(2))+'</dd><dt>已领取</dt><dd>'+row.claimed+' 张</dd></dl>'+(row.status==='active'?'<button class="primary" data-coupon-action="pause">暂停发放</button>':'<button class="primary" data-coupon-action="active">恢复发放</button>');
    get('review').hidden=true;get('report-review').hidden=true;get('credit-review').hidden=true;panel.showModal();panel.scrollTop=0;
    get('content').querySelector('[data-coupon-action]').onclick=async()=>{try{await request('admin/coupons',{accountId:user.id,id:row.id,action:get('content').querySelector('[data-coupon-action]').dataset.couponAction});clearDetail();toast('优惠券状态已更新');load();}catch(e){toast(e.message);}};
  }
  function newCoupon() {
    get('detail-title').textContent='新建优惠券';
    get('content').innerHTML='<form id="coupon-create"><label>优惠码<input name="code" maxlength="32" required placeholder="例如 FIRST10"></label><label>标题<input name="title" maxlength="60" required placeholder="首单立减 10 元"></label><label>类型<select name="kind"><option value="fixed">固定金额</option><option value="percent">折扣</option></select></label><label>面额<input name="value" type="number" min="1" max="999999" required></label><label>最低消费（分）<input name="minAmountCents" type="number" min="0" value="0"></label><p role="alert"></p><button class="primary" type="submit">创建优惠券</button></form>';
    get('review').hidden=true;get('report-review').hidden=true;get('credit-review').hidden=true;panel.showModal();panel.scrollTop=0;
    const form=get('coupon-create'),error=form.querySelector('[role=alert]');
    form.onsubmit=async event=>{event.preventDefault();if(sending)return;sending=true;try{const f=new FormData(form);await request('admin/coupons',{accountId:user.id,action:'create',code:f.get('code'),title:f.get('title'),kind:f.get('kind'),value:Number(f.get('value')),minAmountCents:Number(f.get('minAmountCents')||0)});clearDetail();toast('优惠券已创建');navigate('coupons','all');}catch(e){error.textContent=e.message;}finally{sending=false;}};
  }
  function showSupport(row) {
    active=row; get('detail-title').textContent='客服工单';
    const state={pending:'待处理',handling:'处理中',resolved:'已解决'};
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.subject)+'</strong><span class="pill '+row.status+'">'+state[row.status]+'</span></div><dl>'+
      '<dt>提交人</dt><dd>'+esc(row.username)+'</dd><dt>问题类型</dt><dd>'+esc(row.category)+'</dd><dt>联系方式</dt><dd>'+esc(row.contact||'未填写')+'</dd><dt>提交时间</dt><dd>'+date(row.createdAt)+'</dd><dt>问题描述</dt><dd>'+esc(row.body)+'</dd><dt>当前回复</dt><dd>'+esc(row.reply||'暂无')+'</dd></dl>'+
      '<form id="support-review"><label>客服回复<textarea name="reply" maxlength="1200" rows="5" placeholder="写给用户的处理结果或下一步指引">'+esc(row.reply||'')+'</textarea></label><label>更新状态<select name="status"><option value="handling" '+(row.status==='handling'?'selected':'')+'>处理中</option><option value="resolved" '+(row.status==='resolved'?'selected':'')+'>已解决</option></select></label><p role="alert"></p><button class="primary" type="submit">保存客服处理</button></form>';
    get('review').hidden=true; get('report-review').hidden=true; get('credit-review').hidden=true; panel.showModal(); panel.scrollTop=0;
    const form=get('support-review'); form.onsubmit=async event=>{event.preventDefault();if(sending)return;const button=form.querySelector('button'),error=form.querySelector('[role=alert]');sending=button.disabled=true;error.textContent='';try{await request('admin/support-action',{accountId:user.id,id:row.id,status:form.elements.status.value,reply:form.elements.reply.value});clearDetail();toast('客服工单已更新');load();}catch(e){error.textContent=e.message;}finally{sending=button.disabled=false;}};
  }
  get('results').onclick=event=>{
    if (event.target.id==='clear') {get('query').value='';search();return;}
    const btn=event.target.closest('[data-index]');
    if (btn) show(items[btn.dataset.index]);
  };
  get('dismiss').onclick=clearDetail;
  panel.addEventListener('cancel',event=>{event.preventDefault();if (!sending) clearDetail();});
  get('cancel').onclick=()=>confirmDecision(null);
  document.querySelectorAll('[data-decision]').forEach(btn=>{
    btn.onclick=()=>{
      if (btn.dataset.decision==='rejected' && !get('feedback').value.trim()) {
        get('error').textContent='请填写驳回原因，方便申请人修改后重新提交。';
        get('feedback').focus();
        get('error').scrollIntoView({block:'nearest'});
        return;
      }
      if(view==='homes'&&btn.dataset.decision==='approved'&&document.querySelector('[data-check]:not(:checked)')){
        get('error').textContent='请先逐项核实原件和接待条件。';return;
      }
      confirmDecision(btn.dataset.decision);
    };
  });
  get('review').onsubmit=async event=>{
    event.preventDefault();
    if (!active || !choice || sending) return;
    const current=active;
    const decision=choice;
    const send=get('send');
    const previous=send.textContent;
    sending=send.disabled=get('dismiss').disabled=get('cancel').disabled=true;
    send.textContent='正在提交…';
    try {
      const payload={accountId:user.id,id:current.id,feedback:get('feedback').value.trim()};
      if(view==='homes') await request('admin/home-review',{...payload,status:decision,version:current.version,checklist:Object.fromEntries([...document.querySelectorAll('[data-check]')].map(el=>[el.dataset.check,el.checked]))});
      else await request('admin/review',{...payload,decision});
      if (current!==active) return;
      clearDetail();
      toast(decision==='approved'?'已通过申请':current.status==='pending'?'已驳回申请，反馈已保存':'家庭已下架');
      load();
    } catch (error) {
      if (current!==active) return;
      if ([401,403].includes(error.code)) return lock(error.message);
      if (error.code===409) {
        clearDetail();
        toast(error.message);
        load();
      } else {
        confirmDecision(null);
        get('error').textContent=error.message;
        get('error').scrollIntoView({block:'nearest'});
      }
    } finally {
      sending=send.disabled=get('dismiss').disabled=get('cancel').disabled=false;
      send.textContent=previous;
    }
  };
  const caseLabels={pending:'待处理',handling:'处理中',resolved:'已回复'};
  function showShare(row){
    active=row;
    get('detail-title').textContent='匿名公开评价';
    const pending=row.status==='pending', canAct=row.canReview&&(pending||row.status==='approved');
    get('content').innerHTML=`<div class="applicant"><strong>${esc(row.title)} · ${row.rating} 星</strong>${badge(row.status)}</div>
      <p class="note">${esc(row.body)}</p>${row.reason?'<p>处理说明　'+esc(row.reason)+'</p>':''}
      ${!row.canReview?'<p>不能审核自己参与的订单。</p>':''}
      ${canAct?`<form id="process-share">
        <label>驳回或下架原因（作者可见）<textarea name="reason" maxlength="300"></textarea></label>
        <p role="alert"></p>
        <button type="submit" value="rejected" class="inspect">${pending?'驳回申请':'停止公开'}</button>
        ${pending?'<button class="primary" type="submit" value="approved">通过并公开</button>':''}
      </form>`:''}`;
    panel.showModal();panel.scrollTop=0;
    if(!canAct)return;
    const form=get('process-share');
    form.onsubmit=async e=>{
      e.preventDefault();
      if(sending||active!==row||!e.submitter)return;
      const status=e.submitter.value;
      if(status==='approved'&&!confirm('已核对内容不含隐私，确认公开这条评价？'))return;
      sending=get('dismiss').disabled=true;
      try{
        await request('admin/share-review',{accountId:user.id,id:row.id,status,reason:form.elements.reason.value});
        if(active===row){clearDetail();toast('评价已处理');load();}
      }catch(err){form.querySelector('[role=alert]').textContent=err.message;}
      finally{sending=get('dismiss').disabled=false;}
    };
  }
  function showSafety(row){
    active=row;
    const identity=view==='identities',own=row.username===user.username;
    get('detail-title').textContent=titles[view];
    const field=(label,value)=>'<dt>'+label+'</dt><dd>'+esc(value||'—')+'</dd>';
    const options=identity?(row.status==='pending'?{arrange:'发送面核安排',approve:'核验通过',reject:'驳回申请'}:
      row.status==='approved'?{revoke:'撤销实名核验'}:{}):row.status==='resolved'?{}:{handling:'更新进度',resolved:'处理完毕'};
    const canAct=!own&&Object.keys(options).length;
    get('content').innerHTML='<dl>'+field('账号',row.username)+field('申请时间',date(row.created))+
      (identity?field('面核安排',row.instructions):field('预约编号',row.booking)+field('家庭',row.title)+field('类别',row.category)+field('事件说明',row.body))+
      field('经办人',row.reviewer)+field('上次意见',row.feedback)+'</dl>'+
      (own?'<p>本人不能处理此记录。</p>':'')+
      (canAct?`<form id="process-safety"><label>处理方式<select name="action">${Object.entries(options).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')}</select></label>
        <div id="proof-fields" hidden>
          <label>现场动态码<input name="code" maxlength="10" autocomplete="off"></label>
          <label><input type="checkbox" name="original">已核验证件原件、真实姓名及有效期</label>
          <label><input type="checkbox" name="match">已当面确认证件持有人与当前账号使用者一致</label>
        </div>
        <label>处理说明（申请人可见）<textarea name="feedback" maxlength="300" placeholder="面核安排请写明公共场所和时间。请勿记录姓名、证件号或联系方式。"></textarea></label>
        <p role="alert"></p><button class="primary" type="submit">确认提交</button></form>`:'');
    panel.showModal();panel.scrollTop=0;
    if(!canAct)return;
    const form=get('process-safety'),sel=form.elements.namedItem('action');
    sel.onchange=()=>{get('proof-fields').hidden=sel.value!=='approve';};
    form.onsubmit=async e=>{
      e.preventDefault();
      if(sending||row!==active)return;
      const fields=new FormData(form),error=form.querySelector('[role=alert]'),submit=form.querySelector('button');
      if(sel.value==='revoke'&&!confirm('撤销后该账号的家庭将下架，未确认的预约会被婉拒。确认撤销？'))return;
      sending=submit.disabled=get('dismiss').disabled=true;
      try{
        await request('admin/safety',{accountId:user.id,id:row.id,version:row.version,action:sel.value,
          feedback:fields.get('feedback').trim(),code:fields.get('code').trim().toUpperCase(),
          original:fields.has('original'),match:fields.has('match')});
        if(active!==row)return;
        clearDetail();toast('处理结果已保存');load();
      }catch(err){error.textContent=err.message;}
      finally{sending=submit.disabled=get('dismiss').disabled=false;}
    };
  }
  const homeChecks={usage:'已核实房屋用途、场地授权及适用的业主同意',operator:'已核实经营主体登记或适用豁免',food:'已核实餐饮许可、食品备案或无需办理的依据',welfare:'已核实防逃、动物健康与隔离措施',fire:'已核实场地疏散、安全与有效期限'};
  function showHome(row) {
    active=row;
    const d=row.details,cafe=row.kind==='cafe',own=user.username===row.username,q=JSON.parse(row.qualification||'null');
    const field=(label,value)=>'<dt>'+label+'</dt><dd>'+esc(value||'—')+'</dd>';
    get('detail-title').textContent=cafe?'去我家撸猫 · 家庭审核':'家庭寄宿 · 家庭审核';
    get('content').innerHTML='<div class="applicant"><strong>'+esc(d.title)+'</strong>'+badge(row.status)+'</div>'+
      (row.cover?'<img class="home-review-photo" src="'+esc(row.cover)+'" alt="家庭环境">':'')+
      '<dl>'+field('房主账号',row.username)+field('公开区域',d.city+' · '+d.area)+field('介绍',d.intro)+
      field('开放日期',d.start+' 至 '+d.end)+field('接待容量',d.capacity+(cafe?' 人 / 场':' 只 / 晚'))+
      (cafe?field('时段',d.slots.join('、')):field('接待宠物',d.accepted.map(s=>s==='cat'?'猫':'狗').join('、'))+field('照护要求',d.care))+
      field('家中宠物',d.animals.map(p=>[p.name,p.breed||p.species,p.character].filter(Boolean).join(' · ')).join('\n'))+
      field('服务',d.services.join('、'))+field('报价',d.plans.map(p=>p.name+' · ¥'+p.cents/100+(cafe?p.exclusive?' 包场':' / 人':' / 只 / 晚')).join('\n'))+
      field('约定',d.rules)+field('实名核验',row.verified?'已当面核验':'尚未通过')+
      field('证载用途',q?q.use+' · '+q.right:'需补充资料')+field('经营登记',q?.business)+field('食品饮品',q?.food)+
      field('资质有效至',q?.until)+field('审核反馈',row.feedback)+'</dl>'+
      (row.status==='pending'&&!own?'<div id="qualification">'+Object.entries(homeChecks).map(([key,label])=>
        '<label><input type="checkbox" data-check="'+key+'">'+label+'</label>').join('')+'</div>':'')+
      (own?'<p class="note">本人发布的家庭须由其他管理员审核。</p>':
        '<p class="note">请在通过前核实身份、场地用途、住改商同意及适用的营业和食品经营许可或备案。资料审核不替代当地许可。无法核实时可驳回并要求补充。</p>');
    get('review').hidden=own||row.status==='rejected';
    get('review').querySelector('[data-decision="approved"]').hidden=row.status!=='pending'||!row.verified||!q||q.business==='待确认';
    get('review').querySelector('[data-decision="rejected"]').textContent=row.status==='pending'?'驳回申请':'下架家庭';
    confirmDecision(null);
    panel.showModal();panel.scrollTop=0;
  }
  function showCredit(row) {
    active=row;
    const field=(label,value)=>'<dt>'+label+'</dt><dd>'+esc(value)+'</dd>';
    get('content').innerHTML='<div class="applicant"><strong>'+esc(eventLabels[row.kind])+' · '+creditStatus(row)+'</strong></div><dl>'+
      field('订单编号',row.requestId)+field('服务日期',row.serviceDate)+field('喂养师',row.sitter)+
      field('提交人',row.actor)+field('事件说明',row.body)+field('提交时间',date(row.createdAt))+
      (row.version ? field('上次核实',row.reviewer+' · '+date(row.reviewedAt))+field('处理说明',row.creditNote) : '')+
      '</dl><p class="note">核实爽约扣 15 分，主动退出扣 8 分。同一订单只扣较高的一项。'+
      (row.canReviewCredit?'':'你参与了这笔订单，请由其他管理员核实。')+'</p>';
    get('credit-review').hidden=!row.canReviewCredit;
    selectCredit(null);
    document.querySelectorAll('[data-credit]').forEach(btn=>{btn.disabled=row.decision===btn.dataset.credit;});
    panel.showModal();
    panel.scrollTop=0;
  }
  function selectCredit(decision) {
    if (!active || sending) return;
    choice=decision;
    get('credit-error').textContent='';
    get('credit-confirm').hidden=!decision;
    get('credit-note').readOnly=!!decision;
    get('credit-review').querySelector('.decisions').hidden=!!decision;
    if (decision) {
      get('credit-question').textContent=decision==='count'?'确认认定「'+active.sitter+'」对本次事件负责并重新计算信用分？':'确认将本次事件排除并重新计算信用分？';
      get('credit-confirm').scrollIntoView({block:'nearest'});
    }
  }
  document.querySelectorAll('[data-credit]').forEach(btn=>btn.onclick=()=>{
    if (get('credit-note').value.trim().length<2) {
      get('credit-error').textContent='请填写至少 2 字的核实说明。';
      get('credit-note').focus();
      return;
    }
    selectCredit(btn.dataset.credit);
  });
  get('credit-cancel').onclick=()=>selectCredit(null);
  get('credit-review').onsubmit=async event=>{
    event.preventDefault();
    if (!active?.canReviewCredit || !choice || sending) return;
    const row=active;
    sending=get('credit-send').disabled=get('dismiss').disabled=true;
    try {
      await request('admin/credit-review',{id:row.id,accountId:user.id,version:row.version,decision:choice,note:get('credit-note').value.trim()});
      if (active!==row) return;
      clearDetail();
      toast('已保存核实结果，信用分已更新');
      load();
    } catch (error) {
      if (active!==row) return;
      if ([401,403].includes(error.code)) return lock(error.message);
      if (error.code===409) { clearDetail(); toast(error.message); load(); }
      else get('credit-error').textContent=error.message;
    } finally { sending=get('credit-send').disabled=get('dismiss').disabled=false; }
  };
  function showReport(row) {
    active=row;
    const field=(label,value)=>'<dt>'+label+'</dt><dd>'+esc(value)+'</dd>';
    get('content').innerHTML='<div class="applicant"><strong>'+esc(row.petName||'订单纠纷')+'</strong><span class="pill '+row.status+'">'+reportStatuses[row.status]+'</span></div><dl>'+
      field('举报人',row.reporter)+field('订单编号',row.requestId)+field('举报类型',row.petAlert?'宠物异常 · '+row.petAlert:reportLabels[row.category]||row.category)+field('举报说明',row.body)+field('提交时间',date(row.createdAt))+field('处理备注',row.adminNote||'—')+'</dl>';
    get('review').hidden=true; get('report-review').hidden=row.status!=='open'; get('report-note').value=''; get('report-confirm').hidden=true; get('report-error').textContent='';
    panel.showModal(); panel.scrollTop=0;
  }
  document.querySelectorAll('[data-report-status]').forEach(btn=>btn.onclick=()=>{
    if (btn.dataset.reportStatus==='rejected' && !get('report-note').value.trim()) {get('report-error').textContent='驳回举报时请填写处理备注。';return;}
    choice=btn.dataset.reportStatus; get('report-question').textContent='确认将此举报标记为'+(choice==='resolved'?'已处理':'已驳回')+'吗？'; get('report-send').textContent=choice==='resolved'?'确认处理':'确认驳回'; get('report-confirm').hidden=false;
  });
  get('report-cancel').onclick=()=>{choice=null;get('report-confirm').hidden=true;};
  get('report-review').onsubmit=async event=>{event.preventDefault();if(!active||!choice||sending)return;const send=get('report-send');sending=send.disabled=true;try{await request('admin/report',{accountId:user.id,id:active.id,status:choice,note:get('report-note').value.trim()});clearDetail();toast('举报处理结果已保存');load();}catch(error){get('report-error').textContent=error.message;}finally{sending=send.disabled=false;}};
  session();
})();
