const uuid = id => typeof id==='string' && /^[a-f0-9-]{36}$/.test(id);
export async function publicReviews(url,db,reply) {
  const q=url.searchParams, target=q.get('target')||'', kind=q.get('kind')||'';
  const before=Number(q.get('before')||Number.MAX_SAFE_INTEGER);
  if ((target && !uuid(target)) || (kind && !['cat','dog','stay','cafe'].includes(kind)) ||
      !Number.isSafeInteger(before) || before<1) return reply({message:'请检查评价筛选条件。'},400);
  // Explicit projection. No user, booking, order or moderation data leaves this endpoint.
  const {results}=await db.prepare(`SELECT id,kind,title,rating,body,tags FROM shared_reviews
    WHERE status='approved' AND id<? AND (?='' OR target=?) AND (?='' OR kind=?)
    ORDER BY id DESC LIMIT 13`).bind(before,target,target,kind,kind).all();
  return reply({items:results.slice(0,12).map(r=>({...r,tags:JSON.parse(r.tags)})),more:results.length>12});
}

export async function shareReview(db,uid,b,reply) {
  if (!b || b.accountId!==uid) return reply({message:'请刷新并确认当前账号。'},409);
  const care=b.source==='care', key=care?'care_id':'booking_id';
  if ((care ? !Number.isSafeInteger(b.id) : b.source!=='home'||!uuid(b.id)) ||
      !(b.action==='withdraw'||(b.action==='share' && b.consent===true))) {
    return reply({message:'请确认匿名公开评价并检查订单。'},400);
  }
  let result;
  if (b.action==='withdraw') {
    // Authors may withdraw even after the service has closed.
    const owned=care?'SELECT id FROM care_reviews WHERE reviewer_id=?':'SELECT id FROM home_bookings WHERE guest=?';
    result=await db.prepare(`UPDATE review_shares SET status='withdrawn' WHERE ${key}=?
      AND ${key} IN (${owned}) AND status IN ('pending','approved') RETURNING status`).bind(b.id,uid).first();
  } else {
    result=await db.prepare(`INSERT INTO review_shares(${key}) SELECT source_id FROM eligible_reviews
      WHERE source=? AND source_id=? AND author=?
      ON CONFLICT(${key}) DO UPDATE SET status='pending',id=excluded.id,submitted=unixepoch(),reviewed=NULL,reviewer=NULL,reason=''
      WHERE review_shares.status='withdrawn' RETURNING status`).bind(b.source,b.id,uid).first();
  }
  return result ? reply({accountId:uid,...result}) : reply({message:'这条评价暂时无法操作，请检查服务状态或刷新后重试。'},409);
}

export async function moderateShare(db,user,b,reply) {
  const reason=typeof b?.reason==='string'?b.reason.trim():'';
  if (!Number.isSafeInteger(b?.id) || !['approved','rejected'].includes(b.status) ||
    (b.status==='rejected' && reason.length<2) || reason.length>300) return reply({message:'请检查审核结果和原因。'},400);
  if (b.accountId!==user.id) return reply({message:'当前账号已切换，请刷新。'},409);
  const result=await db.prepare(`UPDATE review_shares SET status=?,reviewer=?,reviewed=unixepoch(),reason=?
    WHERE id=? AND (status='pending' OR (status='approved' AND ?='rejected'))
    AND id IN (SELECT id FROM shared_reviews WHERE author<>? AND provider<>?)
    AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?) RETURNING status`)
    .bind(b.status,user.id,b.status==='approved'?'':reason,b.id,b.status,user.id,user.id,user.id,user.startedAt).first();
  return result ? reply({accountId:user.id,...result}) : reply({message:'不能审核自己参与的订单，或评价状态已变化。'},409);
}
