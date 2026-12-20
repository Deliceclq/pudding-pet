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
const PAYMENT_PENDING_TTL = 30 * 60;
const configured = env => Boolean(env?.WECHAT_PAY_MCH_ID && env?.WECHAT_PAY_API_V3_KEY && env?.WECHAT_PAY_APP_ID &&
  env?.WECHAT_PAY_PRIVATE_KEY && env?.WECHAT_PAY_SERIAL_NO && env?.WECHAT_PAY_NOTIFY_URL && env?.WECHAT_PAY_PLATFORM_PUBLIC_KEY);
const adapterReady = env => configured(env) && env?.WECHAT_PAY_ADAPTER_ENABLED === 'true';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
function pemBytes(pem) {
  const value=String(pem||'').replace(/-----BEGIN [^-]+-----|-----END [^-]+-----|\s/g,'');
  if (!value) throw new Error('missing PEM');
  const binary=atob(value);
  return Uint8Array.from(binary,c=>c.charCodeAt(0));
}
async function privateKey(pem) {
  return crypto.subtle.importKey('pkcs8',pemBytes(pem),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
}
function b64(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))); }
function nonce(size=16) { return b64(crypto.getRandomValues(new Uint8Array(size))).replace(/[^A-Za-z0-9]/g,'').slice(0,32); }
async function wechatRequest(env, method, path, payload) {
  const body=payload==null?'':JSON.stringify(payload), ts=Math.floor(Date.now()/1000).toString(), n=nonce();
  const message=method+'\n'+path+'\n'+ts+'\n'+n+'\n'+body+'\n';
  const key=await privateKey(env.WECHAT_PAY_PRIVATE_KEY);
  const signature=b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,encoder.encode(message)));
  const authorization='WECHATPAY2-SHA256-RSA2048 mchid="'+env.WECHAT_PAY_MCH_ID+'",nonce_str="'+n+'",timestamp="'+ts+'",serial_no="'+env.WECHAT_PAY_SERIAL_NO+'",signature="'+signature+'"';
  const response=await fetch('https://api.mch.weixin.qq.com'+path,{method,headers:{'Authorization':authorization,'Accept':'application/json','Content-Type':'application/json'},body:body||undefined});
  const text=await response.text();
  let data={}; try { data=JSON.parse(text); } catch { data={message:text}; }
  if (!response.ok) throw new Error('微信支付接口失败：'+(data.message||response.status));
  return data;
}
async function publicKey(pem) {
  return crypto.subtle.importKey('spki',pemBytes(pem),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
}
async function verifyNotify(env, request, body) {
  const ts=request.headers.get('Wechatpay-Timestamp')||'', n=request.headers.get('Wechatpay-Nonce')||'', sig=request.headers.get('Wechatpay-Signature')||'';
  if (!ts || !n || !sig || !env.WECHAT_PAY_PLATFORM_PUBLIC_KEY) return false;
  try { return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',await publicKey(env.WECHAT_PAY_PLATFORM_PUBLIC_KEY),Uint8Array.from(atob(sig),c=>c.charCodeAt(0)),encoder.encode(ts+'\n'+n+'\n'+body+'\n')); } catch { return false; }
}
async function decryptNotify(env, resource) {
  const key=await crypto.subtle.importKey('raw',encoder.encode(env.WECHAT_PAY_API_V3_KEY),'AES-GCM',false,['decrypt']);
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:encoder.encode(resource.nonce),additionalData:encoder.encode(resource.associated_data||'')},key,Uint8Array.from(atob(resource.ciphertext),c=>c.charCodeAt(0)));
  return JSON.parse(decoder.decode(plain));
}
export async function wechatNotify(request, db, env) {
  const body=await request.text();
  if (!configured(env) || !(await verifyNotify(env,request,body))) return new Response('invalid signature',{status:401});
  let data; try { data=await decryptNotify(env,JSON.parse(body).resource); } catch { return new Response('invalid notification',{status:400}); }
  if (data.refund_status && data.out_refund_no) {
    const refund=await db.prepare(`SELECT id,payment_id AS paymentId,amount_cents AS amountCents FROM payment_refunds WHERE provider_refund_no=?`).bind(data.out_refund_no).first();
    if (!refund) return Response.json({code:'SUCCESS',message:'成功'});
    if (data.refund_status==='SUCCESS') {
      await db.prepare(`UPDATE payment_refunds SET status='processed',provider_refund_status=?,processed_at=unixepoch() WHERE id=? AND status IN ('approved','processed')`).bind(data.refund_status,refund.id).run();
      const payment=await db.prepare(`SELECT amount_cents AS amount FROM payment_orders WHERE id=?`).bind(refund.paymentId).first();
      const sum=await db.prepare(`SELECT COALESCE(SUM(amount_cents),0) AS total FROM payment_refunds WHERE payment_id=? AND status='processed'`).bind(refund.paymentId).first();
      const state=Number(sum?.total||0)>=Number(payment?.amount||0)?'refunded':'partially_refunded';
      await db.prepare(`UPDATE payment_orders SET status=?,status_before_refund=NULL,updated_at=unixepoch() WHERE id=?`).bind(state,refund.paymentId).run();
    } else {
      await db.prepare(`UPDATE payment_refunds SET status=CASE WHEN ? IN ('ABNORMAL','CLOSE') THEN 'cancelled' ELSE status END,
        provider_refund_status=?,reviewed_at=CASE WHEN ? IN ('ABNORMAL','CLOSE') THEN unixepoch() ELSE reviewed_at END
        WHERE id=?`).bind(data.refund_status,data.refund_status,data.refund_status,refund.id).run();
      if (['ABNORMAL','CLOSE'].includes(data.refund_status)) {
        await db.prepare(`UPDATE payment_orders SET status=COALESCE(status_before_refund,'paid'),status_before_refund=NULL,updated_at=unixepoch()
          WHERE id=? AND status='refund_pending'`).bind(refund.paymentId).run();
      }
    }
    return Response.json({code:'SUCCESS',message:'成功'});
  }
  const state=data.trade_state, out=data.out_trade_no, transaction=data.transaction_id, total=Number(data.amount?.total||0);
  if (!out || !transaction) return new Response('bad notification',{status:400});
  const row=await db.prepare(`SELECT id,amount_cents AS amountCents,status FROM payment_orders WHERE provider_trade_no=?`).bind(out).first();
  if (!row) return new Response('ok');
  if (state==='SUCCESS' && total===Number(row.amountCents) && ['pending','failed'].includes(row.status)) {
    await db.prepare(`UPDATE payment_orders SET status='paid',provider='wechat',provider_transaction_no=?,paid_at=unixepoch(),held_at=unixepoch(),updated_at=unixepoch(),note='微信支付已确认，资金待托管释放' WHERE id=?`).bind(transaction,row.id).run();
    await db.prepare(`INSERT INTO payment_events(payment_id,kind,body) VALUES(?,?,?)`).bind(row.id,'wechat_paid',transaction).run();
  }
  return Response.json({code:'SUCCESS',message:'成功'});
}

// An unpaid payment link should not remain actionable forever.  The scheduled
// sweep only expires entries that are still pending and older than 30 minutes.
// A later create call can safely issue a fresh payment link for a failed entry.
export async function sweepPayments(db) {
  const rows = (await db.prepare(`
    SELECT id,order_type AS orderType,order_id AS orderId,payer_id AS payerId
    FROM payment_orders
    WHERE status='pending' AND created_at<=unixepoch()-?
    ORDER BY created_at,id LIMIT 200
  `).bind(PAYMENT_PENDING_TTL).all()).results;
  if (!rows.length) return;
  await db.batch(rows.flatMap(row => [
    db.prepare(`UPDATE payment_orders SET status='failed',note='支付超时，请重新发起支付',updated_at=unixepoch()
      WHERE id=? AND status='pending'`).bind(row.id),
    db.prepare(`UPDATE coupon_claims SET redeemed_payment_id=NULL WHERE redeemed_payment_id=?`).bind(row.id),
    db.prepare(`DELETE FROM coupon_redemptions WHERE payment_id=?`).bind(row.id),
    db.prepare(`INSERT INTO member_inbox(account_id,kind,destination,summary)
      SELECT ?, 'payment_failed', ?, '支付超时，订单仍可重新发起支付'
      WHERE EXISTS(SELECT 1 FROM payment_orders WHERE id=? AND status='failed')
        AND NOT EXISTS(
        SELECT 1 FROM member_inbox WHERE account_id=? AND kind='payment_failed' AND destination=?
          AND due_at>=unixepoch()-86400
      )`).bind(row.payerId, '#order/'+row.orderId, row.id, row.payerId, '#order/'+row.orderId)
  ]));
}
async function createWechatH5(env, payment, order, request) {
  const outTradeNo=payment.providerTradeNo || ('PL'+Date.now().toString(36)+String(payment.id));
  const clientIp=(request?.headers.get('CF-Connecting-IP')||'127.0.0.1').replace(/[^0-9a-fA-F:.]/g,'').slice(0,45)||'127.0.0.1';
  const data=await wechatRequest(env,'POST','/v3/pay/transactions/h5',{appid:env.WECHAT_PAY_APP_ID,mchid:env.WECHAT_PAY_MCH_ID,
    description:'爪邻里宠物照护',out_trade_no:outTradeNo,notify_url:env.WECHAT_PAY_NOTIFY_URL,
    amount:{total:payment.amountCents,currency:'CNY'},scene_info:{payer_client_ip:clientIp,h5_info:{type:'Wap'}}});
  return {outTradeNo,h5Url:data.h5_url};
}
const paymentSelect = `p.id,p.order_type AS orderType,p.order_id AS orderId,p.payer_id AS payerId,p.payee_id AS payeeId,
  p.amount_cents AS amountCents,p.platform_fee_cents AS platformFeeCents,p.payee_cents AS payeeCents,p.provider,
  p.provider_trade_no AS providerTradeNo,p.provider_transaction_no AS providerTransactionNo,p.status,p.created_at AS createdAt,p.paid_at AS paidAt,p.held_at AS heldAt,
  p.released_at AS releasedAt,p.updated_at AS updatedAt,p.note,p.coupon_id AS couponId,p.discount_cents AS discountCents`;
const refundSelect = `r.id,r.payment_id AS paymentId,r.requester_id AS requesterId,r.amount_cents AS amountCents,
  r.reason,r.status,r.reviewer_id AS reviewerId,r.review_note AS reviewNote,r.created_at AS createdAt,
  r.reviewed_at AS reviewedAt,r.processed_at AS processedAt`;
const paymentReturning = `id,order_type AS orderType,order_id AS orderId,payer_id AS payerId,payee_id AS payeeId,
  amount_cents AS amountCents,platform_fee_cents AS platformFeeCents,payee_cents AS payeeCents,provider,
  provider_trade_no AS providerTradeNo,provider_transaction_no AS providerTransactionNo,status,created_at AS createdAt,paid_at AS paidAt,held_at AS heldAt,
  released_at AS releasedAt,updated_at AS updatedAt,note,coupon_id AS couponId,discount_cents AS discountCents`;
const refundReturning = `id,payment_id AS paymentId,requester_id AS requesterId,amount_cents AS amountCents,
  reason,status,reviewer_id AS reviewerId,review_note AS reviewNote,created_at AS createdAt,
  reviewed_at AS reviewedAt,processed_at AS processedAt`;

async function orderAmount(db, uid, type, id) {
  if (type === 'care') {
    const row = await db.prepare(`SELECT r.id,r.owner_id AS payerId,r.status,r.details,o.sitter_id AS payeeId
      FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
      WHERE r.id=? AND r.owner_id=?`).bind(id,uid).first();
    if (!row) return null;
    const d=JSON.parse(row.details), tip=Number(d.tip||0)*100, total=Number(d.budget||0)*100*(Array.isArray(d.visits)?d.visits.length:1)+tip;
    return {type,id,payerId:row.payerId,payeeId:row.payeeId,total,tip,status:row.status,allowed:['matched','in_progress']};
  }
  if (type === 'home') {
    const row = await db.prepare(`SELECT b.id,b.guest AS payerId,b.status,b.total,h.host AS payeeId
      FROM home_bookings b JOIN homes h ON h.id=b.home_id WHERE b.id=? AND b.guest=?`).bind(id,uid).first();
    if (!row) return null;
    return {type,id,payerId:row.payerId,payeeId:row.payeeId,total:Number(row.total),status:row.status,allowed:['confirmed']};
  }
  return null;
}

function couponId(value) {
  if (value == null || value === '') return null;
  if (!Number.isSafeInteger(value) || value < 1) throw new Invalid('请检查优惠券。');
  return value;
}

async function couponList(db, uid, reply) {
  const rows = await db.prepare(`SELECT c.id,c.code,c.title,c.kind,c.value,c.min_amount_cents AS minAmountCents,
      c.max_discount_cents AS maxDiscountCents,c.ends_at AS endsAt,
      EXISTS(SELECT 1 FROM coupon_claims x WHERE x.coupon_id=c.id AND x.account_id=?) AS claimed,
      EXISTS(SELECT 1 FROM coupon_claims x WHERE x.coupon_id=c.id AND x.account_id=? AND x.redeemed_payment_id IS NOT NULL) AS redeemed,
      (SELECT COUNT(*) FROM coupon_claims x WHERE x.coupon_id=c.id) AS claimedCount
    FROM coupons c WHERE c.status='active' AND c.starts_at<=unixepoch()
      AND (c.ends_at IS NULL OR c.ends_at>unixepoch())
      AND (c.total_limit IS NULL OR (SELECT COUNT(*) FROM coupon_claims x WHERE x.coupon_id=c.id)<c.total_limit
        OR EXISTS(SELECT 1 FROM coupon_claims x WHERE x.coupon_id=c.id AND x.account_id=?))
    ORDER BY c.ends_at IS NULL,c.ends_at,c.id DESC LIMIT 100`).bind(uid,uid,uid).all();
  return reply({accountId:uid,items:rows.results.map(row=>({...row,claimed:Boolean(row.claimed),redeemed:Boolean(row.redeemed),
    label:row.kind==='percent'?`${row.value}折`:`¥${(row.value/100).toFixed(2)}`}))});
}

async function claimCoupon(db, uid, body, reply) {
  const id=couponId(body?.couponId);
  const row=await db.prepare(`INSERT INTO coupon_claims(coupon_id,account_id)
    SELECT c.id,? FROM coupons c
    WHERE c.id=? AND c.status='active' AND c.starts_at<=unixepoch()
      AND (c.ends_at IS NULL OR c.ends_at>unixepoch())
      AND (c.total_limit IS NULL OR (SELECT COUNT(*) FROM coupon_claims x WHERE x.coupon_id=c.id)<c.total_limit)
      AND NOT EXISTS(SELECT 1 FROM coupon_claims x WHERE x.coupon_id=c.id AND x.account_id=?)
    RETURNING id,coupon_id AS couponId,claimed_at AS claimedAt`).bind(uid,id,uid).first();
  if (!row) return invalid('优惠券已领取、已过期或暂时领完。',reply,409);
  const coupon=await db.prepare(`SELECT id,code,title,kind,value,min_amount_cents AS minAmountCents,
    max_discount_cents AS maxDiscountCents,ends_at AS endsAt FROM coupons WHERE id=?`).bind(id).first();
  return reply({accountId:uid,claim:row,coupon},201);
}

async function applyCoupon(db, uid, id, baseCents) {
  if (id == null) return {discount:0,coupon:null};
  const coupon=await db.prepare(`SELECT c.id,c.kind,c.value,c.min_amount_cents AS minAmountCents,c.max_discount_cents AS maxDiscountCents
    FROM coupons c JOIN coupon_claims x ON x.coupon_id=c.id AND x.account_id=?
    WHERE c.id=? AND c.status='active' AND x.redeemed_payment_id IS NULL
      AND c.starts_at<=unixepoch() AND (c.ends_at IS NULL OR c.ends_at>unixepoch())
      AND (c.total_limit IS NULL OR (SELECT COUNT(*) FROM coupon_claims z WHERE z.coupon_id=c.id)<=c.total_limit)`).bind(uid,id).first();
  if (!coupon) throw new Invalid('优惠券不可用，请重新领取。');
  if (baseCents<Number(coupon.minAmountCents)) throw new Invalid(`订单满 ¥${(coupon.minAmountCents/100).toFixed(2)} 才能使用这张优惠券。`);
  let discount=coupon.kind==='percent'?Math.floor(baseCents*(100-Number(coupon.value))/100):Number(coupon.value);
  if (coupon.maxDiscountCents) discount=Math.min(discount,Number(coupon.maxDiscountCents));
  discount=Math.max(0,Math.min(baseCents-1,discount));
  return {discount,coupon};
}

async function createPayment(db, uid, body, reply, env, request) {
  const type=body?.orderType, id=typeof body?.orderId==='string'?body.orderId.trim():'';
  if (!['care','home'].includes(type) || !id) return invalid('请检查订单类型和编号。',reply);
  const order=await orderAmount(db,uid,type,id);
  if (!order || !order.allowed.includes(order.status)) return invalid('当前订单还不能发起支付。',reply,409);
  const baseAmount=cents(order.total), selectedCoupon=couponId(body?.couponId);
  const existing=await db.prepare(`SELECT ${paymentSelect} FROM payment_orders p WHERE order_type=? AND order_id=?`).bind(type,id).first();
  if (existing) {
    if (existing.status==='failed') {
      const applied=await applyCoupon(db,uid,selectedCoupon,baseAmount);
      const amount=cents(baseAmount-applied.discount), fee=Math.floor((amount-(order.tip||0))/10), payee=amount-fee;
      await db.prepare(`UPDATE payment_orders SET status='pending',provider_trade_no='',provider_transaction_no='',
        provider=?,amount_cents=?,platform_fee_cents=?,payee_cents=?,coupon_id=?,discount_cents=?,note='重新发起支付',updated_at=unixepoch() WHERE id=? AND status='failed'`)
        .bind(adapterReady(env)?'wechat':'unconfigured',amount,fee,payee,selectedCoupon,applied.discount,existing.id).run();
      if (selectedCoupon) await db.batch([
        db.prepare('INSERT INTO coupon_redemptions(coupon_id,account_id,payment_id,discount_cents) VALUES(?,?,?,?)').bind(selectedCoupon,uid,existing.id,applied.discount),
        db.prepare('UPDATE coupon_claims SET redeemed_payment_id=? WHERE coupon_id=? AND account_id=? AND redeemed_payment_id IS NULL').bind(existing.id,selectedCoupon,uid)
      ]);
      existing.status='pending'; existing.provider=adapterReady(env)?'wechat':'unconfigured'; existing.amountCents=amount; existing.platformFeeCents=fee; existing.payeeCents=payee; existing.couponId=selectedCoupon; existing.discountCents=applied.discount;
      existing.providerTradeNo=''; existing.providerTransactionNo=''; existing.note='重新发起支付';
    }
    if (adapterReady(env) && existing.status==='pending') {
      const h5=await createWechatH5(env,existing,order,request);
      await db.prepare(`UPDATE payment_orders SET provider='wechat',provider_trade_no=?,note='微信支付待付款',updated_at=unixepoch() WHERE id=? AND status='pending'`).bind(h5.outTradeNo,existing.id).run();
      existing.provider='wechat'; existing.providerTradeNo=h5.outTradeNo;
      return reply({accountId:uid,payment:existing,paymentReady:true,payUrl:h5.h5Url,message:'请在微信支付页面完成付款。'});
    }
    return reply({accountId:uid,payment:existing,paymentReady:adapterReady(env),message:adapterReady(env)?'支付单已创建，请继续完成微信支付。':'平台尚未启用真实支付渠道，暂不能收款。'});
  }
  const applied=await applyCoupon(db,uid,selectedCoupon,baseAmount);
  const amount=cents(baseAmount-applied.discount), fee=Math.floor((amount-(order.tip||0))/10), payee=amount-fee;
  const created=await db.prepare(`INSERT INTO payment_orders(order_type,order_id,payer_id,payee_id,amount_cents,platform_fee_cents,payee_cents,provider,note,coupon_id,discount_cents)
    VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING ${paymentReturning}`).bind(type,id,uid,order.payeeId,amount,fee,payee,adapterReady(env)?'wechat':'unconfigured','等待支付渠道配置',selectedCoupon,applied.discount).first();
  if (selectedCoupon && created) {
    await db.batch([
      db.prepare('INSERT INTO coupon_redemptions(coupon_id,account_id,payment_id,discount_cents) VALUES(?,?,?,?)').bind(selectedCoupon,uid,created.id,applied.discount),
      db.prepare('UPDATE coupon_claims SET redeemed_payment_id=? WHERE coupon_id=? AND account_id=? AND redeemed_payment_id IS NULL').bind(created.id,selectedCoupon,uid)
    ]);
  }
  if (!adapterReady(env)) return reply({accountId:uid,paymentReady:false,payment:created,message:'平台尚未启用真实支付渠道，暂不能收款。'});
  const h5=await createWechatH5(env,created,order,request);
  await db.prepare(`UPDATE payment_orders SET provider='wechat',provider_trade_no=?,note='微信支付待付款',updated_at=unixepoch() WHERE id=? AND status='pending'`).bind(h5.outTradeNo,created.id).run();
  created.provider='wechat'; created.providerTradeNo=h5.outTradeNo;
  return reply({accountId:uid,payment:created,paymentReady:true,payUrl:h5.h5Url,message:'请在微信支付页面完成付款。'});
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

export async function paymentRoute(url, db, uid, body, reply, env, request) {
  try {
    if (url.pathname==='/api/coupons' && !body) return couponList(db,uid,reply);
    if (url.pathname==='/api/coupons/claim') return claimCoupon(db,uid,body,reply);
    if (url.pathname==='/api/payments' && !body) return getPayments(db,uid,url,reply);
    if (url.pathname==='/api/payments/create') return createPayment(db,uid,body,reply,env,request);
    if (url.pathname==='/api/refunds') return body ? requestRefund(db,uid,body,reply) : getPayments(db,uid,url,reply);
    return invalid('接口不存在。',reply,404);
  } catch (error) { if (error instanceof Invalid) return invalid(error.message,reply); throw error; }
}

export async function adminPaymentRoute(url, db, user, body, reply, env) {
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
      let providerStatus='';
      if (next==='processed') {
        if (!adapterReady(env)) return invalid('真实退款渠道未配置，不能标记为已处理。',reply,503);
        const target=await db.prepare(`SELECT r.id,r.payment_id AS paymentId,r.amount_cents AS amountCents,p.provider_trade_no AS providerTradeNo,p.amount_cents AS totalCents,p.provider
          FROM payment_refunds r JOIN payment_orders p ON p.id=r.payment_id WHERE r.id=? AND r.status='approved'`).bind(body.id).first();
        if (!target || target.provider!=='wechat' || !target.providerTradeNo) return invalid('支付单缺少微信交易号，不能发起退款。',reply,409);
        const refundNo='RF'+Date.now().toString(36)+String(target.id);
        const result=await wechatRequest(env,'POST','/v3/refund/domestic/refunds',{out_trade_no:target.providerTradeNo,out_refund_no:refundNo,reason:note||'爪邻里订单退款',notify_url:env.WECHAT_PAY_REFUND_NOTIFY_URL||env.WECHAT_PAY_NOTIFY_URL,amount:{refund:target.amountCents,total:target.totalCents,currency:'CNY'}});
        providerStatus=result.status||'PROCESSING';
        await db.prepare(`UPDATE payment_refunds SET provider_refund_no=?,provider_refund_status=? WHERE id=?`).bind(refundNo,providerStatus,body.id).run();
      }
      const nextStatus=next==='processed' && providerStatus && providerStatus!=='SUCCESS'?'approved':next;
      const row=await db.prepare(`UPDATE payment_refunds SET status=?,reviewer_id=?,review_note=?,reviewed_at=unixepoch(),processed_at=CASE WHEN ?='processed' THEN unixepoch() ELSE processed_at END
        WHERE id=? AND status IN ('pending','approved') RETURNING ${refundReturning}`).bind(nextStatus,user.id,note,nextStatus,body.id).first();
      if (!row) return invalid('退款申请已变化。',reply,409);
      if (nextStatus==='rejected' || nextStatus==='cancelled') {
        await db.prepare(`UPDATE payment_orders SET status=COALESCE(status_before_refund,'paid'),status_before_refund=NULL,updated_at=unixepoch() WHERE id=? AND status='refund_pending'`).bind(row.paymentId).run();
      } else if (nextStatus==='processed') {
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
