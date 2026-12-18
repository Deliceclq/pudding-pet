'use strict';

const memberCenter = (() => {
  const root = $('#member');
  const body = $('#member-body');
  const sidebar = $('#member-card');
  const editor = $('#editor');
  const form = $('#member-form');
  const homeTitle = document.title;
  const titles = { '#me': '个人中心', '#pets': '我的宠物', '#sitter': '申请成为喂养师' };
  titles['#requests'] = '照护需求';
  titles['#orders'] = '接单大厅';
  titles['#history'] = '订单记录';
  titles['#notifications'] = '消息中心';
  titles['#order'] = '订单详情';
  const memberPage = () => location.hash==='#new-request' || Boolean(orderId()) || Object.prototype.hasOwnProperty.call(titles,location.hash);
  const species = { cat: '猫咪', dog: '狗狗', other: '其他' };
  const avatars = { cat: '猫咪', dog: '狗狗', paw: '爪印', logo: '爪邻里' };
  const statuses = { pending: '待审核', approved: '已通过', rejected: '未通过', withdrawn: '已撤回' };
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
  const date = seconds => new Date(seconds * 1000).toLocaleDateString('zh-CN');
  const art = key => key === 'logo' ? '<img src="./images/logo.svg" alt="">' :
    icon(key === 'dog' ? 'pup' : key === 'cat' ? 'cat' : 'paw');
  const portrait = pet => `<div class="pet-portrait">${pet.photo ?
    `<img alt="" src="${esc(pet.photo)}">` : art(pet.species)}</div>`;
  const editButton = (action, text) => `<button class="link-edit" data-action="${action}">${icon('edit-icon')}${text}</button>`;
  const addButton = '<button class="member-cta" data-action="add">' + icon('plus') + '添加宠物</button>';
  const title = (name, right = '') => `<div class="member-title"><h2>${name}</h2>${right}</div>`;
  const info = (label, value) => value ? `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>` : '';
  let user = null;
  let data = null;
  let revision = 0;
  let saving = false;
  let photo = '';
  let photoVersion = 0;
  let boardFilters = {};
  let historyFilter = 'all';

  async function request(path, payload) {
    const owner = user.id;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = controller && setTimeout(() => controller.abort(), 18000);
    let response, result;
    try {
      response = await fetch('/api/' + path, {
        method: payload ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
        headers: payload ? { 'Content-Type': 'application/json' } : {},
        body: payload ? JSON.stringify({ ...payload, accountId: owner }) : undefined,
        signal: controller ? controller.signal : undefined
      });
      result = await response.json();
    } catch {
      throw new Error('网络连接异常，请检查网络并刷新资料。');
    } finally { clearTimeout(timeout); }
    if (owner !== (user && user.id)) throw new Error('账号已变更。');
    if (response.status === 401 || (result.accountId && result.accountId !== owner)) {
      window.dispatchEvent(new Event('pudding-expired'));
    }
    if (!response.ok || owner !== (user && user.id)) throw new Error(result.message || '请重新登录。');
    return result;
  }

  function profile() {
    return data.profile || { nickname: user.username, city: '', bio: '', avatar: 'logo' };
  }

  function overview() {
    const p = profile();
    const status = statuses[data.application && data.application.status] || '未申请';
    const earnings = data.earnings || {};
    const credit = data.credit || {};
    const previews = data.pets.slice(0,3).map(pet => `
      <a class="mini-pet" href="#pets">${portrait(pet)}<span>${esc(pet.name)}</span></a>`).join('');
    return `<section class="member-box">
      ${title('个人资料', editButton('profile','编辑资料'))}
      <dl class="member-details">
        ${info('昵称',p.nickname)}${info('常住城市',p.city || '未填写')}
        ${info('个人简介',p.bio || '还没有填写个人简介。')}
      </dl>
    </section>
    <div class="member-split">
      <section class="member-box pet-summary">
        ${title('我的宠物', `<a href="#pets">管理 ${icon('arrow')}</a>`)}
        ${previews ? `<div class="preview-pets">${previews}</div>` :
          '<p>给毛孩子建一份档案，记下它的口味和小习惯。</p>'}
        ${data.pets.length < 20 ? addButton : '<a href="#pets">查看全部宠物</a>'}
      </section>
      <section class="member-box sitter-summary">
        ${title('喂养师申请',`<span class="member-status">${status}</span>`)}
        <p>${data.application ? '查看你的服务项目、空闲时段与审核结果。' : '周末或节假日有空？为附近的猫狗家庭提供上门照护。'}</p>
        <a href="#sitter" class="member-cta">${data.application ? '查看申请' : '申请成为喂养师'} ${icon('arrow')}</a>
      </section>
    </div>
    ${data.application && data.application.status === 'approved' ? `<section class="member-box earnings-card">
      ${title('喂养师收益统计','<span class="member-status">预计收入</span>')}
      <div class="earnings-grid"><div><strong>¥${Number(earnings.estimatedIncome || 0)}</strong><span>累计服务预算</span></div>
        <div><strong>${Number(earnings.completedCount || 0)}</strong><span>已完成订单</span></div>
        <div><strong>¥${Number(earnings.monthEstimatedIncome || 0)}</strong><span>本月预计收入</span></div>
        <div><strong>${Number(earnings.pendingCount || 0)}</strong><span>待完成服务</span></div></div>
      <p class="auth-hint">金额按订单预算统计，当前未接入支付、提现或平台结算。</p>
    </section>` : ''}
    ${data.application && data.application.status === 'approved' ? `<section class="member-box credit-card">
      ${title('喂养师信用分',credit.creditLabel ? `<span class="member-status">${esc(credit.creditLabel)}</span>` : '')}
      ${credit.creditScore == null ? '<p>暂时无法读取信用分，请稍后刷新。</p>' : `
      <div class="credit-score"><strong>${Number(credit.creditScore)}</strong><span>/ 100</span></div>
      <p>完成 ${credit.completedCount} 单 · ${ratingText(credit)}</p>
      <p>计分退出 ${credit.cancelledCount} 次 · 核实爽约 ${credit.noShowCount} 次 · 协商改期 ${credit.rescheduleCount} 次</p>
      ${Object.keys(credit.tagCounts||{}).length ? `<p class="review-tags">${Object.entries(credit.tagCounts).map(([tag,n])=>`<span>${esc(tag)} × ${n}</span>`).join('')}</p>` : ''}`}
      <details class="auth-hint"><summary>信用分怎么算？</summary>
        <p>起始 80 分，每完成一单加 1 分，最多加 10 分。评价加减分为（主人平均星级 − 3）× 评价数，评价数最多按 5 条计算。</p>
        <p>接单确认后主动退出扣 8 分，核实爽约扣 15 分，同单只扣较高的一项。主人取消、双方同意改期和已排除的异常不扣分。总分四舍五入，范围为 0 至 100 分。</p>
      </details>
    </section>` : ''}
    <section class="member-box">
      ${title('家庭寄宿与猫咖','<a href="./homes.html#mine" class="link-edit">我的预约与发布 →</a>')}
      <div class="request-actions"><a class="member-cta" href="./homes.html#new/stay">接待寄宿</a>
      <a class="member-cta" href="./homes.html#new/cafe">开放我家撸猫</a></div>
    </section>
    <section class="member-box">
      ${title('安全保障中心','<a class="link-edit" href="./homes.html#safety">查看与申请 →</a>')}
      <p>实名核验、房主资质、出行安全与预约反馈</p>
    </section>
    <section class="member-box account-foot">
      <button data-action="favorites">${icon('heart')}我的收藏 ${favorites.size} ${icon('arrow')}</button>
      <p>收藏仅保存在当前浏览器。登录有效期至 ${date(user.expiresAt)}。</p>
    </section>`;
  }

  function petList() {
    const rows = data.pets.map((pet,index) => {
      const attrs = [species[pet.species], pet.breed, pet.sex === '未知' ? '' : pet.sex,
        pet.birth && pet.birth + ' 出生', pet.weight && pet.weight + ' kg'].filter(Boolean).join(' · ');
      return `<article class="member-box pet-row">
        <div class="pet-heading">${portrait(pet)}<div><h3>${esc(pet.name)}</h3><p>${esc(attrs)}</p></div></div>
        <dl class="member-details">
          ${info('性格',pet.character)}${info('饮食习惯',pet.diet)}${info('照护提醒',pet.notes)}
        </dl>
        <div class="pet-actions"><button class="remove" data-action="remove" data-index="${index}">删除</button>
          <button class="link-edit" data-action="edit" data-index="${index}">${icon('edit-icon')}编辑档案</button></div>
      </article>`;
    }).join('');
    return `<div class="member-box pets-intro">
      ${title('我的宠物 · ' + data.pets.length + ' 只', rows && data.pets.length < 20 ? addButton : '')}
      <p>宠物档案随账号同步，仅自己可见。请勿填写门锁密码、详细住址等敏感信息。</p>
      ${rows ? '' : `<div class="member-empty">
        <img src="./images/friends.svg" alt="" width="224">
        <h3>为第一只毛孩子建档</h3>
        <p>记录喂食习惯、性格和照护提醒，出发前方便核对。</p>
        ${addButton}</div>`}
    </div>${rows}`;
  }

  function sitter() {
    const a = data.application;
    const s = (a && a.status);
    const hasDetails = a && s !== 'withdrawn';
    const details = (a && a.details);
    const prompt = {
      pending: '已收到你的申请。审核前可修改或撤回，重新提交后会按新资料审核。',
      rejected: '请根据审核意见修改资料后重新提交。',
      approved: '申请已通过。前往接单大厅，查看同城家庭的照护需求。',
      withdrawn: '你已撤回申请，原申请资料已清除，可重新申请。'
    };
    return `<section class="member-box">
      ${title('申请成为喂养师', a ? '<button class="link-edit" data-action="reload">刷新进度</button>' : '')}
      <div class="sitter-banner">
        <div><strong>${statuses[s] || '把空闲时间留给毛孩子'}</strong>
        <p>${prompt[s] || '选择能到达的区域、擅长的服务和方便上门的时间。你也可以继续管理自家宠物。'}</p></div>
        ${!hasDetails ? '<img src="./images/friends.svg" alt="">' : ''}
      </div>
      ${hasDetails ? `
        ${a.feedback ? `<p class="tips">审核意见　${esc(a.feedback)}</p>` : ''}
        <dl class="member-details">
          ${info('提交日期',date(a.submittedAt))}${info('审核日期',a.reviewedAt && date(a.reviewedAt))}
          ${info('称呼', details.name)}
          ${info('服务范围',details.city + ' · ' + details.area + ' · ' + details.radius + ' 公里内')}
          ${info('每次报价',details.services.map(k => services[k].name + ' ¥' + details[k + 'Price']).join('　'))}
          ${info('空闲时间',details.days.join('、') + ' · ' + details.times.join('、'))}
          ${info('照护经验',details.experience)}
        </dl>` : `
        <ol class="sitter-steps">
          <li><strong>填写服务信息</strong><p>喂猫和遛狗可多选，每次按 30 分钟填写期望报价。</p></li>
          <li><strong>介绍照护经验</strong><p>说说你照顾过哪些宠物，如何应对它们怕生或紧张的情况。</p></li>
          <li><strong>查看审核进度</strong><p>申请提交给站点管理员审核，结果会显示在这里。</p></li>
        </ol>`}
      <p class="privacy-note">通过后，称呼、服务范围、报价、时间与经验会在首页公开。当前不收集身份证件，也未开放在线支付或收入结算。</p>
      <div class="apply-buttons">
        ${s === 'pending' ? '<button class="remove" data-action="withdraw">撤回申请</button>' : ''}
        ${s === 'approved' ? '<a href="#orders" class="member-cta">去接单大厅</a>' : `<button class="member-cta" data-action="apply">${s === 'pending' ? '修改申请' : a ? '重新申请' : '填写申请'} ${icon('arrow')}</button>`}
      </div>
    </section>`;
  }

  const requestStates = {open:'待接单',matched:'待服务',in_progress:'服务中',completed:'已完成',cancelled:'已取消'};
  const offerStates = {pending:'待确认',accepted:'已确认',rejected:'未选中',withdrawn:'已撤回'};
  const serviceName = {cat:'上门喂猫',dog:'上门遛狗'};
  const slotName = {上午:'上午',下午:'下午',晚上:'晚上'};
  function statusPill(status, map = requestStates) { return `<span class="member-status status-${status}">${map[status] || status}</span>`; }
  function requestDate(offset = 0) {
    const d = new Date(Date.now() + 8 * 3600000); d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0,10);
  }
  function offerList(order) {
    if (!order.offers || !order.offers.length) return '';
    return `<div class="request-offers"><strong>喂养师申请</strong>${order.offers.map(o=>`
      <div class="offer-row"><span>${esc(o.sitter)}<small>${esc(o.message)}</small></span>
        ${statusPill(o.status,offerStates)}
        ${order.status==='open' && o.status==='pending' ? `<button class="link-edit" data-action="confirm-offer" data-request="${order.id}" data-offer="${o.id}">确认接单</button>`:''}
      </div>`).join('')}</div>`;
  }
  function orderActions(order, owner, detail=false) {
    const actions = [];
    const button = (style,action,label)=>actions.push(`<button class="${style}" data-action="${action}" data-request="${order.id}">${label}</button>`);
    if (!detail && (owner || order.offerStatus==='accepted')) {
      actions.push(`<a class="link-edit" href="#order/${order.id}">${chatOpen(order)?'订单详情与沟通':'查看订单详情'} ${icon('arrow')}</a>`);
    }
    if (owner && ['open','matched'].includes(order.status)) button('remove','cancel-request','取消需求');
    if (owner && order.status==='in_progress') button('member-cta','complete-request','标记已完成');
    if (!owner && order.status==='matched') button('member-cta','start-request','开始服务');
    if (!owner && order.status==='open') {
      if (order.hasOffer) {
        actions.push(statusPill(order.offerStatus,offerStates));
        if (order.offerStatus==='pending') button('remove','withdraw-offer','撤回申请');
      } else button('member-cta','offer','申请接单');
    }
    return actions.length ? `<div class="request-actions">${actions.join('')}</div>` : '';
  }
  function requestCard(order, owner=true) {
    const d = order.details;
    return `<article class="request-row">
      <div class="request-heading"><div><h3>${esc(d.petName)} · ${serviceName[d.service]}</h3>
      <p>${esc(d.city)} · ${esc(d.area)} · ${d.date} · ${d.slot} · 预算 ¥${d.budget}</p></div>${statusPill(order.status)}</div>
      <dl class="member-details">${info('照护说明',d.note || '未填写')}${info('宠物主人',order.owner)}</dl>
      ${offerList(order)}${orderActions(order,owner)}</article>`;
  }
  function requestsPage() {
    const owned = (data.requests && data.requests.owned) || [];
    const opportunities = (data.requests && data.requests.opportunities) || [];
    const assigned = (data.requests && data.requests.assigned) || [];
    const add = '<button class="member-cta" data-action="create-request">发布照护需求</button>';
    return `<section class="member-box requests-intro">${title('照护需求',add)}
      <p>发布后，同城提供对应服务的喂养师可以申请。确认人选后，就能在订单详情中沟通。</p>
      <a href="#notifications" class="link-edit">消息中心 <b class="notice-count" data-unread hidden></b> ${icon('arrow')}</a></section>
      <section class="member-box request-section"><div class="member-title"><h2>我发布的需求</h2></div>${owned.length ? owned.map(r => requestCard(r)).join('') : '<p class="member-empty-text">还没有发布照护需求。</p>'}</section>
      ${(data.requests && data.requests.isSitter) ? `<section class="member-box request-section"><div class="member-title"><h2>附近可接的需求</h2></div>${opportunities.length ? opportunities.map(r=>requestCard(r,false)).join('') : '<p class="member-empty-text">暂时没有匹配的公开需求。</p>'}</section><section class="member-box request-section"><div class="member-title"><h2>我已确认的服务</h2></div>${assigned.length ? assigned.map(r=>requestCard(r,false)).join('') : '<p class="member-empty-text">还没有已确认的服务。</p>'}</section>` : `<section class="member-box request-section"><p>想在空闲时间接单？先申请成为喂养师，审核通过后可以看到附近需求。</p><a class="member-cta" href="#sitter">申请成为喂养师</a></section>`}`;
  }
  function boardPath(filters, offset = 0) {
    const query = new URLSearchParams({board:'1', ...filters});
    if (offset) query.set('offset', offset);
    return 'requests?' + query;
  }

  function demandCard(row) {
    const d = row.details;
    return `<article class="order-center-row demand-row">
      <div class="demand-icon">${art(d.service)}</div>
      <div class="demand-detail"><h3>${esc(d.petName)} · ${serviceName[d.service]}</h3>
        <p>${esc(d.city)} · ${esc(d.area)}</p>
        <strong>${esc(d.date)} · ${esc(d.slot)}</strong>
      </div>
      <div class="demand-budget"><small>每次预算</small>¥${Number(d.budget)}</div>
      ${d.note ? `<p class="demand-note">${esc(d.note)}</p>` : ''}
      ${orderActions(row,false)}
    </article>`;
  }

  function boardSummary(board) {
    return `全平台 <b>${board.families}</b> 个宠物家庭 · <b>${board.openCount}</b> 条待接需求`;
  }

  function boardResults(board) {
    const cards = board.opportunities.map(demandCard).join('');
    return (cards || `<div class="board-empty"><h3>暂时没有匹配的需求</h3>
      <p>${Object.keys(boardFilters).length ? '试试重置筛选，看看其他日期和区域。' : '有同城家庭发布匹配的需求后，会显示在这里。'}</p></div>`) +
      (board.more ? '<button type="button" class="link-edit more" data-action="more-board">加载更多需求</button>' : '');
  }

  function boardStatus(board) {
    return `匹配 ${board.matches} 条需求 · 服务日期从近到远`;
  }

  function boardPage() {
    const board = data.requests;
    const stats = data.orderCenter.stats;
    const f = boardFilters;
    const hero = `<section class="member-box order-center-hero">
      <div class="member-title"><h2>接单大厅</h2><a href="#history">我的订单记录 ${icon('arrow')}</a></div>
      <p id="board-summary">${boardSummary(board)}</p>
      <div class="order-stat-grid">
        ${[['active','进行中'],['completed','已完成'],['reviewable','待评价']].map(([key,label])=>
          `<a href="#history" data-history="${key}"><strong>${stats[key]}</strong><span>${label}</span></a>`).join('')}
      </div></section>`;
    if (!board.isSitter) {
      const pending = board.applicationStatus === 'pending';
      return hero + `<section class="member-box board-join">
        <img src="./images/friends.svg" width="174" alt="">
        <div><h2>${pending ? '喂养师申请审核中' : '有空帮邻居照顾猫狗吗？'}</h2>
        <p>通过喂养师审核后，就能查看同城家庭的需求、服务时间和预算，选择合适的订单留言申请。</p>
        <a class="member-cta" href="#sitter">${pending ? '查看审核进度' : '申请成为喂养师'} ${icon('arrow')}</a></div></section>`;
    }
    return hero + `<section class="member-box order-demand">
      <div class="member-title"><h2>${esc(board.city)} · 同城待接单</h2>
        <button class="link-edit" data-action="reset-board-filter" type="button">重置筛选</button></div>
      <form class="board-filters" id="board-filters" aria-label="接单筛选">
        <label>服务类型<select data-board-filter="service" name="service">
          <option value="">全部服务</option>
          ${Object.entries(serviceName).map(([id,name])=>`<option value="${id}" ${f.service===id?'selected':''}>${name}</option>`).join('')}
        </select></label>
        <label>服务日期<input data-board-filter="date" name="date" type="date" min="${requestDate()}" max="${requestDate(90)}" value="${esc(f.date)}"></label>
        <label>区域<input data-board-filter="area" name="area" maxlength="40" placeholder="区县或商圈" value="${esc(f.area)}"></label>
        <label>预算上限（元）<input data-board-filter="maxBudget" name="maxBudget" type="number" inputmode="numeric" min="1" max="9999" placeholder="不限" value="${esc(f.maxBudget)}"></label>
        <button type="submit" class="member-cta" data-action="apply-board-filter">筛选</button>
      </form>
      <p class="board-filter-status" id="board-filter-status" role="status">${boardStatus(board)}</p>
      <div id="board-results">${boardResults(board)}</div>
    </section>`;
  }

  async function loadBoard(filters, more = false) {
    const controls = $('#board-filters');
    if (!controls || controls.hasAttribute('aria-busy') || saving) return;
    const serial = revision;
    const previous = data.requests.opportunities;
    const status = $('#board-filter-status');
    const results = $('#board-results');
    const buttons = [...body.querySelectorAll('.order-demand button,.board-filters input,.board-filters select')];
    controls.setAttribute('aria-busy','true');
    buttons.forEach(el=>el.disabled=true);
    status.textContent = '正在查找需求…';
    try {
      const board = await request(boardPath(filters, more ? previous.length : 0));
      if (revision !== serial || location.hash !== '#orders') return;
      if (!board.isSitter) return reload();
      if (more && !board.opportunities.length) return reload();
      if (more) {
        const ids = new Set(previous.map(row=>row.id));
        board.opportunities = previous.concat(board.opportunities.filter(row=>!ids.has(row.id)));
      }
      boardFilters = filters;
      data.requests = board;
      for (const field of controls.querySelectorAll('[data-board-filter]')) field.value = filters[field.name] || '';
      $('#board-summary').innerHTML = boardSummary(board);
      status.textContent = boardStatus(board);
      results.innerHTML = boardResults(board);
    } catch (error) {
      if (revision === serial) status.textContent = error.message + ' 仍显示上次结果。';
    } finally {
      buttons.forEach(el=>el.disabled=false);
      controls.removeAttribute('aria-busy');
    }
  }

  function reviewText(label, review) {
    if (!review) return '';
    return `<div class="order-review"><strong>${label}</strong>
      <span aria-label="${review.rating} 星">${'★'.repeat(review.rating)}${'☆'.repeat(5-review.rating)}</span>
      ${review.tags?.length ? `<p>${review.tags.map(esc).join(' · ')}</p>` : ''}
      ${review.body ? `<p>${esc(review.body)}</p>` : ''}</div>`;
  }

  function historyCard(row) {
    const d = row.details;
    const owner = row.role==='owner';
    const counterpart = owner ? row.sitter : row.owner;
    const reviewable = row.status==='completed' && !row.reviewed && !row.myReview;
    const action = reviewable ? '去评价这次服务' : owner && row.pendingOffers && row.status==='open' ?
      `查看 ${row.pendingOffers} 位喂养师的申请` : '查看订单详情';
    return `<article class="order-center-row">
      <div class="request-heading"><div><h3>${esc(d.petName)} · ${serviceName[d.service]}</h3>
        <p>${esc(d.city)} · ${esc(d.area)} · ${esc(d.date)} · ${esc(d.slot)} · 预算 ¥${Number(d.budget)}</p></div>
        ${statusPill(row.status)}</div>
      <p class="order-center-role">${owner?'我发布的需求':'我提供的服务'}${counterpart?' · '+esc(counterpart):''}</p>
      ${reviewText('收到的评价',row.receivedReview)}${reviewText('我的评价',row.myReview)}
      <div class="request-actions"><a class="link-edit" href="#order/${row.id}">${action} ${icon('arrow')}</a></div>
    </article>`;
  }

  const historyLabels = {all:'全部',active:'进行中',completed:'已完成',reviewable:'待评价'};
  function historyPage() {
    const center = data.orderCenter;
    const section = (name,rows)=>rows.length ? `<section class="member-box request-section">
      ${title(name)}${rows.map(historyCard).join('')}</section>` : '';
    const active = row=>['matched','in_progress'].includes(row.status);
    const include = row=>historyFilter==='all' ? row.status!=='completed' : active(row);
    const sections = [];
    if (['all','active'].includes(historyFilter)) {
      sections.push(section('我发布的需求',center.published.filter(include)));
      sections.push(section('我已接的服务',center.services.filter(include)));
    }
    if (historyFilter!=='active') {
      const pending = historyFilter==='reviewable';
      sections.push(section(pending?'待评价':'已完成与评价',
        center.completed.filter(row=>!pending || (!row.reviewed && !row.myReview))));
    }
    const empty = {all:'还没有订单记录。',active:'目前没有进行中的服务。',completed:'还没有已完成的订单。',reviewable:'目前没有待评价的订单。'};
    return `<section class="member-box order-center-hero">
      ${title('订单记录','<a href="#orders">去接单大厅 '+icon('arrow')+'</a>')}
      <div class="inbox-filters history-filters" role="group" aria-label="订单状态">
        ${Object.entries(historyLabels).map(([id,label])=>`<button data-action="filter-history" data-history="${id}" aria-pressed="${id===historyFilter}">${label}</button>`).join('')}
      </div></section>${sections.join('') || `<section class="member-box"><p>${empty[historyFilter]}</p>
        <a class="link-edit" href="#new-request">发布照护需求 ${icon('arrow')}</a></section>`}
      ${center.more ? '<button class="link-edit more" data-action="older-history">加载更早的订单</button>' : ''}`;
  }

  async function olderHistory(button) {
    const serial = revision;
    const center = data.orderCenter;
    if (center.loading) return;
    center.loading = button.disabled = true;
    try {
      const page = await request('order-center?offset='+center.nextOffset);
      if (serial !== revision || location.hash !== '#history') return;
      for (const key of ['published','services','completed']) {
        const ids = new Set(center[key].map(row=>row.id));
        center[key].push(...page[key].filter(row=>!ids.has(row.id)));
      }
      center.completed.sort((a,b)=>b.updatedAt-a.updatedAt);
      center.more = page.more;
      center.nextOffset = page.nextOffset;
      body.innerHTML = historyPage();
    } catch (error) {
      if (serial === revision) toast(error.message);
    } finally { center.loading = button.disabled = false; }
  }

  function editRequest() {
    const pets = data.pets || [];
    if (!pets.length) { toast('请先添加宠物档案'); location.hash='#pets'; return; }
    const first = pets[0];
    openEditor('发布照护需求', `<p class="tips">填写到区县或商圈即可。请勿填写电话、门牌号或门锁密码。</p>
      <label>选择宠物<select name="petId" required>${pets.map(p=>`<option value="${p.id}">${esc(p.name)} · ${species[p.species]}</option>`).join('')}</select></label>
      ${choices('service','服务项目',{cat:'上门喂猫',dog:'上门遛狗'},first.species==='dog'?'dog':'cat')}
      <div class="double">${input('city','服务城市 *',profile().city,'required maxlength="24" placeholder="例如，上海"')}${input('area','区县或商圈 *','','required maxlength="40" placeholder="例如，徐汇区"')}</div>
      <div class="double">${input('date','服务日期 *','',`type="date" required min="${requestDate()}" max="${requestDate(90)}"`)}<label>上门时段 *<select name="slot" required><option>上午</option><option>下午</option><option>晚上</option></select></label></div>
      ${input('budget','预算（元/次）*','50','type="number" required min="1" max="9999" inputmode="numeric"')}
      ${area('note','照护说明','','例如喂食份量、遛狗习惯和注意事项',500)}`,
      '发布需求','requests', fields => ({petId:fields.get('petId'),service:fields.get('service'),city:fields.get('city'),area:fields.get('area'),date:fields.get('date'),slot:fields.get('slot'),budget:Number(fields.get('budget')),note:fields.get('note')}));
    form.elements.petId.onchange = () => {
      const pet = pets.find(p=>p.id===form.elements.petId.value);
      form.querySelectorAll('[name=service]').forEach(el => {
        el.disabled = pet.species!=='other' && el.value!==pet.species;
        if (pet.species!=='other') el.checked = !el.disabled;
      });
    };
    form.elements.petId.onchange();
  }
  function offerEditor(request) {
    openEditor('申请接单', `<p class="tips">请介绍你的照护经验，避免填写联系方式或详细住址。主人确认后才算接单成功。</p><p><strong>${esc(request.details.petName)} · ${serviceName[request.details.service]}</strong><br>${esc(request.details.city)} · ${esc(request.details.area)} · ${request.details.date} · ${slotName[request.details.slot]} · 预算 ¥${request.details.budget}</p>${area('message','申请留言','','例如你熟悉的宠物类型和照护方式',240,1)}`,
      '提交接单申请','offers', fields => ({requestId:request.id,message:fields.get('message')}));
  }
  function editSchedule(requestId) {
    const order=data.order;
    openEditor('申请改期',`<p>改期需要对方确认，原安排在对方同意前仍然有效。</p><div class="double">${input('newDate','新的服务日期','',`type="date" required min="${requestDate()}" max="${requestDate(90)}"`)}<label>新的时段<select name="newSlot"><option>上午</option><option>下午</option><option>晚上</option></select></label></div>${area('note','改期说明','','可选填写',300)}`,'提交改期申请','requests/reschedule',fields=>({id:requestId,newDate:fields.get('newDate'),newSlot:fields.get('newSlot'),note:fields.get('note')}));
  }
  const timestamp = seconds => new Date(seconds * 1000).toLocaleString('zh-CN',{
    timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false
  });
  const orderId = () => (/^#order\/([0-9a-f-]{36})$/.exec(location.hash) || [])[1];
  const currentPage = () => orderId() ? '#order' : location.hash;
  const chatOpen = order => ['matched','in_progress'].includes(order.status);
  const categories={all:'全部',chat:'聊天',orders:'订单',system:'系统'};
  let category='all';
  let inbox = null;
  let inboxVersion = 0;

  function badges() {
    const unread = inbox && inbox.unread || 0;
    $('#notice-link').hidden = !user;
    $('#notice-link').setAttribute('aria-label','消息中心，' + unread + ' 条未读');
    document.querySelectorAll('[data-unread]').forEach(el=>{
      el.hidden = !unread;
      el.textContent = unread > 99 ? '99+' : unread;
    });
  }
  function noticePage() {
    const items = inbox.items.map(n=>`
      <button data-action="read-notice" data-notice="${n.id}" data-request="${esc(n.requestId)}" class="${n.readAt?'':'unread'}">
        <span class="notice-icon">${icon(n.category==='chat'?'bubble':n.category==='system'?'bell':'calendar')}</span>
        <span><strong>${esc(n.title)}</strong>${n.readAt?'':'<em>未读</em>'}<small>${esc(n.body)}</small></span>
        <time>${timestamp(n.createdAt)}</time>
      </button>`).join('');
    return `<section class="member-box inbox">
      ${title('消息中心',inbox.unread ? '<button class="link-edit" data-action="read-all">全部标为已读</button>' : '')}
      <div class="inbox-filters" role="group" aria-label="消息分类">${Object.entries(categories).map(([key,label])=>
        `<button data-action="filter-notices" data-filter="${key}" aria-pressed="${key===category}">${label}</button>`).join('')}</div>
      <p>${inbox.unread?'共 '+inbox.unread+' 条未读 · ':''}上门服务和家庭预约会在前一天开始提醒。</p>
      <div class="notice-list">${items || '<div class="member-empty"><img src="./images/friends.svg" alt="" width="170"><h3>暂时没有消息</h3><p>接单申请、订单进度和新消息都会出现在这里。</p><a class="link-edit" href="#requests">查看照护需求</a></div>'}</div>
      ${inbox.more?'<button class="link-edit more" data-action="older-notices">查看更多消息</button>':''}
      <p id="notice-sync" role="status"></p>
    </section>`;
  }
  async function syncInbox(payload, older = false) {
    const serial = ++inboxVersion;
    const last = inbox && inbox.items[inbox.items.length-1];
    const path = older ? 'notifications?before='+last.id+'&time='+last.createdAt :
      payload ? 'notifications/read' : 'notifications';
    const selected=location.hash==='#notifications'?category:'all';
    const result = await request(path+(selected==='all'?'':(path.includes('?')?'&':'?')+'category='+selected),payload);
    result.category=selected;
    if (serial !== inboxVersion) return;
    if (older) result.items = inbox.items.concat(result.items);
    const changed = !inbox || inbox.category!==selected || inbox.unread !== result.unread ||
      JSON.stringify(inbox.items.slice(0,20))!==JSON.stringify(result.items.slice(0,20));
    if (changed || older || payload) inbox = result;
    if ($('#notice-sync')) $('#notice-sync').textContent = '';
    badges();
    if (location.hash==='#notifications' && data && (changed || older || payload)) body.innerHTML = noticePage();
  }
  async function noticeAction(btn) {
    const serial = revision;
    btn.disabled = true;
    try {
      if (btn.dataset.action==='filter-notices') {
        category=btn.dataset.filter;
        await syncInbox();
        return;
      }
      if (btn.dataset.action==='older-notices') return await syncInbox(null,true);
      if (btn.dataset.action==='read-all') {
        return await syncInbox({all:true,through:inbox.through,asOf:inbox.asOf});
      }
      const n=inbox.items.find(item=>item.id===Number(btn.dataset.notice));
      if (!n) return;
      if (!n.readAt) await syncInbox({id:n.id});
      if (serial!==revision) return;
      if (n.requestId) location.hash='#order/'+n.requestId;
      else if (/^homes#(mine|safety|chat\/[0-9a-f-]{36})$/.test(n.destination)) {
        const target=n.destination==='homes#mine' && n.booking ? '#mine/'+n.booking : n.destination.slice(5);
        location.assign('./homes.html'+target);
      } else if (/^#(sitter|order\/[0-9a-f-]{36})$/.test(n.destination)) location.hash=n.destination;
    } catch (error) {
      if (serial===revision) toast(error.message);
    } finally { btn.disabled = false; }
  }
  function summary(order) {
    const d = order.details;
    const owner = order.isOwner;
    return `<div class="order-heading"><a href="#history" class="link-edit">${icon('arrow')}订单记录</a>
        ${statusPill(order.status)}</div>
      <div class="order-hero"><span>${art(d.petSpecies)}</span><div>
        <h2>${esc(d.petName)} · ${serviceName[d.service]}</h2>
        <p>${d.date}　${d.slot} · ${esc(d.city)} ${esc(d.area)}</p></div><b>¥${d.budget}<small> 预算</small></b></div>
      <dl class="member-details">
        ${info('宠物主人',order.owner + (owner?'（我）':''))}
        ${info('喂养师',order.sitter ? order.sitter + (owner?'':'（我）') : '尚未确认')}
        ${info('照护说明',d.note || '未填写')}${info('订单编号',order.id)}
      </dl>
      ${offerList(order)}
      ${orderActions(order,owner,true)}${scheduleActions(order,owner)}`;
  }
  function scheduleActions(order, owner) {
    const r=order.reschedule;
    let html='';
    if (r && order.canRespondReschedule) html+=`<div class="schedule-pending"><strong>待确认改期</strong><p>${r.oldDate} ${r.oldSlot} → ${r.newDate} ${r.newSlot}${r.note?' · '+esc(r.note):''}</p><button class="member-cta" data-action="accept-reschedule" data-request="${order.id}" data-reschedule="${r.id}">同意改期</button><button class="link-edit" data-action="reject-reschedule" data-request="${order.id}" data-reschedule="${r.id}">拒绝</button></div>`;
    else if (r) html+=`<p class="schedule-note">已有改期提议，等待对方确认。</p>`;
    if (order.canReschedule) html+=`<div class="request-actions schedule-actions"><button class="link-edit" data-action="reschedule" data-request="${order.id}">申请改期</button>${order.events.some(e=>e.own && e.kind==='no_show')?'已提交爽约说明':`<button class="remove" data-action="no-show" data-request="${order.id}">记录爽约</button>`}</div>`;
    if (!owner && order.status==='matched') html+=`<div class="request-actions"><button class="remove" data-action="withdraw-service" data-request="${order.id}">无法服务，申请退出</button></div>`;
    return html;
  }
  function messageRows(order, rows) {
    return rows.map(m=>`<div class="message ${m.own?'mine':''}">
      <small>${m.own?'我':esc(order.isOwner?order.sitter:order.owner)}　${timestamp(m.createdAt)}</small>
      <div>${m.photo?`<img src="${esc(m.photo)}" alt="照护照片" loading="lazy">`:''}${m.body?`<p>${esc(m.body)}</p>`:''}</div>
    </div>`).join('');
  }
  function composer(order) {
    if (!chatOpen(order)) return `<p class="chat-note">${order.status==='open' ?
      '确认一位喂养师后，即可在这里沟通上门安排。' : '订单'+requestStates[order.status]+'，聊天记录仅供查看。'}</p>`;
    return `<form id="chat-form">
      <textarea aria-label="订单消息" maxlength="500" rows="2" placeholder="聊聊上门安排，或分享毛孩子的近况…"></textarea>
      <div id="chat-preview" hidden><img alt="待发送照片"><button type="button" class="remove">移除照片</button></div>
      <div class="chat-controls"><label class="picker">${icon('plus')}添加照片<input type="file" accept="image/jpeg,image/png,image/webp"></label>
        <button class="member-cta" type="submit">发送消息</button></div>
      <p role="alert" id="chat-error"></p>
      <p class="chat-note">仅订单双方可见。请勿发送电话、门牌号、门锁密码等敏感信息，照片也请注意遮挡。</p>
    </form>`;
  }
  function recordRows(order) {
    return (order.records || []).map(record => `<article class="service-record ${record.own?'mine':''}">
      <div class="record-meta"><strong>${record.own?'我':esc(record.author)}</strong><time>${timestamp(record.createdAt)}</time></div>
      ${record.photo ? `<img src="${esc(record.photo)}" alt="服务记录照片" loading="lazy">` : ''}
      ${record.body ? `<p>${esc(record.body)}</p>` : ''}</article>`).join('');
  }
  function recordsSection(order) {
    const form = order.canAddRecord ? `<form id="record-form" class="record-form">
      <textarea aria-label="服务记录" maxlength="500" rows="2" placeholder="记录喂食、饮水、遛狗情况或毛孩子状态…"></textarea>
      <div id="record-preview" hidden><img alt="待发送记录照片"><button type="button" class="remove">移除照片</button></div>
      <div class="chat-controls"><label class="picker">${icon('plus')}添加照片<input type="file" accept="image/jpeg,image/png,image/webp"></label>
        <button class="member-cta" type="submit">添加记录</button></div>
      <p class="chat-note">服务记录仅订单双方可见，请勿填写电话、门牌号、门锁密码等敏感信息。</p><p id="record-error" role="alert"></p>
    </form>` : order.status==='completed' ? '<p class="chat-note">服务已完成，以下记录仅供双方查看。</p>' : '';
    return `<section class="member-box service-records" id="order-records">${title('服务记录','')}
      <div class="record-list">${recordRows(order) || '<p class="member-empty-text">暂时还没有服务记录。</p>'}</div>${form}<div class="event-list">${(order.events||[]).map(e=>`<p><strong>${e.kind==='cancelled'?'取消':e.kind.startsWith('reschedule')?'改期':e.kind==='no_show'?'爽约':'订单事件'}</strong> · ${esc(e.body)} <time>${timestamp(e.createdAt)}</time></p>`).join('')}</div></section>`;
  }
  function reviewRows(order) {
    return (order.reviews || []).map(review => `<article class="review-row">
      <div><strong>${review.own?'我的评价':review.role+'的评价'}</strong><span class="review-stars">${'★'.repeat(review.rating)}${'☆'.repeat(5-review.rating)}</span><time>${timestamp(review.createdAt)}</time></div>
      ${review.tags && review.tags.length ? `<p class="review-tags">${review.tags.map(tag=>`<span>${esc(tag)}</span>`).join('')}</p>` : ''}
      ${review.body ? `<p>${esc(review.body)}</p>` : ''}${review.own && order.isOwner && review.body ? window.neighborhood?.shareButton('care',review)||'' : ''}
      <button class="link-edit report-link" data-action="report-review" data-review="${review.id}" data-request="${order.id}">举报评价</button></article>`).join('');
  }
  function ratingText(c) {
    return c.reviewCount ? `${c.reviewCount} 条评价 · 平均 ${Number(c.avgRating).toFixed(2)} 分` : '暂无评价';
  }
  function reviewsSection(order) {
    const c=order.sitterCredit;
    const history=order.isOwner && order.canReview && c ? `<div class="credit-history"><strong>喂养师历史表现 · 信用分 ${c.creditScore}</strong>
      <p>已完成 ${c.completedCount} 单（含本单） · ${ratingText(c)}</p>
      ${c.tags.length ? `<p>常见评价 · ${c.tags.map(esc).join('、')}</p>` : ''}</div>` : '';
    const tags = ['认真负责','沟通顺畅','按时到达','照护细致','宠物友好','信息完整','配合顺畅'];
    const form = order.canReview ? `<form id="review-form" class="review-form">
      <h3>评价${esc(order.revieweeRole || '本次服务')}</h3>
      <fieldset><legend>服务评分</legend><div class="rating-pick">${[1,2,3,4,5].map(n=>`<label><input type="radio" name="rating" value="${n}" ${n===5?'checked':''}><span>${n} 星</span></label>`).join('')}</div></fieldset>
      <fieldset><legend>选择标签（最多 3 个）</legend><div class="tag-pick">${tags.map(tag=>`<label><input type="checkbox" name="tags" value="${esc(tag)}"><span>${esc(tag)}</span></label>`).join('')}</div></fieldset>
      <textarea name="body" maxlength="500" rows="3" placeholder="文字默认不公开，可在提交后申请匿名展示"></textarea>
      <button class="member-cta" type="submit">提交评价</button><p id="review-error" role="alert"></p>
    </form>` : order.status==='completed' ? '<p class="chat-note">你已完成本订单评价，评价提交后暂不支持删除。</p>' : '<p class="chat-note">订单完成后，双方都可以评价本次服务。</p>';
    return `<section class="member-box reviews" id="order-reviews">${title('双方评价','')}
      <div class="review-list">${reviewRows(order) || '<p class="member-empty-text">还没有评价。</p>'}</div>${history}${form}</section>`;
  }
  function orderPage(order) {
    return `<section class="member-box" id="order-summary">${summary(order)}</section>
      <section class="member-box chat">
        ${title('站内沟通','<button class="link-edit" data-action="refresh-order">刷新</button>')}
        <p id="chat-sync" role="status"></p>
        <div class="messages" role="log" aria-label="聊天记录" tabindex="0">
          <button data-action="older" class="link-edit" ${order.more?'':'hidden'}>查看更早消息</button>
          <p id="no-messages" ${order.messages.length?'hidden':''}>暂无消息</p>
          ${messageRows(order,order.messages)}
        </div>
        <div id="composer">${composer(order)}</div>
      </section>${recordsSection(order)}${reviewsSection(order)}`;
  }
  function connectChat() {
    const order = data.order;
    const chat = $('#chat-form');
    if (!chat) return;
    const picker = chat.querySelector('input');
    const field = chat.querySelector('textarea');
    const send = chat.querySelector('[type=submit]');
    const preview = $('#chat-preview');
    const alert = $('#chat-error');
    let jpg = '', running = false;
    function selectPhoto(value) {
      jpg = value;
      preview.hidden = !value;
      if (value) preview.querySelector('img').src=value;
      else preview.querySelector('img').removeAttribute('src');
      picker.value = '';
    }
    preview.querySelector('button').onclick = () => selectPhoto('');
    picker.onchange = async () => {
      if (!picker.files[0]) return;
      send.disabled = picker.disabled = true;
      alert.textContent = '';
      try { selectPhoto(await thumbnail(picker.files[0],true)); }
      catch (error) { alert.textContent = error.name==='Error'?error.message:'照片读取失败，请重新选择。'; }
      finally { send.disabled = picker.disabled = false; }
    };
    chat.onsubmit = async event => {
      event.preventDefault();
      if (running || send.disabled || order!==(data && data.order)) return;
      const value = field.value.trim();
      if (!value && !jpg) { alert.textContent='请输入文字或选择一张照片。'; field.focus(); return; }
      running = send.disabled = picker.disabled = field.disabled = preview.querySelector('button').disabled = true;
      send.textContent = '发送中…';
      alert.textContent = '';
      try {
        await request('messages',{requestId:order.id,body:value,photo:jpg});
        if (order!==(data && data.order) || !chat.isConnected) return;
        field.value='';
        selectPhoto('');
        await refreshOrder('sent');
      } catch (error) { alert.textContent = error.message; }
      finally {
        running = send.disabled = picker.disabled = field.disabled = preview.querySelector('button').disabled = false;
        send.textContent = '发送消息';
      }
    };
  }
  function connectRecordsReviews() {
    const order = data && data.order;
    if (!order) return;
    const record = $('#record-form');
    if (record && !record.onsubmit) {
      const picker = record.querySelector('input'), field = record.querySelector('textarea'), send = record.querySelector('[type=submit]');
      const preview = $('#record-preview'), alert = $('#record-error');
      let jpg = '', running = false;
      const select = value => { jpg=value; preview.hidden=!value; if(value) preview.querySelector('img').src=value; else preview.querySelector('img').removeAttribute('src'); picker.value=''; };
      preview.querySelector('button').onclick=()=>select('');
      picker.onchange=async()=>{ if(!picker.files[0]) return; send.disabled=picker.disabled=true; try{select(await thumbnail(picker.files[0],true));}catch(error){alert.textContent=error.message;}finally{send.disabled=picker.disabled=false;} };
      record.onsubmit=async event=>{ event.preventDefault(); const value=field.value.trim(); if(running||(!value&&!jpg)) {if(!value&&!jpg) alert.textContent='请输入文字或选择一张照片。'; return;} running=send.disabled=picker.disabled=field.disabled=true; alert.textContent='';
        try{await request('service-records',{requestId:order.id,body:value,photo:jpg}); await refreshOrder('sent');}catch(error){alert.textContent=error.message;}finally{running=send.disabled=picker.disabled=field.disabled=false;} };
    }
    const review = $('#review-form');
    if (review && !review.onsubmit) review.onsubmit = async event => { event.preventDefault(); const button=review.querySelector('[type=submit]'), alert=$('#review-error'); button.disabled=true; alert.textContent='';
      const fields=new FormData(review); try { await request('reviews',{requestId:order.id,rating:Number(fields.get('rating')),tags:fields.getAll('tags'),body:fields.get('body')||''}); await refreshOrder('manual'); } catch(error) { alert.textContent=error.message; } finally { button.disabled=false; }
    };
  }
  async function refreshOrder(mode) {
    const order = data && data.order;
    if (!order || order.id!==orderId()) return;
    if (order.loading) {
      if (mode==='sent') order.retry = true;
      return;
    }
    const older = mode==='older';
    order.loading = true;
    const log = $('.messages');
    const sync = $('#chat-sync');
    if (mode==='manual') sync.textContent='正在刷新…';
    const last = order.messages[order.messages.length-1];
    const page = older ? '&before='+order.messages[0].id : last ? '&after='+last.id : '';
    const serial = revision;
    const notices = inbox;
    try {
      const {order:next} = await request('request-detail?id='+order.id+page);
      if (order!==(data && data.order) || serial!==revision) return;
      const changed = order.status!==next.status;
      const chatChanged = changed && !(chatOpen(order) && chatOpen(next));
      const summaryChanged = changed || JSON.stringify(order.offers)!==JSON.stringify(next.offers) ||
        JSON.stringify(order.reschedule)!==JSON.stringify(next.reschedule) || order.events.length!==next.events.length;
      const recordsChanged = JSON.stringify(order.records)!==JSON.stringify(next.records) || JSON.stringify(order.events)!==JSON.stringify(next.events) || order.canAddRecord!==next.canAddRecord;
      const reviewsChanged = JSON.stringify(order.reviews)!==JSON.stringify(next.reviews) || order.canReview!==next.canReview || changed;
      const messages = order.messages;
      const rows = next.messages;
      const nearBottom = log.scrollHeight-log.scrollTop-log.clientHeight<48;
      const oldHeight = log.scrollHeight;
      if (older) messages.unshift(...rows);
      else messages.push(...rows);
      Object.assign(order,next,{messages,more:older||!last?next.more:order.more});
      if (summaryChanged) $('#order-summary').innerHTML=summary(order);
      if (recordsChanged) $('#order-records').outerHTML=recordsSection(next);
      if (reviewsChanged) $('#order-reviews').outerHTML=reviewsSection(next);
      if (chatChanged) { $('#composer').innerHTML=composer(order); connectChat(); }
      if (recordsChanged || reviewsChanged) connectRecordsReviews();
      if (rows.length) {
        $('#no-messages').hidden = true;
        if (older) $('#no-messages').insertAdjacentHTML('afterend',messageRows(order,rows));
        else log.insertAdjacentHTML('beforeend',messageRows(order,rows));
      }
      log.querySelector('[data-action=older]').hidden = !order.more;
      if (older) log.scrollTop += log.scrollHeight-oldHeight;
      else if (nearBottom || mode==='sent') log.scrollTop = log.scrollHeight;
      if (!older && last && next.more) order.retry = true;
      sync.textContent = '';
      if (mode==='manual') toast('订单与消息已刷新');
      if (mode==='manual' && !inbox) syncInbox().catch(()=>{});
      if (!older && !order.retry && !document.hidden) markViewed(order,notices);
    } catch (err) {
      if (serial===revision) sync.textContent = '刷新失败，'+err.message;
    } finally {
      order.loading = false;
      if (order.retry && serial===revision) { order.retry=false; refreshOrder('sent'); }
    }
  }
  function markViewed(order,notices) {
    const ids = notices && notices.items.filter(n=>n.requestId===order.id && !n.readAt).map(n=>n.id);
    if (ids && ids.length) syncInbox({ids}).catch(()=>{});
  }
  function poll() {
    if (!user || document.hidden) return;
    if (orderId() && data && data.order && !['completed','cancelled'].includes(data.order.status)) refreshOrder();
    else if (location.hash==='#notifications' || location.hash==='#requests') syncInbox().catch(()=>{
      if ($('#notice-sync')) $('#notice-sync').textContent='暂时无法更新提醒，请稍后刷新。';
    });
  }
  setInterval(poll,12000);
  setInterval(()=>{
    if (user && !document.hidden && !['#notifications','#requests'].includes(location.hash)) syncInbox().catch(()=>{});
  },30000);
  document.addEventListener('visibilitychange',poll);

  function draw() {
    const p = profile();
    sidebar.innerHTML = `<div class="member-avatar">${art(p.avatar)}</div><div><strong>${esc(p.nickname)}</strong>
      <small>账号　${esc(user.username)}</small></div>`;
    if (data.order) {
      body.innerHTML = orderPage(data.order);
      const log = $('.messages');
      log.scrollTop = log.scrollHeight;
      connectChat();
      connectRecordsReviews();
      if (!document.hidden) markViewed(data.order,data.notices);
    } else if (location.hash==='#notifications') body.innerHTML = noticePage();
    else if (location.hash==='#orders') body.innerHTML = boardPage();
    else if (location.hash==='#history') body.innerHTML = historyPage();
    else body.innerHTML = location.hash === '#pets' ? petList() : location.hash === '#sitter' ? sitter() :
      location.hash === '#requests' ? requestsPage() : overview();
    badges();
  }

  async function reload() {
    if (!user || !memberPage()) return;
    const serial = ++revision;
    data = null;
    body.innerHTML = '<p class="member-box" role="status">正在加载…</p>';
    try {
      const id = orderId();
      const notices = inbox;
      const page = location.hash;
      if (boardFilters.date && boardFilters.date < requestDate()) delete boardFilters.date;
      const [model,extra,center,earnings,credit] = await Promise.all([
        page==='#orders' ? {pets:[]} : request('me'),
        id ? request('request-detail?id='+id) : page==='#orders' ? request(boardPath(boardFilters)) :
          page==='#requests' ? request('requests') : page==='#notifications' ? syncInbox() : null,
        page==='#orders' ? request('order-center?summary=1') : page==='#history' ? request('order-center') : null,
        page==='#me' ? request('earnings').catch(() => null) : null,
        page==='#me' ? request('credit').catch(() => null) : null
      ]);
      model.earnings = earnings;
      model.credit = credit;
      model.orderCenter = center;
      if (id) {
        model.order = extra.order;
        model.notices = notices;
      }
      else if (extra) model.requests = extra;
      if (revision !== serial) return;
      data = model;
      draw();
      if(createOnLoad){createOnLoad=false;editRequest();}
    } catch (err) {
      if (revision === serial) body.innerHTML = `<div class="member-box"><p role="alert">${esc(err.message)}</p>
        <button class="member-cta" data-action="reload">重新加载</button></div>`;
    }
  }

  let createOnLoad=false;
  function route() {
    const active = Boolean(user && memberPage());
    if (active && location.hash==='#new-request') {
      history.replaceState(null,'','#requests');
      createOnLoad=true;
    } else createOnLoad=false;
    revision++;
    if (editor.open) editor.close();
    if (panel.open) panel.close();
    root.hidden = !active;
    $('#top').hidden = active;
    document.title = active ? titles[currentPage()] + ' · 爪邻里' : homeTitle;
    document.body.classList.toggle('in-center',active);
    document.body.classList.toggle('in-board',active && location.hash==='#orders');
    document.body.classList.toggle('in-history',active && location.hash==='#history');
    if (location.hash!=='#history' && !orderId()) historyFilter='all';
    document.body.classList.toggle('in-inbox',active && location.hash==='#notifications');
    if (!active) {
      sidebar.replaceChildren();
      body.replaceChildren();
      data = null;
      if (['#sitters','#discover'].includes(location.hash)) $(location.hash).scrollIntoView();
      else if (location.hash === '#top') window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    document.querySelectorAll('.member-tabs a').forEach(a => {
      if (a.hash === (orderId() ? '#history' : location.hash)) a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    });
    window.scrollTo({ top: 0, behavior: 'instant' });
    reload();
  }

  window.addEventListener('hashchange', route);
  panel.addEventListener('close', () => {
    if (data && location.hash === '#me' && !root.hidden && !editor.open) draw();
  });
  function input(name, label, value, attrs = '') {
    return `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
  }

  function area(name, label, value, placeholder, max, min = 0) {
    return `<label>${label}<textarea rows="3" name="${name}" maxlength="${max}"
      placeholder="${placeholder}" ${min ? 'required minlength="' + min + '"' : ''}>${esc(value)}</textarea></label>`;
  }

  function choices(name, label, options, selected, multi = false, faces = false) {
    return `<fieldset><legend>${label}</legend><div class="pick">
      ${Object.entries(options).map(([key,caption]) => `
        <label><input type="${multi ? 'checkbox' : 'radio'}" name="${name}" value="${key}"
          ${(multi ? selected.includes(key) : selected === key) ? 'checked' : ''}>
          <span>${faces ? art(key) : ''}${caption}</span></label>`).join('')}
    </div></fieldset>`;
  }

  function editProfile() {
    const p = profile();
    openEditor('编辑个人资料',`
      ${choices('avatar','选择头像',avatars,p.avatar,false,true)}
      ${input('nickname','昵称',p.nickname,'required maxlength="24"')}
      ${input('city','常住城市',p.city,'placeholder="例如，上海" maxlength="24"')}
      ${area('bio','个人简介',p.bio,'介绍一下自己和家里的小伙伴',160)}
      <p class="auth-hint">修改昵称不会更改登录账号。昵称会向已确认的喂养师展示。</p>`,
      '保存资料','profile', fields => Object.fromEntries(fields));
  }

  async function thumbnail(file, full = false) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
      throw new Error('请选择 10 MB 以内的 JPG、PNG 或 WebP 图片。');
    let image;
    if (typeof createImageBitmap === 'function') image = await createImageBitmap(file);
    else {
      const url = URL.createObjectURL(file);
      try {
        image = await new Promise((resolve,reject)=>{
          const picture = new Image();
          picture.onload = () => resolve(picture);
          picture.onerror = () => reject(new Error('照片读取失败，请重新选择。'));
          picture.src = url;
        });
      } finally { URL.revokeObjectURL(url); }
    }
    try {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      const size = Math.min(image.width,image.height);
      for (const side of full ? [800,600,440,320,200] : [360,280,180]) {
        const scale = Math.min(1,side/Math.max(image.width,image.height));
        canvas.width = full ? Math.max(1,Math.round(image.width*scale)) : side;
        canvas.height = full ? Math.max(1,Math.round(image.height*scale)) : side;
        context.fillStyle = 'white';
        context.fillRect(0,0,canvas.width,canvas.height);
        if (full) context.drawImage(image,0,0,canvas.width,canvas.height);
        else context.drawImage(image,(image.width-size)/2,(image.height-size)/2,size,size,0,0,side,side);
        const jpg = canvas.toDataURL('image/jpeg',0.8);
        if (jpg.length <= 54000) return jpg;
      }
      throw new Error('图片压缩失败，请换一张照片。');
    } finally { if (image.close) image.close(); }
  }

  function editPet(pet = {}) {
    const current = new Date(Date.now() + 8 * 3600000).toISOString().slice(0,7);
    photo = pet.photo || '';
    openEditor(pet.id ? '编辑宠物档案' : '添加宠物',`
      <div class="choose-photo">
        <div id="photo-preview">${portrait({...pet,species:pet.species || 'cat'})}</div>
        <div><label class="picker"><input type="file" id="photo-file" accept="image/jpeg,image/png,image/webp">选择照片</label>
        <button type="button" class="remove" id="clear-photo" ${photo ? '' : 'hidden'}>移除</button>
        <p>照片将裁为方形并压缩后保存。</p></div>
      </div>
      ${choices('species','宠物类型',species,pet.species || 'cat')}
      ${input('name','宠物名字 *',pet.name,'required maxlength="20" placeholder="例如，橘子"')}
      <div class="double">
        ${input('breed','品种',pet.breed,'maxlength="30" placeholder="例如，英短"')}
        ${input('weight','体重（kg）',pet.weight,'type="number" min="0.01" max="200" step="0.01" inputmode="decimal"')}
      </div>
      ${choices('sex','性别',{公:'公',母:'母',未知:'未知'},pet.sex || '未知')}
      ${input('birth','出生月份',pet.birth,`type="month" min="1900-01" max="${current}" placeholder="YYYY-MM"`)}
      ${input('character','性格',pet.character,'maxlength="100" placeholder="例如，怕生，喜欢躲在沙发下"')}
      ${area('diet','饮食习惯',pet.diet,'喂食时间、份量和忌口',300)}
      ${area('notes','照护提醒',pet.notes,'例如，开门前先确认猫咪位置，遛弯要避开大狗',400)}`,
      '保存档案','pets', fields => ({
        ...Object.fromEntries(fields), photo,
        weight: fields.get('weight') ? Number(fields.get('weight')) : null,
        ...(pet.id ? {id:pet.id,version:pet.version} : {})
      }));
    function updatePhoto() {
      $('#photo-preview').innerHTML = portrait({photo,species:form.elements.species.value});
      $('#clear-photo').hidden = !photo;
    }
    form.querySelectorAll('[name=species]').forEach(el => { el.onchange = updatePhoto; });
    $('#photo-file').onchange = async event => {
      const file = event.target.files[0];
      if (!file) return;
      const id = ++photoVersion;
      const button = $('#save-member');
      button.disabled = true;
      $('#form-error').textContent = '';
      try {
        const jpg = await thumbnail(file);
        if (id === photoVersion) { photo = jpg; updatePhoto(); }
      } catch (error) {
        if (id === photoVersion) showError(error.name === 'Error' ? error.message : '无法读取照片，请换一张。');
      } finally {
        event.target.value = '';
        if (id === photoVersion) button.disabled = false;
      }
    };
    $('#clear-photo').onclick = () => {
      photoVersion++;
      photo = '';
      $('#save-member').disabled = false;
      updatePhoto();
    };
  }

  function editApplication() {
    const a = data.application;
    const d = (a && a.details) || {};
    const p = profile();
    const prices = Object.entries(services).map(([key,service]) =>
      input(key + 'Price',service.name + '（元/次）',d[key + 'Price'],
        'type="number" inputmode="numeric" required min="1" max="999" placeholder="填写报价"')).join('');
    openEditor((a && a.status) === 'pending' ? '修改喂养师申请' : '申请成为喂养师',`
      <p class="tips">填写可服务的片区即可，请不要填写门牌号、证件号码或联系方式。</p>
      ${input('name','希望大家怎么称呼你 *',d.name || (data.profile && data.profile.nickname) || '','required maxlength="24"')}
      <div class="double">${input('city','服务城市 *',d.city || p.city,'required maxlength="24" placeholder="上海"')}
        ${input('area','区县或商圈 *',d.area,'required maxlength="40" placeholder="徐汇区"')}</div>
      ${input('radius','服务半径（公里）*',d.radius || 3,'type="number" required min="1" max="30" inputmode="numeric"')}
      ${choices('services','服务项目 * · 可多选',{cat:'上门喂猫',dog:'上门遛狗'},d.services || [],true)}
      <div class="double">${prices}</div>
      <p class="auth-hint">每次约 30 分钟。报价为期望服务费，可填 1–999 元整数。</p>
      ${choices('days','可服务日期 * · 可多选',{工作日:'工作日',周末:'周末',节假日:'节假日'},d.days || [],true)}
      ${choices('times','空闲时段 * · 可多选',{上午:'上午',下午:'下午',晚上:'晚上'},d.times || [],true)}
      ${area('experience','养宠或照护经验 *',d.experience,'请用 10–500 字介绍照护经验和擅长的宠物类型',500,10)}
      <label class="agreement"><input type="checkbox" name="agree" required>我确认填写的资料真实，愿意遵守约定、保护宠物和家庭隐私，并同意将此申请交由站点管理员审核。</label>`,
      (a && a.status) === 'pending' ? '更新并重新提交' : '提交申请','application', fields => ({
        id:(a && a.id), name:fields.get('name'), city:fields.get('city'), area:fields.get('area'),
        radius:Number(fields.get('radius')), services:fields.getAll('services'),
        catPrice:Number(fields.get('catPrice')), dogPrice:Number(fields.get('dogPrice')),
        days:fields.getAll('days'), times:fields.getAll('times'),
        experience:fields.get('experience'), agree:fields.has('agree')
      }));
    form.querySelectorAll('[name=services]').forEach(el => {
      const price = form.elements[el.value + 'Price'];
      function toggle() {
        price.disabled = !el.checked;
        price.closest('label').hidden = !el.checked;
      }
      el.onchange = toggle;
      toggle();
    });
  }

  function showError(message) {
    const alert = $('#form-error');
    alert.textContent = message;
    alert.scrollIntoView({block:'nearest'});
  }

  function openEditor(heading, html, label, action, values, destructive = false) {
    $('#editor-title').textContent = heading;
    form.innerHTML = `<fieldset class="editor-inner">${html}</fieldset>
      <p id="form-error" role="alert"></p>
      <div class="panel-actions"><button type="button" class="secondary" id="back-member">取消</button>
        <button class="primary ${destructive ? 'danger' : ''}" id="save-member" type="submit">${label}</button></div>`;
    $('#back-member').onclick = () => editor.close();
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving || $('#save-member').disabled) return;
      const fields = new FormData(form);
      if (action === 'application') {
        for (const [name, hint] of [['services','服务项目'],['days','可服务日期'],['times','空闲时段']]) {
          if (!fields.has(name)) {
            showError('请至少选择一个' + hint + '。');
            form.querySelector('[name=' + name + ']').focus();
            return;
          }
        }
      }
      const serial = revision;
      const button = $('#save-member');
      const inputs = form.querySelector('.editor-inner');
      const back = $('#back-member');
      const close = $('#cancel-edit');
      saving = true;
      inputs.disabled = button.disabled = back.disabled = close.disabled = true;
      button.textContent = '正在保存…';
      $('#form-error').textContent = '';
      try {
        const result = await request(action,values(fields));
        if (revision !== serial || !editor.open) return;
        if (result.pet) {
          const i = data.pets.findIndex(p => p.id === result.pet.id);
          if (i < 0) data.pets.push(result.pet);
          else data.pets[i] = result.pet;
        }
        if (action === 'pets/remove') data.pets = data.pets.filter(p => p.id !== result.id);
        if (result.profile) data.profile = result.profile;
        if (result.application) data.application = result.application;
        editor.close();
        if (location.hash==='#orders' && (action==='offers' || action==='offers/withdraw')) {
          const row = data.requests.opportunities.find(r=>r.id===(result.offer?.requestId || result.id));
          if (!row) await reload();
          else {
            row.hasOffer = action==='offers';
            row.offerStatus = result.offer?.status || null;
            $('#board-results').innerHTML = boardResults(data.requests);
          }
        } else if (action === 'requests' || action === 'offers' || action.startsWith('requests/') || action.startsWith('offers/')) {
          await reload();
        } else draw();
        toast(({profile:'个人资料已保存', pets:'宠物档案已保存', 'pets/remove':'已删除宠物档案',
          application:'申请已提交，等待审核', 'application/withdraw':'申请已撤回', requests:'照护需求已发布', offers:'接单申请已提交',
          'requests/cancel':'需求已取消', 'requests/start':'服务已开始', 'requests/complete':'已标记完成',
          'requests/confirm':'已确认喂养师', 'offers/withdraw':'接单申请已撤回'})[action] || '操作已完成');
      } catch (error) {
        if (revision === serial && editor.open) showError(error.message);
      } finally {
        saving = false;
        inputs.disabled = button.disabled = back.disabled = close.disabled = false;
        button.textContent = label;
      }
    };
    editor.showModal();
    editor.scrollTop = 0;
  }

  $('#cancel-edit').onclick = () => editor.close();
  editor.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  editor.addEventListener('close', () => {
    photoVersion++;
    photo = '';
    form.replaceChildren();
    form.onsubmit = null;
  });
  body.addEventListener('submit', event => {
    if (event.target.id !== 'board-filters') return;
    event.preventDefault();
    const filters = {};
    for (const [name, value] of new FormData(event.target)) {
      if (value.trim()) filters[name] = value.trim();
    }
    loadBoard(filters);
  });
  body.addEventListener('click', event => {
    const link = event.target.closest('a[href="#history"]');
    if (link) historyFilter = link.dataset.history || 'all';
    const share=event.target.closest('[data-share]');
    if (share) return window.neighborhood.submitShare(share,request,()=>refreshOrder('manual'),toast);
    const btn = event.target.closest('[data-action]');
    if (!btn || saving) return;
    const pet = data && data.pets[btn.dataset.index];
    switch (btn.dataset.action) {
      case 'reload': return reload();
      case 'favorites': return $('#saved').click();
      case 'profile': return editProfile();
      case 'add': return editPet();
      case 'edit': return editPet(pet);
      case 'apply': return editApplication();
      case 'create-request': return editRequest();
      case 'reset-board-filter': return loadBoard({});
      case 'more-board': return loadBoard(boardFilters,true);
      case 'older-history': return olderHistory(btn);
      case 'filter-history':
        historyFilter = btn.dataset.history;
        body.innerHTML = historyPage();
        body.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
        return;
      case 'filter-notices':
      case 'read-notice':
      case 'read-all':
      case 'older-notices': return noticeAction(btn);
      case 'refresh-order': return refreshOrder('manual');
      case 'older': return refreshOrder('older');
      case 'report-review': return openEditor('举报评价',`<p>请选择举报原因。举报会提交给管理员处理。</p>
        <label>举报类型<select name="category"><option value="review">评价内容不实</option><option value="privacy">泄露隐私</option><option value="safety">安全问题</option><option value="other">其他</option></select></label>
        ${area('body','举报说明','','请描述具体情况，避免填写联系方式或门牌号',500,2)}`,'提交举报','reports',fields=>({requestId:btn.dataset.request,reviewId:Number(btn.dataset.review),category:fields.get('category'),body:fields.get('body')}));
      case 'offer': return offerEditor((data.requests.opportunities || []).find(r => r.id === btn.dataset.request));
      case 'cancel-request': return openEditor('取消照护需求',`<p>取消后，正在等待的喂养师申请会失效，之后可以重新发布。</p><label>取消原因<select name="reason"><option>行程有变</option><option>已找到其他安排</option><option>宠物或家庭情况变化</option><option>其他</option></select></label>${area('note','补充说明','','可选填写',480)}`,'确认取消','requests/cancel',fields => ({id:btn.dataset.request,reason:fields.get('reason'),note:fields.get('note')}),true);
      case 'reschedule': return editSchedule(btn.dataset.request);
      case 'accept-reschedule': return openEditor('确认改期','<p>确认后订单会更新为新的日期和时段。</p>','同意改期','requests/reschedule-respond',() => ({id:btn.dataset.request,rescheduleId:Number(btn.dataset.reschedule),response:'accepted'}));
      case 'reject-reschedule': return openEditor('拒绝改期','<p>拒绝后订单仍保留原日期和时段。</p>','拒绝改期','requests/reschedule-respond',() => ({id:btn.dataset.request,rescheduleId:Number(btn.dataset.reschedule),response:'rejected'}),true);
      case 'no-show': return openEditor('记录爽约',`<p>同一订单每人只能提交一次。管理员核实喂养师责任后才扣分。</p>${area('reason','爽约说明','','请描述未按约服务的情况',500,2)}`,'提交记录','requests/no-show',() => ({id:btn.dataset.request,reason:form.elements.reason.value}),true);
      case 'withdraw-service': return openEditor('申请退出服务',`<p>退出后订单会取消，主人需要重新发布需求。主动退出将扣 8 分，特殊情况可联系管理员核实。</p><label>退出原因<select name="reason"><option>无法按时服务</option><option>行程有变</option><option>其他</option></select></label>${area('note','补充说明','','可选填写',480)}`,'确认退出','requests/withdraw-service',fields=>({id:btn.dataset.request,reason:fields.get('reason'),note:fields.get('note')}),true);
      case 'withdraw-offer': return openEditor('撤回接单申请','<p>撤回后可以再次申请这个需求。</p>','确认撤回','offers/withdraw',() => ({id:btn.dataset.request}),true);
      case 'start-request': return openEditor('开始服务','<p>确认你已到达并准备开始本次照护服务吗？</p>','确认开始','requests/start',() => ({id:btn.dataset.request}));
      case 'complete-request': return openEditor('完成服务','<p>确认本次照护已经完成吗？完成后将关闭发送，双方仍可查看聊天记录。</p>','确认完成','requests/complete',() => ({id:btn.dataset.request}));
      case 'confirm-offer': return openEditor('确认喂养师','<p>确认选择这位喂养师接单吗？其他待确认申请会自动结束。</p>','确认接单','requests/confirm',() => ({requestId:btn.dataset.request,offerId:btn.dataset.offer}));
      case 'remove': return openEditor('删除宠物档案',
        `<p>确认删除「${esc(pet.name)}」的档案和照片吗？删除后无法恢复。</p>`,
        '确认删除','pets/remove',() => ({id:pet.id,version:pet.version}),true);
      case 'withdraw': return openEditor('撤回喂养师申请',
        '<p>撤回后将清除本次申请内容并停止审核。以后可以重新申请。</p>',
        '确认撤回','application/withdraw',() => ({id:data.application.id}),true);
    }
  });

  return {
    session(next) {
      boardFilters = {};
      historyFilter = 'all';
      user = next;
      inboxVersion++;
      category='all';
      inbox = null;
      badges();
      if (user && location.hash!=='#notifications') syncInbox().catch(()=>{});
      sidebar.replaceChildren();
      data = null;
      route();
    },
    reload
  };
})();
