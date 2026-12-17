// 除了 Worker 的会话校验，写入时再核对一次权限和申请版本。
const size = 12;
const states = ['pending','approved','rejected','withdrawn','all'];
const invalid = message => ({message});

async function review(db, user, body, reply) {
  if (typeof body?.id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.id) ||
      !['approved','rejected'].includes(body.decision) || typeof body.feedback !== 'string') {
    return reply(invalid('请检查申请编号和审核结果。'),400);
  }
  if (body.accountId !== user.id) return reply(invalid('登录账号已变化，请刷新页面。'),409);
  const feedback = body.feedback.trim();
  if (feedback.length > 300 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(feedback) ||
      (body.decision === 'rejected' && !feedback)) {
    return reply(invalid('驳回时请填写原因，审核意见最多 300 字。'),400);
  }
  const result = await db.prepare(`UPDATE sitter_applications
    SET status=?,feedback=?,reviewed_at=unixepoch(),reviewed_by=?
    WHERE id=? AND status='pending' AND account_id<>?
    AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
    RETURNING id,status`).bind(body.decision,feedback,user.id,body.id,user.id,user.id,user.startedAt).first();
  if (!result) return reply(invalid('申请已变更或你无权审核，请刷新后查看。'),409);
  return reply(result);
}

export async function adminRoute(url, db, user, body, reply) {
  const route = url.pathname.slice('/api/admin/'.length);
  if (route === 'review') return review(db,user,body,reply);
  if (!['applications','users','reviews'].includes(route)) return reply(invalid('接口不存在。'),404);
  const q = (url.searchParams.get('q') || '').trim();
  const status = url.searchParams.get('status') || 'pending';
  const page = Number(url.searchParams.get('page') || 1);
  if (!states.includes(status) || !Number.isSafeInteger(page) || page<1 || page>1000000 || q.length>60) {
    return reply(invalid('筛选条件无效。'),400);
  }
  const params = [];
  const where = [];
  let fields, from, order, search;
  if (route === 'applications') {
    fields = `s.id,a.display_name AS username,s.status,s.details,s.submitted_at AS submittedAt,
      s.reviewed_at AS reviewedAt,s.feedback,r.display_name AS reviewer`;
    from = `sitter_applications s JOIN accounts a ON s.account_id=a.id
      LEFT JOIN accounts r ON r.id=s.reviewed_by`;
    order = status==='pending' ? 's.submitted_at,s.id' : 's.submitted_at DESC,s.id';
    search = ['a.username',"json_extract(s.details,'$.name')","json_extract(s.details,'$.city')","json_extract(s.details,'$.area')"];
    if (status !== 'all') { where.push('s.status=?'); params.push(status); }
  } else if (route === 'users') {
    fields = `a.display_name AS username,a.created_at AS createdAt,p.nickname,
      s.status,(SELECT COUNT(*) FROM pets WHERE account_id=a.id) AS pets,
      EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=a.id) AS isAdmin`;
    from = `accounts a LEFT JOIN member_profiles p ON p.account_id=a.id
      LEFT JOIN sitter_applications s ON s.account_id=a.id`;
    order = 'a.created_at DESC,a.id';
    search = ['a.username','p.nickname'];
  } else {
    fields = `h.application_id AS id,a.display_name AS username,r.display_name AS reviewer,
      h.reviewed_at AS reviewedAt,h.decision AS status,h.feedback`;
    from = `admin_reviews h JOIN accounts a ON h.applicant_id=a.id LEFT JOIN accounts r ON h.reviewer_id=r.id`;
    order = 'h.reviewed_at DESC,h.application_id';
    search = ['a.username','r.username'];
  }
  if (q) {
    where.push('(' + search.map(col => 'instr(lower('+col+'),lower(?))>0').join(' OR ') + ')');
    params.push(...search.map(()=>q));
  }
  const source = ' FROM ' + from + (where.length ? ' WHERE ' + where.join(' AND ') : '');
  const [stats,count,items] = await db.batch([
    db.prepare(`SELECT (SELECT COUNT(*) FROM accounts) AS users,(SELECT COUNT(*) FROM pets) AS pets,
      (SELECT COUNT(*) FROM sitter_applications WHERE status='pending') AS pending,
      (SELECT COUNT(*) FROM sitter_applications WHERE status='approved') AS approved`),
    db.prepare('SELECT COUNT(*) AS total'+source).bind(...params),
    db.prepare('SELECT '+fields+source+' ORDER BY '+order+' LIMIT ? OFFSET ?').bind(...params,size,(page-1)*size)
  ]);
  return reply({accountId:user.id, stats:stats.results[0],total:count.results[0].total,page,size,
    items:items.results.map(row => route==='applications' ? {...row,details:JSON.parse(row.details)} : row)});
}
