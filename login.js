'use strict';
(() => {
  const get = id => document.getElementById(id);
  const form = get('login-form'), username = get('login-username'), password = get('login-password');
  const confirm = get('login-confirm'), confirmWrap = get('login-confirm-wrap');
  const title = get('login-title'), submit = get('login-submit'), error = get('login-error');
  const reveal = get('login-reveal'), tabs = [...document.querySelectorAll('[data-mode]')];
  const params = new URLSearchParams(location.search);
  const referralCode = (params.get('ref') || '').trim().toUpperCase();
  const next = (() => {
    const value = params.get('next') || '#me';
    return /^#[a-z][a-z0-9/_-]*$/i.test(value) ? value : '#me';
  })();
  const destination = (params.get('page')==='homes' ? './homes.html' : './') + next;
  let mode = 'login', busy = false;
  const setError = message => { error.textContent = message || ''; if (message) error.scrollIntoView({block:'nearest'}); };
  const setMode = value => {
    mode = value;
    const register = mode === 'register';
    title.textContent = register ? '注册爪邻里' : '登录爪邻里';
    submit.textContent = register ? '注册并登录' : '登录';
    confirmWrap.hidden = !register;
    confirm.disabled = !register;
    confirm.required = register;
    password.autocomplete = register ? 'new-password' : 'current-password';
    password.placeholder = register ? '设置 10–128 个字符的密码' : '请输入密码';
    tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.mode === mode)));
    setError('');
  };
  const setBusy = value => {
    busy = value;
    [username,password,confirm,submit,...tabs].forEach(element => { element.disabled = value || (element === confirm && mode !== 'register'); });
    submit.textContent = value ? '请稍候…' : mode === 'register' ? '注册并登录' : '登录';
  };
  async function api(path, body) {
    const response = await fetch('/api/' + path, {
      method: body ? 'POST' : 'GET', credentials:'same-origin', cache:'no-store',
      headers: body ? {'Content-Type':'application/json'} : {}, body: body ? JSON.stringify(body) : undefined
    });
    let result = {};
    try { result = await response.json(); } catch { /* handled below */ }
    if (!response.ok) throw new Error(result.message || '请求失败，请稍后重试。');
    return result.user;
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const name = username.value.normalize('NFKC').trim(), secret = password.value;
    if (!/^[A-Za-z0-9_\u4e00-\u9fff]{3,24}$/.test(name)) return setError('账号需为 3–24 个汉字、字母、数字或下划线。');
    if ([...secret].length < 10 || [...secret].length > 128 || !secret.trim()) return setError('密码需为 10–128 个字符，不能全为空格。');
    if (mode === 'register' && secret !== confirm.value) return setError('两次密码不一致，请重新确认。');
    setBusy(true); setError('');
    try {
      await api(mode, {username:name, password:secret, ...(mode==='register' && /^[A-Z0-9]{6,16}$/.test(referralCode) ? {referralCode} : {})});
      const session = await api('session');
      if (!session) throw new Error('登录成功但 Cookie 未保存，请允许本站使用 Cookie 后重试。');
      location.replace(destination);
    } catch (reason) {
      setError(reason.message || '暂时连不上账号服务，请切换网络后重试。');
      setBusy(false);
    }
  });
  tabs.forEach(tab => tab.addEventListener('click', () => { if (!busy) setMode(tab.dataset.mode); }));
  reveal.addEventListener('click', () => {
    const visible = password.type === 'text';
    password.type = visible ? 'password' : 'text';
    confirm.type = visible ? 'password' : 'text';
    reveal.textContent = visible ? '显示' : '隐藏';
    reveal.setAttribute('aria-pressed', String(!visible));
  });
  api('session').then(user => { if (user) location.replace(destination); }).catch(() => {});
  username.focus();
})();
