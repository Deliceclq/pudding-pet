'use strict';

(() => {
  const get = id => document.getElementById(id);
  const account = get('account');
  const memberPage = () => ['#new-request','#me','#pets','#requests','#orders','#history','#calendar','#sitter','#notifications','#chat','#referral'].includes(location.hash) ||
    /^#(order|consult|conversation|chat)\/[0-9a-f-]{36}$/.test(location.hash);
  // GitHub Pages 保持访客浏览，登录时转到与接口同源的站点。
  const liveSite = 'https://pudding-pet.pudding-pet.workers.dev/';
  if (location.hostname.endsWith('.github.io') || location.protocol === 'file:') {
    account.removeAttribute('aria-haspopup');
    account.href = liveSite + 'login.html';
    account.setAttribute('aria-label','打开登录页');
    document.querySelectorAll('.member-links a').forEach(a => { a.href = liveSite + a.hash; });
    const forward=()=>{if (memberPage() || location.hash==='#login') location.replace(liveSite+location.hash);};
    window.addEventListener('hashchange',forward);
    forward();
    return;
  }

  const dialog = get('auth');
  const form = get('credentials');
  const input = get('username');
  const password = get('password');
  const confirm = get('confirm-password');
  const submit = get('submit-auth');
  const logout = get('sign-out');
  const reveal = get('reveal');
  const message = get('auth-error');
  const retry = get('retry-auth');
  const buttons = form.querySelectorAll('[data-mode]');
  let channel;
  try {
    if (typeof BroadcastChannel === 'function') channel = new BroadcastChannel('pudding-account');
  } catch { /* 部分内置浏览器限制跨标签通信，切回页面时仍会检查会话。 */ }
  let user = null;
  let mode = 'login';
  let version = 0;
  let busy = false;
  let expiryTimer;
  let offline = false;

  async function api(action, body) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller && setTimeout(() => controller.abort(), 15000);
    let response, data;
    try {
      response = await fetch('/api/' + action, {
        method: body ? 'POST' : 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        signal: controller ? controller.signal : undefined
      });
      data = await response.json();
    } catch {
      throw new Error('暂时连不上账号服务，请切换网络或用手机自带浏览器重试。');
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) throw new Error(data.message || '请求失败，请稍后重试。');
    return data.user;
  }

  function mask() {
    password.type = confirm.type = 'password';
    reveal.setAttribute('aria-pressed', 'false');
    reveal.textContent = '显示';
  }

  function switchMode(next) {
    mode = next;
    const signup = mode === 'register';
    message.textContent = '';
    get('auth-title').textContent = signup ? '注册爪邻里' : '登录爪邻里';
    buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    get('confirm-wrap').hidden = !signup;
    confirm.disabled = !signup;
    confirm.required = signup;
    confirm.value = password.value = '';
    password.autocomplete = signup ? 'new-password' : 'current-password';
    password.placeholder = signup ? '设置 10–128 个字符的密码' : '请输入密码';
    submit.textContent = signup ? '注册并登录' : '登录';
    mask();
  }

  function display() {
    form.hidden = !!user;
    get('auth-offline').hidden = !offline;
    retry.hidden = !offline;
    if (offline) return;
    if (user) {
      if (dialog.open) dialog.close();
    } else {
      switchMode('login');
    }
  }

  function setUser(next) {
    const changed = (user && user.id) !== (next && next.id);
    get('auth-offline').hidden = retry.hidden = true;
    offline = false;
    user = next;
    get('admin-link').hidden = !(user && user.isAdmin);
    account.href = user ? '#me' : './login.html';
    account.querySelector('span').textContent = user ? '个人中心' : '登录';
    account.removeAttribute('aria-haspopup');
    account.setAttribute('aria-label', user ? '个人中心，' + user.username : '登录或注册');
    clearTimeout(expiryTimer);
    if (user) expiryTimer = setTimeout(() => refresh(), Math.max(1000, user.expiresAt * 1000 - Date.now() + 1000));
    if (changed) {
      window.dispatchEvent(new CustomEvent('pudding-account', { detail: (user && user.id) || null }));
      if (dialog.open) display();
      memberCenter.session(user);
    }
  }

  async function refresh() {
    if (busy) return;
    const serial = ++version;
    try {
      const current = await api('session');
      if (serial === version) setUser(current);
    } catch {
      if (serial !== version) return;
      setUser(null);
      offline = true;
      if (dialog.open) display();
    }
  }

  function setBusy(value) {
    busy = value;
    submit.disabled = logout.disabled = input.readOnly = password.readOnly = confirm.readOnly = value;
    buttons.forEach(button => { button.disabled = value; });
    submit.textContent = value ? '请稍候…' : mode === 'register' ? '注册并登录' : '登录';
    logout.textContent = value ? '正在退出…' : '退出当前账号';
  }

  async function change(action, body) {
    if (busy) return;
    ++version;
    setBusy(true);
    message.textContent = '';
    try {
      let next = await api(action, body);
      if (next) {
        const saved = await api('session');
        if (!saved || saved.id !== next.id) {
          throw new Error('请允许本站使用 Cookie 后重新登录。');
        }
        next = saved;
      }
      setUser(next);
      if (!next && memberPage()) location.hash = '#top';
      if (channel) channel.postMessage('changed');
      if (dialog.open) dialog.close();
      toast(next ? (action === 'register' ? '注册成功，已登录' : '登录成功') : '已退出登录');
    } catch (err) {
      if (dialog.open) {
        message.textContent = err.message;
        message.scrollIntoView({block:'nearest'});
      }
      else toast(err.message);
    } finally {
      setBusy(false);
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    const username = input.value.normalize('NFKC').trim();
    if (!/^[A-Za-z0-9_\u4e00-\u9fff]{3,24}$/.test(username)) {
      message.textContent = '账号需为 3–24 个汉字、字母、数字或下划线。';
      input.focus();
      return;
    }
    const length = [...password.value].length;
    if (length < 10 || length > 128 || !password.value.trim()) {
      message.textContent = '密码需为 10–128 个字符，不能全为空格。';
      password.focus();
      return;
    }
    if (mode === 'register' && password.value !== confirm.value) {
      message.textContent = '两次密码不一致，请重新确认。';
      confirm.focus();
      return;
    }
    change(mode, { username, password: password.value });
  };
  buttons.forEach(button => {
    button.onclick = () => {
      if (mode !== button.dataset.mode) switchMode(button.dataset.mode);
    };
  });
  reveal.onclick = () => {
    if (password.type === 'text') return mask();
    password.type = confirm.type = 'text';
    reveal.setAttribute('aria-pressed', 'true');
    reveal.textContent = '隐藏';
  };
  retry.onclick = () => refresh();
  logout.onclick = () => change('logout', {});
  get('auth-close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    form.reset();
    mask();
    message.textContent = '';
    if (!user && memberPage()) location.hash = '#top';
  });
  account.onclick = event => {
    if (!user) return;
    event.preventDefault();
    if (busy) return;
    if (location.hash === '#me') memberCenter.reload();
    else location.hash = '#me';
  };
  if (channel) channel.onmessage = () => refresh();
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  function openRoute() {
    if (location.hash === '#login') {
      try { history.replaceState(null, '', location.pathname + location.search); } catch { /* 内置浏览器可能禁用历史记录写入。 */ }
      if (!document.querySelector('dialog[open]')) account.click();
    } else if (memberPage() && !user && !dialog.open && ready) location.replace('./login.html?next='+encodeURIComponent(location.hash));
  }
  window.addEventListener('pudding-expired', () => {
    setUser(null);
    openRoute();
  });
  window.addEventListener('hashchange', openRoute);
  let ready=false;
  const loginLink = location.hash==='#login';
  if (loginLink) openRoute();
  refresh().then(() => {
    ready=true;
    if (loginLink && user && !location.hash) location.hash = '#me';
    else openRoute();
  });
})();
