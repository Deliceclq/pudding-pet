import { progress } from './dispatch.mjs';
import { careSafety,safetyDetails } from './care-safety.mjs';
import { creditStats, publicCredit } from './credit.mjs';

const requestStates = {
  open: '待接单', matched: '待服务', in_progress: '服务中', completed: '已完成', cancelled: '已取消'
};
const offerStates = { pending: '待确认', accepted: '已确认', rejected: '未选中', withdrawn: '已撤回' };
const services = ['cat', 'dog'];
const cities = ['深圳','上海','杭州','北京'];
const slots = ['上午', '下午', '晚上'];
const cancelReasons = ['行程有变','已找到其他安排','无法按时服务','宠物或家庭情况变化','其他'];
class Invalid extends Error {}
async function activeRestriction(db, uid) {
  try {
    return await db.prepare(`SELECT reason,expires_at AS expiresAt FROM account_restrictions
      WHERE account_id=? AND status='active' AND (expires_at IS NULL OR expires_at>unixepoch())`).bind(uid).first();
  } catch { return null; }
}
function checkPrivacy(value) {
  const compact = value.normalize('NFKC').replace(/[\s‐‑–—\-()·\u200b-\u200f]/g,'');
  if (/1[3-9]\d{9}|0\d{9,11}|\d+(?:栋|幢|单元|号楼|室|弄|号院)|(?:路|街|巷)\d+号|(?:门牌|密码|门锁|门禁)[^\d]{0,6}\d{2,}/.test(compact)) {
    throw new Invalid('请移除电话、门牌号或门锁密码等敏感信息。');
  }
}
const text = (value, max, label, min = 0) => {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length < min || result.length > max || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(result)) {
    throw new Invalid('请检查' + label + '的内容和长度。');
  }
  return result;
};
const choice = (value, values, label) => {
  if (!values.includes(value)) throw new Invalid('请选择' + label + '。');
  return value;
};
const integer = (value, min, max, label) => {
  if (!Number.isInteger(value) || value < min || value > max) throw new Invalid('请检查' + label + '。');
  return value;
};
const uuid = (value, label) => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/.test(value)) throw new Invalid('请检查' + label + '。');
  return value;
};
function todayString() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value + 'T00:00:00Z');
  const start = Date.parse(todayString() + 'T00:00:00Z');
  return Number.isFinite(parsed) && parsed >= start && parsed <= start + 90 * 86400000 &&
    new Date(parsed).toISOString().slice(0, 10) === value;
}
function requestFields(data, pet) {
  const service = choice(data.service, services, '服务项目');
  const city = choice(text(data.city, 24, '服务城市', 1), cities, '服务城市');
  const area = text(data.area, 40, '服务区域', 1);
  if (!validDate(data.date)) throw new Invalid('服务日期需为未来 90 天内的有效日期。');
  const slot = choice(data.slot, slots, '上门时段');
  const budget = integer(data.budget, 1, 9999, '预算');
  const note = text(data.note, 500, '照护说明');
  if (pet.species === 'cat' && service !== 'cat') throw new Invalid('这只猫咪请选择上门喂猫。');
  if (pet.species === 'dog' && service !== 'dog') throw new Invalid('这只狗狗请选择上门遛狗。');
  return { service, city, area, date: data.date, slot, budget, note,
    petId: pet.id, petName: pet.name, petSpecies: pet.species };
}
function parse(value) {
  try { return JSON.parse(value); } catch { return {}; }
}
function invalid(message, reply, status = 400) { return reply({ message }, status); }
async function approvedApplication(db, uid) {
  const row = await db.prepare("SELECT details FROM sitter_applications WHERE account_id=? AND status='approved'").bind(uid).first();
  return row ? parse(row.details) : null;
}
function cleanOffer(row) {
  return { id: row.id, sitter: row.sitter || '喂养师', target:row.target, message: row.message, status: row.status,
    statusLabel: offerStates[row.status] || row.status, createdAt: row.createdAt };
}
function cleanRequest(row, offers = []) {
  return { id: row.id, details: parse(row.details), status: row.status,
    statusLabel: requestStates[row.status] || row.status, createdAt: row.createdAt,
    updatedAt: row.updatedAt, offers: offers.map(cleanOffer) };
}
const offerColumns = `o.id,o.request_id AS requestId,o.message,o.status,o.created_at AS createdAt,
  CASE WHEN a.status='approved' AND o.status='pending' THEN a.id END AS target,
  json_extract(a.details,'$.name') AS sitter FROM care_offers o
  LEFT JOIN sitter_applications a ON a.account_id=o.sitter_id`;
const ownerName = "COALESCE(NULLIF(p.nickname,account.display_name),'宠物主人')";
const pageSize = 20;
function cursor(value) {
  if (value === null) return 0;
  return integer(Number(value),1,Number.MAX_SAFE_INTEGER,'分页位置');
}
async function detail(db, uid, query, reply) {
  const id = uuid(query.get('id'),'订单编号');
  const before = cursor(query.get('before')), after = cursor(query.get('after'));
  if (before && after) return invalid('请选择一个翻页方向。',reply);
  const row = await db.prepare(`SELECT r.id,r.details,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,
      r.owner_id AS ownerId,${ownerName} AS owner,json_extract(s.details,'$.name') AS sitter,o.sitter_id AS sitterId
      FROM care_requests r JOIN accounts account ON account.id=r.owner_id
      LEFT JOIN member_profiles p ON p.account_id=r.owner_id
      LEFT JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
      LEFT JOIN sitter_applications s ON s.account_id=o.sitter_id
      WHERE r.id=? AND (r.owner_id=? OR o.sitter_id=?)`).bind(id,uid,uid).first();
  if (!row) return invalid('订单不存在或你无权查看。',reply,404);
  const isOwner = uid === row.ownerId;
  const offers = isOwner && row.status === 'open' ?
    (await db.prepare(`SELECT ${offerColumns} WHERE o.request_id=? AND o.status='pending' ORDER BY o.created_at`).bind(id).all()).results : [];
  const { results } = await db.prepare(`SELECT id,body,photo,created_at AS createdAt,sender_id AS senderId
    FROM care_messages WHERE request_id=? AND id ${after ? '> ? ORDER BY id ASC' : '< ? ORDER BY id DESC'} LIMIT ?`)
    .bind(id,after || before || Number.MAX_SAFE_INTEGER,pageSize+1).all();
  const messages = results.slice(0,pageSize).map(({senderId,...m}) => ({...m,own:senderId===uid}));
  const records = (await db.prepare(`SELECT id,body,photo,created_at AS createdAt,author_id AS authorId
    FROM care_service_records WHERE request_id=? ORDER BY id ASC LIMIT 100`).bind(id).all()).results
    .map(({authorId,...record}) => ({...record,own:authorId===uid,author:authorId===row.ownerId?'主人':'喂养师'}));
  const reviews = (await db.prepare(`SELECT id,rating,tags,body,rating_detail AS ratingDetail,created_at AS createdAt,reviewer_id AS reviewerId,reviewee_id AS revieweeId,
    CASE WHEN reviewer_id=? THEN (SELECT status FROM review_shares WHERE care_id=care_reviews.id) END AS shareStatus,
    CASE WHEN reviewer_id=? THEN (SELECT reason FROM review_shares WHERE care_id=care_reviews.id) END AS shareReason
    FROM care_reviews WHERE request_id=? AND hidden_at IS NULL ORDER BY id ASC`).bind(uid,uid,id).all()).results
    .map(({reviewerId,revieweeId,tags,ratingDetail,...review}) => ({...review,tags:parse(tags),ratingDetail:parse(ratingDetail),own:reviewerId===uid,role:reviewerId===row.ownerId?'主人':'喂养师',revieweeRole:revieweeId===row.ownerId?'主人':'喂养师'}));
  const participant = uid===row.ownerId || uid===row.sitterId;
  const events = (await db.prepare(`SELECT e.id,e.kind,e.body,e.created_at AS createdAt,e.actor_id AS actorId,
      CASE WHEN e.actor_id=? THEN 1 ELSE 0 END AS own
    FROM care_order_events e WHERE e.request_id=? ORDER BY e.id ASC LIMIT 100`).bind(uid,id).all()).results
    .map(({actorId,...event})=>({...event,actor:actorId===row.ownerId?'主人':'喂养师'}));
  const reschedule = await db.prepare(`SELECT id,proposer_id AS proposerId,old_date AS oldDate,old_slot AS oldSlot,
      new_date AS newDate,new_slot AS newSlot,note,status,created_at AS createdAt
    FROM care_reschedules WHERE request_id=? AND status='pending' LIMIT 1`).bind(id).first();
  const submitted = reviews.some(review => review.own) || (row.status==='completed' &&
    await db.prepare('SELECT 1 FROM care_reviews WHERE request_id=? AND reviewer_id=?').bind(id,uid).first());
  const canReview = Boolean(row.status==='completed' && participant && !submitted);
  const sitterCredit = isOwner && canReview && row.sitterId
    ? publicCredit((await creditStats(db,[row.sitterId])).get(row.sitterId)) : null;
  const checkins = (await db.prepare(`SELECT id,day AS date,slot,report,created_at AS createdAt,
    length(photo)>0 AS hasPhoto FROM care_checkins WHERE request_id=? ORDER BY id`).bind(id).all()).results;
  let reports=[];
  try { reports=(await db.prepare(`SELECT id,category,body,status,admin_note AS adminNote,
      created_at AS createdAt,handled_at AS handledAt FROM care_reports
      WHERE request_id=? AND reporter_id=? ORDER BY created_at DESC,id DESC`).bind(id,uid).all()).results; } catch { /* migration may be pending */ }
  let payment=null, refunds=[];
  try {
      payment=await db.prepare(`SELECT id,order_type AS orderType,order_id AS orderId,status,amount_cents AS amountCents,
      platform_fee_cents AS platformFeeCents,payee_cents AS payeeCents,provider,provider_trade_no AS providerTradeNo,
      created_at AS createdAt,paid_at AS paidAt,held_at AS heldAt,released_at AS releasedAt,updated_at AS updatedAt,note
      FROM payment_orders WHERE order_type='care' AND order_id=? AND (payer_id=? OR payee_id=?)`).bind(id,uid,uid).first();
    if (payment) refunds=(await db.prepare(`SELECT id,amount_cents AS amountCents,reason,status,created_at AS createdAt,
      reviewed_at AS reviewedAt,processed_at AS processedAt FROM payment_refunds WHERE payment_id=? ORDER BY id DESC`).bind(payment.id).all()).results;
  } catch { /* payment migration may not be installed yet */ }
  const order = { ...cleanRequest(row,offers), isOwner, owner:row.owner,checkins,today:todayString(),payment, paymentStatus:payment?.status || null,refunds,
    sitter:row.sitterId ? (row.sitter || '喂养师') : null,
    messages:after ? messages : messages.reverse(), more:results.length>pageSize,
    records, reviews, reports, events, reschedule, canAddRecord: Boolean(row.sitterId===uid && ['matched','in_progress'].includes(row.status)),
    canReschedule: Boolean(participant && ['matched','in_progress'].includes(row.status) && !reschedule),
    canRespondReschedule: Boolean(reschedule && reschedule.proposerId!==uid),
    canReview, sitterCredit, revieweeRole: isOwner ? '喂养师' : '主人' };
  order.dispatch=isOwner&&row.status==='open'?await progress(db,id):null;
  order.safety=row.sitterId?await safetyDetails(db,id,uid):null;
  return reply({accountId:uid,order});
}

function validatePhoto(value) {
  if (!value) return '';
  if (typeof value === 'string' && value.length<=54000 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    try {
      const bytes = atob(value.slice(23));
      if (bytes.length>100 && bytes.endsWith('\xff\xd9')) return value;
    } catch { /* report bad image below */ }
  }
  throw new Invalid('请重新选择 JPG、PNG 或 WebP 图片。');
}
async function inquiry(db, uid, query, body, reply) {
  if (!body && query.get('list') === '1') {
    const rows = await db.prepare(`
      SELECT i.id,
        i.customer_id AS customerId,
        i.sitter_id AS sitterId,
        i.customer_paused AS customerPaused,
        i.sitter_paused AS sitterPaused,
        s.status AS sitterStatus,
        json_extract(s.details,'$.name') AS sitterName,
        (SELECT m.body FROM care_inquiry_messages m WHERE m.thread_id=i.id ORDER BY m.id DESC LIMIT 1) AS lastBody,
        (SELECT m.created_at FROM care_inquiry_messages m WHERE m.thread_id=i.id ORDER BY m.id DESC LIMIT 1) AS lastAt,
        (SELECT n.read_at FROM member_inbox n WHERE n.account_id=? AND n.kind='inquiry'
          AND n.destination='#conversation/'||i.id LIMIT 1) AS readAt
      FROM care_inquiries i
      JOIN sitter_applications s ON s.account_id=i.sitter_id
      WHERE ? IN (i.customer_id,i.sitter_id)
      ORDER BY COALESCE(lastAt,0) DESC, i.id DESC LIMIT 100`)
      .bind(uid,uid).all();
    return reply({accountId:uid,items:rows.results.map(row=>({
      id:row.id,
      peer:row.customerId===uid ? (row.sitterName || '喂养师') : '宠物主人 · '+row.id.slice(0,5).toUpperCase(),
      lastBody:row.lastBody || '还没有消息，先打个招呼吧',
      lastAt:row.lastAt || 0,
      unread:row.readAt===null && row.lastAt>0,
      paused:Boolean(row.customerId===uid ? row.customerPaused : row.sitterPaused),
      available:row.sitterStatus==='approved' && !Boolean(row.customerId===uid ? row.customerPaused : row.sitterPaused)
    }))});
  }
  const target = body ? body.target : query.get('target');
  const thread = body ? body.thread : query.get('thread');
  if (Boolean(target)===Boolean(thread)) throw new Invalid('请选择一位喂养师或一条会话。');
  const key=uuid(target || thread,'会话编号');
  const row = await db.prepare(`SELECT i.id,i.customer_id AS customer,i.customer_paused AS customerPaused,
      i.sitter_paused AS sitterPaused,s.account_id AS sitter,s.status,json_extract(s.details,'$.name') AS name
    FROM sitter_applications s LEFT JOIN care_inquiries i ON i.sitter_id=s.account_id
      ${target?'AND i.customer_id=?':''}
    WHERE ${target?"s.id=? AND s.status='approved'":"i.id=? AND ? IN (i.customer_id,i.sitter_id)"}`)
    .bind(...(target ? [uid,key] : [key,uid])).first();
  if (!row) return invalid('暂时无法查看此咨询。',reply,404);
  if (target && row.sitter===uid) return invalid('这是你自己的喂养师主页。',reply,409);
  const customer = uid!==row.sitter;
  if (body) {
    if (typeof body.paused==='boolean' && thread) {
      await db.prepare(`UPDATE care_inquiries SET ${customer?'customer_paused':'sitter_paused'}=?
        WHERE id=? AND ? IN (customer_id,sitter_id)`).bind(Number(body.paused),row.id,uid).run();
      return reply({accountId:uid,paused:body.paused});
    }
    const message = text(body.body,500,'咨询消息',1);
    checkPrivacy(message);
    const statements=[];
    if (!row.id) statements.push(db.prepare(`INSERT INTO care_inquiries(id,customer_id,sitter_id)
      SELECT ?,?,account_id FROM sitter_applications WHERE id=? AND status='approved' AND account_id=?
      ON CONFLICT(customer_id,sitter_id) DO NOTHING`).bind(crypto.randomUUID(),uid,key,row.sitter));
    statements.push(db.prepare(`INSERT INTO care_inquiry_messages(thread_id,sender_id,body)
      SELECT i.id,?,? FROM care_inquiries i JOIN sitter_applications s ON s.account_id=i.sitter_id
      WHERE i.customer_id=? AND i.sitter_id=? AND s.status='approved' AND i.customer_paused=0 AND i.sitter_paused=0
      RETURNING thread_id AS thread`).bind(uid,message,row.customer || uid,row.sitter));
    const result = (await db.batch(statements)).at(-1).results[0];
    if (!result) return invalid('咨询已暂停，请刷新会话。',reply,409);
    return reply({accountId:uid,thread:result.thread},201);
  }
  const before = cursor(query.get('before')), after = cursor(query.get('after'));
  if (before && after) throw new Invalid('请选择一个翻页方向。');
  const info = {accountId:uid,thread:row.id,customer,
    peer:customer ? (row.status==='approved'?row.name:'喂养师') : '宠物主人 · '+row.id.slice(0,5).toUpperCase(),
    paused:Boolean(customer?row.customerPaused:row.sitterPaused),
    available:row.status==='approved' && !row.customerPaused && !row.sitterPaused};
  if (!row.id) return reply({...info,messages:[],more:false});
  const [page,notice] = await db.batch([
    db.prepare(`SELECT id,sender_id AS sender,body,created_at AS createdAt FROM care_inquiry_messages
      WHERE thread_id=? AND id ${after?'> ? ORDER BY id ASC':'< ? ORDER BY id DESC'} LIMIT ?`)
      .bind(row.id,after || before || Number.MAX_SAFE_INTEGER,pageSize+1),
    db.prepare(`SELECT id FROM member_inbox WHERE account_id=? AND kind='inquiry'
      AND destination=? AND read_at IS NULL`).bind(uid,'#conversation/'+row.id)
  ]);
  const messages=page.results.slice(0,pageSize).map(({sender,...m})=>({...m,own:sender===uid}));
  const more=page.results.length>pageSize;
  // Mark only the exact inbox row for the latest message actually fetched.
  const noticeId = !before && !(after && more) && messages.length ? notice.results[0]?.id : null;
  return reply({...info,noticeId,messages:after?messages:messages.reverse(),more});
}
async function sendMessage(db, uid, body, reply) {
  const id = uuid(body.requestId,'订单编号');
  const photo = validatePhoto(body.photo);
  const message = text(body.body,500,'消息',photo ? 0 : 1);
  checkPrivacy(message);
  const result = await db.prepare(`INSERT INTO care_messages(request_id,sender_id,body,photo)
    SELECT r.id,?,?,? FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
    WHERE r.id=? AND (r.owner_id=? OR o.sitter_id=?) AND r.status IN ('matched','in_progress')
    RETURNING id,created_at AS createdAt`).bind(uid,message,photo,id,uid,uid).first();
  if (!result) return invalid('仅已确认的订单双方可在服务结束前发送消息。',reply,409);
  return reply({accountId:uid,message:{...result,body:message,photo,own:true}},201);
}

async function addRecord(db, uid, body, reply) {
  const id = uuid(body.requestId, '订单编号');
  const photo = validatePhoto(body.photo);
  const message = text(body.body, 500, '服务记录', photo ? 0 : 1);
  checkPrivacy(message);
  const result = await db.prepare(`INSERT INTO care_service_records(request_id,author_id,body,photo)
    SELECT r.id,?,?,? FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
    WHERE r.id=? AND o.sitter_id=? AND r.status IN ('matched','in_progress')
    RETURNING id,body,photo,created_at AS createdAt`).bind(uid,message,photo,id,uid).first();
  return result ? reply({accountId:uid,record:{...result,own:true,author:'喂养师'}},201) :
    invalid('仅已确认的喂养师可在服务进行中添加记录。',reply,409);
}

const reviewTags = ['认真负责','沟通顺畅','按时到达','照护细致','宠物友好','信息完整','配合顺畅'];
const reviewDimensions = ['守时','沟通','照护','宠物友好'];
async function addReview(db, uid, body, reply) {
  const id = uuid(body.requestId, '订单编号');
  const rating = integer(body.rating,1,5,'评分');
  const tags = Array.isArray(body.tags) ? [...new Set(body.tags)] : [];
  if (tags.length > 3 || tags.some(tag => !reviewTags.includes(tag))) throw new Invalid('请检查评价标签。');
  const dimensions = body.dimensions && typeof body.dimensions === 'object' && !Array.isArray(body.dimensions) ? body.dimensions : {};
  const detail = Object.fromEntries(reviewDimensions.map(key => [key, integer(Number(dimensions[key] ?? rating),1,5,'分项评分')]));
  const message = text(body.body,500,'评价内容');
  checkPrivacy(message);
  const existing = await db.prepare('SELECT 1 FROM care_reviews WHERE request_id=? AND reviewer_id=?').bind(id,uid).first();
  if (existing) return invalid('你已经评价过这个订单。',reply,409);
  let result;
  try {
    result = await db.prepare(`INSERT INTO care_reviews(request_id,reviewer_id,reviewee_id,rating,tags,body,rating_detail)
      SELECT r.id,?,CASE WHEN r.owner_id=? THEN o.sitter_id ELSE r.owner_id END,?,?,?,?
      FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
      WHERE r.id=? AND r.status='completed' AND (r.owner_id=? OR o.sitter_id=?)
      RETURNING id,rating,tags,body,rating_detail AS ratingDetail,created_at AS createdAt,reviewer_id AS reviewerId,reviewee_id AS revieweeId`).bind(uid,uid,rating,JSON.stringify(tags),message,JSON.stringify(detail),id,uid,uid).first();
  } catch (error) {
    if (String(error.message).includes('UNIQUE constraint failed')) return invalid('你已经评价过这个订单。',reply,409);
    throw error;
  }
  if (!result) return invalid('订单未完成、你不是参与者，或已经提交过评价。',reply,409);
  const {reviewerId,revieweeId,...review} = result;
  return reply({accountId:uid,review:{...review,tags,ratingDetail:detail,own:true,role:reviewerId===uid?'评价方':'',revieweeRole:revieweeId===uid?'我':''}},201);
}

async function earnings(db, uid, reply) {
  const rows = await db.prepare(`SELECT r.status,r.updated_at AS updatedAt,
      CAST(json_extract(r.details,'$.budget') AS INTEGER)*COALESCE(json_array_length(r.details,'$.visits'),1)+COALESCE(json_extract(r.details,'$.tip'),0) AS budget
    FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.sitter_id=? AND o.status='accepted'
    UNION ALL SELECT CASE WHEN b.status='confirmed' THEN 'in_progress' ELSE b.status END,b.updated,b.total/100.0
    FROM home_bookings b JOIN homes h ON h.id=b.home_id WHERE h.host=? AND h.kind='stay' AND b.status IN ('confirmed','completed')`).bind(uid,uid).all();
  const items = rows.results;
  const now = new Date(Date.now()+8*3600000), month = now.toISOString().slice(0,7);
  const completed = items.filter(item=>item.status==='completed');
  const pending = items.filter(item=>['matched','in_progress'].includes(item.status));
  const monthCompleted = completed.filter(item=>new Date(item.updatedAt*1000+8*3600000).toISOString().slice(0,7)===month);
  const [ledger,summary,payouts,balance] = await db.batch([
    db.prepare(`SELECT request_id AS requestId,kind,gross_cents AS grossCents,platform_fee_cents AS platformFeeCents,
      sitter_cents AS sitterCents,status,created_at AS createdAt,paid_at AS paidAt,pet_name AS petName,
      service_label AS serviceLabel,service_date AS serviceDate FROM service_ledger
      WHERE earner=? ORDER BY created_at DESC,id DESC LIMIT 100`).bind(uid),
    db.prepare(`SELECT SUM(sitter_cents) AS totalCents,SUM(platform_fee_cents) AS platformFeeCents,
        SUM(CASE WHEN status IN ('approved','paid') THEN sitter_cents ELSE 0 END) AS earnedCents,
        SUM(CASE WHEN status IN ('pending','held') THEN sitter_cents ELSE 0 END) AS pendingCents,
        SUM(CASE WHEN status='paid' THEN sitter_cents ELSE 0 END) AS paidCents,
        SUM(CASE WHEN status IN ('approved','paid') AND strftime('%Y-%m',created_at,'unixepoch','+8 hours')=? THEN sitter_cents ELSE 0 END) AS monthCents
      FROM service_ledger WHERE earner=? AND status IN ('pending','held','approved','paid')`).bind(month,uid),
    db.prepare(`SELECT id,amount_cents AS amountCents,status,note,created_at AS createdAt,reviewed_at AS reviewedAt,paid_at AS paidAt
      FROM sitter_withdrawals WHERE account_id=? ORDER BY created_at DESC,id DESC LIMIT 50`).bind(uid),
    db.prepare(`SELECT available,EXISTS(SELECT 1 FROM homes WHERE host=account_id AND kind='stay') AS isHost,
      (SELECT COALESCE(SUM(amount_cents),0) FROM sitter_withdrawals WHERE account_id=? AND status IN ('pending','approved')) AS reserved,
      (SELECT COALESCE(SUM(amount_cents),0) FROM sitter_withdrawals WHERE account_id=? AND status='paid') AS paid
      FROM service_balances WHERE account_id=?`).bind(uid,uid,uid)
  ]);
  const settlements=ledger.results, withdrawals=payouts.results, totals=summary.results[0], funds=balance.results[0];
  const reservedCents=funds.reserved, availableCents=Math.max(0,funds.available);
  return reply({accountId:uid,isSitter:items.length>0,isHost:Boolean(funds.isHost),completedCount:completed.length,
    estimatedIncome:completed.reduce((sum,item)=>sum+(item.budget||0),0),pendingCount:pending.length,
    monthCompletedCount:monthCompleted.length,monthEstimatedIncome:monthCompleted.reduce((sum,item)=>sum+(item.budget||0),0),
    settlementRate:10,settlementCents:Number(totals.totalCents||0),totalEarnedCents:Number(totals.totalCents||0),platformFeeCents:Number(totals.platformFeeCents||0),
    earnedCents:Number(totals.earnedCents||0),pendingSettlementCents:Number(totals.pendingCents||0),
    paidCents:Number(totals.paidCents||0)+funds.paid,monthEarnedCents:Number(totals.monthCents||0),settlements,
    withdrawals,withdrawalReservedCents:reservedCents,availableWithdrawalCents:availableCents});
}
async function requestWithdrawal(db,uid,body,reply) {
  const amount=integer(body.amountCents,100,99999999,'提现金额');
  const note=text(body.note,300,'提现备注');
  const result=await db.prepare(`INSERT INTO sitter_withdrawals(account_id,amount_cents,note)
    SELECT account_id,?,? FROM service_balances WHERE account_id=? AND available>=?
    RETURNING id,amount_cents AS amountCents,status,created_at AS createdAt`).bind(amount,note,uid,amount).first();
  return result ? reply({accountId:uid,withdrawal:result},201) : invalid('提现金额超过当前可提现余额。',reply,409);
}
async function credit(db, uid, reply) {
  const stats = await creditStats(db, [uid]);
  return reply({accountId:uid,...(stats.get(uid) || {})});
}

function decodeReview(value) {
  if (!value) return null;
  const review = parse(value);
  return review && review.id ? {...review, tags: parse(review.tags), ratingDetail: parse(review.ratingDetail)} : null;
}

async function orderCenter(db, uid, reply, query) {
  const offset = cursor(query.get('offset'));
  const limit = 100;
  // Count across the full order history, independently of the lists' page size.
  const totals = await db.prepare(`WITH mine AS (
      SELECT id, status FROM care_requests WHERE owner_id=?
      UNION ALL
      SELECT r.id, r.status FROM care_offers o JOIN care_requests r ON r.id=o.request_id
        WHERE o.sitter_id=? AND o.status='accepted'
    )
    SELECT COUNT(CASE WHEN status='open' THEN 1 END) AS published,
      COUNT(CASE WHEN status IN ('matched','in_progress') THEN 1 END) AS active,
      COUNT(CASE WHEN status='completed' THEN 1 END) AS completed,
      COUNT(CASE WHEN status='cancelled' THEN 1 END) AS cancelled,
      COUNT(CASE WHEN status='completed' AND NOT EXISTS (
        SELECT 1 FROM care_reviews v WHERE v.request_id=mine.id AND v.reviewer_id=?) THEN 1 END) AS reviewable,
      COUNT(CASE WHEN status='completed' AND EXISTS (
        SELECT 1 FROM care_reviews v WHERE v.request_id=mine.id AND v.reviewee_id=? AND v.hidden_at IS NULL) THEN 1 END) AS receivedReviews
    FROM mine`).bind(uid,uid,uid,uid).first();
  if (query.get('summary')==='1') return reply({accountId:uid,stats:totals});

  const reviewColumns = `(SELECT COUNT(*) FROM care_checkins c WHERE c.request_id=r.id) AS checkinCount,
    (SELECT json_object('date',v.day,'slot',v.slot) FROM care_visits v WHERE v.request_id=r.id
      AND NOT EXISTS(SELECT 1 FROM care_checkins c WHERE c.request_id=r.id AND c.day=v.day AND c.slot=v.slot)
      ORDER BY v.day,CASE v.slot WHEN '上午' THEN 1 WHEN '下午' THEN 2 ELSE 3 END LIMIT 1) AS nextVisit,
    EXISTS(SELECT 1 FROM care_reviews v WHERE v.request_id=r.id AND v.reviewer_id=?) AS reviewed,
    (SELECT json_object('id',v.id,'rating',v.rating,'tags',v.tags,'body',v.body,'ratingDetail',v.rating_detail,'createdAt',v.created_at)
      FROM care_reviews v WHERE v.request_id=r.id AND v.reviewer_id=? AND v.hidden_at IS NULL) AS myReview,
    (SELECT json_object('id',v.id,'rating',v.rating,'tags',v.tags,'body',v.body,'ratingDetail',v.rating_detail,'createdAt',v.created_at)
      FROM care_reviews v WHERE v.request_id=r.id AND v.reviewee_id=? AND v.hidden_at IS NULL) AS receivedReview`;
  const [owned, assigned] = await db.batch([
    db.prepare(`SELECT r.id,r.details,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,
        (SELECT COUNT(*) FROM care_offers o WHERE o.request_id=r.id AND o.status='pending') AS pendingOffers,
        (SELECT p.status FROM payment_orders p WHERE p.order_type='care' AND p.order_id=r.id LIMIT 1) AS paymentStatus,
        json_extract(s.details,'$.name') AS sitter, ${reviewColumns}
      FROM care_requests r
      LEFT JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
      LEFT JOIN sitter_applications s ON s.account_id=o.sitter_id
      WHERE r.owner_id=? ORDER BY r.updated_at DESC,r.id LIMIT ? OFFSET ?`).bind(uid,uid,uid,uid,limit+1,offset),
    db.prepare(`SELECT r.id,r.details,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,
        ${ownerName} AS owner,
        (SELECT p.status FROM payment_orders p WHERE p.order_type='care' AND p.order_id=r.id LIMIT 1) AS paymentStatus,
        ${reviewColumns}
      FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.sitter_id=? AND o.status='accepted'
      JOIN accounts account ON account.id=r.owner_id
      LEFT JOIN member_profiles p ON p.account_id=r.owner_id
      WHERE r.status IN ('matched','in_progress','completed','cancelled')
      ORDER BY r.updated_at DESC,r.id LIMIT ? OFFSET ?`).bind(uid,uid,uid,uid,limit+1,offset)
  ]);
  const clean = (row, role) => ({
    id: row.id, role, status: row.status, details: parse(row.details),
    checkinCount: row.checkinCount, nextVisit: row.nextVisit ? parse(row.nextVisit) : null,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
    owner: row.owner || null, sitter: row.sitter || null,
    pendingOffers: Number(row.pendingOffers || 0), paymentStatus: row.paymentStatus || null, reviewed: Boolean(row.reviewed),
    myReview: decodeReview(row.myReview), receivedReview: decodeReview(row.receivedReview)
  });
  const more = owned.results.length>limit || assigned.results.length>limit;
  const published = owned.results.slice(0,limit).map(row=>clean(row,'owner'));
  const services = assigned.results.slice(0,limit).map(row=>clean(row,'sitter'));
  const completed = [...published, ...services].filter(row=>row.status==='completed').sort((a,b)=>b.updatedAt-a.updatedAt);
  return reply({accountId:uid,stats:totals,published,services,completed,more,nextOffset:offset+limit});
}

const reportCategories = ['service','privacy','safety','review','other'];
async function report(db, uid, body, reply) {
  if (!body) {
    const rows = await db.prepare(`SELECT c.id,c.request_id AS requestId,c.category,c.body,c.status,
        c.admin_note AS adminNote,c.created_at AS createdAt,c.handled_at AS handledAt,
        json_extract(r.details,'$.petName') AS petName,
        CASE json_extract(r.details,'$.service') WHEN 'cat' THEN '上门喂猫' WHEN 'dog' THEN '上门遛狗' ELSE '宠物照护' END AS serviceLabel,
        r.status AS orderStatus
      FROM care_reports c JOIN care_requests r ON r.id=c.request_id
      WHERE c.reporter_id=? ORDER BY c.created_at DESC,c.id DESC LIMIT 100`).bind(uid).all();
    return reply({accountId:uid,items:rows.results});
  }
  const requestId = uuid(body.requestId, '订单编号');
  const category = choice(body.category, reportCategories, '举报类型');
  const message = text(body.body, 500, '举报说明', 2);
  checkPrivacy(message);
  const reviewId = body.reviewId == null || body.reviewId === '' ? null : integer(body.reviewId,1,Number.MAX_SAFE_INTEGER,'评价编号');
  let result;
  try {
    result = await db.prepare(`INSERT INTO care_reports(request_id,reporter_id,review_id,category,body)
      SELECT r.id,?,?,?,? FROM care_requests r
      LEFT JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
      WHERE r.id=? AND (r.owner_id=? OR o.sitter_id=?)
        AND (? IS NULL OR EXISTS(SELECT 1 FROM care_reviews v WHERE v.id=? AND v.request_id=r.id))
      RETURNING id,request_id AS requestId,review_id AS reviewId,category,body,status,created_at AS createdAt`).bind(
        uid,reviewId,category,message,requestId,uid,uid,reviewId,reviewId).first();
  } catch (error) {
    if (String(error.message).includes('UNIQUE constraint failed')) return invalid('你已经提交过相同类型的举报。',reply,409);
    throw error;
  }
  return result ? reply({accountId:uid,report:result},201) : invalid('订单不存在、你不是参与者，或评价编号不属于该订单。',reply,409);
}

async function scheduleEvent(db, uid, body, action, reply) {
  const id = uuid(body.id || body.requestId, '订单编号');
  const row = await db.prepare(`SELECT r.id,r.owner_id AS ownerId,r.details,r.status,o.sitter_id AS sitterId
    FROM care_requests r LEFT JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
    WHERE r.id=? AND (r.owner_id=? OR o.sitter_id=?)`).bind(id,uid,uid).first();
  if (!row) return invalid('订单不存在或你无权操作。',reply,404);
  const participant = uid===row.ownerId || uid===row.sitterId;
  if (!participant) return invalid('你不是订单参与者。',reply,403);
  const note = text(body.note,action==='reschedule' ? 300 : 480,'说明');
  if (action === 'cancel') {
    const reason = choice(body.reason || '其他',cancelReasons,'取消原因');
    if (!['open','matched'].includes(row.status) || (row.status==='matched' && uid!==row.ownerId)) return invalid('当前订单状态不支持取消。',reply,409);
    const result = await db.prepare(`UPDATE care_requests SET status='cancelled',updated_at=unixepoch()
      WHERE id=? AND owner_id=? AND status IN ('open','matched') RETURNING id,status`).bind(id,uid).first();
    if (!result) return invalid('订单状态已变化，请刷新后重试。',reply,409);
    await db.prepare(`INSERT INTO care_order_events(request_id,actor_id,kind,body) VALUES(?,?,?,?)`).bind(id,uid,'cancelled',reason+(note?'：'+note:'')).run();
    return reply(result);
  }
  if (action === 'withdraw-service') {
    const reason = choice(body.reason || '其他',cancelReasons,'退出原因');
    if (row.status!=='matched' || uid!==row.sitterId) return invalid('当前订单状态不支持退出服务。',reply,409);
    const result = await db.prepare(`UPDATE care_requests SET status='cancelled',updated_at=unixepoch()
      WHERE id=? AND status='matched' AND EXISTS(SELECT 1 FROM care_offers WHERE request_id=? AND sitter_id=? AND status='accepted')
      RETURNING id,status`).bind(id,id,uid).first();
    if (!result) return invalid('订单状态已变化，请刷新后重试。',reply,409);
    await db.prepare(`INSERT INTO care_order_events(request_id,actor_id,kind,body) VALUES(?,?,?,?)`).bind(id,uid,'cancelled','喂养师申请退出：'+reason+(note?'：'+note:'')).run();
    return reply(result);
  }
  if (action === 'no-show') {
    if (!['matched','in_progress'].includes(row.status)) return invalid('当前订单状态不支持记录爽约。',reply,409);
    const reason = text(body.reason,500,'爽约说明',2);
    const result = await db.prepare(`INSERT INTO care_order_events(request_id,actor_id,kind,body)
      SELECT id,?,'no_show',? FROM care_requests WHERE id=? AND status IN ('matched','in_progress')
      AND NOT EXISTS(SELECT 1 FROM care_order_events WHERE request_id=? AND actor_id=? AND kind='no_show')
      RETURNING id,kind,body,created_at AS createdAt`).bind(uid,reason,id,id,uid).first();
    if (!result) return invalid('已提交过爽约说明或订单状态已变化。',reply,409);
    return reply({event:{...result,own:true,actor:uid===row.ownerId?'主人':'喂养师'}},201);
  }
  if (action === 'reschedule') {
    if (!['matched','in_progress'].includes(row.status)) return invalid('当前订单状态不支持改期。',reply,409);
    if (!validDate(body.newDate) || !slots.includes(body.newSlot)) return invalid('请选择未来 90 天内的有效日期和时段。',reply);
    const current=parse(row.details);
    const oldDate=body.oldDate ?? current.date,oldSlot=body.oldSlot ?? current.slot;
    const visits=planOf(current);
    if (!visits.some(v=>v.date===oldDate && v.slot===oldSlot)) throw new Invalid('请选择原定的服务时段。');
    if (visits.some(v=>v.date===body.newDate && v.slot===body.newSlot)) throw new Invalid('新时段和原有安排重复。');
    let result;
    try {
      result = await db.prepare(`INSERT INTO care_reschedules(request_id,proposer_id,old_date,old_slot,new_date,new_slot,note)
        SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM care_requests WHERE id=? AND details=? AND status IN ('matched','in_progress'))
        AND NOT EXISTS(SELECT 1 FROM care_checkins WHERE request_id=? AND day=? AND slot=?)
        RETURNING id,proposer_id AS proposerId,old_date AS oldDate,old_slot AS oldSlot,new_date AS newDate,new_slot AS newSlot,note,status,created_at AS createdAt`)
        .bind(id,uid,oldDate,oldSlot,body.newDate,body.newSlot,note,id,row.details,id,oldDate,oldSlot).first();
    } catch (error) {
      if (String(error.message).includes('UNIQUE constraint failed')) return invalid('已有待处理的改期提议，请等待对方响应。',reply,409);
      throw error;
    }
    if (!result) return invalid('该次服务已打卡或安排已变化，请刷新。',reply,409);
    await db.prepare(`INSERT INTO care_order_events(request_id,actor_id,kind,body) VALUES(?,?,?,?)`).bind(id,uid,'reschedule_requested',JSON.stringify({newDate:body.newDate,newSlot:body.newSlot,note})).run();
    return reply({reschedule:result},201);
  }
  if (action === 'reschedule-respond') {
    const response=choice(body.response,['accepted','rejected'],'改期响应');
    const pending=await db.prepare(`SELECT * FROM care_reschedules WHERE id=? AND request_id=? AND status='pending' AND proposer_id<>?`).bind(integer(body.rescheduleId,1,Number.MAX_SAFE_INTEGER,'改期编号'),id,uid).first();
    if (!pending) return invalid('改期提议已变化或你无权响应。',reply,409);
    const d=parse(row.details);
    const visits=planOf(d);
    if (response==='accepted') {
      const visit=visits.find(v=>v.date===pending.old_date && v.slot===pending.old_slot);
      if (!visit || !validDate(pending.new_date)) return invalid('原安排已变更或新日期已过，请拒绝后重新申请。',reply,409);
      visit.date=pending.new_date;
      visit.slot=pending.new_slot;
      Object.assign(d,sortVisits(visits)[0]);
    }
    const updated=await db.prepare(`UPDATE care_reschedules SET status=?,responded_at=unixepoch(),responder_id=?,replacement=?
      WHERE id=? AND status='pending'
        AND EXISTS(SELECT 1 FROM care_requests WHERE id=? AND details=? AND status IN ('matched','in_progress'))
        AND (?='rejected' OR NOT ${conflictSQL}) RETURNING id,status`)
      .bind(response,uid,response==='accepted'?JSON.stringify(d):null,pending.id,id,row.details,response,row.sitterId,id,JSON.stringify(visits)).first();
    if (!updated) return invalid('改期提议已变化或档期冲突，请核对接单日历。',reply,409);
    await db.prepare(`INSERT INTO care_order_events(request_id,actor_id,kind,body) VALUES(?,?,?,?)`).bind(id,uid,'reschedule_'+response,JSON.stringify({newDate:pending.new_date,newSlot:pending.new_slot})).run();
    return reply({reschedule:updated});
  }
  return invalid('接口不存在。',reply,404);
}

const noticeTitles = {
  inquiry:'下单前咨询',
  support_reply:'客服已回复你的工单',
  visit_due:'服务提醒 · 请提前核对安排',visit_today:'今天有上门服务',visit_overdue:'有上门服务逾期未打卡',visit_done:'喂养师已打卡，查看照护报告',
  dispatch_nudge:'还没有喂养师申请',handoff:'钥匙交接进度',pet_alert:'宠物异常提醒',
  dispatch:'自动派单 · 有适合你的新需求', invite:'宠物主人邀请你接单', visit_overdue:'服务已逾期，请完成打卡或联系对方',
  offer:'收到新的接单申请', matched:'主人已确认由你接单', upcoming:'服务即将开始，请核对安排',
  in_progress:'喂养师已开始服务', completed:'主人已确认服务完成', cancelled:'主人已取消订单', message:'有新的订单消息',
  record:'收到新的服务记录', review:'收到新的订单评价', reservation:'收到新预约', booking_confirmed:'预约已确认',
  booking_cancelled:'预约已取消', booking_declined:'预约未被接受', booking_completed:'预约已完成', home_upcoming:'预约即将开始',
  home_message:'收到新的预约消息', home_rating:'收到新的预约评价', home_review:'家庭发布审核结果', identity:'身份核验进度',
  home_checkin:'房主已确认入住', home_handover:'房主已登记离店，请确认接回', home_stay_update:'收到每日照护记录',
  home_departure:'今天是寄宿离店日，请核对交接安排',home_host_rating:'房主已评价本次寄宿',
  incident:'安全反馈进度', sitter_review:'喂养师审核结果', report:'举报处理结果', sitter_exit:'喂养师已退出，请重新发布需求', share_review:'公开评价审核结果', payment_failed:'支付超时，请重新发起支付',
  reschedule_requested:'收到改期申请', reschedule_accepted:'改期已同意', reschedule_rejected:'改期未通过', no_show:'收到未赴约反馈'
};

// Migrations create upcoming reminders. Syncing on inbox open also catches
// visits that became due while the member was offline.
async function syncVisitAlerts(db, uid) {
  const today = todayString();
  const rows = (await db.prepare(`
    SELECT v.request_id AS requestId,v.day,v.slot,
      json_extract(r.details,'$.petName') AS petName
    FROM care_visits v
    JOIN care_requests r ON r.id=v.request_id
    JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
    LEFT JOIN care_checkins c ON c.request_id=v.request_id AND c.day=v.day AND c.slot=v.slot
    WHERE r.status IN ('matched','in_progress') AND v.day<=?
      AND c.id IS NULL AND ? IN (r.owner_id,o.sitter_id)
    ORDER BY v.day,v.slot`).bind(today,uid).all()).results;
  if (!rows.length) return;
  const statements = rows.flatMap(row => {
    const kind = row.day < today ? 'visit_overdue' : 'visit_due';
    const destination = '#order/' + row.requestId;
    const summary = [row.petName || '宠物',row.day,row.slot].join(' · ');
    const list = [db.prepare(`
      INSERT INTO member_inbox(account_id,kind,destination,summary,due_at)
      SELECT ?,?,?,?,unixepoch()
      WHERE NOT EXISTS(
        SELECT 1 FROM member_inbox
        WHERE account_id=? AND destination=? AND kind IN ('visit_due','visit_overdue')
          AND instr(summary,?)>0 AND instr(summary,?)>0
      )`).bind(uid,kind,destination,summary,uid,destination,row.day,row.slot)];
    if (row.day === today) list.push(db.prepare(`
      INSERT INTO member_inbox(account_id,kind,destination,summary,due_at)
      SELECT ?,?,?,?,unixepoch()
      WHERE NOT EXISTS(SELECT 1 FROM member_inbox WHERE account_id=? AND destination=? AND kind='visit_today' AND instr(summary,?)>0)
    `).bind(uid,'visit_today',destination,summary,uid,destination,row.slot));
    return list;
  });
  await db.batch(statements);
}
async function notifications(db, uid, query, body, reply) {
  await syncVisitAlerts(db,uid);
  if (body) {
    if (body.all === true) {
      await db.prepare(`UPDATE member_inbox SET read_at=unixepoch() WHERE account_id=?
        AND read_at IS NULL AND due_at<=? AND id<=? AND due_at<=unixepoch()`)
        .bind(uid,integer(body.asOf,1,Number.MAX_SAFE_INTEGER,'提醒时间'),integer(body.through,1,Number.MAX_SAFE_INTEGER,'提醒编号')).run();
    } else {
      const ids = body.ids || [body.id];
      if (!Array.isArray(ids) || !ids.length || ids.length>20) throw new Invalid('请检查提醒编号。');
      const params = ids.map(id=>integer(id,1,Number.MAX_SAFE_INTEGER,'提醒编号'));
      await db.prepare(`UPDATE member_inbox SET read_at=unixepoch() WHERE account_id=?
        AND read_at IS NULL AND due_at<=unixepoch() AND id IN (${params.map(()=>'?').join(',')})`).bind(uid,...params).run();
    }
  }
  const category=query.get('category') || 'all';
  if (!['all','chat','orders','system'].includes(category)) throw new Invalid('消息分类无效。');
  const group=`CASE WHEN n.kind IN ('message','home_message','inquiry') THEN 'chat'
    WHEN n.kind IN ('home_review','identity','incident','sitter_review','report','share_review','support_reply') THEN 'system' ELSE 'orders' END`;
  const before = cursor(query.get('before')), time = cursor(query.get('time'));
  const [,stats, rows, dispatches] = await db.batch([
    db.prepare(`DELETE FROM care_dispatches WHERE sitter_id=? AND state='waiting' AND EXISTS
      (SELECT 1 FROM care_requests r WHERE r.id=care_dispatches.request_id AND json_extract(r.details,'$.date')<date('now','+8 hours'))`).bind(uid),
    db.prepare(`SELECT COUNT(*) AS unread,MAX(id) AS through,unixepoch() AS asOf FROM member_inbox n
      WHERE account_id=? AND due_at<=unixepoch() AND read_at IS NULL AND (?='all' OR ${group}=?)`).bind(uid,category,category),
      db.prepare(`SELECT n.id,COALESCE(c.request_id,CASE WHEN n.kind IN ('visit_done','visit_due','visit_today','visit_overdue','dispatch_nudge','pet_alert','handoff','payment_failed') THEN substr(n.destination,8) END) AS requestId,n.kind,n.destination,n.booking,n.summary,${group} AS category,
        n.due_at AS createdAt,n.read_at AS readAt,r.details
      FROM member_inbox n LEFT JOIN care_notifications c ON c.id=n.care_id LEFT JOIN care_requests r ON r.id=c.request_id
      WHERE n.account_id=? AND n.due_at<=unixepoch() AND (?='all' OR ${group}=?) AND (n.due_at,n.id)<(?,?)
      ORDER BY n.due_at DESC,n.id DESC LIMIT ?`).bind(uid,category,category,time||Number.MAX_SAFE_INTEGER,before||Number.MAX_SAFE_INTEGER,pageSize+1),
    db.prepare(`SELECT count(*) AS waiting,MAX(id) AS newest,count(*) FILTER (WHERE read_at IS NULL) AS unread
      FROM member_inbox WHERE account_id=? AND kind IN ('dispatch','invite')`).bind(uid)
  ]);
  const items = rows.results.slice(0,pageSize).map(({details,...n})=>{
    if (!details) return {...n,title:noticeTitles[n.kind] || '服务动态',body:n.summary};
    const d = parse(details);
    const times=d.visits?.filter(v=>v.date===d.date).map(v=>v.slot).join('、') || d.slot;
    if (['dispatch','invite'].includes(n.kind)) return {...n,title:noticeTitles[n.kind],
      body:[d.urgent?'加急':'',d.petName,d.service==='cat'?'上门喂猫':'上门遛狗',d.area,d.date,times,'¥'+d.budget+'/次',d.tip?'整单小费 ¥'+d.tip:''].filter(Boolean).join(' · ')};
    return {...n,title:noticeTitles[n.kind],body:[d.petName,d.service==='cat'?'上门喂猫':'上门遛狗',d.date,times].join(' · ')};
  });
  return reply({accountId:uid,...stats.results[0],dispatch:dispatches.results[0],items,more:rows.results.length>pageSize});
}

// Wait-list entries are independent from offers and never grant order access.
function publicDemand(row) {
  const item=cleanRequest(row);
  delete item.details.petId;
  delete item.details.petIds;
  const visits=Array.isArray(item.details.visits) && item.details.visits.length ? item.details.visits.length : 1;
  const base=Number(item.details.budget||0)*visits;
  const tip=Number(item.details.tip||0);
  const totalBudget=base+tip;
  const platformFee=Math.floor(base/10);
  return {...item,hasOffer:Boolean(row.offerStatus),offerStatus:row.offerStatus||null,
    visitCount:visits,totalBudget,platformFee,estimatedIncome:totalBudget-platformFee};
}
const pruneDispatches=(db,uid)=>db.prepare(`DELETE FROM care_dispatches WHERE sitter_id=? AND state='waiting'
  AND request_id IN (SELECT request_id FROM invalid_dispatches WHERE sitter_id=?)`).bind(uid,uid);
const fillDispatches=(db,uid)=>db.prepare(`INSERT INTO care_dispatches(request_id,sitter_id,source)
  SELECT request_id,sitter_id,'auto' FROM auto_dispatch_pool WHERE sitter_id=?
  ORDER BY urgent DESC,first_day,created_at DESC,request_id
  LIMIT max(0,3-(SELECT count(*) FROM care_dispatches WHERE sitter_id=? AND state='waiting' AND source='auto'))`).bind(uid,uid);

async function dispatchQueue(db,uid,sitter,focus='') {
  const [, ,settings,queue]=await db.batch([
    pruneDispatches(db,uid),fillDispatches(db,uid),
    db.prepare(`SELECT COALESCE((SELECT enabled FROM dispatch_settings WHERE sitter_id=?),1) AS enabled,
      COALESCE((SELECT minimum FROM dispatch_settings WHERE sitter_id=?),0) AS minimum,
      COALESCE((SELECT service FROM dispatch_settings WHERE sitter_id=?),'') AS service,
      COALESCE((SELECT multiday FROM dispatch_settings WHERE sitter_id=?),1) AS multiday,
      EXISTS(SELECT 1 FROM account_restrictions WHERE account_id=? AND status='active'
        AND (expires_at IS NULL OR expires_at>unixepoch())) AS blocked`).bind(uid,uid,uid,uid,uid),
    db.prepare(`SELECT r.id,r.status,r.details,r.created_at AS createdAt,r.updated_at AS updatedAt,
        d.source,d.message,d.assisted_by IS NOT NULL AS assisted,
        CASE WHEN d.source='auto' THEN max(0,d.sent_at+900-unixepoch()) END AS secondsLeft,n.id AS noticeId,n.read_at AS readAt
      FROM care_dispatches d JOIN care_requests r ON r.id=d.request_id
      JOIN care_notifications c ON c.request_id=d.request_id AND c.account_id=d.sitter_id
        AND c.kind=CASE WHEN d.source='owner' THEN 'invite' ELSE 'dispatch' END
      JOIN member_inbox n ON n.care_id=c.id
      WHERE d.sitter_id=? AND d.state='waiting' AND r.status='open'
      ORDER BY (r.id=?) DESC,d.source DESC,COALESCE(json_extract(r.details,'$.urgent'),0) DESC,json_extract(r.details,'$.date'),n.id DESC LIMIT 20`).bind(uid,focus)
  ]);
  const {enabled,blocked,minimum,service,multiday}=settings.results[0];
  return {minimum,service,multiday:Boolean(multiday),enabled:Boolean(enabled),blocked:Boolean(blocked),area:sitter.area,days:sitter.days,times:sitter.times,
    prices:Object.fromEntries(sitter.services.map(k=>[k,sitter[k+'Price']])),
    items:queue.results.map(row=>({...publicDemand(row),source:row.source,invitation:row.message,
      noticeId:row.noticeId,unread:!row.readAt,secondsLeft:row.secondsLeft,assisted:Boolean(row.assisted)}))};
}
async function dispatchAction(db,uid,body,reply) {
  const sitter=await approvedApplication(db,uid);
  if(!sitter || await activeRestriction(db,uid)) return invalid('当前账号暂不能接收派单。',reply,403);
  if(body.action==='settings' && typeof body.enabled==='boolean') {
    await db.prepare(`INSERT INTO dispatch_settings(sitter_id,enabled) VALUES(?,?)
      ON CONFLICT(sitter_id) DO UPDATE SET enabled=excluded.enabled`).bind(uid,Number(body.enabled)).run();
  } else if(body.action==='preferences') {
    const minimum=integer(body.minimum,0,9999,'最低单次预算');
    const service=choice(body.service,['',...sitter.services],'服务类型');
    if(typeof body.multiday!=='boolean')throw new Invalid('请确认是否接受多次服务。');
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO dispatch_settings(sitter_id,enabled) VALUES(?,1)').bind(uid),
      db.prepare('UPDATE dispatch_settings SET minimum=?,service=?,multiday=? WHERE sitter_id=?')
        .bind(minimum,service,Number(body.multiday),uid)
    ]);
  } else if(body.action==='skip') {
    const skipped=await db.prepare(`UPDATE care_dispatches SET state='skipped'
      WHERE request_id=? AND sitter_id=? AND state='waiting' RETURNING request_id`)
      .bind(uuid(body.requestId,'需求编号'),uid).first();
    if(!skipped) return invalid('这条派单已经处理或失效，请刷新。',reply,409);
  } else return invalid('派单设置无效。',reply);
  return reply({accountId:uid,dispatch:await dispatchQueue(db,uid,sitter)});
}

async function listRequests(db, uid, reply, query) {
  const board = query.get('board') === '1';
  const offset = board ? integer(Number(query.get('offset') || 0),0,Number.MAX_SAFE_INTEGER,'分页位置') : 0;
  const serviceFilter = query.get('service') || '';
  const areaFilter = (query.get('area') || '').trim();
  const dateFilter = query.get('date') || '';
  const maxBudget = query.get('maxBudget') || '';
  const sort = query.get('sort') || 'recommended';
  if (serviceFilter && !services.includes(serviceFilter)) throw new Invalid('服务筛选无效。');
  if (!['recommended','date','budget','income'].includes(sort)) throw new Invalid('排序方式无效。');
  if (areaFilter.length > 40 || (dateFilter && !validDate(dateFilter))) throw new Invalid('接单筛选条件无效。');
  if (maxBudget && !/^\d+$/.test(maxBudget)) throw new Invalid('请检查预算上限。');
  const budget = maxBudget ? integer(Number(maxBudget),1,9999,'预算上限') : null;
  const [app, totals, owned, offerRows, assigned] = await db.batch([
    db.prepare("SELECT status,details FROM sitter_applications WHERE account_id=?").bind(uid),
    db.prepare(`SELECT COUNT(*) AS openCount, COUNT(DISTINCT owner_id) AS families
      FROM care_requests WHERE status='open' AND json_extract(details,'$.date')>=date('now','+8 hours')`),
    ...(board ? [] : [
    db.prepare('SELECT id,details,status,created_at AS createdAt,updated_at AS updatedAt FROM care_requests WHERE owner_id=? ORDER BY created_at DESC LIMIT 50').bind(uid),
    db.prepare(`SELECT ${offerColumns} WHERE o.request_id IN (SELECT id FROM care_requests WHERE owner_id=?) ORDER BY o.created_at`).bind(uid),
    db.prepare(`SELECT r.id,r.details,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,
      o.status AS offerStatus,${ownerName} AS owner,o.message
      FROM care_requests r JOIN care_offers o ON o.request_id=r.id JOIN accounts account ON account.id=r.owner_id LEFT JOIN member_profiles p ON p.account_id=r.owner_id
      WHERE o.sitter_id=? AND o.status='accepted' ORDER BY r.updated_at DESC LIMIT 50`).bind(uid)
    ])
  ]);
  const opportunities = [];
  let matches = 0, dispatch=null;
  const applicationStatus = app.results[0]?.status || null;
  const sitter = applicationStatus === 'approved' && parse(app.results[0].details);
  if (sitter) {
    if(board) dispatch=await dispatchQueue(db,uid,sitter,query.get('focus')||'');
    const open = await db.prepare(`SELECT r.id,r.details,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,
      o.status AS offerStatus, COUNT(*) OVER () AS matches
      FROM care_requests r LEFT JOIN care_offers o ON r.id=o.request_id AND o.sitter_id=?
      WHERE r.status='open' AND r.owner_id<>? AND json_extract(r.details,'$.city')=?
      AND NOT EXISTS(SELECT 1 FROM account_restrictions x WHERE x.account_id=r.owner_id AND x.status='active'
        AND (x.expires_at IS NULL OR x.expires_at>unixepoch()))
      AND json_extract(r.details,'$.service') IN (SELECT value FROM json_each(?))
      AND (?='' OR json_extract(r.details,'$.service')=?)
      AND (?='' OR instr(lower(json_extract(r.details,'$.area')),lower(?))>0)
      AND (?='' OR EXISTS(SELECT 1 FROM care_visits v WHERE v.request_id=r.id AND v.day=?))
      AND (? IS NULL OR CAST(json_extract(r.details,'$.budget') AS INTEGER)<=?)
      AND json_extract(r.details,'$.date')>=date('now','+8 hours')
      ORDER BY COALESCE(json_extract(r.details,'$.urgent'),0) DESC,
        CASE WHEN ?='recommended' THEN (rtrim(trim(json_extract(r.details,'$.area')),'区')=rtrim(?,'区')) ELSE 0 END DESC,
        CASE WHEN ?='recommended' THEN (json_extract(r.details,'$.budget')>=CASE json_extract(r.details,'$.service') WHEN 'cat' THEN ? ELSE ? END) ELSE 0 END DESC,
        CASE WHEN ?='budget' THEN CAST(json_extract(r.details,'$.budget') AS INTEGER) END DESC,
        CASE WHEN ?='income' THEN (
          CAST(json_extract(r.details,'$.budget') AS INTEGER)*COALESCE(json_array_length(r.details,'$.visits'),1)
          +COALESCE(json_extract(r.details,'$.tip'),0)
          -CAST(CAST(json_extract(r.details,'$.budget') AS INTEGER)*COALESCE(json_array_length(r.details,'$.visits'),1)/10 AS INTEGER)
        ) END DESC,
        CASE WHEN ? IN ('date','recommended') THEN json_extract(r.details,'$.date') END,
        r.created_at DESC,r.id LIMIT ? OFFSET ?`).bind(
      uid,uid,sitter.city,JSON.stringify(sitter.services),serviceFilter,serviceFilter,areaFilter,areaFilter,
      dateFilter,dateFilter,budget,budget,sort,sitter.area,sort,sitter.catPrice||0,sitter.dogPrice||0,sort,sort,sort,board?pageSize:100,offset).all();
    matches = open.results[0]?.matches || 0;
    const availability = open.results.length ? await availabilityMap(db,uid) : new Map();
    for (const row of open.results) {
      const request = publicDemand(row);
      const conflict = conflictHint(planOf(request.details),availability);
      opportunities.push({...request,conflict,...sitterMatch(sitter,request.details,conflict)});
    }
  }
  const result = {accountId:uid, isSitter:Boolean(sitter), city:sitter?.city || '', sort, ...totals.results[0], matches, opportunities};
  if (board) return reply({...result, dispatch,applicationStatus, more:offset+opportunities.length < matches});
  const offers = new Map();
  for (const row of offerRows.results) {
    if (!offers.has(row.requestId)) offers.set(row.requestId, []);
    offers.get(row.requestId).push(row);
  }
  const ownedRequests = owned.results.map(row => cleanRequest(row, offers.get(row.id) || []));
  for (const request of ownedRequests) {
    if (request.status === 'open') request.recommendedSitters = await recommendedSitters(db,uid,request);
  }
  return reply({ ...result, owned: ownedRequests,
    assigned: assigned.results.map(row => ({...cleanRequest(row), offerStatus:row.offerStatus, owner:row.owner, message:row.message})) });
}

function sortVisits(visits) {
  return visits.sort((a,b)=>a.date.localeCompare(b.date) || slots.indexOf(a.slot)-slots.indexOf(b.slot));
}
function planned(body) {
  if (body.visits === undefined) return null;
  if (!Array.isArray(body.visits) || !body.visits.length || body.visits.length>273)
    throw new Invalid('请至少选择一个服务时段。');
  const seen = new Set();
  return sortVisits(body.visits.map(v=>{
    if (!validDate(v?.date) || !slots.includes(v.slot)) throw new Invalid('请检查服务日期和时段。');
    const key = v.date+v.slot;
    if (seen.has(key)) throw new Invalid('同一天的服务时段不能重复。');
    seen.add(key);
    return {date:v.date,slot:v.slot};
  }));
}

// Bind the whole candidate itinerary, sitter and excluded order in one statement.
// Repeat this predicate inside each write so two concurrent confirmations cannot double-book.
const conflictSQL = `EXISTS (
  WITH params AS (SELECT ? AS sitter, ? AS exclude_id),
    incoming AS (SELECT json_extract(value,'$.date') AS day,json_extract(value,'$.slot') AS slot FROM json_each(?)),
    busy AS (SELECT v.day, v.slot FROM sitter_visits v, params p WHERE v.sitter_id=p.sitter AND v.request_id<>p.exclude_id
      AND (v.status<>'completed' OR v.checked_at IS NOT NULL))
  SELECT 1 FROM incoming i CROSS JOIN params p
    LEFT JOIN sitter_availability a ON a.sitter_id=p.sitter AND a.day=i.day
  WHERE (a.day IS NOT NULL AND i.slot NOT IN (SELECT value FROM json_each(a.slots)))
    OR EXISTS(SELECT 1 FROM busy b WHERE b.day=i.day AND b.slot=i.slot)
    OR (SELECT count(*) FROM incoming n WHERE n.day=i.day) + (SELECT count(*) FROM busy b WHERE b.day=i.day)>COALESCE(a.capacity,3)
)`;
async function availabilityMap(db,uid) {
  const [available,busy]=await db.batch([
    db.prepare("SELECT day,slots,capacity FROM sitter_availability WHERE sitter_id=? AND day>=date('now','+8 hours')").bind(uid),
    db.prepare(`SELECT day,slot FROM sitter_visits WHERE sitter_id=? AND day>=date('now','+8 hours')
      AND (status<>'completed' OR checked_at IS NOT NULL)`).bind(uid)
  ]);
  const map=new Map(available.results.map(a=>[a.day,{allowed:parse(a.slots),capacity:a.capacity,busy:[]}]));
  for(const v of busy.results) {
    if(!map.has(v.day)) map.set(v.day,{allowed:slots,capacity:3,busy:[]});
    map.get(v.day).busy.push(v.slot);
  }
  return map;
}
function conflictHint(visits,map) {
  const count=new Map();
  for (const v of visits) {
    const day=map.get(v.date);
    if (!day) continue;
    const total=(count.get(v.date)||0)+1;
    count.set(v.date,total);
    if (!day.allowed.includes(v.slot)) return v.date+' '+v.slot+' 未开放';
    if (day.busy.includes(v.slot)) return v.date+' '+v.slot+' 已有安排';
    if (day.busy.length+total>day.capacity) return v.date+' 超过接单上限';
  }
  return '';
}
const planOf = d => d.visits || [{date:d.date,slot:d.slot}];

function sitterMatch(details, request, conflict = '') {
  const reasons = [];
  let score = 40;
  if (details.city === request.city) score += 18;
  if (details.area && request.area && details.area.trim().replace(/区$/,'')===request.area.trim().replace(/区$/,'')) {
    score += 18;
    reasons.push('区域匹配');
  }
  if (Array.isArray(details.services) && details.services.includes(request.service)) {
    score += 15;
    reasons.push(request.service === 'cat' ? '喂猫经验' : '遛狗经验');
  }
  if (!conflict) {
    score += 18;
    reasons.push('日历无冲突');
  } else score -= 25;
  const price = Number(details[request.service + 'Price']);
  if (Number.isFinite(price) && price > 0 && price <= Number(request.budget)) {
    score += 8;
    reasons.push('预算合适');
  }
  const credit = Number(details.creditScore);
  if (Number.isFinite(credit)) {
    score += Math.round(Math.max(0, Math.min(10, (credit - 70) / 3)));
    if (credit >= 85) reasons.push('信用分较高');
  }
  const reliability = Number(details.reliabilityRate);
  if (Number.isFinite(reliability) && reliability >= 95) reasons.push('履约稳定');
  const rating = Number(details.avgRating);
  if (Number.isFinite(rating) && rating >= 4.8) reasons.push('评价优秀');
  if (Number(details.completedCount) >= 3) reasons.push('服务经验丰富');
  if (conflict) reasons.push('档期需调整');
  return { matchScore: Math.max(0, Math.min(100, score)), matchReasons: reasons.slice(0, 4) };
}

async function sitterAvailabilityMaps(db, ids) {
  const unique = [...new Set(ids)].filter(Boolean);
  if (!unique.length) return new Map();
  const marks = unique.map(() => '?').join(',');
  const [available, busy] = await db.batch([
    db.prepare(`SELECT sitter_id AS sitterId,day,slots,capacity FROM sitter_availability
      WHERE sitter_id IN (${marks}) AND day>=date('now','+8 hours')`).bind(...unique),
    db.prepare(`SELECT sitter_id AS sitterId,day,slot FROM sitter_visits
      WHERE sitter_id IN (${marks}) AND day>=date('now','+8 hours')
      AND (status<>'completed' OR checked_at IS NOT NULL)`).bind(...unique)
  ]);
  const maps = new Map(unique.map(id => [id, new Map()]));
  for (const row of available.results) maps.get(row.sitterId).set(row.day, {allowed:parse(row.slots),capacity:row.capacity,busy:[]});
  for (const row of busy.results) {
    const map = maps.get(row.sitterId);
    if (!map.has(row.day)) map.set(row.day,{allowed:slots,capacity:3,busy:[]});
    map.get(row.day).busy.push(row.slot);
  }
  return maps;
}

async function recommendedSitters(db, ownerId, request) {
  const requestDetails = request.details || request;
  const rows = (await db.prepare(`SELECT s.id,s.account_id AS accountId,s.details,p.avatar,
      o.status AS offerStatus,EXISTS(SELECT 1 FROM care_dispatches d WHERE d.request_id=? AND d.sitter_id=s.account_id
        AND d.source='owner' AND d.state='waiting') AS invited
    FROM sitter_applications s LEFT JOIN member_profiles p ON p.account_id=s.account_id
    LEFT JOIN care_offers o ON o.request_id=? AND o.sitter_id=s.account_id
    WHERE s.status='approved' AND s.account_id<>? AND json_extract(s.details,'$.city')=?
      AND NOT EXISTS(SELECT 1 FROM account_restrictions x WHERE x.account_id=s.account_id
        AND x.status='active' AND (x.expires_at IS NULL OR x.expires_at>unixepoch()))
      AND NOT EXISTS(SELECT 1 FROM care_dispatches d WHERE d.sitter_id=s.account_id AND d.request_id=?
        AND d.state IN ('skipped','applied') AND o.status IS NULL)
    ORDER BY s.reviewed_at DESC,s.id LIMIT 30`).bind(request.id || '',request.id || '',ownerId,requestDetails.city,request.id || '').all()).results;
  const candidates = rows.map(row => ({row,details:parse(row.details)}))
    .filter(item => Array.isArray(item.details.services) && item.details.services.includes(requestDetails.service));
  if (!candidates.length) return [];
  const maps = await sitterAvailabilityMaps(db,candidates.map(item=>item.row.accountId));
  const credits = await creditStats(db,candidates.map(item=>item.row.accountId));
  return candidates.map(({row,details}) => {
    const credit = publicCredit(credits.get(row.accountId) || {});
    const merged = {...details,...credit};
    const conflict = conflictHint(planOf(requestDetails),maps.get(row.accountId) || new Map());
    const match = sitterMatch(merged,requestDetails,conflict);
    return {id:row.id,name:details.name || '喂养师',city:details.city,area:details.area,
      avatar:row.avatar || 'logo',price:Number(details[requestDetails.service+'Price']) || null,
      creditScore:credit.creditScore,creditLabel:credit.creditLabel,completedCount:credit.completedCount,
      avgRating:credit.avgRating,reliabilityRate:credit.reliabilityRate,conflict,invited:Boolean(row.invited),available:!conflict,offerStatus:row.offerStatus || null,...match};
  }).sort((a,b)=>b.matchScore-a.matchScore || Number(b.completedCount)-Number(a.completedCount) || a.id.localeCompare(b.id)).slice(0,5);
}

async function calendar(db,uid,query,body,reply) {
  const sitter = await approvedApplication(db,uid);
  if (!sitter) return invalid('通过喂养师审核后可使用接单日历。',reply,403);
  if (body) {
    if (!validDate(body.date) || !Array.isArray(body.slots) || !body.slots.every(s=>slots.includes(s))
        || new Set(body.slots).size!==body.slots.length) throw new Invalid('请检查日期和可接时段。');
    const capacity=integer(body.capacity,body.slots.length?1:0,body.slots.length,'每日接单上限');
    const reason=text(body.reason,120,'临时关闭原因',0);
    const values=JSON.stringify(body.slots);
    const saved=await db.prepare(`INSERT INTO sitter_availability(sitter_id,day,slots,capacity)
      SELECT ?,?,?,? WHERE NOT EXISTS (
        SELECT 1 FROM sitter_visits WHERE sitter_id=? AND day=? AND (status<>'completed' OR checked_at IS NOT NULL)
        GROUP BY day HAVING count(*)>? OR SUM(slot NOT IN (SELECT value FROM json_each(?)))>0)
      ON CONFLICT(sitter_id,day) DO UPDATE SET slots=excluded.slots,capacity=excluded.capacity,reason=?
      RETURNING day,slots,capacity,reason`).bind(uid,body.date,values,capacity,uid,body.date,capacity,values,reason).first();
    if (saved) await db.batch([pruneDispatches(db,uid),fillDispatches(db,uid)]);
    return saved ? reply({accountId:uid,saved:true}) : invalid('已有订单占用该时段，请保留已确认的安排。',reply,409);
  }
  const month=query.get('month') || todayString().slice(0,7);
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw new Invalid('月份无效。');
  const [days,rows]=await db.batch([
    db.prepare(`SELECT day AS date,slots,capacity,reason FROM sitter_availability WHERE sitter_id=? AND day BETWEEN ? AND ?`).bind(uid,month+'-01',month+'-31'),
    db.prepare(`SELECT v.request_id AS id,v.day AS date,v.slot,v.pets,v.service,v.area,v.budget,v.status,v.checked_at AS checkedAt,
        CASE WHEN v.day=json_extract(r.details,'$.date') AND v.slot=json_extract(r.details,'$.slot')
          THEN COALESCE(json_extract(r.details,'$.tip'),0) ELSE 0 END AS tip
      FROM sitter_visits v JOIN care_requests r ON r.id=v.request_id
      WHERE v.sitter_id=? AND v.day BETWEEN ? AND ? ORDER BY v.day,
      CASE slot WHEN '上午' THEN 1 WHEN '下午' THEN 2 ELSE 3 END`).bind(uid,month+'-01',month+'-31')
  ]);
  return reply({accountId:uid,month,today:todayString(),days:days.results.map(d=>({...d,slots:parse(d.slots)})),
    visits:rows.results,estimated:rows.results.reduce((sum,v)=>sum+v.budget+v.tip,0)});
}

async function addCheckin(db,uid,body,reply) {
  const id=uuid(body.requestId,'订单编号');
  const report=text(body.report,500,'照护报告',1);
  checkPrivacy(report);
  const photo=validatePhoto(body.photo);
  const slot=choice(body.slot,slots,'服务时段');
  if (typeof body.date!=='string' || !/^\d{4}-\d\d-\d\d$/.test(body.date) || body.date>todayString()) throw new Invalid('请在服务当天打卡，不能提前打卡。');
  const saved=await db.prepare(`INSERT INTO care_checkins(request_id,day,slot,author_id,report,photo)
    SELECT v.request_id,v.day,v.slot,?,?,? FROM sitter_visits v
    WHERE v.request_id=? AND v.sitter_id=? AND v.day=? AND v.slot=? AND v.status IN ('matched','in_progress')
      AND v.day<=date('now','+8 hours')
      AND NOT EXISTS(SELECT 1 FROM care_reschedules WHERE request_id=v.request_id AND status='pending' AND old_date=v.day AND old_slot=v.slot)
    ON CONFLICT(request_id,day,slot) DO NOTHING RETURNING id,created_at AS createdAt`)
    .bind(uid,report,photo,id,uid,body.date,slot).first();
  if (saved) await db.prepare(`DELETE FROM member_inbox
    WHERE destination=? AND kind IN ('visit_due','visit_overdue')
      AND instr(summary,?)>0 AND instr(summary,?)>0
      AND account_id IN (SELECT owner_id FROM care_requests WHERE id=?
        UNION SELECT sitter_id FROM care_offers WHERE request_id=? AND status='accepted')`)
    .bind('#order/'+id,body.date,slot,id,id).run();
  return saved ? reply({accountId:uid,checkin:saved},201) :
    invalid('该时段已打卡、正在改期或不属于你的待办，请刷新订单。',reply,409);
}

async function checkinPhoto(db,uid,query,reply) {
  const row=await db.prepare(`SELECT c.photo FROM care_checkins c JOIN care_requests r ON r.id=c.request_id
    WHERE c.id=? AND (c.author_id=? OR r.owner_id=?) AND c.photo<>''`).bind(cursor(query.get('id')),uid,uid).first();
  if (!row) return invalid('照片不存在。',reply,404);
  return new Response(Uint8Array.from(atob(row.photo.split(',')[1]),c=>c.charCodeAt(0)),{headers:{
    'Content-Type':'image/jpeg','Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'
  }});
}
async function createRequest(db, uid, body, reply) {
  const restricted=await activeRestriction(db,uid);
  if (restricted) return invalid('当前账号暂时无法发布照护需求，请联系官方客服。',reply,403);
  const visits=planned(body);
  const ids=body.petIds===undefined ? [body.petId] : body.petIds;
  if (!Array.isArray(ids) || !ids.length || ids.length>20 || new Set(ids).size!==ids.length)
    throw new Invalid('请选择自己的宠物，同一只宠物只需选择一次。');
  ids.forEach(id=>uuid(id,'宠物'));
  const pets=(await db.prepare(`SELECT p.id,json_extract(p.details,'$.name') AS name,json_extract(p.details,'$.species') AS species
    FROM pets p JOIN json_each(?) j ON p.id=j.value WHERE p.account_id=? ORDER BY j.key`).bind(JSON.stringify(ids),uid).all()).results;
  if (pets.length!==ids.length) return invalid('请选择自己账号下的宠物档案。', reply, 409);
  if (pets.some(p=>p.species!==pets[0].species)) throw new Invalid('同一份需求请选择同类宠物。');
  const fields=pets.map(pet=>requestFields({...body,...visits?.[0]},pet));
  const details = fields[0];
  if(body.urgent!=null && typeof body.urgent!=='boolean')throw new Invalid('请检查加急标记。');
  if(body.urgent)details.urgent=true;
  const tip=integer(body.tip??0,0,999,'整单小费');
  if(tip)details.tip=tip;
  details.petName = pets.map(p=>p.name).join('、');
  details.petIds = pets.map(p=>p.id);
  if (visits) {
    details.visits=visits;
    details.totalBudget=visits.length*details.budget+tip;
  }
  checkPrivacy([details.city,details.area,details.petName,details.note].join('，'));
  const id = crypto.randomUUID();
  const created = await db.prepare(`INSERT INTO care_requests (id,owner_id,pet_id,details,status,created_at,updated_at)
    SELECT ?,?,?,?,'open',unixepoch(),unixepoch() WHERE (SELECT COUNT(*) FROM care_requests
      WHERE owner_id=? AND status IN ('open','matched','in_progress')) < 20
    RETURNING id,status,details,created_at AS createdAt,updated_at AS updatedAt`).bind(id,uid,pets[0].id,JSON.stringify(details),uid).first();
  return created ? reply({ request: cleanRequest(created) },201) : invalid('最多同时保留 20 个进行中的照护需求。',reply,409);
}
async function offer(db, uid, body, reply) {
  const restricted=await activeRestriction(db,uid);
  if (restricted) return invalid('当前账号暂时无法申请接单，请联系官方客服。',reply,403);
  const sitter = await approvedApplication(db,uid);
  if (!sitter) return invalid('只有审核通过的喂养师可以申请接单。',reply,403);
  const message = text(body.message,240,'申请留言');
  checkPrivacy(message);
  const requestId = uuid(body.requestId,'需求编号'), id = crypto.randomUUID();
  const order=await db.prepare("SELECT details FROM care_requests WHERE id=? AND status='open'").bind(requestId).first();
  if (!order) return invalid('该需求已关闭。',reply,409);
  const created = await db.prepare(`INSERT INTO care_offers(id,request_id,sitter_id,message,status,created_at,updated_at)
    SELECT ?,id,?,?,'pending',unixepoch(),unixepoch() FROM care_requests
    WHERE id=? AND status='open' AND owner_id<>? AND json_extract(details,'$.city')=?
    AND json_extract(details,'$.service') IN (SELECT value FROM json_each(?))
    AND json_extract(details,'$.date')>=date('now','+8 hours')
    AND NOT EXISTS(SELECT 1 FROM account_restrictions x WHERE x.account_id=care_requests.owner_id
      AND x.status='active' AND (x.expires_at IS NULL OR x.expires_at>unixepoch()))
    AND details=? AND NOT ${conflictSQL}
    ON CONFLICT(request_id,sitter_id) DO NOTHING RETURNING id`)
    .bind(id,uid,message,requestId,uid,sitter.city,JSON.stringify(sitter.services),order.details,uid,requestId,JSON.stringify(planOf(parse(order.details)))).first();
  if (!created) return invalid('请检查接单日历、服务范围和申请状态，确认所有时段均可接单。',reply,409);
  // Keep the owner-facing alert explicit as well as trigger-backed. This is
  // idempotent and protects new deployments where the inbox migration may be
  // present while an older database trigger is temporarily unavailable.
  await db.prepare(`INSERT INTO care_notifications(account_id,request_id,kind)
    SELECT owner_id,id,'offer' FROM care_requests WHERE id=?
    ON CONFLICT(account_id,request_id,kind) DO NOTHING`).bind(requestId).run();
  await db.prepare(`INSERT INTO member_inbox(account_id,care_id,kind,due_at)
    SELECT c.account_id,c.id,c.kind,c.due_at FROM care_notifications c
    WHERE c.request_id=? AND c.kind='offer'
      AND NOT EXISTS(SELECT 1 FROM member_inbox n WHERE n.care_id=c.id)`).bind(requestId).run();
  return reply({offer:{id,requestId,message,status:'pending'}},201);
}

async function inviteSitter(db, uid, body, reply) {
  const requestId=uuid(body.requestId,'需求编号'),target=uuid(body.sitterId,'喂养师编号');
  const message=text(body.message || '欢迎看看这条照护需求。',240,'邀请留言');
  checkPrivacy(message);
  // A direct invitation may replace a pending or timed-out automatic one, never an explicit skip.
  const row=await db.prepare(`INSERT INTO care_dispatches(request_id,sitter_id,source,message)
    SELECT c.request_id,c.sitter_id,'owner',? FROM dispatch_candidates c
    JOIN sitter_applications a ON a.account_id=c.sitter_id JOIN care_requests r ON r.id=c.request_id
    WHERE r.id=? AND r.owner_id=? AND a.id=?
    ON CONFLICT(request_id,sitter_id) DO UPDATE SET source='owner',state='waiting',assisted_by=NULL,message=excluded.message,sent_at=unixepoch()
      WHERE care_dispatches.source='auto' AND care_dispatches.state IN ('waiting','expired')
    RETURNING request_id AS requestId`).bind(message,requestId,uid,target).first();
  return row ? reply({accountId:uid,invitation:row},201) : invalid('暂时无法邀请，请核对档期，或稍后查看申请。',reply,409);
}
async function updateRequest(db, uid, body, action, reply) {
  const id = uuid(body.id || body.requestId,'需求编号');
  let stmt;
  if (action === 'cancel') {
    stmt = db.prepare(`UPDATE care_requests SET status='cancelled',updated_at=unixepoch()
      WHERE id=? AND owner_id=? AND status IN ('open','matched') RETURNING id,status`).bind(id,uid);
  } else if (action === 'start') {
    stmt = db.prepare(`UPDATE care_requests SET status='in_progress',updated_at=unixepoch()
      WHERE id=? AND status='matched' AND (json_type(details,'$.visits') IS NULL OR json_extract(details,'$.date')<=date('now','+8 hours'))
      AND EXISTS(SELECT 1 FROM care_offers
        WHERE request_id=? AND sitter_id=? AND status='accepted') RETURNING id,status`).bind(id,id,uid);
  } else if (action === 'complete') {
    stmt = db.prepare(`UPDATE care_requests SET status='completed',updated_at=unixepoch()
      WHERE id=? AND owner_id=? AND status='in_progress'
      AND (json_type(details,'$.visits') IS NULL OR NOT EXISTS(
        SELECT 1 FROM care_visits v WHERE v.request_id=care_requests.id AND NOT EXISTS(
          SELECT 1 FROM care_checkins c WHERE c.request_id=v.request_id AND c.day=v.day AND c.slot=v.slot)))
      RETURNING id,status`).bind(id,uid);
  } else if (action === 'withdraw') {
    stmt = db.prepare(`DELETE FROM care_offers WHERE request_id=? AND sitter_id=? AND status='pending'
      RETURNING id,'withdrawn' AS status`).bind(id,uid);
  } else if (action === 'confirm') {
    const offerId=uuid(body.offerId,'申请编号');
    const candidate=await db.prepare(`SELECT o.sitter_id,r.details FROM care_offers o JOIN care_requests r ON o.request_id=r.id
      WHERE r.owner_id=? AND r.id=? AND o.id=? AND o.status='pending'`).bind(uid,id,offerId).first();
    if (!candidate) return invalid('申请已变更，请刷新。',reply,409);
    const accepted = await db.prepare(`UPDATE care_offers SET status='accepted',updated_at=unixepoch()
      WHERE request_id=? AND id=? AND status='pending'
      AND EXISTS(SELECT 1 FROM care_requests WHERE id=? AND owner_id=? AND status='open'
        AND json_extract(details,'$.date')>=date('now','+8 hours'))
      AND EXISTS(SELECT 1 FROM sitter_applications WHERE account_id=care_offers.sitter_id AND status='approved')
      AND NOT EXISTS(SELECT 1 FROM account_restrictions x WHERE x.account_id IN (care_offers.sitter_id,?)
        AND x.status='active' AND (x.expires_at IS NULL OR x.expires_at>unixepoch()))
      AND sitter_id=? AND NOT ${conflictSQL}
      RETURNING request_id AS id,'matched' AS status`).bind(id,offerId,id,uid,uid,candidate.sitter_id,
        candidate.sitter_id,id,JSON.stringify(planOf(parse(candidate.details)))).first();
    return accepted ? reply(accepted) : invalid('喂养师档期冲突、申请已变更或服务日期已过，请刷新。',reply,409);
  } else return invalid('接口不存在。',reply,404);
  const result = await stmt.first();
  return result ? reply(result) : invalid('当前状态或账号无法进行该操作，请刷新。',reply,409);
}
export async function orderRoute(url, db, uid, body, reply) {
  const path = url.pathname;
  try {
    if (body && body.accountId !== uid) return invalid('当前账号已切换，请刷新页面。',reply,409);
    if (path === '/api/inquiries') return await inquiry(db,uid,url.searchParams,body,reply);
    if (path === '/api/calendar') return await calendar(db,uid,url.searchParams,body,reply);
    if (path === '/api/checkins') return await addCheckin(db,uid,body,reply);
    if (path === '/api/checkin-photo') return await checkinPhoto(db,uid,url.searchParams,reply);
    if (path === '/api/request-detail') return await detail(db,uid,url.searchParams,reply);
    if (path === '/api/messages') return await sendMessage(db,uid,body,reply);
    if (path === '/api/service-records') return await addRecord(db,uid,body,reply);
    if (path === '/api/reviews') return await addReview(db,uid,body,reply);
    if (path === '/api/reports') return await report(db,uid,body,reply);
    if (['/api/requests/cancel','/api/requests/reschedule','/api/requests/reschedule-respond','/api/requests/no-show','/api/requests/withdraw-service'].includes(path))
      return await scheduleEvent(db,uid,body,path.split('/').pop(),reply);
    if (path === '/api/order-center') return await orderCenter(db,uid,reply,url.searchParams);
    if (path === '/api/earnings') return await earnings(db,uid,reply);
    if (path === '/api/withdrawals') return await requestWithdrawal(db,uid,body,reply);
    if (path === '/api/credit') return await credit(db,uid,reply);
    if (path.startsWith('/api/notifications')) return await notifications(db,uid,url.searchParams,body,reply);
    if (path === '/api/requests') return body ? await createRequest(db,uid,body,reply) : await listRequests(db,uid,reply,url.searchParams);
    if (path === '/api/offers') return await offer(db,uid,body,reply);
    if(path==='/api/care-safety')return await careSafety(db,uid,body,reply,checkPrivacy);
    if(path==='/api/dispatch/view'){
      if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>20)throw new Invalid('请检查派单编号。');
      const ids=body.ids.map(id=>integer(id,1,Number.MAX_SAFE_INTEGER,'提醒编号'));
      await db.prepare(`UPDATE dispatch_receipts SET viewed_at=unixepoch()
        WHERE sitter_id=? AND viewed_at IS NULL AND request_id IN (
          SELECT c.request_id FROM member_inbox n JOIN care_notifications c ON c.id=n.care_id
          WHERE n.account_id=? AND n.kind IN ('dispatch','invite') AND n.id IN (SELECT value FROM json_each(?)))`)
        .bind(uid,uid,JSON.stringify(ids)).run();
      return reply({accountId:uid,ok:true});
    }
    if(path==='/api/requests/raise'){
      const budget=integer(body.budget,1,9999,'新预算'),id=uuid(body.id,'需求编号');
      const changed=await db.prepare(`UPDATE care_requests SET details=json_set(details,'$.budget',?,'$.totalBudget',
        ?*COALESCE(json_array_length(details,'$.visits'),1)+COALESCE(json_extract(details,'$.tip'),0)),updated_at=unixepoch()
        WHERE id=? AND owner_id=? AND status='open' AND json_extract(details,'$.budget')<?
        AND json_extract(details,'$.date')>=date('now','+8 hours')
        AND NOT EXISTS(SELECT 1 FROM care_offers WHERE request_id=? AND status='pending')
        AND NOT EXISTS(SELECT 1 FROM account_restrictions WHERE account_id=? AND status='active' AND (expires_at IS NULL OR expires_at>unixepoch()))
        RETURNING id`).bind(budget,budget,id,uid,budget,id,uid).first();
      return changed?reply({accountId:uid,id}):invalid('请提高预算，或刷新查看新申请和订单状态。',reply,409);
    }
    if (path === '/api/dispatch') return await dispatchAction(db,uid,body,reply);
    if (path === '/api/request-invites') return await inviteSitter(db,uid,body,reply);
    return await updateRequest(db,uid,body,path.split('/').pop(),reply);
  } catch (error) {
    if (error instanceof Invalid) return invalid(error.message,reply);
    throw error;
  }
}
export async function sitterRoute(url, db, reply) {
  if (url.pathname !== '/api/sitters' || url.searchParams.get('status') === 'all') return invalid('接口不存在。',reply,404);
  const city = (url.searchParams.get('city') || '').trim();
  const service = url.searchParams.get('service') || '';
  if (city.length > 24 || (service && !services.includes(service))) return invalid('筛选条件无效。',reply);
  const target=url.searchParams.get('target')||'';
  if(target&&!/^[a-f0-9-]{36}$/.test(target))return invalid('请检查主页编号。',reply);
  const rows = await db.prepare(`SELECT s.id,s.account_id AS accountId,s.details,p.avatar,
      coalesce(ds.enabled,1) AS accepting,
      CASE WHEN si.account_id IS NOT NULL THEN
        CASE WHEN EXISTS(SELECT 1 FROM online_identity_flows f WHERE f.account_id=s.account_id AND f.status='verified') THEN 'online'
          WHEN EXISTS(SELECT 1 FROM identity_checks i WHERE i.member=s.account_id AND i.status='approved') THEN 'inPerson' END
        END AS verification
    FROM sitter_applications s LEFT JOIN dispatch_settings ds ON ds.sitter_id=s.account_id
    LEFT JOIN sitter_public_identity si ON si.account_id=s.account_id
    LEFT JOIN member_profiles p ON p.account_id=s.account_id WHERE s.status='approved' AND (?='' OR s.id=?)
    AND NOT EXISTS(SELECT 1 FROM account_restrictions x WHERE x.account_id=s.account_id AND x.status='active'
      AND (x.expires_at IS NULL OR x.expires_at>unixepoch()))
    ORDER BY s.reviewed_at DESC,s.id LIMIT 50`).bind(target,target).all();
  const credits = await creditStats(db, rows.results.map(row=>row.accountId));
  let history;
  if(target && rows.results.length) {
    const sitter=rows.results[0].accountId;
    const completed=` FROM care_requests r JOIN care_offers o ON o.request_id=r.id
      WHERE o.sitter_id=? AND o.status='accepted' AND r.status='completed'`;
    const [counts,cases]=await db.batch([
      db.prepare(`SELECT count(*) AS families,count(*) FILTER(WHERE n>=2) AS repeatFamilies
        FROM (SELECT r.owner_id,count(*) AS n${completed} GROUP BY r.owner_id)`).bind(sitter),
      db.prepare(`SELECT json_extract(r.details,'$.service') AS service,
        COALESCE(json_array_length(r.details,'$.visits'),1) AS visits,
        (SELECT count(*) FROM care_checkins c WHERE c.request_id=r.id) AS checkins,
        (SELECT count(*) FROM care_service_records s WHERE s.request_id=r.id) AS records
        ${completed} ORDER BY r.updated_at DESC,r.id LIMIT 4`).bind(sitter)
    ]);
    history={...counts.results[0],cases:cases.results};
  }
  const items = rows.results.map(row => {
    const d=parse(row.details);
    return {id:row.id,name:d.name,city:d.city,area:d.area,radius:d.radius,services:d.services,
      catPrice:d.catPrice,dogPrice:d.dogPrice,days:d.days,times:d.times,experience:d.experience,
      accepting:Boolean(row.accepting),verification:row.verification,history,
      avatar:row.avatar || 'logo',...publicCredit(credits.get(row.accountId))};
  })
    .filter(item => (!city || item.city===city) && (!service || item.services.includes(service)));
  return reply({items,total:items.length});
}
