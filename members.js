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
  const paths = Object.keys(titles);
  const species = { cat: '猫咪', dog: '狗狗', other: '其他' };
  const avatars = { cat: '猫咪', dog: '狗狗', paw: '爪印', logo: '布丁' };
  const statuses = { pending: '待审核', approved: '已通过', rejected: '未通过', withdrawn: '已撤回' };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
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

  async function request(path, payload) {
    const owner = user.id;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);
    let response, result;
    try {
      response = await fetch('/api/' + path, {
        method: payload ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
        headers: payload ? { 'Content-Type': 'application/json' } : {},
        body: payload ? JSON.stringify({ ...payload, accountId: owner }) : undefined,
        signal: controller.signal
      });
      result = await response.json();
    } catch {
      throw new Error('网络连接异常，请检查网络并刷新资料。');
    } finally { clearTimeout(timeout); }
    if (owner !== user?.id) throw new Error('账号已变更。');
    if (response.status === 401 || (result.accountId && result.accountId !== owner)) {
      window.dispatchEvent(new Event('pudding-expired'));
    }
    if (!response.ok || owner !== user?.id) throw new Error(result.message || '请重新登录。');
    return result;
  }

  function profile() {
    return data.profile || { nickname: user.username, city: '', bio: '', avatar: 'logo' };
  }

  function overview() {
    const p = profile();
    const status = statuses[data.application?.status] || '未申请';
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
    const s = a?.status;
    const hasDetails = a && s !== 'withdrawn';
    const details = a?.details;
    const prompt = {
      pending: '已收到你的申请。审核前可修改或撤回，重新提交后会按新资料审核。',
      rejected: '请根据审核意见修改资料后重新提交。',
      approved: '申请已通过。当前版本暂未开放接单和结算。',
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
      <p class="privacy-note">申请资料仅用于审核。当前不收集身份证件，也未开放在线支付或收入结算。</p>
      <div class="apply-buttons">
        ${s === 'pending' ? '<button class="remove" data-action="withdraw">撤回申请</button>' : ''}
        ${s === 'approved' ? '' : `<button class="member-cta" data-action="apply">${s === 'pending' ? '修改申请' : a ? '重新申请' : '填写申请'} ${icon('arrow')}</button>`}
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
  function requestCard(request, owner = true) {
    const d = request.details;
    const offers = request.offers || [];
    const offerRows = offers.length ? `<div class="request-offers"><strong>喂养师申请</strong>${offers.map(o => `<div class="offer-row"><span>${esc(o.sitter)}<small>${esc(o.message)}</small></span>${statusPill(o.status,offerStates)}${owner && request.status === 'open' && o.status === 'pending' ? `<button class="link-edit" data-action="confirm-offer" data-request="${request.id}" data-offer="${o.id}">确认接单</button>` : ''}</div>`).join('')}</div>` : '';
    const sitterActions = !owner && request.status === 'open' ? `<div class="request-actions">${request.hasOffer ? statusPill(request.offerStatus,offerStates) : `<button class="member-cta" data-action="offer" data-request="${request.id}">申请接单</button>`}</div>` : '';
    return `<article class="member-box request-row"><div class="request-heading"><div><h3>${esc(d.petName || '宠物')} · ${serviceName[d.service]}</h3><p>${esc(d.city)} · ${esc(d.area)} · ${d.date} · ${slotName[d.slot]} · 预算 ¥${d.budget}</p></div>${statusPill(request.status)}</div><dl class="member-details"><div><dt>照护说明</dt><dd>${esc(d.note || '未填写')}</dd></div>${owner ? '' : `<div><dt>发布者</dt><dd>${esc(request.owner || '宠物家庭')}</dd></div>`}</dl>${offerRows}${sitterActions}<div class="request-actions">${owner && ['open','matched'].includes(request.status) ? `<button class="remove" data-action="cancel-request" data-request="${request.id}">取消需求</button>` : ''}${owner && request.status === 'in_progress' ? `<button class="member-cta" data-action="complete-request" data-request="${request.id}">标记已完成</button>` : ''}${!owner && request.offerStatus === 'accepted' && request.status === 'matched' ? `<button class="member-cta" data-action="start-request" data-request="${request.id}">开始服务</button>` : ''}${!owner && request.offerStatus === 'pending' ? `<button class="remove" data-action="withdraw-offer" data-request="${request.id}">撤回申请</button>` : ''}</div></article>`;
  }
  function requestsPage() {
    const owned = data.requests?.owned || [];
    const opportunities = data.requests?.opportunities || [];
    const assigned = data.requests?.assigned || [];
    const add = '<button class="member-cta" data-action="create-request">发布照护需求</button>';
    return `<section class="member-box requests-intro">${title('照护需求',add)}<p>发布喂猫或遛狗需求，让审核通过的附近喂养师申请接单。详细门牌地址请在确认后再沟通。</p></section>
      <section class="member-box request-section"><div class="member-title"><h2>我发布的需求</h2></div>${owned.length ? owned.map(r => requestCard(r)).join('') : '<p class="member-empty-text">还没有发布照护需求。</p>'}</section>
      ${data.requests?.isSitter ? `<section class="member-box request-section"><div class="member-title"><h2>附近可接的需求</h2></div>${opportunities.length ? opportunities.map(r=>requestCard(r,false)).join('') : '<p class="member-empty-text">暂时没有匹配的公开需求。</p>'}</section><section class="member-box request-section"><div class="member-title"><h2>我已确认的服务</h2></div>${assigned.length ? assigned.map(r=>requestCard(r,false)).join('') : '<p class="member-empty-text">还没有已确认的服务。</p>'}</section>` : `<section class="member-box request-section"><p>想在空闲时间接单？先申请成为喂养师，审核通过后可以看到附近需求。</p><a class="member-cta" href="#sitter">申请成为喂养师</a></section>`}`;
  }
  function editRequest() {
    const pets = data.pets || [];
    if (!pets.length) { toast('请先添加宠物档案'); location.hash='#pets'; return; }
    const first = pets[0];
    openEditor('发布照护需求', `<p class="tips">填写到区县或商圈即可，确认接单后再沟通详细地址。</p>
      <label>选择宠物<select name="petId" required>${pets.map(p=>`<option value="${p.id}">${esc(p.name)} · ${species[p.species]}</option>`).join('')}</select></label>
      ${choices('service','服务项目',{cat:'上门喂猫',dog:'上门遛狗'},first.species==='dog'?'dog':'cat')}
      <div class="double">${input('city','服务城市 *',profile().city,'required maxlength="24" placeholder="例如，上海"')}${input('area','区县或商圈 *','','required maxlength="40" placeholder="例如，徐汇区"')}</div>
      <div class="double">${input('date','服务日期 *','',`type="date" required min="${requestDate()}" max="${requestDate(90)}"`)}<label>上门时段 *<select name="slot" required><option>上午</option><option>下午</option><option>晚上</option></select></label></div>
      ${input('budget','预算（元/次）*','50','type="number" required min="1" max="9999" inputmode="numeric"')}
      ${area('note','照护说明','','例如喂食份量、遛狗习惯和注意事项',500)}`,
      '发布需求','requests', fields => ({petId:fields.get('petId'),service:fields.get('service'),city:fields.get('city'),area:fields.get('area'),date:fields.get('date'),slot:fields.get('slot'),budget:Number(fields.get('budget')),note:fields.get('note')}));
    form.elements.petId.onchange = () => { const pet = pets.find(p=>p.id===form.elements.petId.value); form.querySelectorAll('[name=service]').forEach(el => { el.disabled = !((pet.species==='cat' && el.value==='cat') || (pet.species==='dog' && el.value==='dog') || pet.species==='other'); }); };
    form.elements.petId.onchange();
  }
  function offerEditor(request) {
    openEditor('申请接单', `<p class="tips">向宠物家庭介绍你的照护经验，不要填写联系方式或详细住址。</p><p><strong>${esc(request.details.petName)} · ${serviceName[request.details.service]}</strong><br>${esc(request.details.city)} · ${esc(request.details.area)} · ${request.details.date} · ${slotName[request.details.slot]}</p>${area('message','申请留言','','例如你熟悉的宠物类型和照护方式',240,1)}`,
      '提交接单申请','offers', fields => ({requestId:request.id,message:fields.get('message')}));
  }

  function draw() {
    const p = profile();
    sidebar.innerHTML = `<div class="member-avatar">${art(p.avatar)}</div><div><strong>${esc(p.nickname)}</strong>
      <small>账号　${esc(user.username)}</small></div>`;
    body.innerHTML = location.hash === '#pets' ? petList() : location.hash === '#sitter' ? sitter() : location.hash === '#requests' ? requestsPage() : overview();
  }

  async function reload() {
    if (!user || !paths.includes(location.hash)) return;
    const serial = ++revision;
    body.innerHTML = '<p class="member-box" role="status">正在读取资料…</p>';
    try {
      const model = await request('me');
      if (location.hash === '#requests') model.requests = await request('requests');
      if (revision !== serial) return;
      data = model;
      draw();
    } catch (err) {
      if (revision === serial) body.innerHTML = `<div class="member-box"><p role="alert">${esc(err.message)}</p>
        <button class="member-cta" data-action="reload">重新加载</button></div>`;
    }
  }

  function route() {
    const active = Boolean(user && paths.includes(location.hash));
    revision++;
    if (editor.open) editor.close();
    if (panel.open) panel.close();
    root.hidden = !active;
    $('#top').hidden = active;
    document.title = active ? titles[location.hash] + ' · 布丁宠物' : homeTitle;
    document.body.classList.toggle('in-center',active);
    if (!active) {
      sidebar.replaceChildren();
      body.replaceChildren();
      data = null;
      if (location.hash === '#sitters') $('#sitters').scrollIntoView();
      else if (location.hash === '#top') window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    document.querySelectorAll('.member-tabs a').forEach(a => {
      if (a.hash === location.hash) a.setAttribute('aria-current','page');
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
      <p class="auth-hint">修改昵称不会更改登录账号。资料只在个人中心展示。</p>`,
      '保存资料','profile', fields => Object.fromEntries(fields));
  }

  async function thumbnail(file) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
      throw new Error('请选择 10 MB 以内的 JPG、PNG 或 WebP 图片。');
    const image = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      const size = Math.min(image.width,image.height);
      for (const side of [360,280,180]) {
        canvas.width = canvas.height = side;
        context.fillStyle = 'white';
        context.fillRect(0,0,side,side);
        context.drawImage(image,(image.width-size)/2,(image.height-size)/2,size,size,0,0,side,side);
        const jpg = canvas.toDataURL('image/jpeg',0.8);
        if (jpg.length <= 54000) return jpg;
      }
      throw new Error('图片压缩失败，请换一张照片。');
    } finally { image.close(); }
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
      ${input('name','宠物名字 *',pet.name,'required maxlength="20" placeholder="例如，布丁"')}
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
    const d = a?.details || {};
    const p = profile();
    const prices = Object.entries(services).map(([key,service]) =>
      input(key + 'Price',service.name + '（元/次）',d[key + 'Price'],
        'type="number" inputmode="numeric" required min="1" max="999" placeholder="填写报价"')).join('');
    openEditor(a?.status === 'pending' ? '修改喂养师申请' : '申请成为喂养师',`
      <p class="tips">填写可服务的片区即可，请不要填写门牌号、证件号码或联系方式。</p>
      ${input('name','希望大家怎么称呼你 *',d.name || p.nickname,'required maxlength="24"')}
      <div class="double">${input('city','服务城市 *',d.city || p.city,'required maxlength="24" placeholder="上海"')}
        ${input('area','区县或商圈 *',d.area,'required maxlength="40" placeholder="徐汇区"')}</div>
      ${input('radius','服务半径（公里）*',d.radius ?? 3,'type="number" required min="1" max="30" inputmode="numeric"')}
      ${choices('services','服务项目 * · 可多选',{cat:'上门喂猫',dog:'上门遛狗'},d.services || [],true)}
      <div class="double">${prices}</div>
      <p class="auth-hint">每次约 30 分钟。报价为期望服务费，可填 1–999 元整数。</p>
      ${choices('days','可服务日期 * · 可多选',{工作日:'工作日',周末:'周末',节假日:'节假日'},d.days || [],true)}
      ${choices('times','空闲时段 * · 可多选',{上午:'上午',下午:'下午',晚上:'晚上'},d.times || [],true)}
      ${area('experience','养宠或照护经验 *',d.experience,'请用 10–500 字介绍照护经验和擅长的宠物类型',500,10)}
      <label class="agreement"><input type="checkbox" name="agree" required>我确认填写的资料真实，愿意遵守约定、保护宠物和家庭隐私，并同意将此申请交由站点管理员审核。</label>`,
      a?.status === 'pending' ? '更新并重新提交' : '提交申请','application', fields => ({
        id:a?.id, name:fields.get('name'), city:fields.get('city'), area:fields.get('area'),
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
        if (action === 'requests' || action === 'offers' || action.startsWith('requests/') || action.startsWith('offers/')) {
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
  body.addEventListener('click', event => {
    const btn = event.target.closest('[data-action]');
    if (!btn || saving) return;
    const pet = data?.pets[btn.dataset.index];
    switch (btn.dataset.action) {
      case 'reload': return reload();
      case 'favorites': return $('#saved').click();
      case 'profile': return editProfile();
      case 'add': return editPet();
      case 'edit': return editPet(pet);
      case 'apply': return editApplication();
      case 'create-request': return editRequest();
      case 'offer': return offerEditor((data.requests.opportunities || []).find(r => r.id === btn.dataset.request));
      case 'cancel-request': return openEditor('取消照护需求','<p>取消后，正在等待的喂养师申请会失效，之后可以重新发布。</p>','确认取消','requests/cancel',() => ({id:btn.dataset.request}),true);
      case 'withdraw-offer': return openEditor('撤回接单申请','<p>撤回后可以再次申请这个需求。</p>','确认撤回','offers/withdraw',() => ({id:btn.dataset.request}),true);
      case 'start-request': return openEditor('开始服务','<p>确认你已到达并准备开始本次照护服务吗？</p>','确认开始','requests/start',() => ({id:btn.dataset.request}));
      case 'complete-request': return openEditor('完成服务','<p>确认本次照护已经完成吗？完成后双方可以在后续功能中互相评价。</p>','确认完成','requests/complete',() => ({id:btn.dataset.request}));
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
      user = next;
      sidebar.replaceChildren();
      data = null;
      route();
    },
    reload
  };
})();
