// The scheduled worker runs even when neither party has a page open.
export async function sweepDispatch(db) {
  await db.batch([
    db.prepare(`UPDATE care_dispatches SET state='expired' WHERE rowid IN
      (SELECT rowid FROM care_dispatches WHERE source='auto' AND state='waiting' AND sent_at<=unixepoch()-900
        ORDER BY sent_at LIMIT 120) AND state='waiting'`),
    db.prepare(`INSERT INTO member_inbox(account_id,kind,destination,summary)
      SELECT p.owner_id,'dispatch_nudge','#order/'||p.id,
        json_extract(r.details,'$.petName')||' · 发布已超过 30 分钟，可核对上门时段或提高预算'
      FROM dispatch_progress p JOIN care_requests r ON r.id=p.id
      WHERE p.age>=1800 AND p.current_day AND p.applicants=0 AND NOT EXISTS(
        SELECT 1 FROM member_inbox WHERE kind='dispatch_nudge' AND destination='#order/'||p.id)
      ORDER BY p.created_at LIMIT 100 ON CONFLICT DO NOTHING`)
  ]);
}

// Create one actionable reminder for each missed visit. The same slot is
// deduplicated so opening the app or running the cron repeatedly stays quiet.
export async function sweepOverdueCheckins(db) {
  await db.prepare(`
    INSERT INTO member_inbox(account_id,kind,destination,summary,due_at)
    SELECT a.id,'visit_overdue','#order/'||r.id,
      json_extract(r.details,'$.petName')||' · '||v.day||' · '||v.slot||' · 尚未完成服务打卡',unixepoch()
    FROM care_visits v JOIN care_requests r ON r.id=v.request_id
    JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
    JOIN accounts a ON a.id IN (r.owner_id,o.sitter_id)
    LEFT JOIN care_checkins c ON c.request_id=v.request_id AND c.day=v.day AND c.slot=v.slot
    WHERE r.status IN ('matched','in_progress') AND v.day<date('now','+8 hours') AND c.id IS NULL
      AND NOT EXISTS(SELECT 1 FROM member_inbox n WHERE n.account_id=a.id AND n.kind='visit_overdue'
        AND n.destination='#order/'||r.id AND instr(n.summary,v.day)>0 AND instr(n.summary,v.slot)>0)
    LIMIT 200`).run();
}
export async function progress(db,id) {
  const row=await db.prepare(`SELECT invited,viewed,applicants,waiting,current_day AS current,
    age>=1800 AND applicants=0 AND current_day AS delayed FROM dispatch_progress WHERE id=?`).bind(id).first();
  return row||null;
}
export async function adminDispatch(url,db,user,body,reply) {
  const uid=user.id;
  const deny=(message,status=400)=>reply({message},status);
  if(body){
    if(body.accountId!==uid)return deny('账号已切换，请刷新。',409);
    if(![body.id,body.sitterId].every(s=>typeof s==='string'&&/^[0-9a-f-]{36}$/.test(s)))return deny('请选择订单和喂养师。');
    // A staff-assisted invitation is still subject to every automatic matching rule.
    const added=await db.prepare(`INSERT INTO care_dispatches(request_id,sitter_id,source,assisted_by)
      SELECT c.request_id,c.sitter_id,'auto',? FROM auto_dispatch_pool c
      JOIN sitter_applications a ON a.account_id=c.sitter_id JOIN care_requests r ON r.id=c.request_id
      WHERE c.request_id=? AND a.id=? AND ? NOT IN (r.owner_id,c.sitter_id)
      AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
      RETURNING request_id AS id`).bind(uid,body.id,body.sitterId,uid,uid,user.startedAt).first();
    return added?reply({accountId:uid,...added},201):deny('邀请条件已变化、名额已满或本人参与此单，请刷新。',409);
  }
  const q=url.searchParams, target=q.get('id');
  if(target){
    const candidates=await db.prepare(`SELECT a.id,json_extract(a.details,'$.name') AS name,
      json_extract(a.details,'$.area') AS area,json_extract(a.details,'$.'||json_extract(r.details,'$.service')||'Price') AS price
      FROM auto_dispatch_pool c JOIN sitter_applications a ON a.account_id=c.sitter_id
      JOIN care_requests r ON r.id=c.request_id WHERE c.request_id=? AND ? NOT IN (r.owner_id,c.sitter_id)
      ORDER BY price,a.id LIMIT 12`).bind(target,uid).all();
    return reply({accountId:uid,candidates:candidates.results});
  }
  const page=Number(q.get('page')||1), size=12, key=(q.get('q')||'').trim();
  if(!Number.isSafeInteger(page)||page<1||page>100000||key.length>80)return deny('请检查页码和搜索内容。');
  const where=` FROM dispatch_progress p JOIN care_requests r ON r.id=p.id WHERE p.current_day
    AND (?=0 OR (p.age>=1800 AND p.applicants=0))
    AND instr(r.id||' '||json_extract(r.details,'$.city')||json_extract(r.details,'$.area')||json_extract(r.details,'$.petName'),?)>0`;
  const params=[Number(q.get('status')==='pending'),key];
  const [stats,metrics,count,rows]=await db.batch([
    db.prepare(`SELECT (SELECT count(*) FROM accounts) AS users,(SELECT count(*) FROM pets) AS pets,
      (SELECT count(*) FROM sitter_applications WHERE status='pending') AS pending,
      (SELECT count(*) FROM sitter_applications WHERE status='approved') AS approved`),
    db.prepare(`WITH sent AS (SELECT DISTINCT request_id FROM dispatch_receipts WHERE sent_at>=unixepoch()-2592000)
      SELECT count(*) AS dispatched,count(o.id) AS matched,round(avg(max(0,o.updated_at-r.created_at))) AS seconds,
      (SELECT count(*) FROM dispatch_progress WHERE current_day) AS open,
      (SELECT count(*) FROM dispatch_progress WHERE current_day AND applicants=0 AND age>=1800) AS delayed
      FROM sent s JOIN care_requests r ON r.id=s.request_id LEFT JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'`),
    db.prepare('SELECT count(*) AS n'+where).bind(...params),
    db.prepare(`SELECT p.id,p.age,p.invited,p.viewed,p.applicants,p.waiting,json_extract(r.details,'$.petName') AS pet,
      json_extract(r.details,'$.area') AS area,json_extract(r.details,'$.city') AS city,json_extract(r.details,'$.service') AS service,
      json_extract(r.details,'$.date') AS day,json_extract(r.details,'$.slot') AS slot,json_extract(r.details,'$.budget') AS budget,
      json_extract(r.details,'$.urgent') AS urgent,coalesce(json_array_length(r.details,'$.visits'),1) AS visits`
      +where+' ORDER BY (p.applicants=0) DESC,urgent DESC,p.created_at,p.id LIMIT ? OFFSET ?').bind(...params,size,(page-1)*size)
  ]);
  return reply({accountId:uid,stats:stats.results[0],metrics:metrics.results[0],items:rows.results,total:count.results[0].n,page,size});
}
