// Only a private service binding can attest to a result. No browser callback is trusted.
function config(env) {
  const {IDENTITY_PROVIDER:service,IDENTITY_NAME:name,IDENTITY_ORIGIN:origin,
    IDENTITY_NOTICE:notice,IDENTITY_VERSION:version}=env;
  if (!service?.fetch || !name?.trim() || !version?.trim()) return null;
  try {
    const site=new URL(origin), terms=new URL(notice);
    if (site.protocol!=='https:' || site.origin!==origin || terms.protocol!=='https:' || terms.origin!==origin ||
        terms.username || terms.password) return null;
    return {service,name,origin,notice:terms.href,version};
  } catch { return null; }
}

const latest=(db,uid)=>db.prepare(`SELECT id,provider,consent_version,status,expires_at AS expires,
    expires_at<=unixepoch() AS elapsed FROM online_identity_flows
    WHERE account_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1`).bind(uid).first();

export async function onlineState(env,uid) {
  const c=config(env), row=await latest(env.DB,uid);
  if (row?.status==='verified') return {status:'verified',provider:row.provider};
  if (!c) return {status:'unavailable'};
  const info={provider:c.name,notice:c.notice,version:c.version};
  if (!row) return {...info,status:'ready'};
  if (row.elapsed || row.provider!==c.name || row.consent_version!==c.version) return {...info,status:'expired'};
  return {...info,status:row.status,...(row.status==='pending'?{flowId:row.id,expires:row.expires}:{})};
}

async function adapter(c,action,flowId) {
  const r=await c.service.fetch('https://identity.internal/'+action,{
    method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
    signal:AbortSignal.timeout(10000),body:JSON.stringify({flowId,version:c.version})
  });
  if (!r.ok) throw new Error();
  const data=await r.json();
  if (data?.flowId!==flowId) throw new Error();
  return data;
}

export async function onlineAction(env,uid,b,reply) {
  const db=env.DB,c=config(env);
  const fail=(message,status=409)=>reply({message},status);
  const changed=()=>fail('核验进度已更新，请刷新页面。');
  const retry=()=>fail('暂时无法连接核验服务，请稍后重试。',502);
  if (!c) return fail('线上核验待开通。',503);
  if (b.action==='online-start') {
    if (b.consent!==true || b.version!==c.version || b.provider!==c.name)
      return fail('请阅读并单独同意最新的核验说明。',400);
    const id=crypto.randomUUID();
    const [,insert]=await db.batch([
      db.prepare(`UPDATE online_identity_flows SET status='expired',updated_at=unixepoch()
        WHERE account_id=? AND status IN ('starting','pending')
        AND (expires_at<=unixepoch() OR provider<>? OR consent_version<>?)`).bind(uid,c.name,c.version),
      db.prepare(`INSERT OR IGNORE INTO online_identity_flows(id,account_id,provider,consent_version,status,expires_at)
        VALUES(?,?,?,?,'starting',unixepoch()+30) RETURNING id`).bind(id,uid,c.name,c.version)
    ]);
    if (!insert.results.length) return changed();
    let link;
    try {
      const result=await adapter(c,'start',id);
      link=new URL(result.url);
      if (link.protocol!=='https:' || link.origin!==c.origin || link.username || link.password) throw new Error();
    } catch {
      await db.prepare(`UPDATE online_identity_flows SET status='failed',updated_at=unixepoch()
        WHERE id=? AND status='starting'`).bind(id).run();
      return retry();
    }
    const started=await db.prepare(`UPDATE online_identity_flows SET status='pending',
      updated_at=unixepoch(),expires_at=unixepoch()+900 WHERE id=? AND account_id=?
      AND status='starting' AND expires_at>unixepoch() RETURNING id`).bind(id,uid).first();
    return started?reply({accountId:uid,url:link.href}):changed();
  }
  const row=await latest(db,uid);
  if (!row || row.id!==b.flowId || row.elapsed || row.provider!==c.name ||
      row.consent_version!==c.version || row.status!=='pending') return changed();
  let status;
  try {
    ({status}=await adapter(c,'result',row.id));
    if (!['verified','failed','pending'].includes(status)) throw new Error();
  } catch { return retry(); }
  const saved=await db.prepare(`UPDATE online_identity_flows SET status=?,updated_at=unixepoch()
    WHERE id=? AND account_id=? AND status='pending' AND expires_at>unixepoch() RETURNING status`)
    .bind(status,row.id,uid).first();
  return saved?reply({accountId:uid,status:saved.status}):changed();
}
