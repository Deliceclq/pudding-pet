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
  titles['#calendar'] = '接单日历';
  titles['#history'] = '我的订单';
  titles['#notifications'] = '消息中心';
  titles['#chat'] = '聊天';
  titles['#referral'] = '爪邻推荐官';
  titles['#order'] = '订单详情';
  titles['#support'] = '客服工单';
  titles['#earnings'] = '结算与提现';
  titles['#coupons'] = '优惠券中心';
  titles['#disputes'] = '售后与纠纷';
  const inquiryRoute = () => {
    const match=/^#(consult|conversation|chat)\/([0-9a-f-]{36})$/.exec(location.hash);
    return match && (match[1]==='consult'?{target:match[2]}:{thread:match[2]});
  };
  const supportRoute = () => {
    const match=/^#support\/(\d+)$/.exec(location.hash);
    return match && {id:match[1]};
  };
  const memberPage = () => location.hash==='#new-request' || Boolean(orderId() || inquiryRoute() || supportRoute()) || Object.prototype.hasOwnProperty.call(titles,location.hash);
  const species = { cat: '猫咪', dog: '狗狗', other: '其他' };
  const serviceRegions = {
    '深圳':['南山区','福田区','罗湖区','宝安区','龙岗区','龙华区','盐田区','坪山区','光明区','大鹏新区'],
    '上海':['徐汇区','静安区','长宁区','黄浦区','普陀区','虹口区','杨浦区','浦东新区','闵行区','宝山区','嘉定区','金山区','松江区','青浦区','奉贤区','崇明区'],
    '杭州':['西湖区','拱墅区','上城区','滨江区','萧山区','余杭区','临平区','钱塘区','富阳区','临安区'],
    '北京':['海淀区','朝阳区','东城区','西城区','丰台区','石景山区','通州区','顺义区','昌平区','大兴区','房山区','门头沟区','怀柔区','平谷区','密云区','延庆区']
  };
  const cityList = Object.keys(serviceRegions);
  const cityOptions = (selected = '') => {
    const values = selected && !cityList.includes(selected) ? [selected, ...cityList] : cityList;
    return `<option value="">请选择城市</option>${values.map(city => `<option value="${esc(city)}" ${city === selected ? 'selected' : ''}>${esc(city)}</option>`).join('')}`;
  };
  const citySelect = (name, label, selected = '', attrs = '') =>
    `<label>${label}<select name="${name}" ${attrs}>${cityOptions(selected)}</select></label>`;
  const regionSelect = (name,label,selected,attrs='') => `<label>${label}<select name="${name}" ${attrs}></select></label>`;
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
  let historyFilter = 'all', jumpReview = '';
  let payRequestId = '';
  const requestDraftKey = () => 'zhaolinli-request-draft-' + (user?.id || 'guest');
  function readRequestDraft() { try { return JSON.parse(localStorage.getItem(requestDraftKey()) || 'null'); } catch { return null; } }
  function saveRequestDraft(value) { try { localStorage.setItem(requestDraftKey(), JSON.stringify(value)); } catch {} }
  function clearRequestDraft() { try { localStorage.removeItem(requestDraftKey()); } catch {} }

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

  function earningsSummary(earnings, full = false) {
    const e = earnings || {};
    const status = {pending:'待审核',approved:'待人工打款',paid:'已人工打款',rejected:'已驳回',cancelled:'已取消'};
    const stats = `<div class="earnings-grid">
      <div><strong>¥${(Number(e.totalEarnedCents || 0)/100).toFixed(2)}</strong><span>累计收益</span></div>
      <div><strong>¥${(Number(e.earnedCents || 0)/100).toFixed(2)}</strong><span>已赚收益</span></div>
      <div><strong>¥${(Number(e.pendingSettlementCents || 0)/100).toFixed(2)}</strong><span>待结算</span></div>
      <div><strong>¥${(Number(e.availableWithdrawalCents || 0)/100).toFixed(2)}</strong><span>可提现</span></div>
      ${full ? `<div><strong>¥${(Number(e.paidCents || 0)/100).toFixed(2)}</strong><span>已人工发放</span></div>
      <div><strong>¥${(Number(e.platformFeeCents || 0)/100).toFixed(2)}</strong><span>平台服务费</span></div>
      <div><strong>${Number(e.completedCount || 0)}</strong><span>已完成订单</span></div>
      <div><strong>¥${(Number(e.monthEarnedCents || 0)/100).toFixed(2)}</strong><span>本月已赚</span></div>` : ''}
    </div>`;
    if (full) return stats;
    return `${stats}<div class="withdrawal-panel"><strong>当前可提现 ¥${(Number(e.availableWithdrawalCents || 0)/100).toFixed(2)}</strong><a class="link-edit" href="#earnings">进入结算与提现中心 ${icon('arrow')}</a></div>`;
  }
  function earningsPage() {
    const e = data.earnings || {};
    const settlementStatus = {pending:'待结算',held:'暂缓结算',refunding:'退款处理中',unpaid:'待确认收款',approved:'审核通过',paid:'已发放',cancelled:'已取消'};
    const settlements = (e.settlements || []).map(row => `<div class="settlement-row">
      <div><strong>${esc(row.petName || '照护服务')} · ${esc(row.serviceLabel || '宠物照护')}</strong><small>${esc(row.serviceDate || '服务完成后入账')} · ${timestamp(row.createdAt)}</small></div>
      <div><b>¥${(Number(row.sitterCents || 0)/100).toFixed(2)}</b><span class="member-status">${settlementStatus[row.status] || row.status}</span></div>
    </div>`).join('');
    const withdrawals = (e.withdrawals || []).map(row => `<div class="settlement-row withdrawal-row">
      <div><strong>提现 ¥${(Number(row.amountCents || 0)/100).toFixed(2)}</strong><small>${timestamp(row.createdAt)}${row.note ? ' · '+esc(row.note) : ''}</small></div>
      <span class="member-status withdrawal-${esc(row.status)}">${({pending:'待审核',approved:'待人工打款',paid:'已人工打款',rejected:'已驳回',cancelled:'已取消'}[row.status] || row.status)}</span>
    </div>`).join('');
    return `<section class="member-box earnings-page">
      ${title('结算与提现中心','<a href="#me" class="link-edit">返回个人中心</a>')}
      <div class="earnings-hero"><div><p class="eyebrow">服务收益</p><strong>¥${(Number(e.availableWithdrawalCents || 0)/100).toFixed(2)}</strong><span>当前可提现</span></div><button class="member-cta" data-action="withdraw-earnings" ${Number(e.availableWithdrawalCents || 0) < 100 ? 'disabled' : ''}>申请提现</button></div>
      ${earningsSummary(e, true)}
      <p class="auth-hint">上门服务与家庭寄宿按已确认收款的净额计入收益，服务费为 10%。未收款及退款中的订单暂不计入。提现由管理员审核并人工打款，页面状态不代表自动支付已完成。</p>
      <section class="settlement-section"><div class="member-title"><h3>结算记录</h3><span class="auth-hint">${settlements.length} 条</span></div>${settlements || '<p class="member-empty-text">完成服务后，结算记录会显示在这里。</p>'}</section>
      <section class="settlement-section"><div class="member-title"><h3>提现记录</h3><span class="auth-hint">${withdrawals.length} 条</span></div>${withdrawals || '<p class="member-empty-text">还没有提现申请。</p>'}</section>
    </section>`;
  }
  function overview() {
    const p = profile();
    const status = statuses[data.application && data.application.status] || '未申请';
    const earnings = data.earnings || {};
    const credit = data.credit || {};
    const tickets = (data.supportTickets || []).slice(0,3);
    const previews = data.pets.slice(0,3).map(pet => `
      <a class="mini-pet" href="#pets">${portrait(pet)}<span>${esc(pet.name)}</span></a>`).join('');
    const approved = data.application && data.application.status === 'approved';
    const showIncome = approved || earnings.isHost || earnings.isSitter;
    const earningsBlock = `<section class="member-box earnings-card earnings-top">
      ${title('服务收益统计', showIncome ? '<span class="member-status">收益优先查看</span>' : '<span class="member-status">待开启</span>')}
      ${showIncome ? earningsSummary(earnings) : '<p>成为审核通过的喂养师后，这里会显示累计收益、可提现余额和结算记录。</p><a href="#sitter" class="member-cta">申请成为喂养师 '+icon('arrow')+'</a>'}
    </section>`;
    return `${earningsBlock}
    <details class="member-more-fold">
      <summary><span><strong>更多个人功能</strong><small>资料、宠物、喂养师申请、家庭服务与客服</small></span><b>展开</b></summary>
      <div class="member-more-content">
    <section class="member-box profile-box">
      <details class="profile-fold">
        <summary><span><strong>个人资料</strong><small>${esc(p.nickname || user.username)} · ${esc(p.city || '常住城市未填写')}</small></span>${editButton('profile','编辑资料')}</summary>
        <dl class="member-details">
          ${info('昵称',p.nickname)}${info('常住城市',p.city || '未填写')}
          ${info('个人简介',p.bio || '还没有填写个人简介。')}
        </dl>
      </details>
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
    ${data.application && data.application.status === 'approved' ? `<section class="member-box credit-card">
      ${title('喂养师信用分',credit.creditLabel ? `<span class="member-status">${esc(credit.creditLabel)}</span>` : '')}
      ${credit.creditScore == null ? '<p>暂时无法读取信用分，请稍后刷新。</p>' : `
      <div class="credit-score"><strong>${Number(credit.creditScore)}</strong><span>/ 100 · ${esc(credit.creditLabel || '')}</span></div>
      <p>完成 ${credit.completedCount} 单 · 累计接单 ${credit.serviceCount || credit.completedCount || 0} 次 · ${ratingText(credit)}${credit.reliabilityRate == null ? '' : ' · 履约率 '+credit.reliabilityRate+'%'}</p>
      <p>计分退出 ${credit.cancelledCount} 次 · 核实爽约 ${credit.noShowCount} 次 · 协商改期 ${credit.rescheduleCount} 次</p>
      ${Object.keys(credit.tagCounts||{}).length ? `<p class="review-tags">${Object.entries(credit.tagCounts).map(([tag,n])=>`<span>${esc(tag)} × ${n}</span>`).join('')}</p>` : ''}`}
      <details class="auth-hint"><summary>信用分怎么算？</summary>
        <p>起始 80 分，每完成一单加 1 分，最多加 10 分。评价加减分为（主人平均星级 − 3）× 评价数，评价数最多按 5 条计算。</p>
        <p>接单确认后主动退出扣 8 分，核实爽约扣 15 分，同单只扣较高的一项。主人取消、双方同意改期和已排除的异常不扣分。总分四舍五入，范围为 0 至 100 分。</p>
      </details>
    </section>` : ''}
    ${data.restriction ? `<section class="member-box restriction-card"><strong>账号操作受限</strong><p>${esc(data.restriction.reason)}</p><p class="auth-hint">如需申诉，请联系官方客服。</p></section>` : ''}
    <section class="member-box">
      ${title('家庭寄宿与猫咖','<a href="./homes.html#mine" class="link-edit">我的预约与发布 →</a>')}
      <div class="request-actions"><a class="member-cta" href="./homes.html#new/stay">接待寄宿</a>
      <a class="member-cta" href="./homes.html#new/cafe">开放我家撸猫</a></div>
    </section>
    <section class="member-box">
      ${title('安全保障中心','<a class="link-edit" href="./homes.html#safety">查看与申请 →</a>')}
      <p>${onlineLink()}</p><p>房主面核、出行安全与预约反馈</p><a class="link-edit" href="#history">订单联系人、钥匙交接与宠物异常 →</a>
    </section>
    <section class="member-box support-history">
      ${title('客服记录','<button class="link-edit" data-action="open-support">联系官方客服</button>')}
      ${tickets.length ? tickets.map(t=>`<div class="support-ticket-mini"><span><strong>${esc(t.subject)}</strong><small>${esc(t.category)} · ${esc({pending:'待处理',handling:'处理中',resolved:'已解决'}[t.status]||t.status)}</small></span>${t.reply?`<p>${esc(t.reply)}</p>`:''}</div>`).join('') : '<p>还没有客服留言，需要帮助时可以直接联系我们。</p>'}
    </section>
    <section class="member-box account-foot">
      <button data-action="favorites">${icon('heart')}我的收藏 ${favorites.size} ${icon('arrow')}</button>
      <p>收藏仅保存在当前浏览器。登录有效期至 ${date(user.expiresAt)}。</p>
    </section>
      </div>
    </details>`;
  }

  function memberHome() {
    const e = data.earnings || {};
    const approved = data.application && data.application.status === 'approved';
    const showIncome = approved || e.isHost || e.isSitter;
    const earningsBlock = `<section class="member-box earnings-card earnings-top member-home-earnings">
      ${title('服务收益统计', showIncome ? '<span class="member-status">收益优先查看</span>' : '<span class="member-status">待开启</span>')}
      ${showIncome ? earningsSummary(e) : '<p>成为审核通过的喂养师后，这里会显示累计收益、可提现余额和结算记录。</p><a href="#sitter" class="member-cta">申请成为喂养师 '+icon('arrow')+'</a>'}
      <a class="member-home-income-link" href="#earnings">查看结算与提现明细 ${icon('arrow')}</a>
    </section>`;
    const unread = inbox?.unread || 0;
    const nav = [
      ['history','bag','我的订单','查看发布、接单和已完成服务'],
      ['requests','calendar','照护需求','发布新的上门照护需求'],
      ['orders','order','接单大厅','浏览同城需求并申请接单'],
      ['coupons','bag','我的优惠券','查看已领取优惠并去使用'],
      ['chat','bubble','聊天', '和喂养师或客户沟通细节'],
      ['notifications','bell','消息中心','订单进度和服务提醒'+(unread ? ` · ${unread} 条未读` : '')],
      ['pets','paw','我的宠物','管理宠物档案和照护习惯'],
      ['sitter','bag','申请成为喂养师','提交资料，审核通过后接单'],
      ['referral','heart','爪邻推荐官','分享平台并查看邀请奖励'],
      ['disputes','shield','售后与纠纷','查看订单问题处理进度'],
      ['./homes.html#mine','calendar','家庭预约','管理寄宿和家庭猫咖预约'],
      ['./homes.html#safety','shield','安全保障中心','查看核验和安全反馈']
    ];
    return `${earningsBlock}<section class="member-home-nav"><div class="member-home-nav-head"><div><p class="eyebrow">我的爪邻里</p><h2>常用功能</h2></div><small>选择一个入口继续</small></div><div class="member-home-nav-grid">${nav.map(([href,ico,label,desc])=>`<a class="member-home-nav-card" href="${href}"><span class="member-home-nav-icon">${icon(ico)}</span><span><strong>${label}${label==='消息中心'&&unread?`<b class="member-home-nav-badge">${unread>99?'99+':unread}</b>`:''}</strong><small>${desc}</small></span><i>→</i></a>`).join('')}</div></section>`;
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

  function onlineLink() {
    const label={verified:'线上实名已通过',pending:'线上核验中',starting:'正在发起核验',failed:'线上核验未通过',expired:'重新核验',ready:'去线上实名认证'};
    return `<a class="link-edit" href="./homes.html#safety/online">${label[data.online?.status]||'线上核验待开通'} →</a>`;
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
      ${s==='approved' && (data.identity?.inPerson || data.online?.status==='verified'||data.identity?.sharing)?
        `<button class="link-edit" data-action="safe-share">${data.identity?.sharing?'关闭主页实名标识':'管理主页实名标识'}</button>`:''}
      <p class="privacy-note">${onlineLink()}　喂养师自愿核验，不影响接单。</p>
      <p class="privacy-note">通过后，称呼、服务范围、报价、时间与经验会在首页公开。支付和结算状态以订单与平台审核记录为准。</p>
      <div class="apply-buttons">
        ${s === 'pending' ? '<button class="remove" data-action="withdraw">撤回申请</button>' : ''}
        ${s === 'approved' ? '<a href="#orders" class="member-cta">去接单大厅</a>' : `<button class="member-cta" data-action="apply">${s === 'pending' ? '修改申请' : a ? '重新申请' : '填写申请'} ${icon('arrow')}</button>`}
      </div>
    </section>`;
  }

  const requestStates = {open:'待接单',matched:'待服务',in_progress:'服务中',completed:'已完成',cancelled:'已取消'};
  const paymentStateLabels = {pending:'待支付',paid:'已支付',held:'托管中',released:'已释放',refund_pending:'退款处理中',partially_refunded:'部分退款',refunded:'已退款',failed:'支付失败',cancelled:'支付已取消'};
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
        ${order.status==='open' && o.status==='pending' && o.target ? `<button type="button" class="link-edit" data-sitter-home="${esc(o.target)}">查看主页</button><a class="link-edit" href="#consult/${esc(o.target)}">先聊聊</a>`:''}
        ${order.status==='open' && o.status==='pending' ? `<button class="link-edit" data-action="confirm-offer" data-request="${order.id}" data-offer="${o.id}">确认接单</button>`:''}
      </div>`).join('')}</div>`;
  }
  function orderActions(order, owner, detail=false) {
    const actions = [];
    const button = (style,action,label)=>actions.push(`<button class="${style}" data-action="${action}" data-request="${order.id}">${label}</button>`);
    if (!detail && (owner || order.offerStatus==='accepted')) {
      actions.push(`<a class="link-edit" href="#order/${order.id}">${chatOpen(order)?'订单详情与沟通':'查看订单详情'} ${icon('arrow')}</a>`);
    }
    if (detail && (owner || (!owner && order.sitter) || order.offerStatus==='accepted') && ['matched','in_progress','completed','cancelled'].includes(order.status)) {
      actions.push(`<button class="link-edit" data-action="report-order" data-request="${order.id}">申请售后/纠纷</button>`);
    }
    if (owner && ['open','matched'].includes(order.status)) button('remove','cancel-request','取消需求');
    if (owner && order.status==='matched' && (!order.payment || ['failed','pending'].includes(order.payment.status))) button('member-cta','pay-order','在线支付');
    if (owner && order.payment && ['paid','held','released','partially_refunded'].includes(order.payment.status)) button('link-edit','request-refund','申请退款');
    if (owner && order.status==='in_progress' && (!order.details.visits || (detail && !remainingVisits(order).length))) button('member-cta','complete-request','确认全部完成');
    if (!owner && order.status==='matched' && !order.details.visits) button('member-cta','start-request','开始服务');
    if (!owner && order.status==='open') {
      if (order.hasOffer) {
        actions.push(statusPill(order.offerStatus,offerStates));
        if (order.offerStatus==='pending') button('remove','withdraw-offer','撤回申请');
      } else if (order.conflict) actions.push(`<a href="#calendar" class="cal-conflict">${esc(order.conflict)} · 查看日历</a>`);
      else button('member-cta','offer',order.details.visits?.length>1?'申请整单':'申请接单');
    }
    return actions.length ? `<div class="request-actions">${actions.join('')}</div>` : '';
  }
  function requestCard(order, owner=true) {
    const d = order.details;
    return `<article class="request-row">
      <div class="request-heading"><div><h3>${esc(d.petName)} · ${serviceName[d.service]}</h3>
      <p>${esc(d.city)} · ${esc(d.area)} · ${planLabel(d)} · 总预算 ¥${totalBudget(d)}</p>${extras(d)}${planDetails(d)}</div>${statusPill(order.status)}</div>
      <dl class="member-details">${info('照护说明',d.note || '未填写')}${info('宠物主人',order.owner)}</dl>
      ${offerList(order)}${owner && order.status==='open' ? sitterRecommendations(order) : ''}${orderActions(order,owner)}
      ${owner && ['completed','cancelled'].includes(order.status) ? `<button class="link-edit repeat-request" data-action="duplicate-request" data-request="${esc(order.id)}">再次发布这类需求 ${icon('arrow')}</button>` : ''}</article>`;
  }
  function sitterRecommendations(order) {
    const rows = order.recommendedSitters || [];
    if (!rows.length) return '';
    return `<div class="recommend-sitters"><div class="recommend-heading"><strong>为你推荐的喂养师</strong><small>按区域、档期和服务经验匹配</small></div>
      ${rows.map(s => `<div class="sitter-recommendation">
        <div class="sitter-recommend-avatar">${art(s.avatar || 'logo')}</div>
        <div class="sitter-recommend-main"><strong>${esc(s.name)}</strong><span>${esc(s.area || s.city)} · ${s.completedCount || 0} 单${s.creditScore != null ? ` · 信用分 ${s.creditScore}` : ''}${s.reliabilityRate == null ? '' : ` · 履约率 ${s.reliabilityRate}%`}</span>
          <small>${(s.matchReasons || []).map(esc).join(' · ') || '同城服务匹配'}</small></div>
        <b class="match-score">${s.matchScore}分</b>
        <div class="sitter-recommend-actions">${s.conflict ? `<span class="cal-conflict">${esc(s.conflict)}</span>` : `<button type="button" class="link-edit" data-sitter-home="${esc(s.id)}">查看主页</button><a class="link-edit" href="#consult/${esc(s.id)}">先聊聊</a>${s.offerStatus ? statusPill(s.offerStatus,offerStates) : s.invited ? '<span class="member-status">已邀请</span>' : `<button class="link-edit" data-action="invite-sitter" data-request="${esc(order.id)}" data-sitter="${esc(s.id)}">邀请接单</button>`}`}</div>
      </div>`).join('')}</div>`;
  }
  function requestsPage() {
    const owned = (data.requests && data.requests.owned) || [];
    const opportunities = (data.requests && data.requests.opportunities) || [];
    const assigned = (data.requests && data.requests.assigned) || [];
    const add = '<div class="request-intro-actions"><button class="member-cta" data-action="create-request">发布照护需求</button>' +
      (owned.length ? '<button class="link-edit" data-action="duplicate-latest">复制最近一次</button>' : '') + '</div>';
    return `<section class="member-box requests-intro">${title('照护需求',add)}
      <p>发布后系统会自动邀请合适的喂养师。点「查看订单详情」跟踪邀请、查看人数和申请进度。</p>
      <a href="#notifications" class="link-edit">消息中心 <b class="notice-count" data-unread hidden></b> ${icon('arrow')}</a></section>
      <section class="member-box request-section"><div class="member-title"><h2>我发布的需求</h2></div>${owned.length ? owned.map(r => requestCard(r)).join('') : '<p class="member-empty-text">还没有发布照护需求。</p>'}</section>
      ${(data.requests && data.requests.isSitter) ? `<section class="member-box request-section"><div class="member-title"><h2>附近可接的需求</h2></div>${opportunities.length ? opportunities.map(r=>requestCard(r,false)).join('') : '<p class="member-empty-text">暂时没有匹配的公开需求。</p>'}</section><section class="member-box request-section"><div class="member-title"><h2>我已确认的服务</h2></div>${assigned.length ? assigned.map(r=>requestCard(r,false)).join('') : '<p class="member-empty-text">还没有已确认的服务。</p>'}</section>` : `<section class="member-box request-section"><p>想在空闲时间接单？先申请成为喂养师，审核通过后可以看到附近需求。</p><a class="member-cta" href="#sitter">申请成为喂养师</a></section>`}`;
  }
  let dispatchFocus='',dispatchBusy=false;
  function boardPath(filters, offset = 0) {
    const values = {...filters};
    if (values.sort === 'recommended') delete values.sort;
    const query = new URLSearchParams({board:'1', ...values});
    if (offset) query.set('offset', offset);
    if (dispatchFocus) query.set('focus',dispatchFocus);
    return 'requests?' + query;
  }

  function demandCard(row) {
    const d=row.details, direct=row.source==='owner', sent=Boolean(row.source);
    const reasons=sent ? direct?['主人点名邀请','档期无冲突']:['同区','档期匹配','符合报价'] :
      row.conflict?[]:(row.matchReasons||[]).filter(x=>x!=='喂猫经验' && x!=='遛狗经验');
    return `<article class="demand-row ${sent?'dispatch-card':''}" data-demand="${esc(row.id)}">
      <img src="./images/order-${d.service==='dog'?'dog':'cat'}.svg" alt="">
      <div class="demand-detail"><h3>${esc(d.petName)}</h3><small>${serviceName[d.service]} · ${esc(d.city)} ${esc(d.area)}</small></div>
      <div class="demand-budget"><small>整单预算</small><b>¥${Number(row.totalBudget ?? totalBudget(d))}</b>${row.estimatedIncome!=null?`<span>预计到账 ¥${Number(row.estimatedIncome)}<i>服务费 ¥${Number(row.platformFee||0)}</i></span>`:''}</div>
      ${extras(d)}
      <div class="demand-time">${icon('calendar')}<strong>${planLabel(d)}</strong>${d.visits?.length>1?`<span>¥${d.budget}/次</span>`:''}</div>
      ${planDetails(d)}
      ${reasons.length?`<div class="match-summary">${reasons.map(s=>`<b>${esc(s)}</b>`).join('')}</div>`:''}
      ${sent&&row.secondsLeft!=null?`<div class="dispatch-time">${row.assisted?'平台协助邀请':'自动邀请'} · <time data-until="${row.expiresAt??=Date.now()+row.secondsLeft*1000}">${Math.ceil(row.secondsLeft/60)} 分钟内回应</time></div>`:''}
      ${row.invitation?`<p class="demand-note">主人邀请　${esc(row.invitation)}</p>`:''}
      ${d.note?`<p class="demand-note">${esc(d.note)}</p>`:''}
      ${sent?`<div class="request-actions" aria-label="回应邀请">
        <button class="link-edit" data-action="dispatch-skip" data-request="${row.id}">跳过这单</button>
        <button class="member-cta" data-action="dispatch-offer" data-request="${row.id}">申请接单 ${icon('arrow')}</button>
      </div>`:orderActions(row,false)}
    </article>`;
  }

  function dispatchPanel(board) {
    const q=board.dispatch;
    if (!q) return '';
    if (q.blocked) return '<div class="member-box">接单功能暂时受限，如需帮助请联系官方客服。</div>';
    const orders=q.items,active=q.enabled;
    const prices=Object.entries(q.prices).map(([key,n])=>`${key==='cat'?'喂猫':'遛狗'} ¥${Number(n)} 起`).join(' · ');
    return `<section class="member-box dispatch-panel" aria-label="自动派单">
      <div class="dispatch-top"><div class="dispatch-heading"><span>${icon('paw')}</span>
        <h2>自动派单</h2><small>${active?'在线接单':'休息中'}</small></div>
        <button type="button" role="switch" aria-label="接收自动派单" aria-checked="${active}" data-action="dispatch-toggle"><span></span></button>
      </div>
      <details class="dispatch-pref"><summary>${esc(board.city)} · ${esc(q.area)}　${esc(prices)}</summary>
        <p>常用时间　${esc(q.days.join('、'))} · ${esc(q.times.join('、'))}</p>
        <p>按同区、服务类型、每次报价和整单档期匹配，最多同时收到 3 条自动邀请。未单独设置的日期按周一至周五和周末判断，节假日请在日历单独设置。具体日期以接单日历为准。</p>
        <p>自动邀请 15 分钟未回应会尝试转派，申请后仍需主人确认。暂停会收起自动邀请，主人单独发出的邀请仍可收到。跳过后不再自动派这单，仍能在同城列表查看。</p>
        <p>当前偏好　${serviceName[q.service]||'全部项目'} · ${q.multiday===false?'仅限单次':'接受多次'} · ${q.minimum?'每次至少 ¥'+Number(q.minimum):'按原报价'}</p>
      </details>
      ${orders.length?`<div class="dispatch-count"><strong>待回应 · ${orders.length}</strong>
          ${orders.some(row=>row.unread)?'<button class="link-edit" data-action="dispatch-read">本页邀请标为已读</button>':'<span>申请后由主人确认</span>'}</div>
        <div class="dispatch-list">${orders.map(demandCard).join('')}</div>`:
        `<div class="dispatch-empty"><img src="./images/order-dog.svg" alt=""><div>
          <strong>${active?'正在帮你留意同区新单':'已暂停自动派单'}</strong>
          <p>${active?'匹配后在这里和消息中心提醒你。':'仍可浏览同城需求，主动申请接单。'}</p>
        </div></div>`}
      <div class="dispatch-links"><a href="#calendar">${icon('calendar')} 调整档期</a>
        <button data-action="dispatch-pref">接单偏好</button>
        <button data-action="dispatch-refresh">${icon('arrow')} 刷新派单</button></div>
    </section>`;
  }

  function editPreferences(){
    const q=data.requests.dispatch;
    openEditor('接单偏好',`<p>自动邀请按照喂养师审核资料和接单日历匹配。这里的设置只影响自动派单。</p>
      <label>服务类型<select name="service"><option value="">全部已审核项目</option>
        ${Object.keys(q.prices).map(k=>`<option value="${k}" ${k===q.service?'selected':''}>${serviceName[k]}</option>`).join('')}</select></label>
      ${input('minimum','最低单次预算（元）',q.minimum||0,'required type="number" min="0" max="9999" inputmode="numeric"')}
      <p class="auth-hint">填 0 按原报价。按最低预算与服务报价中的较高值匹配，不含小费。</p>
      ${choices('multiple','服务次数',{yes:'单次和多次',no:'只接单次'},q.multiday===false?'no':'yes')}
      <p>修改后将收起不符合条件的自动邀请，不影响已申请和已确认的订单。</p>`,'保存偏好','dispatch',
      f=>({action:'preferences',service:f.get('service'),minimum:Number(f.get('minimum')),multiday:f.get('multiple')==='yes'}));
  }

  let cardObserver,seenTimer,popupTimer,shownNotice=0;
  function watchCards(){
    cardObserver?.disconnect();
    clearTimeout(seenTimer);
    const q=data?.requests?.dispatch;
    if(!q||!window.IntersectionObserver)return;
    const list=new Set(),serial=revision;
    cardObserver=new IntersectionObserver(entries=>{
      if(serial!==revision||document.hidden)return;
      for(const entry of entries){
        if(!entry.isIntersecting||entry.intersectionRatio<0.25)continue;
        const item=q.items.find(r=>r.id===entry.target.dataset.demand);
        if(item?.noticeId)list.add(item.noticeId);
        cardObserver.unobserve(entry.target);
      }
      clearTimeout(seenTimer);
      seenTimer=setTimeout(()=>{
        if(serial===revision&&list.size){
          request('dispatch/view',{ids:[...list]}).catch(()=>{});
          list.clear();
        }
      },250);
    },{threshold:[0.25],rootMargin:'0px 0px -68px 0px'});
    body.querySelectorAll('.dispatch-card').forEach(el=>cardObserver.observe(el));
  }
  setInterval(()=>{
    if(document.hidden||location.hash!=='#orders')return;
    body.querySelectorAll('[data-until]').forEach(el=>{
      const seconds=Math.max(0,Math.ceil((Number(el.dataset.until)-Date.now())/1000));
      el.textContent=seconds?Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+' 内回应':'转派处理中，仍可主动申请';
    });
  },1000);
  function newDispatch(result,previous){
    const badge=result.dispatch, box=$('#dispatch-popup');
    if(!badge?.unread||location.hash==='#notifications'){box?.remove();return;}
    if(location.hash==='#orders' && (!previous || previous.newest===badge.newest))return;
    if(document.hidden||document.querySelector('dialog[open]')||badge.newest<=shownNotice)return;
    const n=result.items.find(n=>n.id===badge.newest&&!n.readAt&&['dispatch','invite'].includes(n.kind));
    if(!n)return;
    shownNotice=badge.newest;
    box?.remove();
    const el=document.createElement('aside');
    el.id='dispatch-popup';el.setAttribute('aria-live','polite');
    el.innerHTML=`<img src="./images/order-${n.body.includes('遛狗')?'dog':'cat'}.svg" alt="">
      <a href="#orders"><strong>${esc(n.title)}</strong><span>${esc(n.body)}</span><b>查看邀请 →</b></a>
      <button type="button" aria-label="收起派单邀请">×</button>`;
    el.querySelector('a').onclick=e=>{
      dispatchFocus=n.requestId;
      el.remove();
      if(location.hash==='#orders'){
        e.preventDefault();
        if(data?.requests?.dispatch?.items.some(r=>r.id===dispatchFocus))focusInvitation();
        else if(!dispatchBusy)changeDispatch('refresh');
      }
    };
    el.querySelector('button').onclick=()=>el.remove();
    document.body.append(el);
    clearTimeout(popupTimer);
    popupTimer=setTimeout(()=>el.remove(),12000);
  }

  function focusInvitation(){
    if(!dispatchFocus)return;
    const target=[...body.querySelectorAll('.dispatch-card')].find(el=>el.dataset.demand===dispatchFocus);
    if(target) { target.classList.add('highlight'); target.scrollIntoView({block:'center'}); }
    else toast('这条邀请已处理或当前不再可接。');
    dispatchFocus='';
  }

  function renderDispatch(board) {
    const box=$('#dispatch-panel');
    if(!box)return;
    const open=box.querySelector('details')?.open;
    box.innerHTML=dispatchPanel(board);
    watchCards();
    if(open && box.querySelector('details')) box.querySelector('details').open=true;
    focusInvitation();
  }

  async function changeDispatch(action,button) {
    const current=data?.requests;
    if(!current?.dispatch || saving || dispatchBusy || $('#board-filters')?.hasAttribute('aria-busy'))return;
    const serial=revision,enabled=!current.dispatch.enabled;
    dispatchBusy=true;
    if(button)button.disabled=true;
    try {
      if(action==='read'){
        const ids=current.dispatch.items.filter(row=>row.unread).map(row=>row.noticeId);
        if(ids.length)await syncInbox({ids});
        if(serial!==revision || data?.requests!==current)return;
        current.dispatch.items.forEach(row=>row.unread=false);
        renderDispatch(current);
        return;
      }
      const result=action==='refresh'?await request(boardPath(boardFilters)):
        await request('dispatch',action==='settings'?{action,enabled}:{action,requestId:button.dataset.request});
      if(serial!==revision || data?.requests!==current)return;
      if(!result.dispatch)return reload();
      if(action==='refresh' && (button || current.opportunities.length<=20)){
        Object.assign(current,result);
        $('#board-summary').innerHTML=boardSummary(current);
        $('#board-filter-status').textContent=boardStatus(current);
      }
      current.dispatch=result.dispatch;
      renderDispatch(current);
      $('#board-results').innerHTML=boardResults(current);
      if(button)toast(action==='settings'?(enabled?'已开启自动派单':'已暂停自动派单'):action==='skip'?'已跳过，不再自动派这单':'派单已刷新');
      syncInbox().catch(()=>{});
    } catch(err) {
      if(button && serial===revision)toast(err.message);
    } finally {dispatchBusy=false;if(button)button.disabled=false;}
  }

  function boardSummary(board) {
    return `全平台 <b>${board.families}</b> 个宠物家庭 · <b>${board.openCount}</b> 条待接需求`;
  }

  function boardResults(board) {
    const invited=new Set(board.dispatch?.items.map(item=>item.id));
    const cards = board.opportunities.filter(row=>!invited.has(row.id)).map(demandCard).join('');
    const shown=board.opportunities.filter(row=>invited.has(row.id)).length;
    const tip=shown?`<p class="board-invited">其中 ${shown} 条已在上方邀请中展示</p>`:'';
    return ((tip+cards) || `<div class="board-empty"><h3>暂时没有匹配的需求</h3>
      <p>${Object.keys(boardFilters).length ? '试试重置筛选，看看其他日期和区域。' : '有同城家庭发布匹配的需求后，会显示在这里。'}</p></div>`) +
      (board.more ? '<button type="button" class="link-edit more" data-action="more-board">加载更多需求</button>' : '');
  }

  function boardStatus(board) {
    return `匹配 ${board.matches} 条需求 · 同区优先`;
  }

  function boardPage() {
    const board = data.requests;
    const stats = data.orderCenter.stats;
    const f = boardFilters;
    const hero = `<section class="member-box order-center-hero">
      <div class="member-title"><h2>接单大厅</h2><button type="button" class="link-edit board-support" data-action="open-support" aria-label="联系官方客服">客服</button><a href="#history">我的订单 ${icon('arrow')}</a></div>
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
    return hero + `<div id="dispatch-panel">${dispatchPanel(board)}</div><section class="member-box order-demand">
      <div class="member-title"><h2>${esc(board.city)} · 同城待接单</h2>
        <button class="link-edit" data-action="reset-board-filter" type="button">重置筛选</button></div>
      <details class="board-search" ${Object.keys(f).length?'open':''}><summary>按服务、日期、区域和预算筛选</summary>
      <form class="board-filters" id="board-filters" aria-label="接单筛选">
        <label>服务类型<select data-board-filter="service" name="service">
          <option value="">全部服务</option>
          ${Object.entries(serviceName).map(([id,name])=>`<option value="${id}" ${f.service===id?'selected':''}>${name}</option>`).join('')}
        </select></label>
        <label>服务日期<input data-board-filter="date" name="date" type="date" min="${requestDate()}" max="${requestDate(90)}" value="${esc(f.date)}"></label>
        <label>区域<input data-board-filter="area" name="area" maxlength="40" placeholder="区县或商圈" value="${esc(f.area)}"></label>
        <label>每次预算上限（元）<input data-board-filter="maxBudget" name="maxBudget" type="number" inputmode="numeric" min="1" max="9999" placeholder="不限" value="${esc(f.maxBudget)}"></label>
        <label>排序<select data-board-filter="sort" name="sort"><option value="recommended" ${(!f.sort||f.sort==='recommended')?'selected':''}>推荐优先</option><option value="date" ${f.sort==='date'?'selected':''}>日期优先</option><option value="budget" ${f.sort==='budget'?'selected':''}>预算优先</option><option value="income" ${f.sort==='income'?'selected':''}>预计到账优先</option></select></label>
        <button type="submit" class="member-cta" data-action="apply-board-filter">筛选</button>
      </form></details>
      <p class="board-filter-status" id="board-filter-status" role="status">${boardStatus(board)}</p>
      <div id="board-results">${boardResults(board)}</div>
    </section>`;
  }

  async function loadBoard(filters, more = false) {
    const controls = $('#board-filters');
    if (!controls || controls.hasAttribute('aria-busy') || saving || dispatchBusy) return;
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
      renderDispatch(board);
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
      ${review.ratingDetail ? `<div class="review-dimensions">${Object.entries(review.ratingDetail).map(([key,value])=>`<span>${esc(key)} <b>${Number(value)}★</b></span>`).join('')}</div>` : ''}
      ${review.body ? `<p>${esc(review.body)}</p>` : ''}</div>`;
  }

  const needsRating = row=>row.status==='completed' && !row.reviewed && !row.myReview;
  const activeOrder = row=>['matched','in_progress'].includes(row.status);
  const historyLabels = {all:'全部',active:'进行中',reviewable:'待评价',completed:'已完成',cancelled:'已取消'};
  function orderIdentity(row,owner) {
    const d=row.details, pet=owner && d.petId && data.pets?.find(p=>p.id===d.petId);
    const face=pet?.photo || './images/order-'+((d.petSpecies||d.service)==='dog'?'dog':'cat')+'.svg';
    const state=needsRating(row) && row.canReview!==false ? '待评价' :
      row.paymentStatus && ['pending','failed','refund_pending'].includes(row.paymentStatus) ? paymentStateLabels[row.paymentStatus] :
      row.status==='open' && owner && (row.pendingOffers||row.offers?.length) ? '待选人' : requestStates[row.status];
    return `<div class="care-identity">
      <img class="care-face" src="${esc(face)}" alt="">
      <div><h3>${esc(d.petName)}</h3>${extras(d)}<span>${serviceName[d.service]} · ${owner?'我发布的':'我接的单'}</span></div>
      <strong class="care-state" data-state="${esc(row.status)}">${esc(state)}</strong>
    </div>`;
  }
  function orderSchedule(row) {
    const d=row.details, visits=visitList(d), done=row.checkinCount ?? row.checkins?.length ?? 0;
    const next=row.nextVisit || (row.checkins && row.checkinCount==null ? remainingVisits(row)[0] : visits[done]);
    const primary=activeOrder(row) && next ? next : visits[0];
    const when=primary.date===requestDate()?'今天':primary.date===requestDate(1)?'明天':'';
    const range=visits.length>1 && (!activeOrder(row) || !next);
    return `<div class="care-schedule">
      <div>${icon('calendar')}<b>${range?planLabel(d):`${when?`<em>${when}</em>`:''}${esc(primary.date)} · ${esc(primary.slot)}`}</b></div>
      <div>${icon('pin')}${esc(d.city)} · ${esc(d.area)}</div>
      ${activeOrder(row) && (visits.length>1 || done) ? `<div class="care-progress"><progress max="${visits.length}" value="${done}"></progress>已打卡 ${done}/${visits.length} 次</div>` : ''}
    </div>`;
  }
  function historyCard(row) {
    const owner=row.role==='owner', person=owner?row.sitter:row.owner;
    const done=Number(row.checkinCount||0)===visitList(row.details).length;
    const label=owner?'喂养师':'宠物主人';
    const action=needsRating(row)?'去评价':row.status==='open' && row.pendingOffers?`查看申请 (${row.pendingOffers})`:
      activeOrder(row)?(done && owner?'核对服务':owner?'查看安排':done?'查看记录':'服务详情'):'订单详情';
    const nextAction=needsRating(row)?'去评价':row.paymentStatus==='failed'?'重新支付':row.paymentStatus==='pending'?'去支付':row.paymentStatus==='refund_pending'?'查看退款':row.status==='open'?(owner?(row.pendingOffers?'查看申请':'查看匹配'):'申请接单'):row.status==='matched'?(owner?'查看沟通':'开始服务'):row.status==='in_progress'?(owner?'查看打卡':'去打卡'):'';
    return `<article class="order-center-row">
      ${orderIdentity(row,owner)}
      <div class="care-content">${orderSchedule(row)}
        ${person?`<div class="care-person">${icon('person')}${label}${person===label?'':' · '+esc(person)}</div>`:''}
      </div>
      ${reviewText('收到的评价',row.receivedReview)}${reviewText('我的评价',row.myReview)}
      <div class="care-foot"><div>总预算 <b>¥${totalBudget(row.details)}</b></div>
        <span class="care-foot-actions"><a href="#order/${esc(row.id)}" ${needsRating(row)?'data-jump-review':''} aria-label="${esc(row.details.petName)} · ${action}">${nextAction || action} ${icon('arrow')}</a>
        ${owner && ['completed','cancelled'].includes(row.status) ? `<button class="link-edit repeat-request" data-action="duplicate-request" data-request="${esc(row.id)}">再次发布</button>` : ''}</span>
      </div>
    </article>`;
  }
  function historyPage() {
    const center=data.orderCenter;
    const rows=[...center.published,...center.services].filter(row=>row.status!=='completed').concat(center.completed);
    const filters={all:()=>true,active:activeOrder,reviewable:needsRating,completed:r=>r.status==='completed',cancelled:r=>r.status==='cancelled'};
    const rank=r=>activeOrder(r)?0:r.status==='open'?1:needsRating(r)?2:r.status==='completed'?3:4;
    const items=rows.filter(filters[historyFilter]).sort((a,b)=>rank(a)-rank(b) ||
      (activeOrder(a) ? (a.nextVisit?.date||a.details.date).localeCompare(b.nextVisit?.date||b.details.date) : b.updatedAt-a.updatedAt));
    const empty={all:'还没有上门照护订单',active:'暂时没有进行中的服务',completed:'还没有已完成的订单',reviewable:'没有待评价的订单啦',cancelled:'没有已取消的订单'};
    return `<section class="member-box order-center-hero care-banner">
        <div><h2>我的订单</h2><div class="care-links"><a href="#orders">接单大厅 ${icon('arrow')}</a>
          <a href="./homes.html#mine">家庭预约 ${icon('arrow')}</a></div></div>
        <img src="./images/friends.svg" alt="">
      </section>
      <div class="history-filters" role="group" aria-label="订单状态">
        ${Object.entries(historyLabels).map(([id,label])=>{
          const count=['active','reviewable'].includes(id)?Number(center.stats[id]):0;
          return `<button data-action="filter-history" data-history="${id}" aria-pressed="${id===historyFilter}">${label}${count?`<b>${count>99?'99+':count}</b>`:''}</button>`;
        }).join('')}
      </div>
      ${items.length?`<section class="care-list" aria-label="上门照护订单">${items.map(historyCard).join('')}</section>`:
        `<section class="member-box care-empty"><img src="./images/order-cat.svg" alt=""><h3>${center.more?'当前页没有符合条件的订单':empty[historyFilter]}</h3>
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

  const dayAfter = (date,offset)=>new Date(Date.parse(date+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
  const visitList = d=>d.visits || [{date:d.date,slot:d.slot}];
  const totalBudget = d=>d.budget*visitList(d).length+(d.tip||0);
  const extras=d=>d.urgent||d.tip?`<span class="care-extras">${d.urgent?'<b>加急</b>':''}${d.tip?`<b>含小费 ¥${Number(d.tip)}</b>`:''}</span>`:'';
  const visitDayCount = visits=>new Set(visits.map(v=>v.date)).size;
  const groupVisits = visits=>{
    const groups = new Map();
    for (const v of visits) {
      if (!groups.has(v.date)) groups.set(v.date,[]);
      groups.get(v.date).push(v.slot);
    }
    return [...groups].map(([day,times])=>`<p>${esc(day)} · ${esc(times.join('、'))}</p>`).join('');
  };
  function planLabel(d) {
    const visits=visitList(d), dates=visitDayCount(visits);
    if (visits.length===1) return esc(d.date)+' · '+esc(d.slot);
    return esc(d.date)+(dates>1?' 至 '+esc(visits.at(-1).date):'')+` · ${dates} 天 ${visits.length} 次`;
  }
  function planDetails(d) {
    return d.visits?.length>1 ? `<details class="visit-dates"><summary>查看全部上门时段</summary>${groupVisits(d.visits)}</details>` : '';
  }
  let selectedDay=requestDate();
  const shiftMonth=(month,n)=>new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5))-1+n,1)).toISOString().slice(0,7);
  function monthGrid(month,getDay,picker=false) {
    const first=month+'-01',next=shiftMonth(month,1);
    const offset=(new Date(first+'T00:00:00Z').getUTCDay()+6)%7;
    const days=[];
    for(let day=first;day<next;day=dayAfter(day,1)) {
      const d=getDay(day);
      days.push(`<button type="button" data-day="${day}" ${picker?'':'data-action="calendar-day"'}
        class="${day===requestDate()?'today ':''}${d.tone||''}" aria-pressed="${d.selected}" aria-label="${day} ${d.label||''}" ${d.disabled?'disabled':''}>
        ${Number(day.slice(-2))}${picker?'':`<small>${d.label||'可接'}</small>`}</button>`);
    }
    const nav=(num,label)=>`<button type="button" data-month="${num}" aria-label="${label}"
      ${picker?'':'data-action="calendar-month"'} ${picker && (num<0?month<=requestDate().slice(0,7):month>=requestDate(90).slice(0,7))?'disabled':''}>${num<0?'‹':'›'}</button>`;
    return `<div class="month-nav">${nav(-1,'上个月')}<strong>${month.slice(0,4)} 年 ${Number(month.slice(5))} 月</strong>${nav(1,'下个月')}</div>
      <div class="month-grid">${[...'一二三四五六日'].map(name=>`<span>${name}</span>`).join('')}${'<i></i>'.repeat(offset)}${days.join('')}</div>`;
  }
  function dayInfo(date) {
    const {days,visits,today}=data.calendar;
    const saved=days.find(d=>d.date===date);
    const setting=saved || {slots:Object.keys(slotName),capacity:3,reason:''};
    const closed=Boolean(saved && !setting.slots.length);
    const items=visits.filter(v=>v.date===date);
    const used=items.filter(v=>v.status!=='completed'||v.checkedAt);
    const done=items.filter(v=>v.checkedAt||v.status==='completed').length;
    const left=setting.capacity-used.length;
    const label=items.length ? (done===items.length?'已完成':`${items.length} 次`) :
      date<today?'':date>requestDate(90)?'—':closed?'临时关闭':left?'可接':'休息';
    return {...setting,items,used,done,left,closed,selected:date===selectedDay,label:label||'·',
      tone:items.length?'booked':closed?'closed':date<today || !left?'rest':''};
  }
  function calendarPage() {
    const c=data.calendar;
    if (!c) return `<section class="member-box">${title('接单日历')}<p>通过喂养师审核后，可以管理可接时段、查看上门安排和当月预算。</p>
      <a href="#sitter" class="link-edit">查看喂养师申请 ${icon('arrow')}</a></section>`;
    const d=dayInfo(selectedDay);
    const today=selectedDay===c.today;
    const editable=selectedDay>=c.today && selectedDay<=requestDate(90);
    const list=d.items.map(v=>`<a class="calendar-task" href="#order/${v.id}">
      <strong>${v.slot}</strong><span>${esc(v.pets)} · ${serviceName[v.service]}<small>${esc(v.area)} · ¥${v.budget}${v.tip?' + 小费 ¥'+v.tip:''}</small></span>
      <b>${v.checkedAt?'已打卡':v.status==='completed'?'已完成':today?'去打卡':selectedDay<c.today?'待核对':'查看'} ${icon('arrow')}</b></a>`).join('');
    return `<section class="member-box calendar-main">
      ${title('接单日历','<a href="#orders">去接单大厅 '+icon('arrow')+'</a>')}
      <div class="cal-total"><span>当月上门 <b>${c.visits.length} 次</b></span><span>预计收入 <b>¥${c.estimated}</b></span>
        <button class="link-edit" data-action="calendar-today">今天</button></div>
      ${monthGrid(c.month,dayInfo)}
      <p class="cal-note">按上门日期统计已确认和已完成的订单预算，未扣佣金。整单小费计入首次上门。</p>
    </section>
    <section class="member-box calendar-main">
      ${title((today?'今天 · ':'')+selectedDay,editable?'<button class="link-edit" data-action="edit-availability">设置档期</button>':'')}
      ${editable?`<p>${d.closed?'临时不可接单':'开放时段　'+d.slots.join('、')}　${d.capacity?'剩余 '+Math.max(0,d.left)+' / '+d.capacity+' 次':''}${d.closed&&d.reason?' · '+esc(d.reason):''}</p>`:''}
      ${list || '<p class="member-empty-text">这一天没有已确认的上门安排。</p>'}
    </section>`;
  }
  function editAvailability() {
    const date=selectedDay,d=dayInfo(date);
    openEditor('设置接单档期',`<p class="tips">${date} · 每个时段限一次上门，不选时段即临时不可接单。已有的安排需要先协商改期。</p>
      ${choices('times','可接时段',slotName,d.slots,true)}
      <label>当天最多上门次数<select name="capacity"></select></label>
      ${area('reason','临时关闭原因',d.reason||'','选填，最多 120 字',120)}
      <p class="auth-hint">仅修改这一天。未设置的日期可手动申请各时段，自动派单按常用时间匹配。保存空时段会关闭当天。</p>`,
      '保存档期','calendar',fields=>({date,slots:fields.getAll('times'),capacity:Number(fields.get('capacity')),reason:fields.get('reason')}));
    const select=form.elements.capacity;
    function recalc(){
      const n=new FormData(form).getAll('times').length;
      const old=Number(select.value || d.capacity);
      select.innerHTML=n?Array.from({length:n},(_,i)=>`<option value="${i+1}">${i+1} 次</option>`).join(''):'<option value="0">全天休息</option>';
      select.value=String(Math.min(n,old||n));
    }
    form.querySelectorAll('[name=times]').forEach(el=>el.onchange=recalc);
    recalc();
  }
  function duplicateRequest(order) {
    if (!order) return toast('找不到可复制的订单资料，请刷新后重试。');
    editRequest(order.details || order);
  }
  function editRequest(template = null) {
    const pets = data.pets || [];
    if (!pets.length) { toast('请先添加宠物档案'); location.hash='#pets'; return; }
    const saved = template ? null : readRequestDraft();
    const source = template || saved || {};
    const sourceVisits = Array.isArray(source.visits) ? source.visits.filter(v=>v?.date>=requestDate() && v?.date<=requestDate(90)) : [];
    const sourceMode = source.mode || (sourceVisits.length > 1 ? 'select' : 'range');
    const service=source.service || (pets[0].species==='dog'?'dog':'cat');
    const selectedIds = new Set(source.petIds || (source.petId ? [source.petId] : [pets[0].id]));
    const restoredDraft = Boolean(saved && !template);
    const dateRange=`type="date" required min="${requestDate()}" max="${requestDate(90)}"`;
    const daySet=new Set();
    let month=requestDate().slice(0,7);
    const visits=(entries=new FormData(form))=>{
      const dates=[];
      if (entries.get('mode')==='select') dates.push(...[...daySet].sort());
      else {
        const from=entries.get('start'),to=entries.get('end');
        if (from && to && from>=requestDate() && to<=requestDate(90)) {
          for(let day=from; day<=to; day=dayAfter(day,1)) dates.push(day);
        }
      }
      return dates.flatMap(date=>entries.getAll('slots').map(slot=>({date,slot})));
    };
    openEditor('发布照护需求', `
      ${choices('service','上门服务',serviceName,service)}
      <fieldset><legend>选择宠物 · 同类可多选</legend><div class="pick pet-picks">
        ${pets.map((p,i)=>`<label><input type="checkbox" name="petIds" value="${p.id}" data-species="${p.species}" ${selectedIds.has(p.id) || (!source.petIds && !source.petId && i===0)?'checked':''}><span>${art(p.species)}${esc(p.name)}</span></label>`).join('')}
      </div><p id="pet-tip" class="auth-hint" hidden>还没有对应的宠物档案，先到「我的宠物」添加。</p></fieldset>
      <div class="double">${citySelect('city','服务城市',source.city || profile().city,'required')}${regionSelect('area','区县或商圈',source.area || '','required')}</div>
      ${restoredDraft ? '<div class="draft-banner">已恢复上次未完成的填写 <button type="button" class="link-edit" id="clear-request-draft">清除草稿</button></div>' : ''}
      ${choices('mode','服务日期 · 未来 90 天内',{range:'连续日期',select:'指定日期'},sourceMode)}
      <div id="visit-range" class="double">${input('start','开始日期',source.start || source.date || sourceVisits[0]?.date || requestDate(),dateRange)}${input('end','结束日期（含）',source.end || sourceVisits.at(-1)?.date || source.date || requestDate(),dateRange)}</div>
      <div id="visit-picker" hidden></div>
      ${choices('slots','每天上门时段 · 可多选',slotName,source.slots || (source.slot ? [source.slot] : ['上午']),true)}
      ${input('budget','每次上门预算（元，含所选宠物）',source.budget || '50','type="number" required min="1" max="9999" inputmode="numeric"')}
      ${choices('urgent','派单顺序',{normal:'普通',yes:'加急 · 优先展示'},source.urgent ? 'yes' : 'normal')}
      ${input('tip','整单额外小费（元，选填）',source.tip || '0','type="number" min="0" max="999" inputmode="numeric"')}
      <p class="auth-hint">加急免费，不保证接单。小费按整单收一次，免平台服务费，部分退款优先退小费。</p>
      <output id="plan-total" aria-live="polite"></output>
      ${area('note','照护说明',source.note || '','喂食份量、遛狗习惯等，请勿填写电话、门牌号或密码',500)}`,
      '发布需求','requests', fields => {
        if (!fields.has('petIds')) throw new Error('请至少选择一只宠物。');
        if (!fields.has('slots')) throw new Error('请至少选择一个时段。');
        const plan=visits(fields);
        if (!plan.length) throw new Error('请选择服务日期。');
        return {petIds:fields.getAll('petIds'),service:fields.get('service'),city:fields.get('city'),area:fields.get('area'),
          visits:plan,budget:Number(fields.get('budget')),note:fields.get('note'),urgent:fields.get('urgent')==='yes',tip:Number(fields.get('tip'))};
      });
    const start=form.elements.start,end=form.elements.end,picker=$('#visit-picker');
    const city=form.elements.city,areaField=form.elements.area;
    function updateRegions() {
      const regions=serviceRegions[city.value]||[];
      areaField.innerHTML=regions.map(area=>`<option value="${esc(area)}">${esc(area)}</option>`).join('');
      if (!regions.length) areaField.innerHTML='<option value="">请先选择服务城市</option>';
      areaField.disabled=!regions.length;
    }
    city.onchange=updateRegions;
    updateRegions();
    if (sourceVisits.length) {
      sourceVisits.forEach(v=>daySet.add(v.date));
      if (sourceMode === 'select') {
        form.elements.mode.value = 'select';
        month = sourceVisits[0].date.slice(0,7);
      }
    }
    function update(event) {
      if (event?.target===start && start.value && end.value<start.value) end.value=start.value;
      end.min=start.value || requestDate();
      const direct = form.elements.mode.value==='select';
      $('#visit-range').hidden=start.disabled=end.disabled=direct;
      picker.hidden=!direct;
      if (direct) picker.innerHTML=monthGrid(month,day=>({
        selected:daySet.has(day),disabled:day<requestDate() || day>requestDate(90)
      }),true);
      const options=[...form.querySelectorAll('[name=petIds]')];
      const selectedPet=event?.target?.name==='petIds' && event.target.checked ? event.target : null;
      for (const option of options) {
        const unavailable=option.dataset.species!=='other' && option.dataset.species!==form.elements.service.value;
        option.closest('label').hidden=option.disabled=unavailable;
        if (unavailable || (selectedPet && selectedPet.dataset.species!==option.dataset.species)) option.checked=false;
      }
      if (event?.target?.name==='service' && !options.some(o=>o.checked)) {
        const first=options.find(o=>!o.disabled);
        if (first) first.checked=true;
      }
      $('#pet-tip').hidden=options.some(o=>!o.disabled);
      const plan=visits(), budget=Number(form.elements.budget.value);
      $('#plan-total').textContent=plan.length && form.elements.budget.validity.valid && form.elements.tip.validity.valid ?
        `${visitDayCount(plan)} 天 · ${plan.length} 次 × ¥${budget} + 小费 ¥${Number(form.elements.tip.value)}　合计 ¥${budget*plan.length+Number(form.elements.tip.value)}` : '请选择有效的日期、时段和预算';
    }
    picker.onclick=event=>{
      const btn=event.target.closest('button');
      if (!btn) return;
      const day=btn.dataset.day;
      if (day) daySet.has(day)?daySet.delete(day):daySet.add(day);
      else month=shiftMonth(month,Number(btn.dataset.month));
      update();
      persistDraft();
    };
    const persistDraft = () => {
      const fields = new FormData(form);
      saveRequestDraft({petIds:fields.getAll('petIds'),service:fields.get('service'),city:fields.get('city'),area:fields.get('area'),mode:fields.get('mode'),start:fields.get('start'),end:fields.get('end'),slots:fields.getAll('slots'),budget:fields.get('budget'),urgent:fields.get('urgent')==='yes',tip:fields.get('tip'),note:fields.get('note'),visits:visits(fields)});
    };
    form.querySelector('.editor-inner').addEventListener('input',()=>{update();persistDraft();});
    $('#clear-request-draft')?.addEventListener('click',()=>{clearRequestDraft();editor.close();editRequest();});
    update();
  }
  function offerEditor(request) {
    const d=request.details;
    openEditor('申请接单', `<p class="tips">请核对全部上门时段，主人确认后整单生效。请勿填写联系方式或详细住址。</p><p><strong>${esc(d.petName)} · ${serviceName[d.service]}</strong><br>${esc(d.city)} · ${esc(d.area)} · ${planLabel(d)}</p>
      ${extras(d)}<p>¥${d.budget}/次 · 总预算 ¥${totalBudget(d)}</p>${planDetails(d)}
      ${area('message','申请留言','','例如你熟悉的宠物类型和照护方式',240,1)}`,
      '提交接单申请','offers', fields => ({requestId:request.id,message:fields.get('message')}));
  }
  function editSchedule(requestId) {
    const targets=remainingVisits(data.order);
    openEditor('申请改期',`<p>一次改动一个上门时段。对方同意前，原安排仍然有效。</p>
      <label>要改期的服务<select name="source" required>${targets.map((v,i)=>`<option value="${i}">${v.date} · ${v.slot}</option>`).join('')}</select></label>
      <div class="double">${input('newDate','新的服务日期','',`type="date" required min="${requestDate()}" max="${requestDate(90)}"`)}<label>新的时段<select name="newSlot"><option>上午</option><option>下午</option><option>晚上</option></select></label></div>${area('note','改期说明','','可选填写',300)}`,'提交改期申请','requests/reschedule',fields=>{
        const old=targets[Number(fields.get('source'))];
        return {id:requestId,oldDate:old.date,oldSlot:old.slot,newDate:fields.get('newDate'),newSlot:fields.get('newSlot'),note:fields.get('note')};
      });
  }
  function requestWithdrawal() {
    const earnings = data.earnings || {};
    const available = Number(earnings.availableWithdrawalCents || 0);
    if (available < 100) { toast('可提现金额不足 1 元'); return; }
    const max = (available / 100).toFixed(2);
    openEditor('申请提现', `
      <p class="tips">当前可提现 ¥${max}。提交后由管理员审核，审核通过后人工打款。</p>
      ${input('amount','提现金额（元）','',`type="number" min="1" max="${max}" step="0.01" inputmode="decimal" required placeholder="最低 1 元"`)}
      ${area('note','备注（可选）','','可填写收款信息核对提示，不要填写银行卡完整卡号或密码',300)}
      <p class="auth-hint">平台当前不会自动转账，也未接入微信支付或银行卡分账。请通过官方客服安全确认收款方式。</p>`,
      '提交申请','withdrawals', fields => {
        const amount = Number(fields.get('amount'));
        if (!Number.isFinite(amount) || amount < 1 || amount > available / 100) throw new Error('请输入有效的提现金额。');
        return {amountCents: Math.round(amount * 100), note: fields.get('note')};
      });
  }
  function payOrder(requestId) {
    payRequestId = requestId;
    request('coupons').then(result=>{
      const available=(result.items||[]).filter(c=>!c.claimed);
      const claimed=(result.items||[]).filter(c=>c.claimed&&!c.redeemed);
      const choices=claimed.length ? `<label>使用优惠券（可选）<select name="couponId"><option value="">不使用</option>${claimed.map(c=>`<option value="${c.id}">${esc(c.title)} · ${esc(c.label)}${c.minAmountCents?` · 满 ¥${(c.minAmountCents/100).toFixed(2)}`:''}</option>`).join('')}</select></label>` : '<p class="auth-hint">你还没有可用优惠券，可先领取后再支付。</p>';
      openEditor('支付并托管',`<p class="tips">优惠券仅抵扣本次订单金额，实际支付金额以微信支付页面为准。</p>${choices}${available.length?`<p class="auth-hint">可领取 ${available.slice(0,3).map(c=>esc(c.title)+' · '+esc(c.label)).join('、')}</p>`:''}`,'继续支付','pay-care',fields=>({requestId,couponId:fields.get('couponId')?Number(fields.get('couponId')):null}));
    }).catch(()=>payCare(requestId,null));
  }
  function payCare(requestId,couponId) {
    request('payments/create',{orderType:'care',orderId:requestId,couponId}).then(result=>{
      if (result.paymentReady && result.payUrl) location.href=result.payUrl;
      else toast(result.message || '支付渠道暂未配置');
    }).catch(error=>toast(error.message));
  }
  function couponScene(c) {
    if (c.code === 'HOME_EXPERIENCE_9' || /寄宿|猫咖/.test(c.title || '')) return { href:'./homes.html#stay', label:'去选家庭寄宿 / 猫咖' };
    if (c.code === 'HOLIDAY_CARE_20' || /节假日/.test(c.title || '')) return { href:'#new-request', label:'发布节假日照护' };
    return { href:'#new-request', label:'发布上门照护' };
  }
  function couponPage() {
    const rows=(data.coupons?.items||[]).map(c=>{
      const scene=couponScene(c), detail=`<div><strong>${esc(c.title)}</strong><b>${esc(c.label)}</b><small>${c.minAmountCents?'满 ¥'+(c.minAmountCents/100).toFixed(2)+' 可用':'订单通用'}${c.endsAt?' · '+new Date(c.endsAt*1000).toLocaleDateString('zh-CN')+' 前':''}</small></div>`;
      if (c.redeemed) return `<article class="coupon-card claimed is-used">${detail}<span class="member-status">已使用</span></article>`;
      if (c.claimed) return `<a class="coupon-card claimed" href="${scene.href}">${detail}<span class="member-cta coupon-use">${scene.label} →</span></a>`;
      return `<article class="coupon-card">${detail}<button class="member-cta" data-action="claim-coupon" data-coupon="${c.id}">立即领取</button></article>`;
    }).join('');
    return `<section class="member-box coupon-page">${title('优惠券中心','<a href="#me" class="link-edit">返回个人中心</a>')}<div class="coupon-welcome"><strong>新用户注册即送 3 张优惠券</strong><span>上门照护、节假日照护和家庭寄宿/猫咖各有一张，支付时按订单类型选择使用。</span></div><p class="auth-hint">优惠券只在支付订单时抵扣，未使用不会自动扣款。每张优惠券仅限使用一次，具体门槛以卡片显示为准。</p>${rows||'<p class="member-empty-text">暂时没有可领取的优惠券。</p>'}</section>`;
  }
  function refundOrder() {
    const payment=data.order?.payment;
    if (!payment) return toast('请先完成支付');
    const max=(Number(payment.amountCents||0)/100).toFixed(2);
    openEditor('申请退款',`<p class="tips">最多可申请退款 ¥${max}。退款由管理员审核，平台不会自动确认或立即到账。</p>${input('amount','退款金额（元）',max,`type="number" min="0.01" max="${max}" step="0.01" required`)}${area('reason','退款原因','','请说明行程或服务变化原因',300,2)}`,'提交退款申请','refunds',fields=>({paymentId:Number(payment.id),amountCents:Math.round(Number(fields.get('amount'))*100),reason:fields.get('reason')}));
  }
  const timestamp = seconds => new Date(seconds * 1000).toLocaleString('zh-CN',{
    timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false
  });
  const orderId = () => (/^#order\/([0-9a-f-]{36})$/.exec(location.hash) || [])[1];
  const currentPage = () => orderId() ? '#order' : location.hash;
  const chatOpen = order => ['matched','in_progress'].includes(order.status);
  const categories={orders:'订单与服务',chat:'历史聊天提醒',system:'系统提醒'};
  let category='orders';
  let inbox = null;
  let inboxVersion = 0;

  function badges() {
    const unread = inbox && inbox.unread || 0;
    const noticeLink = $('#notice-link');
    noticeLink.hidden = !user;
    const dispatchBadge=$('[data-dispatch-count]');
    if(dispatchBadge){
      const n=inbox?.dispatch?.unread||0;
      dispatchBadge.hidden=!n;
      dispatchBadge.textContent=n>99?'99+':String(n);
    }
    noticeLink.setAttribute('aria-label','消息中心，' + unread + ' 条未读');
    document.querySelectorAll('[data-unread]').forEach(el=>{
      el.hidden = !unread;
      el.textContent = unread > 99 ? '99+' : unread;
      el.setAttribute('aria-label', unread ? `有 ${unread > 99 ? '99+' : unread} 条未读消息` : '没有未读消息');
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
      <p>${inbox.unread?'共 '+inbox.unread+' 条未读 · ':''}这里集中显示订单进度、服务提醒和审核结果。聊天请进入独立的聊天窗口。</p>
      <div class="notice-list">${items || '<div class="member-empty"><img src="./images/friends.svg" alt="" width="170"><h3>暂时没有消息</h3><p>接单申请、订单进度和新消息都会出现在这里。</p><a class="link-edit" href="#requests">查看照护需求</a></div>'}</div>
      ${inbox.more?'<button class="link-edit more" data-action="older-notices">查看更多消息</button>':''}
      <p id="notice-sync" role="status"></p>
    </section>`;
  }
  function supportPage(ticket) {
    const state={pending:'待处理',handling:'处理中',resolved:'已解决'};
    const messages=(ticket.messages||[]).map(m=>`<article class="support-message ${m.role==='admin'?'from-admin':'from-user'}"><small>${m.role==='admin'?'官方客服':'我'} · ${timestamp(m.createdAt)}</small><p>${esc(m.body)}</p></article>`).join('');
    return `<section class="member-box support-detail-page">${title('客服工单','<a class="link-edit" href="#me">返回个人中心</a>')}
      <div class="support-detail-summary"><strong>${esc(ticket.ticket.subject)}</strong><span class="member-status">${state[ticket.ticket.status]||ticket.ticket.status}</span><small>${esc(ticket.ticket.category)} · ${timestamp(ticket.ticket.createdAt)}</small></div>
      <div class="support-thread">${messages||'<p class="member-empty-text">还没有沟通记录。</p>'}</div>
      ${ticket.ticket.status==='resolved'?'<p class="auth-hint">这条工单已经解决。如有新问题，请重新联系客服。</p>':`<form id="support-followup"><textarea name="body" maxlength="1200" minlength="2" required rows="3" placeholder="补充说明…"></textarea><div><p role="alert"></p><button class="member-cta" type="submit">补充留言</button></div></form>`}
    </section>`;
  }
  function chatThreads(items=[]) {
    const current=inquiryRoute()?.thread || inquiryRoute()?.target;
    if (!items.length) return '<div class="chat-thread-empty"><span>'+icon('bubble')+'</span><strong>还没有聊天</strong><small>在喂养师资料里点击「先聊聊」，就能开始咨询。</small><a class="link-edit" href="#discover">去找喂养师</a></div>';
    return items.map(item=>`<a class="chat-thread ${item.id===current?'active':''} ${item.unread?'unread':''}" href="#chat/${esc(item.id)}">
      <span class="chat-thread-avatar">${icon('person')}</span><span class="chat-thread-copy"><strong>${esc(item.peer)}</strong><small>${esc(item.lastBody)}</small></span>
      <span class="chat-thread-meta">${item.unread?'<b>新</b>':''}${item.lastAt?`<time>${timestamp(item.lastAt)}</time>`:''}</span>
    </a>`).join('');
  }
  function chatPage() {
    return `<section class="member-box chat-hub"><div class="chat-hub-heading"><div><p class="eyebrow">爪邻私聊</p><h2>聊天</h2><small>下单前先聊细节，确认订单后继续沟通服务安排</small></div><a class="link-edit" href="#notifications">查看订单提醒</a></div>
      <div class="chat-hub-grid"><aside class="chat-threads" aria-label="聊天对象"><div class="chat-threads-title"><strong>最近聊天</strong><button class="link-edit" data-action="refresh-chats">刷新</button></div><div id="chat-threads" role="list"></div></aside>
      <div id="chat-panel" class="chat-panel"><div class="chat-placeholder">${icon('bubble')}<strong>选择一位邻里开始聊天</strong><small>你的咨询会保留在这里，方便随时回来继续沟通。</small></div></div></div></section>`;
  }
  async function loadChatThreads() {
    const box=$('#chat-threads');
    if (!box) return;
    try {
      const result=await request('inquiries?list=1');
      if (box.isConnected) box.innerHTML=chatThreads(result.items||[]);
    } catch { if (box.isConnected) box.innerHTML='<p class="chat-thread-error">聊天列表暂时无法加载，点击刷新重试。</p>'; }
  }
  function disputesPage() {
    const labels={service:'服务纠纷',privacy:'隐私问题',safety:'安全问题',review:'评价举报',other:'其他'};
    const states={open:'待处理',resolved:'已处理',rejected:'已驳回'};
    const rows=(data.reports?.items||[]).map(r=>`<article class="member-box dispute-center-row"><div class="member-title"><h3>${esc(r.petName||'订单')} · ${esc(r.serviceLabel||'宠物照护')}</h3><span class="member-status dispute-${r.status}">${states[r.status]||r.status}</span></div><p>${esc(labels[r.category]||r.category)} · ${esc(r.body)}</p><small>提交于 ${timestamp(r.createdAt)}${r.adminNote?' · 处理意见：'+esc(r.adminNote):''}</small><a class="link-edit" href="#order/${esc(r.requestId)}">查看订单详情 ${icon('arrow')}</a></article>`).join('');
    return `<section class="member-box dispute-center">${title('售后与纠纷','<a href="#history" class="link-edit">返回订单记录</a>')}<p>这里集中查看你提交的服务纠纷、隐私问题和安全反馈。平台会保留订单证据和处理结果。</p>${rows||'<div class="member-empty"><h3>暂时没有售后记录</h3><p>遇到服务问题时，可以从订单详情提交售后申请。</p><a class="member-cta" href="#history">查看订单记录</a></div>'}</section>`;
  }
  function referralPage() {
    const r=data.referral||{}, p=r.promoter;
    const status={pending:'审核中',approved:'已通过',rejected:'未通过',withdrawn:'已撤回'};
    const rows=(r.rewards||[]).map(x=>`<div class="referral-row"><span><strong>${esc(x.username||'好友')}</strong><small>${x.status==='pending'?'待审核':x.status==='approved'?'待发放':x.status==='paid'?'已发放':'已驳回'} · ¥${(x.amountCents/100).toFixed(2)}</small></span><time>${timestamp(x.createdAt)}</time></div>`).join('');
    const canApply=!p||['rejected','withdrawn'].includes(p.status);
    return `<section class="member-box referral-page">${title('爪邻推荐官','<a href="#me" class="link-edit">返回个人中心</a>')}
      <div class="referral-hero"><strong>把靠谱的照护分享给朋友</strong><p>好友首次完成真实照护后，奖励进入人工审核。平台不自动打款，也不设置下级分销。</p></div>
      ${p?.status==='approved'?`<div class="referral-code"><span>你的推荐码</span><strong>${esc(p.code)}</strong><div class="referral-actions"><button class="member-cta" data-action="copy-referral">复制分享文案</button><button class="secondary" data-action="download-referral-poster">下载推广海报</button></div><small id="referral-copy">分享链接：${esc(location.origin)}/login.html?ref=${esc(p.code)}</small></div>`:''}
      ${p&&p.status!=='approved'?`<p class="tips">当前状态：${status[p.status]||p.status}${p.feedback?' · '+esc(p.feedback):''}</p>`:''}
      ${canApply?'<button class="member-cta" data-action="apply-referral">申请成为推荐官</button>':''}
      <div class="referral-stats"><div><strong>${r.totals?.invites||0}</strong><span>已邀请好友</span></div><div><strong>¥${((r.totals?.approvedCents||0)/100).toFixed(2)}</strong><span>已审核奖励</span></div><div><strong>¥${((r.totals?.pendingCents||0)/100).toFixed(2)}</strong><span>待审核奖励</span></div></div>
      <h3>邀请记录</h3><div class="referral-list">${rows||'<p class="member-empty-text">审核通过后，好友完成服务产生的奖励会显示在这里。</p>'}</div>
    </section>`;
  }
  async function syncInbox(payload, older = false) {
    const serial = ++inboxVersion;
    const last = inbox && inbox.items[inbox.items.length-1];
    const path = older ? 'notifications?before='+last.id+'&time='+last.createdAt :
      payload ? 'notifications/read' : 'notifications';
    const selected=location.hash==='#notifications'?category:'orders';
    const result = await request(path+(selected==='all'?'':(path.includes('?')?'&':'?')+'category='+selected),payload);
    result.category=selected;
    if (serial !== inboxVersion) return;
    if (older) result.items = inbox.items.concat(result.items);
    const changed = !inbox || inbox.category!==selected || inbox.unread !== result.unread ||
      JSON.stringify(inbox.items.slice(0,20))!==JSON.stringify(result.items.slice(0,20));
    const previous=inbox?.dispatch;
    if (changed || older || payload || previous?.unread!==result.dispatch?.unread || previous?.newest!==result.dispatch?.newest) inbox = result;
    if(!older)newDispatch(result,previous);
    const queue=data?.requests?.dispatch;
    if (queue && result.dispatch && location.hash==='#orders' && !editor.open && !older && !payload) {
      const ids=queue.items.map(x=>x.noticeId);
      if(Math.min(result.dispatch.waiting,20)!==ids.length ||
         (result.dispatch.newest && !ids.includes(result.dispatch.newest) && ids.length<20)) changeDispatch('refresh');
    }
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
      if (n.kind==='inquiry' && /^#conversation\/[0-9a-f-]{36}$/.test(n.destination)) {
        location.hash=n.destination.replace('#conversation/','#chat/');
        return;
      }
      if (!n.readAt) await syncInbox({id:n.id});
      if (serial!==revision) return;
      if (['dispatch','invite'].includes(n.kind) && n.requestId) {
        dispatchFocus=n.requestId;
        location.hash='#orders';
      } else if (n.requestId) location.hash='#order/'+n.requestId;
      else if (n.destination && /^#support\/\d+$/.test(n.destination)) location.hash=n.destination;
      else if (/^homes#(mine|safety|chat\/[0-9a-f-]{36})$/.test(n.destination)) {
        const target=n.destination==='homes#mine' && n.booking ? '#mine/'+n.booking : n.destination.slice(5);
        location.assign('./homes.html'+target);
      } else if (/^#(sitter|order\/[0-9a-f-]{36})$/.test(n.destination)) location.hash=n.destination;
    } catch (error) {
      if (serial===revision) toast(error.message);
    } finally { btn.disabled = false; }
  }
  const sameVisit=(a,b)=>a.date===b.date && a.slot===b.slot;
  const remainingVisits=order=>visitList(order.details).filter(v=>!order.checkins?.some(c=>sameVisit(v,c)));
  function visitProgress(order) {
    if (!order.details.visits && !order.checkins?.length) return '';
    const visits=visitList(order.details);
    if (order.status==='open') return planDetails(order.details);
    const today=order.today||requestDate();
    const count=order.checkins?.length||0;
    const rows=visits.map(v=>{
      const record=order.checkins?.find(c=>sameVisit(c,v));
      const late=record && new Date(record.createdAt*1000+8*3600000).toISOString().slice(0,10)>v.date;
      const due=v.date<=today;
      const pending=order.reschedule?.oldDate===v.date && order.reschedule?.oldSlot===v.slot;
      const action=!record && !order.isOwner && chatOpen(order) && due && !pending;
      const label=record?(late?'已补记':'已打卡'):order.status==='cancelled'?'已取消':pending?'改期中':
        !due?'待上门':v.date<today?'未打卡':'待打卡';
      return `<div class="visit-row ${record?'done':due?'due':''}"><div>
        <strong>${v.date} · ${v.slot}</strong>
        ${action?`<button class="member-cta" data-action="checkin" data-day="${v.date}" data-slot="${v.slot}">${v.date<today?'补记报告':'服务打卡'}</button>`:
          `<span>${label}</span>`}</div>
        ${record?`<p>${esc(record.report)}</p>
          ${record.hasPhoto?`<img loading="lazy" alt="本次上门照护照片" src="/api/checkin-photo?id=${record.id}">`:''}
          <small>${late?'补记':'提交'}时间　${timestamp(record.createdAt)}</small>`:''}</div>`;
    });
    const firstDue=visits.findIndex(v=>v.date>=today);
    const before=firstDue<0?rows.length:firstDue;
    const prior=before>2 ? `<details><summary>此前 ${before} 次上门 · ${before-(order.checkins||[]).filter(c=>c.date<today).length} 次未打卡</summary>${rows.slice(0,before).join('')}</details>` : '';
    return `<section class="visit-progress">
      <div class="member-title"><h3>每日服务打卡</h3><b>${count} / ${visits.length} 次</b></div>
      <progress max="${visits.length}" value="${count}" aria-label="上门打卡进度"></progress>
      ${prior}${rows.slice(prior?before:0).join('')}
      ${count===visits.length && order.status==='in_progress'?'<p>已全部打卡，等待主人确认完成。</p>':''}
    </section>`;
  }
  function editCheckin(day,slot) {
    const id=data.order.id;
    let jpg='';
    openEditor(day<data.order.today?'补记照护报告':'服务打卡',`
      <p class="tips">${day} · ${slot}　${esc(data.order.details.petName)}</p>
      ${area('report','本次照护报告（必填）','','喂食、换水、遛狗情况和毛孩子的状态',500,1)}
      <div class="visit-upload"><label class="picker">${icon('plus')}添加照片（可选）<input type="file" id="visit-file" accept="image/jpeg,image/png,image/webp"></label>
        <button id="visit-remove" class="remove" type="button" hidden>移除照片</button></div>
      <img id="visit-preview" alt="照护照片预览" hidden>
      <p class="auth-hint">请在照护结束后提交。系统记录实际提交时间，跨日提交会标注补记。仅订单双方可见，避免拍到门牌或密码。</p>`,
      '提交打卡','checkins',fields=>({requestId:id,date:day,slot,report:fields.get('report'),photo:jpg}));
    const picker=$('#visit-file'),preview=$('#visit-preview'),remove=$('#visit-remove'),send=$('#save-member');
    remove.onclick=()=>{
      jpg=''; picker.value=''; preview.removeAttribute('src'); preview.hidden=remove.hidden=true;
    };
    picker.onchange=async()=>{
      const file=picker.files[0];
      if (!file) return;
      remove.onclick();
      send.disabled=picker.disabled=true;
      try {
        jpg=await thumbnail(file,true);
        preview.src=jpg;
        preview.hidden=remove.hidden=false;
      } catch(err) {if (picker.isConnected) showError(err.message);}
      finally {send.disabled=picker.disabled=false;}
    };
  }
  function matchingProgress(order){
    const q=order.dispatch;
    const heading=!q.current?'服务日期已过':q.applicants?'有喂养师申请啦':q.waiting?'正在等待回应':'正在匹配喂养师';
    return `<section class="match-live">
      <div class="match-live-top"><img src="./images/order-dog.svg" alt=""><strong>${heading}</strong>
        ${q.current&&!q.applicants?'<i aria-hidden="true"></i>':''}</div>
      <div class="match-figures">${[['已邀请',q.invited],['已查看',q.viewed],['已申请',q.applicants]].map(([label,n])=>`<span><b>${n}</b>${label}</span>`).join('')}</div>
      <p>${!q.current?'请重新发布有效日期的需求。':q.applicants?'可以先查看主页和沟通，再确认合适的人选。':q.delayed?'已有 30 分钟无人申请。可以提高预算，或重新发布更灵活的时段。':'自动邀请 15 分钟未回应会尝试转派。已查看按看过邀请卡片的人数统计。'}</p>
      ${q.current&&!q.applicants&&order.details.budget<9999?'<button class="link-edit" data-action="raise-budget">提高每次预算 →</button>':''}
    </section>`;
  }
  function raiseBudget(){
    const {id,details:d}=data.order, count=visitList(d).length;
    openEditor('提高预算',`<p>当前 ¥${d.budget}/次，共 ${count} 次。小费保持不变。已有申请后不能调整。</p>
      ${input('budget','新的单次预算（元）',Math.min(d.budget+5,9999),`type="number" min="${d.budget+1}" max="9999" required`)}
      <output id="raise-total" aria-live="polite"></output>`,'确认提高预算','requests/raise',f=>({id,budget:Number(f.get('budget'))}));
    const field=form.elements.budget;
    field.oninput=()=>$('#raise-total').textContent=field.validity.valid?'新总预算 ¥'+(Number(field.value)*count+(d.tip||0)):'请核对金额';
    field.oninput();
  }

  const keySteps=['主人交出钥匙','喂养师确认收到','喂养师归还钥匙','主人确认收回'];
  function safetyPanel(order){
    const {contact,keys,alerts}=order.safety;
    const active=['matched','in_progress'].includes(order.status),owner=order.isOwner;
    if(!active&&!keys.length&&!alerts.length)return '';
    const next=keys.length, myTurn=next<4&&owner===[0,3].includes(next);
    return `<section class="care-guard">
      <div class="guard-heading"><h3>服务安全保障</h3>${active?'<button data-action="safe-alert">上报宠物异常</button>':''}</div>
      ${active?`<p>遇险请先联系宠物医院或报警，站内提醒无法提供即时救援。</p>
        <div class="guard-row"><strong>紧急联系人</strong>
          ${contact?`<a class="guard-phone" href="tel:${esc(contact.phone)}">${esc(contact.label)} · ${esc(contact.phone)}</a>`:'<span>尚未设置</span>'}
          ${owner?`<button class="link-edit" data-action="safe-contact">${contact?'修改':'添加'}</button>${contact?'<button class="link-edit" data-action="safe-remove">移除</button>':''}`:''}
        </div>`:''}
      ${active||next?`<div class="guard-row"><strong>钥匙交接</strong><span>${next===4?'已收回':next?'待'+keySteps[next]:'按需记录'}</span>
        ${myTurn?`<button class="link-edit" data-action="safe-key">${next===0?'登记交出':next===2?'登记归还':'确认收取'}</button>`:''}
      </div>${next?`<ol class="key-log">${keys.map(k=>`<li>${keySteps[k.step-1]} · ${timestamp(k.at)}</li>`).join('')}</ol>`:''}`:''}
      ${alerts.map(a=>`<article class="guard-alert"><strong>${a.own?'我':'对方'}上报 · ${esc(a.type)}</strong>
        <small>${timestamp(a.at)} · ${{open:'平台待处理',resolved:'已处理',rejected:'已驳回'}[a.status]}</small><p>${esc(a.body.replace('【'+a.type+'】',''))}</p></article>`).join('')}
    </section>`;
  }
  function safetyEditor(which){
    if(which==='share'){
      const show=!data.identity?.sharing;
      return openEditor('主页实名标识',show?`<p>对所有访客展示已通过的核验方式，不显示真实姓名或证件信息。可随时关闭。</p>
        <label class="agree"><input type="checkbox" name="agree" required>同意公开我的核验标识</label>`:'<p>关闭后，主页不再显示实名标识，核验记录保留。</p>',
        show?'同意并公开':'确认关闭','care-safety',f=>({action:'public-identity',show,consent:f.has('agree')}));
    }
    const {id:requestId,safety:s}=data.order;
    if(which==='remove')return openEditor('移除紧急联系人','<p>确认从本订单删除紧急联系方式？</p>','确认移除','care-safety',()=>({requestId,action:'contact',remove:true}),true);
    if(which==='contact')return openEditor('紧急联系人',`<p>只供本单双方处理紧急情况。订单完成或取消后自动删除，也可随时移除。</p>
      ${input('label','称呼',s.contact?.label||'','required maxlength="16" placeholder="例如 家人"')}
      ${input('phone','手机号码',s.contact?.phone||'','required type="tel" maxlength="11" pattern="1[3-9][0-9]{9}" autocomplete="off"')}
      <label class="agree"><input type="checkbox" name="consent" required>我已取得联系人的同意，允许向本单喂养师展示联系方式。</label>`,'保存联系人','care-safety',
      f=>({requestId,action:'contact',label:f.get('label'),phone:f.get('phone'),consent:f.has('consent')}));
    if(which==='key'){
      const step=s.keys.length+1;
      return openEditor(keySteps[step-1],'<p>请在实际交接后确认。记录会通知对方并保留操作时间。请勿在站内发送门锁密码或藏钥匙的位置。</p>',
        '已完成，确认登记','care-safety',()=>({requestId,action:'key',step}));
    }
    if(which==='alert')return openEditor('上报宠物异常',`<p>异常说明会通知订单另一方并同步给平台管理员。遇险请立即联系宠物医院或报警，不要等待平台回复。</p>
      <label>异常类型<select name="type" required><option value="">请选择</option>${['身体不适','受伤或误食','宠物走失','行为异常','其他异常'].map(v=>`<option>${v}</option>`).join('')}</select></label>
      ${area('message','情况说明','','请写明症状、发现时间和已采取的措施，勿填写电话或详细地址',400,2)}`,
      '通知对方并上报','care-safety',f=>({requestId,action:'alert',type:f.get('type'),message:f.get('message')}));
  }
  function summary(order) {
    const d = order.details;
    const owner = order.isOwner;
    const paymentLabels={pending:'待支付',paid:'已支付',held:'托管中',released:'已释放',refund_pending:'退款处理中',partially_refunded:'部分退款',refunded:'已退款',failed:'支付失败',cancelled:'已取消'};
    const payment=order.payment;
    const paymentPanel=payment ? `<section class="payment-summary" aria-label="订单金额与退款"><div class="payment-summary-head"><strong>支付与退款</strong><span class="member-status status-${esc(payment.status)}">${paymentLabels[payment.status]||esc(payment.status)}</span></div><div class="payment-amounts"><span>订单总额 <b>¥${(Number(payment.amountCents||0)/100).toFixed(2)}</b></span><span>平台服务费 <b>¥${(Number(payment.platformFeeCents||0)/100).toFixed(2)}</b></span><span>服务方预计到账 <b>¥${(Number(payment.payeeCents||0)/100).toFixed(2)}</b></span></div>${(order.refunds||[]).length?`<div class="refund-history">${order.refunds.map(r=>`<div><span>退款 ¥${(Number(r.amountCents||0)/100).toFixed(2)} · ${{pending:'审核中',approved:'已批准',rejected:'已驳回',processed:'已完成',cancelled:'已取消'}[r.status]||r.status}</span><small>${esc(r.reason||'')}</small></div>`).join('')}</div>`:''}</section>` : '';
    return `<div class="order-heading"><a href="#history" class="link-edit">${icon('arrow')}我的订单</a></div>
      <div class="care-summary">${orderIdentity(order,owner)}${orderSchedule(order)}
        <div class="care-foot"><div>总预算 <b>¥${totalBudget(d)}</b></div><span>${visitList(d).length} 次 · 每次 ¥${Number(d.budget)}</span></div>
      </div>
      ${orderTimeline(order)}
      ${order.dispatch?matchingProgress(order):nextStep(order,owner)}
      ${order.safety?safetyPanel(order):''}
      ${paymentPanel}
      <dl class="member-details">
        ${order.payment?info('支付状态',({pending:'待支付',paid:'已支付',held:'托管中',released:'已释放托管',refund_pending:'退款审核中',partially_refunded:'部分退款',refunded:'已退款',failed:'支付失败',cancelled:'已取消'})[order.payment.status]||'待确认'):''}
        ${info('宠物主人',owner?'我':order.owner==='宠物主人'?'未设置昵称':order.owner)}
        ${info('喂养师',order.sitter ? order.sitter + (owner?'':'（我）') : '尚未确认')}
        ${info('照护说明',d.note || '未填写')}${info('订单编号',order.id)}
      </dl>
      ${visitProgress(order)}
      ${offerList(order)}
      ${orderActions(order,owner,true)}${scheduleActions(order,owner)}`;
  }
  function orderTimeline(order) {
    const stages=[['open','发布需求'],['matched','已接单'],['in_progress','服务进行中'],['completed','服务完成']];
    const current=order.status==='cancelled' ? -1 : stages.findIndex(([key])=>key===order.status);
    if (current<0) return `<div class="order-timeline cancelled"><span class="timeline-dot">!</span><strong>订单已取消</strong><small>本订单不再安排服务</small></div>`;
    return `<ol class="order-timeline" aria-label="订单进度">${stages.map(([key,label],i)=>`<li class="${i<current?'done ':''}${i===current?'current':''}"><span class="timeline-dot">${i<current?'✓':i+1}</span><small>${label}</small></li>`).join('')}</ol>`;
  }
  function nextStep(order,owner) {
    let body='';
    if (order.status==='open') { const offerCount=Number(order.pendingOffers ?? order.offers?.length ?? 0); body=owner?(offerCount?('已有 '+offerCount+' 位喂养师申请，先查看资料并沟通后再确认。'):'等待同城喂养师申请。收到申请后，可以先聊天确认细节。'):(order.hasOffer&&order.offerStatus==='pending'?'接单申请已提交，等待主人确认。你可以继续补充服务说明。':'核对服务日期、区域和预算后，提交接单申请。'); }
    else if (order.status==='matched') body=owner?'已确认喂养师。请在服务开始前确认上门安排，订单详情可以继续聊天。':'主人已确认由你服务。按约定时间上门，完成后提交服务打卡。';
    else if (order.status==='in_progress') { const remaining=remainingVisits(order).length; body=owner?(remaining?'等待喂养师完成剩余服务打卡。全部完成后由你确认订单完成。':'所有服务已打卡，请确认本单完成。'):(remaining?`还有 ${remaining} 次服务待打卡。完成每次照护后，提交报告和照片。`:'全部服务已打卡，等待主人确认完成。'); }
    else if (order.status==='completed') body=order.canReview?'服务已完成，请留下评价帮助下一位宠物主人。':'服务已完成，订单记录和评价会一直保留。';
    else body='本订单已取消，不会再产生新的服务安排。';
    let action='';
    if (order.status==='open') action=`<a class="next-step-link" href="#order/${esc(order.id)}">${owner?'查看申请与喂养师':'查看需求并申请'} ${icon('arrow')}</a>`;
    else if (order.status==='matched') action=owner && (!order.payment || ['failed','pending'].includes(order.payment.status))
      ? `<button class="next-step-link" data-action="pay-order" data-request="${esc(order.id)}">去支付并托管 ${icon('arrow')}</button>`
      : !owner ? `<button class="next-step-link" data-action="start-request" data-request="${esc(order.id)}">开始服务 ${icon('arrow')}</button>`
      : `<a class="next-step-link" href="#order/${esc(order.id)}">查看沟通安排 ${icon('arrow')}</a>`;
    else if (order.status==='in_progress') action=`<a class="next-step-link" href="#order/${esc(order.id)}">${owner?'查看打卡进度':'提交本次打卡'} ${icon('arrow')}</a>`;
    else if (order.status==='completed' && order.canReview) action=`<a class="next-step-link" href="#order/${esc(order.id)}" data-jump-review>去评价 ${icon('arrow')}</a>`;
    return `<div class="order-next-step"><span class="next-step-icon">${icon(order.status==='completed'?'star':order.status==='cancelled'?'close':'arrow')}</span><div><strong>${order.status==='cancelled'?'订单状态':'下一步'}</strong><p>${esc(body)}</p>${action}</div></div>`;
  }
  function scheduleActions(order, owner) {
    const r=order.reschedule;
    let html='';
    if (r && order.canRespondReschedule) html+=`<div class="schedule-pending"><strong>待确认改期</strong><p>${r.oldDate} ${r.oldSlot} → ${r.newDate} ${r.newSlot}${r.note?' · '+esc(r.note):''}</p><button class="member-cta" data-action="accept-reschedule" data-request="${order.id}" data-reschedule="${r.id}">同意改期</button><button class="link-edit" data-action="reject-reschedule" data-request="${order.id}" data-reschedule="${r.id}">拒绝</button></div>`;
    else if (r) html+=`<p class="schedule-note">已有改期提议，等待对方确认。</p>`;
    if (order.canReschedule && remainingVisits(order).length) html+=`<div class="request-actions schedule-actions"><button class="link-edit" data-action="reschedule" data-request="${order.id}">申请改期</button>${order.events.some(e=>e.own && e.kind==='no_show')?'已提交爽约说明':`<button class="remove" data-action="no-show" data-request="${order.id}">记录爽约</button>`}</div>`;
    if (!owner && order.status==='matched') html+=`<div class="request-actions"><button class="remove" data-action="withdraw-service" data-request="${order.id}">无法服务，申请退出</button></div>`;
    return html;
  }
  function messageRows(order, rows) {
    return rows.map(m=>`<div class="message ${m.own?'mine':''}">
      <small>${m.own?'我':esc(order.peer || (order.isOwner?order.sitter:order.owner))}　${timestamp(m.createdAt)}</small>
      <div>${m.photo?`<img src="${esc(m.photo)}" alt="照护照片" loading="lazy">`:''}${m.body?`<p>${esc(m.body)}</p>`:''}</div>
    </div>`).join('');
  }
  const emojiPickerMarkup = () => `<div class="emoji-picker" hidden>${['😊','🐱','🐶','❤️','👍','😂','🥰','🙏','🎉','✨','👏','💚'].map(e=>`<button type="button" data-emoji="${e}">${e}</button>`).join('')}</div>`;
  function composer(order) {
    if (!chatOpen(order)) return `<p class="chat-note">${order.status==='open' ?
      '可在喂养师申请旁点「先聊聊」。确认后，在这里沟通上门安排。' : '订单'+requestStates[order.status]+'，聊天记录仅供查看。'}</p>`;
    return `<form id="chat-form">
      <textarea aria-label="订单消息" maxlength="500" rows="2" placeholder="聊聊上门安排，或分享毛孩子的近况…"></textarea>
      <div id="chat-preview" hidden><img alt="待发送照片"><button type="button" class="remove">移除照片</button></div>
      <div class="chat-controls"><div class="chat-tools"><button type="button" class="emoji-toggle" aria-label="选择表情">😊</button>${emojiPickerMarkup()}<label class="picker">${icon('plus')}添加照片<input type="file" accept="image/jpeg,image/png,image/webp"></label></div>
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
    const form = order.canAddRecord && !order.details.visits ? `<form id="record-form" class="record-form">
      <textarea aria-label="服务记录" maxlength="500" rows="2" placeholder="记录喂食、饮水、遛狗情况或毛孩子状态…"></textarea>
      <div id="record-preview" hidden><img alt="待发送记录照片"><button type="button" class="remove">移除照片</button></div>
      <div class="chat-controls"><label class="picker">${icon('plus')}添加照片<input type="file" accept="image/jpeg,image/png,image/webp"></label>
        <button class="member-cta" type="submit">添加记录</button></div>
      <p class="chat-note">服务记录仅订单双方可见，请勿填写电话、门牌号、门锁密码等敏感信息。</p><p id="record-error" role="alert"></p>
    </form>` : order.status==='completed' ? '<p class="chat-note">服务已完成，以下记录仅供双方查看。</p>' : '';
    if (order.details.visits && !order.records?.length && !order.events?.length) return '<div id="order-records" hidden></div>';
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
      <fieldset><legend>总体评分</legend><div class="rating-pick">${[1,2,3,4,5].map(n=>`<label><input type="radio" name="rating" value="${n}" ${n===5?'checked':''}><span>${n} 星</span></label>`).join('')}</div></fieldset>
      <fieldset><legend>分项评分</legend><div class="dimension-pick">${['守时','沟通','照护','宠物友好'].map(key=>`<label>${key}<select name="dimension-${key}">${[5,4,3,2,1].map(n=>`<option value="${n}"${n===5?' selected':''}>${n} 星</option>`).join('')}</select></label>`).join('')}</div></fieldset>
      <fieldset><legend>选择标签（最多 3 个）</legend><div class="tag-pick">${tags.map(tag=>`<label><input type="checkbox" name="tags" value="${esc(tag)}"><span>${esc(tag)}</span></label>`).join('')}</div></fieldset>
      <textarea name="body" maxlength="500" rows="3" placeholder="文字默认不公开，可在提交后申请匿名展示"></textarea>
      <button class="member-cta" type="submit">提交评价</button><p id="review-error" role="alert"></p>
    </form>` : order.status==='completed' ? '<p class="chat-note">你已完成本订单评价，评价提交后暂不支持删除。</p>' : '<p class="chat-note">订单完成后，双方都可以评价本次服务。</p>';
    return `<section class="member-box reviews" id="order-reviews">${title('双方评价','')}
      <div class="review-list">${reviewRows(order) || '<p class="member-empty-text">还没有评价。</p>'}</div>${history}${form}</section>`;
  }
  function disputeSection(order) {
    const labels={service:'服务纠纷',privacy:'隐私问题',safety:'安全问题',review:'评价举报',other:'其他'};
    const states={open:'待处理',resolved:'已处理',rejected:'已驳回'};
    const rows=(order.reports||[]).map(r=>`<article class="dispute-row"><div><strong>${esc(labels[r.category]||r.category)}</strong><span class="member-status dispute-${r.status}">${states[r.status]||r.status}</span></div><p>${esc(r.body)}</p><small>提交于 ${timestamp(r.createdAt)}${r.adminNote?' · 处理意见：'+esc(r.adminNote):''}</small></article>`).join('');
    const canApply=(order.isOwner || (!order.isOwner && order.sitter) || order.offerStatus==='accepted') && ['matched','in_progress','completed','cancelled'].includes(order.status);
    return `<section class="member-box disputes" id="order-disputes">${title('售后与订单纠纷', rows?'<a class="link-edit" href="#disputes">查看全部</a>':'')}${rows||'<p class="member-empty-text">如果服务安排、隐私或安全出现问题，可以在这里提交售后申请。</p>'}${canApply?'<button class="member-cta" data-action="report-order" data-request="'+order.id+'">提交售后申请</button>':''}<p class="auth-hint">平台会由管理员核对订单、聊天和服务记录，处理结果会同步到消息中心。</p></section>`;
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
      </section>${recordsSection(order)}${disputeSection(order)}${reviewsSection(order)}`;
  }
  function connectInquiry(chat, mount=body) {
    const questions = [
      ['问档期','你好，想约上门照护，请问这几天还有哪些时段可以接单？'],
      ['问费用','你好，想了解一下每次服务包含哪些内容，多只宠物怎么收费？'],
      ['聊照护','我家毛孩子有点怕生，你一般会怎么和它熟悉起来？']
    ];
    mount.innerHTML=`<section class="member-box chat inquiry">
      <div class="inquiry-bar"><a href="#chat" class="link-edit">‹ 返回聊天</a><a href="#notifications" class="link-edit inquiry-notices">订单提醒</a>
        <button class="link-edit" id="refresh-inquiry">刷新</button></div>
      ${title(esc(chat.peer),'<button class="link-edit" id="pause-inquiry"></button>')}
      <p class="inquiry-info">下单前咨询 · 聊天不会锁定档期或生成订单</p>
      <div class="messages" role="log" aria-label="咨询记录" tabindex="0">
        <button class="link-edit" id="older-inquiry" ${chat.more?'':'hidden'}>查看更早消息</button>
        <p id="no-messages" ${chat.messages.length?'hidden':''}>${icon('bubble')}还没聊过，先打个招呼吧<br>可以说说日期、片区和宠物的习惯</p>
        ${messageRows(chat,chat.messages)}
      </div>
      <p id="chat-sync" role="status"></p>
      <form id="chat-form">
        ${chat.customer?`<div class="inquiry-prompts">${questions.map(([label],i)=>`<button type="button" data-prompt="${i}">${label}</button>`).join('')}</div>`:''}
      <textarea aria-label="咨询消息" maxlength="500" required rows="2" placeholder="输入想说的话…"></textarea>
        <div class="chat-controls"><div class="chat-tools"><button type="button" class="emoji-toggle" aria-label="选择表情">😊</button>${emojiPickerMarkup()}<span>仅双方可见 · 文字咨询</span></div><button class="member-cta" type="submit">发送消息</button></div>
        <p role="alert" id="chat-error"></p>
        <p class="chat-note">请勿发送电话、详细门牌或门锁密码，谨防私下转账。</p>
      </form>
      <p id="inquiry-off" role="status"></p>
      ${chat.customer?'<div class="inquiry-next"><a href="#new-request" class="link-edit">发布照护需求 →</a><small>同城匹配的喂养师可见，需另行确认接单。</small></div>':''}
    </section>`;
    const log=$('.messages'), form=$('#chat-form'), field=form.querySelector('textarea');
    const pause=$('#pause-inquiry'), older=$('#older-inquiry'), refresh=$('#refresh-inquiry');
    const send=form.querySelector('[type=submit]'), error=$('#chat-error'), sync=$('#chat-sync');
    const emojiToggle=form.querySelector('.emoji-toggle'), emojiPicker=form.querySelector('.emoji-picker');
    const active=()=>chat===data?.inquiry && form.isConnected;
    const address=()=>chat.thread?{thread:chat.thread}:inquiryRoute();
    let reading=false, writing=false, again=false;
    function update() {
      pause.hidden=!chat.thread;
      pause.textContent=chat.paused?'恢复咨询':'暂停咨询';
      form.hidden=!chat.available;
      $('#inquiry-off').textContent=chat.available?'':chat.paused?'你已暂停咨询，恢复后双方才能继续发送。':'当前咨询已暂停，仍可查看历史消息。';
      if (chat.thread && inquiryRoute()?.target) history.replaceState(null,'','#chat/'+chat.thread);
      if (chat.noticeId && !document.hidden) {
        const id=chat.noticeId;
        syncInbox({id}).then(()=>{if(chat.noticeId===id)chat.noticeId=null;}).catch(()=>{});
      }
    }
    async function load(earlier=false) {
      if (!active()) return;
      if (reading || writing) { if (!earlier) again=true; return; }
      reading=refresh.disabled=older.disabled=true;
      const messages=chat.messages;
      const params=new URLSearchParams(address());
      if (messages.length) params.set(earlier?'before':'after',earlier?messages[0].id:messages[messages.length-1].id);
      try {
        const page=await request('inquiries?'+params);
        if (!active()) return;
        const rows=page.messages, height=log.scrollHeight;
        const atEnd=height-log.scrollTop-log.clientHeight<60;
        if (earlier || !messages.length) older.hidden=!page.more;
        if (earlier) {
          messages.unshift(...rows);
          $('#no-messages').insertAdjacentHTML('afterend',messageRows(page,rows));
          log.scrollTop+=log.scrollHeight-height;
        } else if (rows.length) {
          messages.push(...rows);
          $('#no-messages').hidden=true;
          log.insertAdjacentHTML('beforeend',messageRows(page,rows));
          if (atEnd || rows.at(-1).own) log.scrollTop=log.scrollHeight;
          if (params.has('after') && page.more) again=true;
        }
        Object.assign(chat,page,{messages,noticeId:page.noticeId || chat.noticeId});
        sync.textContent='';
        update();
      } catch (e) {
        sync.textContent='暂时无法更新，点击刷新重试。';
      } finally {
        reading=refresh.disabled=older.disabled=false;
        if (again && !writing) { again=false; load(); }
      }
    }
    async function write(payload) {
      if (!active() || writing) return;
      writing=pause.disabled=send.disabled=field.disabled=true;
      error.textContent=sync.textContent='';
      try {
        const result=await request('inquiries',payload);
        if (!active()) return;
        if (result.thread) {
          chat.thread=result.thread;
          field.value='';
          syncInbox().catch(()=>{});
        }
      } catch (e) {
        if (typeof payload.paused==='boolean') toast(e.message);
        else error.textContent=e.message;
      } finally {
        writing=pause.disabled=send.disabled=field.disabled=false;
        if (active()) { again=false; load(); }
      }
    }
    form.onsubmit=e=>{
      e.preventDefault();
      const value=field.value.trim();
      if (!value) { error.textContent='请输入咨询内容。'; field.focus(); return; }
      write({...address(),body:value});
    };
    emojiToggle.onclick=()=>{ emojiPicker.hidden=!emojiPicker.hidden; };
    emojiPicker.querySelectorAll('[data-emoji]').forEach(btn=>btn.onclick=()=>{ field.value=(field.value+btn.dataset.emoji).slice(0,field.maxLength); field.focus(); emojiPicker.hidden=true; });
    form.querySelectorAll('[data-prompt]').forEach(btn=>btn.onclick=()=>{
      if (writing) return;
      const text=questions[btn.dataset.prompt][1];
      const value=(field.value.trim()?field.value.trim()+'\n':'')+text;
      if (value.length>field.maxLength) { error.textContent='消息请控制在 500 字以内。'; return; }
      field.value=value;
      field.focus();
    });
    refresh.onclick=()=>load();
    older.onclick=()=>load(true);
    pause.onclick=()=>write({thread:chat.thread,paused:!chat.paused});
    chat.poll=()=>load();
    log.scrollTop=log.scrollHeight;
    update();
  }
  function pollInquiry() {
    if (!document.hidden) data?.inquiry?.poll?.();
  }
  setInterval(pollInquiry,5000);
  document.addEventListener('visibilitychange',pollInquiry);
  function connectChat() {
    const order = data.order;
    const chat = $('#chat-form');
    if (!chat) return;
    const picker = chat.querySelector('input');
    const field = chat.querySelector('textarea');
    const send = chat.querySelector('[type=submit]');
    const preview = $('#chat-preview');
    const alert = $('#chat-error');
    const emojiToggle=chat.querySelector('.emoji-toggle'), emojiPicker=chat.querySelector('.emoji-picker');
    let jpg = '', running = false;
    function selectPhoto(value) {
      jpg = value;
      preview.hidden = !value;
      if (value) preview.querySelector('img').src=value;
      else preview.querySelector('img').removeAttribute('src');
      picker.value = '';
    }
    preview.querySelector('button').onclick = () => selectPhoto('');
    emojiToggle.onclick=()=>{emojiPicker.hidden=!emojiPicker.hidden;};
    emojiPicker.querySelectorAll('[data-emoji]').forEach(btn=>btn.onclick=()=>{field.value=(field.value+btn.dataset.emoji).slice(0,field.maxLength);field.focus();emojiPicker.hidden=true;});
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
      const fields=new FormData(review); try { const dimensions=Object.fromEntries(['守时','沟通','照护','宠物友好'].map(key=>[key,Number(fields.get('dimension-'+key))])); await request('reviews',{requestId:order.id,rating:Number(fields.get('rating')),dimensions,tags:fields.getAll('tags'),body:fields.get('body')||''}); await refreshOrder('manual'); } catch(error) { alert.textContent=error.message; } finally { button.disabled=false; }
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
      if(changed && ['completed','cancelled'].includes(next.status) && editor.open && form.querySelector('[name="phone"]'))editor.close();
      const chatChanged = changed && !(chatOpen(order) && chatOpen(next));
      const summaryChanged = changed || JSON.stringify([order.dispatch,order.safety,order.details])!==JSON.stringify([next.dispatch,next.safety,next.details]) || order.canReview!==next.canReview || order.payment?.status!==next.payment?.status || order.today!==next.today || JSON.stringify(order.checkins)!==JSON.stringify(next.checkins) || JSON.stringify(order.offers)!==JSON.stringify(next.offers) ||
        JSON.stringify(order.reschedule)!==JSON.stringify(next.reschedule) || order.events.length!==next.events.length;
      const reportsChanged=changed||JSON.stringify(order.reports)!==JSON.stringify(next.reports);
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
      if(reportsChanged) $('#order-disputes').outerHTML=disputeSection(next);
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
  },10000);
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden && location.hash==='#orders')watchCards();
    poll();
  });

  function draw() {
    const p = profile();
    sidebar.innerHTML = `<div class="member-avatar">${art(p.avatar)}</div><div><strong>${esc(p.nickname)}</strong>
      <small>账号　${esc(user.username)}</small></div>`;
    if (data.inquiry) {
      body.innerHTML=chatPage();
      connectInquiry(data.inquiry,$('#chat-panel'));
      loadChatThreads();
    } else if (data.order) {
      body.innerHTML = orderPage(data.order);
      const log = $('.messages');
      log.scrollTop = log.scrollHeight;
      connectChat();
      connectRecordsReviews();
      if(jumpReview===location.hash) {
        jumpReview='';
        $('#review-form')?.scrollIntoView({block:'center'});
      }
      if (!document.hidden) markViewed(data.order,data.notices);
    } else if (data.supportTicket) body.innerHTML=supportPage(data.supportTicket);
    else if (location.hash==='#notifications') body.innerHTML = noticePage();
    else if (location.hash==='#chat') { body.innerHTML=chatPage(); loadChatThreads(); }
    else if (location.hash==='#referral') body.innerHTML = referralPage();
    else if (location.hash==='#earnings') body.innerHTML = earningsPage();
    else if (location.hash==='#coupons') body.innerHTML = couponPage();
    else if (location.hash==='#disputes') body.innerHTML = disputesPage();
    else if (location.hash==='#orders') {
      body.innerHTML = boardPage();
      watchCards();
      focusInvitation();
    }
    else if (location.hash==='#calendar') body.innerHTML = calendarPage();
    else if (location.hash==='#history') body.innerHTML = historyPage();
    else body.innerHTML = location.hash === '#me' ? memberHome() : location.hash === '#pets' ? petList() : location.hash === '#sitter' ? sitter() :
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
      const consult = inquiryRoute();
      const support = supportRoute();
      if (boardFilters.date && boardFilters.date < requestDate()) delete boardFilters.date;
      const [model,extra,center,earnings,credit] = await Promise.all([
        page==='#orders' || consult || support ? {pets:[]} : request('me'),
        consult ? request('inquiries?'+new URLSearchParams(consult)) : support ? request('support-detail?id='+support.id) :
          id ? request('request-detail?id='+id) : page==='#orders' ? request(boardPath(boardFilters)) :
          page==='#disputes' ? request('reports') :
          page==='#requests' ? request('requests') : page==='#notifications' ? syncInbox() : page==='#referral' ? request('referral') : null,
        page==='#orders' ? request('order-center?summary=1') : page==='#history' ? request('order-center') : null,
          page==='#earnings' ? request('earnings') : page==='#coupons' ? request('coupons') : page==='#me' ? request('earnings').catch(() => null) : null,
        page==='#me' ? request('credit').catch(() => null) : null
      ]);
      model.earnings = earnings;
      model.credit = credit;
      if (page==='#me') model.supportTickets = (await fetch('/api/support',{credentials:'same-origin',cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null))?.items || [];
      model.orderCenter = center;
      if (id) {
        model.order = extra.order;
        model.notices = notices;
      }
      else if (consult) model.inquiry=extra;
      else if (support) model.supportTicket=extra;
      else if (page==='#referral') model.referral=extra;
       else if (page==='#disputes') model.reports=extra;
       else if (page==='#coupons') model.coupons=extra;
      else if (extra) model.requests = extra;
      if (page==='#calendar' && model.application?.status==='approved' && serial===revision)
        model.calendar=await request('calendar?month='+selectedDay.slice(0,7));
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
    cardObserver?.disconnect();
    $('#dispatch-popup')?.remove();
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
    document.title = active ? (inquiryRoute()?'下单前咨询':titles[currentPage()]) + ' · 爪邻里' : homeTitle;
    document.body.classList.toggle('in-center',active);
    document.body.classList.toggle('in-member-home',active && location.hash==='#me');
    document.body.classList.toggle('in-board',active && location.hash==='#orders');
    document.body.classList.toggle('in-history',active && ['#history','#calendar'].includes(location.hash));
    document.body.classList.toggle('in-visit',active && Boolean(orderId()));
    if (location.hash!=='#history' && !orderId()) historyFilter='all';
    document.body.classList.toggle('in-inbox',active && (location.hash==='#notifications' || location.hash==='#chat' || Boolean(inquiryRoute())));
    if (!active) {
      sidebar.replaceChildren();
      body.replaceChildren();
      data = null;
      if (['#sitters','#discover'].includes(location.hash)) $(location.hash).scrollIntoView();
      else if (location.hash === '#top') window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    document.querySelectorAll('.member-tabs a').forEach(a => {
      if (a.hash === (orderId() ? '#history' : inquiryRoute() ? '#chat' : location.hash)) a.setAttribute('aria-current','page');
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
      ${citySelect('city','常住城市',p.city)}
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
      <div class="double">${citySelect('city','服务城市 *',d.city||p.city,'required')}
        ${regionSelect('area','服务区域 *',d.area,'required')}</div>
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
    const city=form.elements.city, areaField=form.elements.area;
    function updateRegions() {
      const regions=serviceRegions[city.value]||[];
      areaField.innerHTML=regions.map(area=>`<option value="${area}" ${area===d.area?'selected':''}>${area}</option>`).join('');
      if (!regions.includes(d.area)) areaField.value=regions[0]||'';
    }
    city.onchange=updateRegions;
    updateRegions();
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
        if (action === 'pay-care') {
          editor.close();
          return payCare(payRequestId, Number(fields.get('couponId')) || null);
        }
        const result = await request(action,values(fields));
        if (revision !== serial || !editor.open) return;
        if (action === 'requests') clearRequestDraft();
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
          if (data.requests.dispatch || !row) {
            await reload();
            syncInbox().catch(()=>{});
          }
          else {
            row.hasOffer = action==='offers';
            row.offerStatus = result.offer?.status || null;
            $('#board-results').innerHTML = boardResults(data.requests);
          }
        } else if (action==='care-safety'||action==='dispatch'||action === 'request-invites' || action === 'requests' || action === 'offers' || action==='calendar' || action==='checkins' || action.startsWith('requests/') || action.startsWith('offers/')) {
          await reload();
        } else if (action === 'withdrawals' || action === 'reports') {
          await reload();
        } else draw();
        toast(({profile:'个人资料已保存', pets:'宠物档案已保存', 'pets/remove':'已删除宠物档案',
          'care-safety':'安全信息已更新','dispatch':'接单偏好已保存','requests/raise':'预算已更新，正在重新匹配',
          'request-invites':'邀请已发送，等待喂养师申请', calendar:'接单档期已保存', checkins:'打卡成功，已通知宠物主人', application:'申请已提交，等待审核', 'application/withdraw':'申请已撤回', requests:'照护需求已发布', offers:'接单申请已提交',
          'requests/cancel':'需求已取消', 'requests/start':'服务已开始', 'requests/complete':'已标记完成',
          'requests/confirm':'已确认喂养师', 'offers/withdraw':'接单申请已撤回', withdrawals:'提现申请已提交'})[action] || '操作已完成');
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
    if (link && !orderId()) historyFilter = link.dataset.history || 'all';
    const ratingLink=event.target.closest('[data-jump-review]');
    if(ratingLink && !event.ctrlKey && !event.metaKey) jumpReview=ratingLink.hash;
    const share=event.target.closest('[data-share]');
    if (share) return window.neighborhood.submitShare(share,request,()=>refreshOrder('manual'),toast);
    const btn = event.target.closest('[data-action]');
    if (!btn || saving) return;
    if(btn.dataset.action.startsWith('safe-'))return safetyEditor(btn.dataset.action.slice(5));
    if(btn.dataset.action==='raise-budget')return raiseBudget();
    const pet = data && data.pets[btn.dataset.index];
    switch (btn.dataset.action) {
      case 'refresh-chats': return loadChatThreads();
      case 'apply-referral':
        return request('referral',{action:'apply'}).then(()=>reload()).catch(e=>toast(e.message));
      case 'copy-referral': {
        const code=data.referral?.promoter?.code;
        const text='我在爪邻里找靠谱的宠物照护，推荐码 '+code+'，注册后可以发布喂猫、遛狗需求。';
        navigator.clipboard?.writeText(text).then(()=>toast('分享文案已复制')).catch(()=>toast(text));
        return;
      }
      case 'download-referral-poster': {
        const code=data.referral?.promoter?.code;
        const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440"><rect width="1080" height="1440" rx="60" fill="#fff1c9"/><circle cx="870" cy="190" r="160" fill="#ffd36e"/><path d="M0 1060 Q280 900 540 1080 T1080 1030 V1440H0Z" fill="#206b58"/><text x="90" y="180" font-size="42" font-family="sans-serif" font-weight="700" fill="#8a5a25">🐾 同城宠物互助社区</text><text x="90" y="340" font-size="86" font-family="sans-serif" font-weight="900" fill="#114d40">给毛孩子</text><text x="90" y="440" font-size="86" font-family="sans-serif" font-weight="900" fill="#114d40">找个好邻居</text><text x="90" y="540" font-size="34" font-family="sans-serif" fill="#49645e">上门喂猫 · 遛狗 · 家庭寄宿</text><rect x="90" y="690" width="900" height="250" rx="36" fill="#ffffff"/><text x="140" y="775" font-size="34" font-family="sans-serif" fill="#55716c">推荐码</text><text x="140" y="875" font-size="78" font-family="sans-serif" font-weight="900" letter-spacing="8" fill="#087b69">${code}</text><text x="90" y="1210" font-size="42" font-family="sans-serif" font-weight="700" fill="#fffbee">爪邻里 · 让照护发生在邻里之间</text></svg>`;
        const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})); const a=document.createElement('a'); a.href=url; a.download='爪邻里-推广海报.svg'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); toast('海报已下载'); return;
      }
      case 'reload': return reload();
      case 'favorites': return window.pawNeighborhoodFavorites?.();
      case 'open-support': return document.querySelector('#support-fab')?.click();
      case 'withdraw-earnings': return requestWithdrawal();
      case 'pay-order': return payOrder(btn.dataset.request);
      case 'pay-care': return payCare(payRequestId, Number(new FormData(form).get('couponId')) || null);
      case 'claim-coupon': return request('coupons/claim',{couponId:Number(btn.dataset.coupon)}).then(()=>reload()).catch(e=>toast(e.message));
      case 'request-refund': return refundOrder();
      case 'profile': return editProfile();
      case 'add': return editPet();
      case 'edit': return editPet(pet);
      case 'apply': return editApplication();
      case 'create-request': return editRequest();
      case 'duplicate-request': {
        const rows=[...(data.requests?.owned || []),...(data.orderCenter?.published || []),...(data.orderCenter?.completed || [])];
        return duplicateRequest(rows.find(row=>row.id===btn.dataset.request));
      }
      case 'duplicate-latest': return duplicateRequest((data.requests?.owned || [])[0]);
      case 'calendar-day':
        selectedDay=btn.dataset.day;
        body.innerHTML=calendarPage();
        return;
      case 'calendar-month':
        selectedDay=shiftMonth(selectedDay.slice(0,7),Number(btn.dataset.month))+'-01';
        return reload();
      case 'calendar-today': selectedDay=requestDate(); return reload();
      case 'edit-availability': return editAvailability();
      case 'checkin': return editCheckin(btn.dataset.day,btn.dataset.slot);
      case 'dispatch-pref': return editPreferences();
      case 'dispatch-read': return changeDispatch('read',btn);
      case 'dispatch-toggle': return changeDispatch('settings',btn);
      case 'dispatch-skip': return changeDispatch('skip',btn);
      case 'dispatch-refresh': return changeDispatch('refresh',btn);
      case 'dispatch-offer': {
        const row=data.requests.dispatch.items.find(r=>r.id===btn.dataset.request);
        if(row)offerEditor(row);
        return;
      }
      case 'reset-board-filter': return loadBoard({});
      case 'more-board': return loadBoard(boardFilters,true);
      case 'older-history': return olderHistory(btn);
      case 'filter-history':
        historyFilter = btn.dataset.history;
        body.innerHTML = historyPage();
        body.querySelector('[data-history="'+historyFilter+'"]')?.focus({preventScroll:true});
        body.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
        return;
      case 'filter-notices':
      case 'read-notice':
      case 'read-all':
      case 'older-notices': return noticeAction(btn);
      case 'refresh-order': return refreshOrder('manual');
      case 'older': return refreshOrder('older');
      case 'report-order': return openEditor('申请售后与订单纠纷',`<p class="tips">请描述具体问题。平台会核对订单、聊天和服务记录，处理结果会在消息中心提醒你。</p>
        <label>问题类型<select name="category"><option value="service">服务质量或未按约服务</option><option value="privacy">隐私或信息安全</option><option value="safety">宠物或人身安全</option><option value="other">其他订单问题</option></select></label>
        ${area('body','问题说明','','请填写事实、发生时间和希望平台协助的内容，避免填写联系方式或门牌号',500,2)}`,'提交售后申请','reports',fields=>({requestId:btn.dataset.request,category:fields.get('category'),body:fields.get('body')}));
      case 'report-review': return openEditor('举报评价',`<p>请选择举报原因。举报会提交给管理员处理。</p>
        <label>举报类型<select name="category"><option value="review">评价内容不实</option><option value="privacy">泄露隐私</option><option value="safety">安全问题</option><option value="other">其他</option></select></label>
        ${area('body','举报说明','','请描述具体情况，避免填写联系方式或门牌号',500,2)}`,'提交举报','reports',fields=>({requestId:btn.dataset.request,reviewId:Number(btn.dataset.review),category:fields.get('category'),body:fields.get('body')}));
      case 'offer': return offerEditor((data.requests.opportunities || []).find(r => r.id === btn.dataset.request));
      case 'invite-sitter': return openEditor('邀请喂养师接单',`<p>邀请会发送给这位喂养师，由对方决定是否申请接单。你仍需要在申请列表中确认最终人选。</p>${area('message','邀请留言','你好，想邀请你看看这条照护需求。','可选填写，避免发送联系方式或详细地址',240)}`,'发送邀请','request-invites',fields=>({requestId:btn.dataset.request,sitterId:btn.dataset.sitter,message:fields.get('message')}));
      case 'cancel-request': return openEditor('取消照护需求',`<p>取消后，正在等待的喂养师申请会失效，之后可以重新发布。若订单已有支付，请在订单详情提交退款申请，退款由管理员审核。</p><label>取消原因<select name="reason"><option>行程有变</option><option>已找到其他安排</option><option>宠物或家庭情况变化</option><option>其他</option></select></label>${area('note','补充说明','','可选填写',480)}`,'确认取消','requests/cancel',fields => ({id:btn.dataset.request,reason:fields.get('reason'),note:fields.get('note')}),true);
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
  body.addEventListener('submit', async event => {
    if (event.target.id !== 'support-followup') return;
    event.preventDefault();
    const form=event.target,button=form.querySelector('button'),error=form.querySelector('[role=alert]');
    button.disabled=true;error.textContent='';
    try { await request('support-message',{id:supportRoute().id,body:form.elements.body.value}); await reload(); toast('留言已补充'); }
    catch (e) { error.textContent=e.message; }
    finally { button.disabled=false; }
  });

  return {
    session(next) {
      selectedDay=requestDate();
      boardFilters = {};
      dispatchFocus='';
      historyFilter = 'all';
      user = next;
      shownNotice=0;
      inboxVersion++;
      category='all';
      inbox = null;
      badges();
      // Always fetch once after login. This keeps the red badge correct even
      // when the account opens directly on the message center.
      if (user) syncInbox().catch(()=>{});
      sidebar.replaceChildren();
      data = null;
      route();
    },
    reload
  };
})();
