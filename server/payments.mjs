// Payment and escrow records. The internal ledger never claims that money moved.
const Invalid = class extends Error {};
const invalid = (message, reply, status=400) => reply({message}, status);
const text = (value, max, min=0) => {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length < min || result.length > max || /[\u0000-\u001f\u007f]/.test(result)) throw new Invalid('请检查说明内容。');
  return result;
};
const cents = value => {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 999999999) throw new Invalid('请检查金额。');
  return value;
};
const paymentStates = ['pending','paid','held','released','refund_pending','partially_refunded','refunded','failed','cancelled'];
const refundStates = ['pending','approved','rejected','processed','cancelled'];
const configured = env => Boolean(env?.WECHAT_PAY_MCH_ID && env?.WECHAT_PAY_API_V3_KEY && env?.WECHAT_PAY_APP_ID && env?.WECHAT_PAY_PRIVATE_KEY);
const adapterReady = env => configured(env) && env?.WECHAT_PAY_ADAPTER_ENABLED === 'true';
const paymentSelect = `p.id,p.order_type AS orderType,p.order_id AS orderId,p.payer_id AS payerId,p.payee_id AS payeeId,
  p.amount_cents AS amountCents,p.platform_fee_cents AS platformFeeCents,p.payee_cents AS payeeCents,p.provider,
  p.provider_trade_no AS providerTradeNo,p.provider_transaction_no AS providerTransactionNo,p.status,p.created_at AS createdAt,p.paid_at AS paidAt,p.held_at AS heldAt,
  p.released_at AS releasedAt,p.updated_at AS updatedAt,p.note`;
const refundSelect = `r.id,r.payment_id AS paymentId,r.requester_id AS requesterId,r.amount_cents AS amountCents,
  r.reason,r.status,r.reviewer_id AS reviewerId,r.review_note AS reviewNote,r.created_at AS createdAt,
  r.reviewed_at AS reviewedAt,r.processed_at AS processedAt`;
const paymentReturning = `id,order_type AS orderType,order_id AS orderId,payer_id AS payerId,payee_id AS payeeId,
  amount_cents AS amountCents,platform_fee_cents AS platformFeeCents,payee_cents AS payeeCents,provider,
  provider_trade_no AS providerTradeNo,provider_transaction_no AS providerTransactionNo,status,created_at AS createdAt,paid_at AS paidAt,held_at AS heldAt,
  released_at AS releasedAt,updated_at AS updatedAt,note`;
const refundReturning = `id,payment_id AS paymentId,requester_id AS requesterId,amount_cents AS amountCents,
  reason,status,reviewer_id AS reviewerId,review_note AS reviewNote,created_at AS createdAt,
  reviewed_at AS reviewedAt,processed_at AS processedAt`;

async function orderAmount(db, uid, type, id) {
  if (type === 'care') {
    const row = await db.prepare(`SELECT r.id,r.owner_id AS payerId,r.status,r.details,o.sitter_id AS payeeId
      FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
      WHERE r.id=? AND r.owner_id=?`).bind(id,uid).first();
    if (!row) return null;
    const d=JSON.parse(row.details), total=Number(d.budget||0)*100*(Array.isArray(d.visits)?d.visits.length:1);
    return {type,id,payerId:row.payerId,payeeId:row.payeeId,total,status:row.status,allowed:['matched','in_progress']};
  }
  if (type === 'home') {
    const row = await db.prepare(`SELECT b.id,b.guest AS payerId,b.status,b.total,h.host AS payeeId
      FROM home_bookings b JOIN homes h ON h.id=b.home_id WHERE b.id=? AND b.guest=?`).bind(id,uid).first();
    if (!row) return null;
    return {type,id,payerId:row.payerId,payeeId:row.payeeId,total:Number(row.total),status:row.status,allowed:['confirmed']};
  }
  return null;
}

async function createPayment(db, uid, body, reply, env) {
  const type=body?.orderType, id=typeof body?.orderId==='string'?body.orderId.trim():'';
  if (!['care','home'].includes(type) || !id) return invalid('请检查订单类型和编号。',reply);
  const order=await orderAmount(db,uid,type,id);
  if (!order || !order.allowed.includes(order.status)) return invalid('当前订单还不能发起支付。',reply,409);
  const existing=await db.prepare(`SELECT ${paymentSelect} FROM payment_orders p WHERE order_type=? AND order_id=?`).bind(type,id).first();
  if (existing) return reply({accountId:uid,payment:existing,paymentReady:adapterReady(env),message:adapterReady(env)?'支付单已创建，请继续完成微信支付。':'平台尚未启用真实支付渠道，暂不能收款。'});
  const amount=cents(order.total), fee=Math.floor(amount*10/100), payee=amount-fee;
  const created=await db.prepare(`INSERT INTO payment_orders(order_type,order_id,payer_id,payee_id,amount_cents,platform_fee_cents,payee_cents,provider,note)
    VALUES(?,?,?,?,?,?,?,?,?) RETURNING ${paymentReturning}`).bind(type,id,uid,order.payeeId,amount,fee,payee,adapterReady(env)?'wechat':'unconfigured','等待支付渠道配置').first();
  if (!adapterReady(env)) return reply({accountId:uid,paymentReady:false,payment:created,message:'平台尚未启用真实支付渠道，暂不能收款。'});
  // The actual WeChat JSAPI/native prepay request is intentionally gated behind merchant secrets.
  // A configured deployment can add its provider adapter without changing the escrow tables.
  return reply({accountId:uid,paymentReady:false,amountCents:amount,platformFeeCents:fee,payeeCents:payee,message:'微信支付适配器尚未启用，请联系平台配置支付渠道。'},503);
}

async function getPayments(db, uid, url, reply) {
  const type=url.searchParams.get('orderType'), id=url.searchParams.get('orderId');
  let payment=null, refunds=[];
  if (type && id) payment=await db.prepare(`SELECT ${paymentSelect} FROM payment_orders p WHERE order_type=? AND order_id=? AND (payer_id=? OR payee_id=?)`).bind(type,id,uid,uid).first();
  if (payment) refunds=(await db.prepare(`SELECT ${refundSelect} FROM payment_refunds r WHERE payment_id=? ORDER BY id DESC`).bind(payment.id).all()).results;
  return reply({accountId:uid,payment,refunds});
}

async function requestRefund(db, uid, body, reply) {
  if (!Number.isSafeInteger(body?.paymentId)) return invalid('请检查支付单编号。',reply);
  const amount=cents(body.amountCents), reason=text(body.reason,300,2);
  const payment=await db.prepare(`SELECT id,amount_cents AS amountCents,status,payer_id AS payerId,payee_id AS payeeId
    FROM payment_orders WHERE id=? AND payer_id=?`).bind(body.paymentId,uid).first();
  if (!payment || !['paid','held','released','partially_refunded'].includes(payment.status)) return invalid('当前支付单不能申请退款。',reply,409);
  const sum=await db.prepare(`SELECT COALESCE(SUM(amount_cents),0) AS total FROM payment_refunds WHERE payment_id=? AND status IN ('pending','approved','processed')`).bind(payment.id).first();
  if (amount>Number(payment.amountCents)-Number(sum?.total||0)) return invalid('退款金额超过可退余额。',reply,409);
  const row=await db.prepare(`INSERT INTO payment_refunds(payment_id,requester_id,amount_cents,reason) VALUES(?,?,?,?) RETURNING ${refundReturning}`).bind(payment.id,uid,amount,reason).first();
  await db.prepare(`UPDATE payment_orders SET status='refund_pending',status_before_refund=status,updated_at=unixepoch() WHERE id=? AND status IN ('paid','held','released','partially_refunded')`).bind(payment.id).run();
  await db.prepare(`INSERT INTO payment_events(payment_id,actor_id,kind,body) VALUES(?,?,?,?)`).bind(payment.id,uid,'refund_requested',reason).run();
  return reply({accountId:uid,refund:row},201);
}

export async function paymentRoute(url, db, uid, body, reply, env) {
  try {
    if (url.pathname==='/api/payments' && !body) return getPayments(db,uid,url,reply);
    if (url.pathname==='/api/payments/create') return createPayment(db,uid,body,reply,env);
    if (url.pathname==='/api/refunds') return body ? requestRefund(db,uid,body,reply) : getPayments(db,uid,url,reply);
    return invalid('接口不存在。',reply,404);
  } catch (error) { if (error instanceof Invalid) return invalid(error.message,reply); throw error; }
}

export async function adminPaymentRoute(url, db, user, body, reply) {
  const route=url.pathname.slice('/api/admin/'.length);
  if (route==='payments') {
    if (body) {
      if (body.accountId!==user.id || !Number.isSafeInteger(body.id) || !['hold','release','cancel'].includes(body.action)) return invalid('请检查支付处理参数。',reply);
      const allowed=body.action==='hold'?"status='paid'":body.action==='release'?"status='held'":"status IN ('pending','failed')";
      const next={hold:'held',release:'released',cancel:'cancelled'}[body.action];
      const note=text(body.note,300);
      const row=await db.prepare(`UPDATE payment_orders SET status=?,note=?,held_at=CASE WHEN ?='held' THEN unixepoch() ELSE held_at END,released_at=CASE WHEN ?='released' THEN unixepoch() ELSE released_at END,updated_at=unixepoch() WHERE id=? AND ${allowed} RETURNING ${paymentReturning}`).bind(next,note,next,next,body.id).first();
      if (row) await db.prepare(`INSERT INTO payment_events(payment_id,actor_id,kind,body) VALUES(?,?,?,?)`).bind(body.id,user.id,'admin_'+body.action,note).run();
      return row?reply({accountId:user.id,payment:row}):invalid('支付单状态已变化。',reply,409);
    }
    const status=url.searchParams.get('status')||'all';
    if (status!=='all'&&!paymentStates.includes(status)) return invalid('状态筛选无效。',reply);
    const rows=await db.prepare(`SELECT ${paymentSelect},payer.display_name AS payer,payee.display_name AS payee
      FROM payment_orders p JOIN accounts payer ON payer.id=p.payer_id LEFT JOIN accounts payee ON payee.id=p.payee_id
      ${status==='all'?'':'WHERE p.status=?'} ORDER BY p.created_at DESC LIMIT 300`).bind(...(status==='all'?[]:[status])).all();
    return reply({accountId:user.id,items:rows.results,total:rows.results.length});
  }
  if (route==='refunds') {
    if (body) {
      if (body.accountId!==user.id || !Number.isSafeInteger(body.id) || !['approved','rejected','processed','cancelled'].includes(body.action)) return invalid('请检查退款处理参数。',reply);
      const note=text(body.note,300), next=body.action;
      const row=await db.prepare(`UPDATE payment_refunds SET status=?,reviewer_id=?,review_note=?,reviewed_at=unixepoch(),processed_at=CASE WHEN ?='processed' THEN unixepoch() ELSE processed_at END
        WHERE id=? AND status IN ('pending','approved') RETURNING ${refundReturning}`).bind(next,user.id,note,next,body.id).first();
      if (!row) return invalid('退款申请已变化。',reply,409);
      if (next==='rejected' || next==='cancelled') {
        await db.prepare(`UPDATE payment_orders SET status=COALESCE(status_before_refund,'paid'),status_before_refund=NULL,updated_at=unixepoch() WHERE id=? AND status='refund_pending'`).bind(row.paymentId).run();
      } else if (next==='processed') {
        const payment=await db.prepare(`SELECT amount_cents AS amount FROM payment_orders WHERE id=?`).bind(row.paymentId).first();
        const sum=await db.prepare(`SELECT COALESCE(SUM(amount_cents),0) AS total FROM payment_refunds WHERE payment_id=? AND status='processed'`).bind(row.paymentId).first();
        const state=Number(sum?.total||0)>=Number(payment?.amount||0)?'refunded':'partially_refunded';
        await db.prepare(`UPDATE payment_orders SET status=?,status_before_refund=NULL,updated_at=unixepoch() WHERE id=?`).bind(state,row.paymentId).run();
      }
      await db.prepare(`INSERT INTO payment_events(payment_id,actor_id,kind,body) VALUES((SELECT payment_id FROM payment_refunds WHERE id=?),?,?,?)`).bind(body.id,user.id,'admin_refund_'+next,note).run();
      return reply({accountId:user.id,refund:row});
    }
    const status=url.searchParams.get('status')||'pending';
    if (status!=='all'&&!refundStates.includes(status)) return invalid('状态筛选无效。',reply);
    const rows=await db.prepare(`SELECT ${refundSelect},a.display_name AS requester,p.amount_cents AS paymentAmount,p.status AS paymentStatus
      FROM payment_refunds r JOIN accounts a ON a.id=r.requester_id JOIN payment_orders p ON p.id=r.payment_id
      ${status==='all'?'':'WHERE r.status=?'} ORDER BY r.created_at DESC LIMIT 300`).bind(...(status==='all'?[]:[status])).all();
    return reply({accountId:user.id,items:rows.results,total:rows.results.length});
  }
  return invalid('接口不存在。',reply,404);
}
