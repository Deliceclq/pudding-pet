import { adminDispatch } from './dispatch.mjs';
import { creditStats } from './credit.mjs';
// 除了 Worker 的会话校验，写入时再核对一次权限和申请版本。
const size = 12;
const states = ['pending','approved','rejected','withdrawn','all'];
const reportStates = ['open','resolved','rejected','all'];
const eventStates = ['cancelled','reschedule_requested','reschedule_accepted','reschedule_rejected','no_show','all'];
const exceptionTypes = ['overdue_checkin','report','reschedule','no_show','all'];
const invalid = message => ({message});

function text(value, max, label, min = 0) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length < min || result.length > max || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(result)) return null;
  return result;
}

async function handleReport(db, user, body, reply) {
  if (!Number.isSafeInteger(body?.id) || !reportStates.includes(body.status) || body.status === 'all') return reply(invalid('请检查举报编号和处理结果。'),400);
  const note = text(body.note,500,'处理备注');
  if (note === null) return reply(invalid('请检查处理备注。'),400);
  if (body.accountId !== user.id) return reply(invalid('登录账号已变化，请刷新页面。'),409);
  const result = await db.prepare(`UPDATE care_reports SET status=?,admin_note=?,handled_by=?,handled_at=unixepoch()
    WHERE id=? AND status='open' AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
    AND (pet_alert IS NULL OR NOT EXISTS (
      SELECT 1 FROM care_requests req LEFT JOIN care_offers o ON o.request_id=req.id AND o.status='accepted'
      WHERE req.id=care_reports.request_id AND ? IN (req.owner_id,o.sitter_id)))
    RETURNING id,status,admin_note AS note,handled_at AS handledAt`).bind(body.status,note,user.id,body.id,user.id,user.startedAt,user.id).first();
  return result ? reply({accountId:user.id,report:result}) : reply(invalid('举报已处理或你无权处理，请刷新后查看。'),409);
}

async function moderateReview(db, user, body, reply) {
  if (!Number.isSafeInteger(body?.id) || typeof body.hidden !== 'boolean') return reply(invalid('请检查评价编号和处理结果。'),400);
  const reason = text(body.reason,300,'隐藏原因',body.hidden ? 2 : 0);
  if (reason === null) return reply(invalid('请填写隐藏原因，最多 300 字。'),400);
  if (body.accountId !== user.id) return reply(invalid('登录账号已变化，请刷新页面。'),409);
  const result = await db.prepare(`UPDATE care_reviews SET hidden_at=CASE WHEN ?=1 THEN unixepoch() ELSE NULL END,
      hidden_by=CASE WHEN ?=1 THEN ? ELSE NULL END,hide_reason=CASE WHEN ?=1 THEN ? ELSE '' END
    WHERE id=? AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
    RETURNING id,hidden_at AS hiddenAt,hide_reason AS reason`).bind(body.hidden?1:0,body.hidden?1:0,user.id,body.hidden?1:0,reason,body.id,user.id,user.startedAt).first();
  return result ? reply({accountId:user.id,review:result}) : reply(invalid('评价不存在或你无权处理。'),409);
}

async function reviewCredit(db, user, body, reply) {
  if (!Number.isSafeInteger(body?.id) || !Number.isSafeInteger(body.version) || body.version<0 ||
      !['count','exclude'].includes(body.decision)) return reply(invalid('请检查信用记录和处理结果。'),400);
  const note = text(body.note,300,'核实说明',2);
  if (!note) return reply(invalid('请填写 2 至 300 字的核实说明。'),400);
  if (body.accountId!==user.id) return reply(invalid('登录账号已变化，请刷新页面。'),409);
  const result = await db.prepare(`INSERT INTO care_credit_reviews(event_id,decision,note,reviewed_by)
    SELECT event_id,?,?,? FROM care_credit_cases
    WHERE event_id=? AND COALESCE(review_id,0)=? AND COALESCE(decision,'')<>?
      AND owner_id<>? AND sitter_id<>?
      AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
    RETURNING id,decision,reviewed_at AS reviewedAt`).bind(body.decision,note,user.id,body.id,body.version,
      body.decision,user.id,user.id,user.id,user.startedAt).first();
  return result ? reply({accountId:user.id,review:result}) :
    reply(invalid('记录已更新或无法处理，请刷新后查看。'),409);
}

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
  if(route==='dispatch')return adminDispatch(url,db,user,body,reply);
  if (route==='coupons') {
    if (body) {
      if (body.accountId!==user.id || !['create','pause','active'].includes(body.action)) return reply(invalid('请检查优惠券操作。'),400);
      if (body.action==='create') {
        const code=text(body.code,32,'优惠码',3)?.toUpperCase(), title=text(body.title,60,'标题',1);
        const kind=['fixed','percent'].includes(body.kind)?body.kind:null, value=Number(body.value);
        if (!code || !kind || !Number.isSafeInteger(value) || value<1 || (kind==='percent'&&value>90)) return reply(invalid('请检查优惠券参数。'),400);
        const min=Number.isSafeInteger(body.minAmountCents)&&body.minAmountCents>=0?body.minAmountCents:0;
        const end=body.endsAt==null?null:Number(body.endsAt);
        const row=await db.prepare(`INSERT INTO coupons(code,title,kind,value,min_amount_cents,ends_at) VALUES(?,?,?,?,?,?) RETURNING id,code,title,kind,value,min_amount_cents AS minAmountCents,status`).bind(code,title,kind,value,min,end).first();
        return row?reply({accountId:user.id,coupon:row},201):reply(invalid('优惠码已存在。'),409);
      }
      const id=Number(body.id); if(!Number.isSafeInteger(id)||id<1)return reply(invalid('请检查优惠券编号。'),400);
      const row=await db.prepare('UPDATE coupons SET status=? WHERE id=? RETURNING id,status').bind(body.action==='pause'?'paused':'active',id).first();
      return row?reply({accountId:user.id,coupon:row}):reply(invalid('优惠券不存在。'),404);
    }
    const rows=await db.prepare(`SELECT c.id,c.code,c.title,c.kind,c.value,c.min_amount_cents AS minAmountCents,c.status,c.starts_at AS startsAt,c.ends_at AS endsAt,(SELECT COUNT(*) FROM coupon_claims x WHERE x.coupon_id=c.id) AS claimed FROM coupons c ORDER BY c.created_at DESC LIMIT 200`).all();
    return reply({accountId:user.id,stats:{pending:0,approved:0,users:0,pets:0},size:200,page:1,items:rows.results,total:rows.results.length});
  }
  if (route === 'settlements') {
    if (body) {
      if (body.accountId!==user.id || !Number.isSafeInteger(body.id) || !['care','home'].includes(body.kind) ||
          !['approved','held'].includes(body.decision)) return reply(invalid('请检查结算处理参数。'),400);
      const table=body.kind==='home'?'stay_settlements':'care_settlements';
      const result=await db.prepare(`UPDATE ${table} SET status=?,note=?,reviewed_by=?,reviewed_at=unixepoch()
        WHERE id=? AND status IN ('pending','held') AND status<>?
          AND EXISTS(SELECT 1 FROM service_ledger s WHERE s.kind=? AND s.id=${table}.id
            AND s.status IN ('pending','held') AND s.gross_cents>0 AND ? NOT IN (s.earner,s.payer))
          AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
        RETURNING id,status`).bind(body.decision,text(body.note,300,'处理说明')??'',user.id,body.id,
          body.decision,body.kind,user.id,user.id,user.startedAt).first();
      return result ? reply({accountId:user.id,settlement:result}) : reply(invalid('请核对支付及退款状态，参与人不能自审。'),409);
    }
    const status=url.searchParams.get('status')||'all';
    if (!['all','pending','approved','held','paid','cancelled','refunding','unpaid'].includes(status)) return reply(invalid('状态筛选无效。'),400);
    const rows=await db.prepare(`SELECT s.id,s.kind,s.request_id AS requestId,s.gross_cents AS grossCents,
      s.platform_fee_cents AS platformFeeCents,s.sitter_cents AS sitterCents,s.status,s.created_at AS createdAt,
      s.reviewed_at AS reviewedAt,s.paid_at AS paidAt,s.note,owner.display_name AS owner,sitter.display_name AS sitter,
      s.pet_name AS petName,s.service_label AS service,s.service_date AS serviceDate,? IN (s.earner,s.payer) AS participant
      FROM service_ledger s JOIN accounts owner ON owner.id=s.payer JOIN accounts sitter ON sitter.id=s.earner
      WHERE ?='all' OR s.status=? ORDER BY s.created_at DESC,s.id DESC LIMIT 200`).bind(user.id,status,status).all();
    return reply({accountId:user.id,items:rows.results,total:rows.results.length});
  }
  if (route === 'withdrawals') {
    try {
      if (body) {
        if (body.accountId!==user.id || !Number.isSafeInteger(body.id) || !['approved','rejected','paid','cancelled'].includes(body.decision)) return reply(invalid('请检查提现处理参数。'),400);
        const note=text(body.note,300,'处理说明') ?? '';
        const result=await db.prepare(`UPDATE sitter_withdrawals SET status=?,note=?,reviewed_by=?,reviewed_at=unixepoch(),paid_at=CASE WHEN ?='paid' THEN unixepoch() ELSE paid_at END
          WHERE id=? AND account_id<>? AND status IN ('pending','approved')
          AND (? IN ('rejected','cancelled') OR (status=? AND EXISTS(
            SELECT 1 FROM service_balances b WHERE b.account_id=sitter_withdrawals.account_id AND b.available>=0)))
          AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
          RETURNING id,status,amount_cents AS amountCents`).bind(body.decision,note,user.id,body.decision,body.id,user.id,
            body.decision,body.decision==='paid'?'approved':'pending',user.id,user.startedAt).first();
        return result ? reply({accountId:user.id,withdrawal:result}) : reply(invalid('提现申请已变化或无权处理。'),409);
      }
      const status=url.searchParams.get('status')||'pending';
      if (!['all','pending','approved','paid','rejected','cancelled'].includes(status)) return reply(invalid('状态筛选无效。'),400);
      const rows=await db.prepare(`SELECT w.id,w.account_id AS accountId,a.display_name AS username,w.amount_cents AS amountCents,w.status,w.note,
        w.created_at AS createdAt,w.reviewed_at AS reviewedAt,w.paid_at AS paidAt
        FROM sitter_withdrawals w JOIN accounts a ON a.id=w.account_id
        ${status==='all'?'':'WHERE w.status=?'} ORDER BY w.created_at DESC LIMIT 200`).bind(...(status==='all'?[]:[status])).all();
      return reply({accountId:user.id,items:rows.results,total:rows.results.length});
    } catch (error) { if (String(error.message).includes('no such table')) return reply({accountId:user.id,items:[],total:0}); throw error; }
  }
  if (route === 'restriction') {
    if (!body || body.accountId!==user.id || typeof body.target!=='string' || !['block','revoke'].includes(body.action)) return reply(invalid('请检查账号限制参数。'),400);
    const target=await db.prepare('SELECT id FROM accounts WHERE username=? OR id=?').bind(body.target,body.target).first();
    if (!target) return reply(invalid('账号不存在。'),404);
    if (target.id===user.id) return reply(invalid('不能限制当前管理员账号。'),409);
    try {
      if (body.action==='revoke') {
        await db.prepare("UPDATE account_restrictions SET status='revoked',updated_at=unixepoch() WHERE account_id=? AND status='active'").bind(target.id).run();
      } else {
        const reason=text(body.reason,300,'限制原因',2);
        await db.prepare(`INSERT INTO account_restrictions(account_id,status,reason,expires_at,created_by)
          VALUES(?,'active',?,?,?) ON CONFLICT(account_id) DO UPDATE SET status='active',reason=excluded.reason,expires_at=excluded.expires_at,created_by=excluded.created_by,updated_at=unixepoch()`)
          .bind(target.id,reason,Number.isSafeInteger(body.expiresAt)?body.expiresAt:null,user.id).run();
      }
      return reply({accountId:user.id,accountIdTarget:target.id,action:body.action});
    } catch (error) { if (String(error.message).includes('no such table')) return reply(invalid('请先完成数据库迁移。'),503); throw error; }
  }
  if (route === 'dashboard') {
    const [accounts, pets, care, homes, careServices, publicReviews, ratings, cities, overdueCheckins, openReports, pendingReschedules, noShowEvents] = await db.batch([
      db.prepare('SELECT COUNT(*) AS total FROM accounts'),
      db.prepare('SELECT COUNT(*) AS total FROM pets'),
      db.prepare(`SELECT COUNT(*) AS total,
        COUNT(CASE WHEN status='open' THEN 1 END) AS open,
        COUNT(CASE WHEN status IN ('matched','in_progress') THEN 1 END) AS active,
        COUNT(CASE WHEN status='completed' THEN 1 END) AS completed,
        COUNT(CASE WHEN status='cancelled' THEN 1 END) AS cancelled
        FROM care_requests`),
      db.prepare(`SELECT COUNT(*) AS total,
        COUNT(CASE WHEN status='pending' THEN 1 END) AS pending,
        COUNT(CASE WHEN status='confirmed' THEN 1 END) AS confirmed,
        COUNT(CASE WHEN status='completed' THEN 1 END) AS completed,
        COUNT(CASE WHEN status='cancelled' THEN 1 END) AS cancelled
        FROM home_bookings`),
      db.prepare(`SELECT json_extract(details,'$.service') AS service,COUNT(*) AS total
        FROM care_requests WHERE status='completed' GROUP BY service`),
      db.prepare("SELECT COUNT(*) AS total FROM shared_reviews WHERE status='approved'"),
      db.prepare(`SELECT COUNT(*) AS total,ROUND(AVG(rating),2) AS average
        FROM care_reviews WHERE hidden_at IS NULL`),
      db.prepare(`SELECT city,COUNT(*) AS total FROM (
        SELECT json_extract(details,'$.city') AS city FROM care_requests
        UNION ALL SELECT json_extract(details,'$.city') AS city FROM home_bookings
      ) WHERE city IS NOT NULL AND city<>'' GROUP BY city ORDER BY total DESC,city LIMIT 5`)
      ,db.prepare(`SELECT COUNT(*) AS total
        FROM care_visits v
        JOIN care_requests r ON r.id=v.request_id
        JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
        LEFT JOIN care_checkins c ON c.request_id=v.request_id AND c.day=v.day AND c.slot=v.slot
        WHERE r.status IN ('matched','in_progress')
          AND v.day<date('now','+8 hours') AND c.id IS NULL`)
      ,db.prepare("SELECT COUNT(*) AS total FROM care_reports WHERE status='open'")
      ,db.prepare("SELECT COUNT(*) AS total FROM care_reschedules WHERE status='pending'")
      ,db.prepare("SELECT COUNT(*) AS total FROM care_order_events WHERE kind='no_show'")
    ]);
    const careRow=care.results[0]||{}, homeRow=homes.results[0]||{};
    const orderTotal=Number(careRow.total||0)+Number(homeRow.total||0);
    const completed=Number(careRow.completed||0)+Number(homeRow.completed||0);
    const serviceCounts=Object.fromEntries((careServices.results||[]).map(row=>[row.service,Number(row.total||0)]));
    return reply({accountId:user.id,stats:{
      users:Number(accounts.results[0]?.total||0), pets:Number(pets.results[0]?.total||0),
      orders:orderTotal, openOrders:Number(careRow.open||0), activeOrders:Number(careRow.active||0)+Number(homeRow.confirmed||0),
      completedOrders:completed, cancelledOrders:Number(careRow.cancelled||0)+Number(homeRow.cancelled||0),
      completionRate:orderTotal?Math.round(completed/orderTotal*100):0, catOrders:serviceCounts.cat||0, dogOrders:serviceCounts.dog||0,
      pendingBookings:Number(homeRow.pending||0), approvedReviews:Number(publicReviews.results[0]?.total||0),
      reviewCount:Number(ratings.results[0]?.total||0), averageRating:ratings.results[0]?.average==null?null:Number(ratings.results[0].average),
      overdueCheckins:Number(overdueCheckins.results[0]?.total||0), openReports:Number(openReports.results[0]?.total||0),
      pendingReschedules:Number(pendingReschedules.results[0]?.total||0), noShowEvents:Number(noShowEvents.results[0]?.total||0)
    },cities:cities.results||[]});
  }
  if (route === 'order-exceptions') {
    const type = url.searchParams.get('type') || 'all';
    const q = (url.searchParams.get('q') || '').trim();
    const page = Number(url.searchParams.get('page') || 1);
    if (!exceptionTypes.includes(type) || !Number.isSafeInteger(page) || page<1 || page>1000000 || q.length>60) {
      return reply(invalid('筛选条件无效。'),400);
    }
    const queries=[];
    if (type==='all'||type==='overdue_checkin') queries.push(db.prepare(`
      SELECT 'overdue_checkin' AS anomalyType,NULL AS id,v.request_id AS requestId,
        json_extract(r.details,'$.petName') AS petName,json_extract(r.details,'$.service') AS service,
        v.day AS serviceDate,v.slot,owner.display_name AS owner,sitter.display_name AS sitter,
        '' AS actor,'该服务时段尚未完成打卡' AS body,v.day||' · '||v.slot AS extra,
        unixepoch(v.day) AS createdAt,'open' AS status,'' AS category,'' AS adminNote,
        NULL AS creditEvent,NULL AS decision,0 AS version,'' AS creditNote,NULL AS reviewedAt,'' AS reviewer,0 AS canReviewCredit
      FROM care_visits v JOIN care_requests r ON r.id=v.request_id
        JOIN accounts owner ON owner.id=r.owner_id
        JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
        JOIN accounts sitter ON sitter.id=o.sitter_id
        LEFT JOIN care_checkins c ON c.request_id=v.request_id AND c.day=v.day AND c.slot=v.slot
      WHERE r.status IN ('matched','in_progress') AND v.day<date('now','+8 hours') AND c.id IS NULL
      ORDER BY v.day ASC,v.slot LIMIT 300`));
    if (type==='all'||type==='report') queries.push(db.prepare(`
      SELECT 'report' AS anomalyType,r.id,r.request_id AS requestId,
        json_extract(req.details,'$.petName') AS petName,json_extract(req.details,'$.service') AS service,
        json_extract(req.details,'$.date') AS serviceDate,json_extract(req.details,'$.slot') AS slot,
        owner.display_name AS owner,sitter.display_name AS sitter,reporter.display_name AS actor,
        r.pet_alert AS petAlert,r.body,r.category AS extra,r.created_at AS createdAt,r.status,r.category,r.admin_note AS adminNote,
        NULL AS creditEvent,NULL AS decision,0 AS version,'' AS creditNote,NULL AS reviewedAt,'' AS reviewer,0 AS canReviewCredit
      FROM care_reports r JOIN care_requests req ON req.id=r.request_id
        JOIN accounts owner ON owner.id=req.owner_id JOIN accounts reporter ON reporter.id=r.reporter_id
        LEFT JOIN care_offers o ON o.request_id=req.id AND o.status='accepted'
        LEFT JOIN accounts sitter ON sitter.id=o.sitter_id
      WHERE r.status='open' ORDER BY r.created_at DESC,r.id DESC LIMIT 300`));
    if (type==='all'||type==='reschedule') queries.push(db.prepare(`
      SELECT 'reschedule' AS anomalyType,s.id,s.request_id AS requestId,
        json_extract(req.details,'$.petName') AS petName,json_extract(req.details,'$.service') AS service,
        s.old_date AS serviceDate,s.old_slot AS slot,owner.display_name AS owner,sitter.display_name AS sitter,
        proposer.display_name AS actor,s.note AS body,s.new_date||' · '||s.new_slot AS extra,
        s.created_at AS createdAt,s.status,'' AS category,'' AS adminNote,
        NULL AS creditEvent,NULL AS decision,0 AS version,'' AS creditNote,NULL AS reviewedAt,'' AS reviewer,0 AS canReviewCredit
      FROM care_reschedules s JOIN care_requests req ON req.id=s.request_id
        JOIN accounts owner ON owner.id=req.owner_id JOIN accounts proposer ON proposer.id=s.proposer_id
        LEFT JOIN care_offers o ON o.request_id=req.id AND o.status='accepted'
        LEFT JOIN accounts sitter ON sitter.id=o.sitter_id
      WHERE s.status='pending' ORDER BY s.created_at DESC,s.id DESC LIMIT 300`));
    if (type==='all'||type==='no_show') queries.push(db.prepare(`
      SELECT 'no_show' AS anomalyType,e.id,e.request_id AS requestId,
        json_extract(req.details,'$.petName') AS petName,json_extract(req.details,'$.service') AS service,
        json_extract(req.details,'$.date') AS serviceDate,json_extract(req.details,'$.slot') AS slot,
        owner.display_name AS owner,sitter.display_name AS sitter,actor.display_name AS actor,e.body,
        '' AS extra,e.created_at AS createdAt,'open' AS status,'' AS category,'' AS adminNote,
        c.event_id AS creditEvent,c.decision,COALESCE(c.review_id,0) AS version,c.note AS creditNote,
        c.reviewed_at AS reviewedAt,reviewer.display_name AS reviewer,
        CASE WHEN c.event_id IS NOT NULL AND c.sitter_id<>? AND c.owner_id<>? THEN 1 ELSE 0 END AS canReviewCredit
      FROM care_order_events e JOIN care_requests req ON req.id=e.request_id
        JOIN accounts owner ON owner.id=req.owner_id JOIN accounts actor ON actor.id=e.actor_id
        LEFT JOIN care_offers o ON o.request_id=req.id AND o.status='accepted'
        LEFT JOIN accounts sitter ON sitter.id=o.sitter_id
        LEFT JOIN care_credit_cases c ON c.event_id=e.id
        LEFT JOIN accounts reviewer ON reviewer.id=c.reviewed_by
      WHERE e.kind='no_show' ORDER BY e.created_at DESC,e.id DESC LIMIT 300`).bind(user.id,user.id));
    const batches=await db.batch(queries);
    let all=batches.flatMap(batch=>batch.results||[]);
    if(q){const needle=q.toLowerCase();all=all.filter(row=>[row.requestId,row.petName,row.owner,row.sitter,row.actor,row.body,row.extra,row.category].some(value=>String(value||'').toLowerCase().includes(needle)));}
    all.sort((a,b)=>Number(b.createdAt||0)-Number(a.createdAt||0)||String(b.id||'').localeCompare(String(a.id||'')));
    const size=12, total=all.length;
    return reply({accountId:user.id,stats:{pending:0,approved:0,users:0,pets:0},total,page,size,items:all.slice((page-1)*size,page*size)});
  }
  if (route === 'credit-review') return reviewCredit(db,user,body,reply);
  if (route === 'review') return review(db,user,body,reply);
  if (route === 'report') return handleReport(db,user,body,reply);
  if (route === 'review-moderate') return moderateReview(db,user,body,reply);
  if (route === 'referral-review') {
    if (body?.accountId !== user.id || !['approved','rejected','paid'].includes(body.decision) || !Number.isSafeInteger(body.id)) return reply(invalid('请检查推荐审核参数。'),400);
    const note=text(body.note,300,'处理说明') ?? '';
    const result=body.decision==='paid'
      ? await db.prepare(`UPDATE referral_rewards SET status='paid',reviewed_at=unixepoch(),reviewed_by=?,note=?
          WHERE id=? AND status='approved' AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
          RETURNING id,status`).bind(user.id,note,body.id,user.id,user.startedAt).first()
      : await db.prepare(`UPDATE referral_rewards SET status=?,reviewed_at=unixepoch(),reviewed_by=?,note=?
          WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
          RETURNING id,status`).bind(body.decision,user.id,note,body.id,user.id,user.startedAt).first();
    return result ? reply({accountId:user.id,reward:result}) : reply(invalid('奖励已处理或无权操作。'),409);
  }
  if (route === 'referral-promoter-review') {
    if (body?.accountId !== user.id || !['approved','rejected'].includes(body.decision) || typeof body.accountIdTarget!=='string') return reply(invalid('请检查推荐官审核参数。'),400);
    const note=text(body.note,300,'审核说明') ?? '';
    const result=await db.prepare(`UPDATE referral_promoters SET status=?,reviewed_at=unixepoch(),reviewed_by=?,feedback=?
      WHERE account_id=? AND status='pending' AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
      RETURNING account_id AS accountId,code,status`).bind(body.decision,user.id,note,body.accountIdTarget,user.id,user.startedAt).first();
    return result ? reply({accountId:user.id,promoter:result}) : reply(invalid('申请已处理或无权操作。'),409);
  }
  if (route === 'referral-promoters' || route === 'referral-rewards') {
    const status=url.searchParams.get('status')||'all';
    const allowed=route==='referral-promoters'?['pending','approved','rejected','withdrawn','all']:['pending','approved','rejected','paid','all'];
    if(!allowed.includes(status)) return reply(invalid('状态筛选无效。'),400);
    const table=route==='referral-promoters'?'referral_promoters':'referral_rewards';
    const rows=route==='referral-promoters'
      ? await db.prepare(`SELECT p.account_id AS accountId,a.display_name AS username,p.code,p.status,p.submitted_at AS submittedAt,p.feedback
          FROM referral_promoters p JOIN accounts a ON a.id=p.account_id ${status==='all'?'':'WHERE p.status=?'} ORDER BY p.submitted_at DESC LIMIT 100`).bind(...(status==='all'?[]:[status])).all()
      : await db.prepare(`SELECT r.id,r.promoter_id AS promoterId,p.code,a.display_name AS username,
          u.display_name AS invitee,r.amount_cents AS amountCents,r.status,r.created_at AS createdAt,r.note
          FROM referral_rewards r JOIN referral_promoters p ON p.account_id=r.promoter_id
          JOIN accounts a ON a.id=r.promoter_id JOIN accounts u ON u.id=r.invitee_id
          ${status==='all'?'':'WHERE r.status=?'} ORDER BY r.created_at DESC LIMIT 100`).bind(...(status==='all'?[]:[status])).all();
    return reply({accountId:user.id,items:rows.results,total:rows.results.length});
  }
  if (!['applications','users','reviews','reports','events','credits','homes','identities','incidents','shares'].includes(route)) return reply(invalid('接口不存在。'),404);
  const q = (url.searchParams.get('q') || '').trim();
  const status = url.searchParams.get('status') || (route === 'reports' ? 'open' : route === 'events' ? 'all' : 'pending');
  const page = Number(url.searchParams.get('page') || 1);
  if ((route === 'reports' && !reportStates.includes(status)) || (route === 'events' && !eventStates.includes(status)) || (!['reports','events','credits','incidents'].includes(route) && !states.includes(status)) || !Number.isSafeInteger(page) || page<1 || page>1000000 || q.length>60) {
    return reply(invalid('筛选条件无效。'),400);
  }
  if (route==='homes' && !['all','approved','pending','rejected'].includes(status)) return reply(invalid('筛选条件无效。'),400);
  if(route==='incidents'&&!['pending','handling','resolved','all'].includes(status))return reply(invalid('筛选条件无效。'),400);
  const params = [];
  const where = [];
  let fields, from, order, search;
  if(route==='shares'){
    fields=`s.id,s.kind,s.title,s.rating,s.body,s.status,s.submitted AS submittedAt,s.reason,
      s.author<>? AND s.provider<>? AS canReview`;
    from='shared_reviews s';
    order='s.id DESC';
    search=['s.title','s.body'];
    if(status!=='all'){where.push('s.status=?');params.push(status);}
  } else if(route==='identities'||route==='incidents'){
    const identity=route==='identities';
    fields=`s.id,s.status,s.version,s.created,s.updated,s.feedback,a.display_name AS username,
      v.display_name AS reviewer,`+(identity?'s.instructions':
      "s.category,s.body,s.booking,json_extract(b.details,'$.title') AS title,h.id AS homeId");
    from=(identity?'identity_checks s JOIN accounts a ON a.id=s.member':
      'safety_incidents s JOIN accounts a ON a.id=s.reporter JOIN home_bookings b ON b.id=s.booking JOIN homes h ON h.id=b.home_id')+
      ' LEFT JOIN accounts v ON v.id=s.reviewer';
    order="(s.status='pending') DESC,s.updated DESC,s.id";
    search=identity?['a.username']:['a.username','s.category','s.booking',"json_extract(b.details,'$.title')"];
    if(status!=='all'){where.push('s.status=?');params.push(status);}
  } else if (route==='homes') {
    fields=`s.id,s.kind,s.details,s.cover,s.qualification,s.checklist,
      EXISTS(SELECT 1 FROM identity_checks i WHERE i.member=s.host AND i.status='approved') AS verified,s.status,s.version,s.feedback,s.updated AS submittedAt,a.display_name AS username`;
    from='homes s JOIN accounts a ON a.id=s.host';
    order='s.updated DESC,s.id';
    search=['a.username',"json_extract(s.details,'$.title')","json_extract(s.details,'$.city')"];
    if(status!=='all'){where.push('s.status=?');params.push(status);}
  } else if (route === 'applications') {
    fields = `s.id,a.display_name AS username,s.status,s.details,s.submitted_at AS submittedAt,
      s.reviewed_at AS reviewedAt,s.feedback,r.display_name AS reviewer`;
    from = `sitter_applications s JOIN accounts a ON s.account_id=a.id
      LEFT JOIN accounts r ON r.id=s.reviewed_by`;
    order = status==='pending' ? 's.submitted_at,s.id' : 's.submitted_at DESC,s.id';
    search = ['a.username',"json_extract(s.details,'$.name')","json_extract(s.details,'$.city')","json_extract(s.details,'$.area')"];
    if (status !== 'all') { where.push('s.status=?'); params.push(status); }
  } else if (route === 'users') {
    fields = `a.id AS accountId,a.display_name AS username,a.created_at AS createdAt,p.nickname,
      s.status,(SELECT COUNT(*) FROM pets WHERE account_id=a.id) AS pets,
      EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=a.id) AS isAdmin`;
    from = `accounts a LEFT JOIN member_profiles p ON p.account_id=a.id
      LEFT JOIN sitter_applications s ON s.account_id=a.id`;
    order = 'a.created_at DESC,a.id';
    search = ['a.username','p.nickname'];
  } else {
    if (route === 'reports') {
      fields = `r.id,r.request_id AS requestId,r.review_id AS reviewId,r.category,r.pet_alert AS petAlert,r.body,r.status,
        r.admin_note AS adminNote,r.created_at AS createdAt,r.handled_at AS handledAt,
        reporter.display_name AS reporter,owner.display_name AS owner,
        json_extract(req.details,'$.petName') AS petName,json_extract(req.details,'$.service') AS service,
        json_extract(req.details,'$.date') AS serviceDate,v.rating AS reviewRating,v.body AS reviewBody,
        v.hidden_at AS reviewHiddenAt,v.hide_reason AS reviewHideReason`;
      from = `care_reports r JOIN care_requests req ON req.id=r.request_id
        JOIN accounts reporter ON reporter.id=r.reporter_id JOIN accounts owner ON owner.id=req.owner_id
        LEFT JOIN care_reviews v ON v.id=r.review_id`;
      order = "(r.status='open' AND r.pet_alert IS NOT NULL) DESC,r.created_at DESC,r.id DESC";
      search = ['reporter.display_name','owner.display_name','r.body','r.category','json_extract(req.details,\'$.petName\')'];
      if (status !== 'all') { where.push('r.status=?'); params.push(status); }
    } else if (route === 'credits') {
      fields = `s.id,s.account_id AS accountId,a.display_name AS username,json_extract(s.details,'$.name') AS name,
        json_extract(s.details,'$.city') AS city`;
      from = `sitter_applications s JOIN accounts a ON a.id=s.account_id`;
      order = 's.reviewed_at DESC,s.id';
      search = ['a.username',"json_extract(s.details,'$.name')", "json_extract(s.details,'$.city')"];
      where.push("s.status='approved'");
    } else if (route === 'events') {
      fields = `e.id,e.request_id AS requestId,e.kind,e.body,e.created_at AS createdAt,
        actor.display_name AS actor,json_extract(req.details,'$.petName') AS petName,
        json_extract(req.details,'$.service') AS service,json_extract(req.details,'$.date') AS serviceDate,
        sitter.display_name AS sitter,c.event_id AS creditEvent,c.decision,COALESCE(c.review_id,0) AS version,
        c.note AS creditNote,c.reviewed_at AS reviewedAt,reviewer.display_name AS reviewer,
        CASE WHEN c.event_id IS NOT NULL AND c.sitter_id<>? AND c.owner_id<>? THEN 1 ELSE 0 END AS canReviewCredit`;
      from = `care_order_events e JOIN care_requests req ON req.id=e.request_id JOIN accounts actor ON actor.id=e.actor_id
        LEFT JOIN care_offers o ON o.request_id=e.request_id AND o.status='accepted'
        LEFT JOIN accounts sitter ON sitter.id=o.sitter_id
        LEFT JOIN care_credit_cases c ON c.event_id=e.id
        LEFT JOIN accounts reviewer ON reviewer.id=c.reviewed_by`;
      order = 'e.created_at DESC,e.id DESC';
      search = ['actor.display_name','sitter.display_name','e.request_id','e.body','e.kind','json_extract(req.details,\'$.petName\')'];
      if (status !== 'all') { where.push('e.kind=?'); params.push(status); }
    } else {
    fields = `h.application_id AS id,a.display_name AS username,r.display_name AS reviewer,
      h.reviewed_at AS reviewedAt,h.decision AS status,h.feedback`;
    from = `admin_reviews h JOIN accounts a ON h.applicant_id=a.id LEFT JOIN accounts r ON h.reviewer_id=r.id`;
    order = 'h.reviewed_at DESC,h.application_id';
    search = ['a.username','r.username'];
    }
  }
  if (q) {
    where.push('(' + search.map(col => 'instr(lower('+col+'),lower(?))>0').join(' OR ') + ')');
    params.push(...search.map(()=>q));
  }
  const source = ' FROM ' + from + (where.length ? ' WHERE ' + where.join(' AND ') : '');
  const fieldParams = ['events','shares'].includes(route) ? [user.id,user.id] : [];
  const [stats,count,items] = await db.batch([
    db.prepare(`SELECT (SELECT COUNT(*) FROM accounts) AS users,(SELECT COUNT(*) FROM pets) AS pets,
      (SELECT COUNT(*) FROM sitter_applications WHERE status='pending') AS pending,
      (SELECT COUNT(*) FROM sitter_applications WHERE status='approved') AS approved`),
    db.prepare('SELECT COUNT(*) AS total'+source).bind(...params),
    db.prepare('SELECT '+fields+source+' ORDER BY '+order+' LIMIT ? OFFSET ?').bind(...fieldParams,...params,size,(page-1)*size)
  ]);
  let output = items.results.map(row => ['applications','homes'].includes(route) ? {...row,details:JSON.parse(row.details)} : row);
  if (route === 'users') {
    try {
      const restrictions = await db.prepare("SELECT account_id AS accountId,status FROM account_restrictions WHERE status='active' AND (expires_at IS NULL OR expires_at>unixepoch())").all();
      const map = new Map(restrictions.results.map(row=>[row.accountId,row.status]));
      output = output.map(row=>({...row,restrictionStatus:map.get(row.accountId)||null}));
    } catch { /* migration pending */ }
  }
  if (route === 'credits') {
    const credits = await creditStats(db, output.map(row=>row.accountId));
    output = output.map(row => ({...row, ...(credits.get(row.accountId) || {})}));
  }
  return reply({accountId:user.id, stats:stats.results[0],total:count.results[0].total,page,size,items:output});
}
