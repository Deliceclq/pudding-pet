import { creditStats, publicCredit } from './credit.mjs';

const requestStates = {
  open: '待接单', matched: '待服务', in_progress: '服务中', completed: '已完成', cancelled: '已取消'
};
const offerStates = { pending: '待确认', accepted: '已确认', rejected: '未选中', withdrawn: '已撤回' };
const services = ['cat', 'dog'];
const slots = ['上午', '下午', '晚上'];
const cancelReasons = ['行程有变','已找到其他安排','无法按时服务','宠物或家庭情况变化','其他'];
class Invalid extends Error {}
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
  const city = text(data.city, 24, '服务城市', 1);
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
  return { id: row.id, sitter: row.sitter || '喂养师', message: row.message, status: row.status,
    statusLabel: offerStates[row.status] || row.status, createdAt: row.createdAt };
}
function cleanRequest(row, offers = []) {
  return { id: row.id, details: parse(row.details), status: row.status,
    statusLabel: requestStates[row.status] || row.status, createdAt: row.createdAt,
    updatedAt: row.updatedAt, offers: offers.map(cleanOffer) };
}
const offerColumns = `o.id,o.request_id AS requestId,o.message,o.status,o.created_at AS createdAt,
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
  const reviews = (await db.prepare(`SELECT id,rating,tags,body,created_at AS createdAt,reviewer_id AS reviewerId,reviewee_id AS revieweeId,
    CASE WHEN reviewer_id=? THEN (SELECT status FROM review_shares WHERE care_id=care_reviews.id) END AS shareStatus,
    CASE WHEN reviewer_id=? THEN (SELECT reason FROM review_shares WHERE care_id=care_reviews.id) END AS shareReason
    FROM care_reviews WHERE request_id=? AND hidden_at IS NULL ORDER BY id ASC`).bind(uid,uid,id).all()).results
    .map(({reviewerId,revieweeId,tags,...review}) => ({...review,tags:parse(tags),own:reviewerId===uid,role:reviewerId===row.ownerId?'主人':'喂养师',revieweeRole:revieweeId===row.ownerId?'主人':'喂养师'}));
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
  const order = { ...cleanRequest(row,offers), isOwner, owner:row.owner,
    sitter:row.sitterId ? (row.sitter || '喂养师') : null,
    messages:after ? messages : messages.reverse(), more:results.length>pageSize,
    records, reviews, events, reschedule, canAddRecord: Boolean(row.sitterId===uid && ['matched','in_progress'].includes(row.status)),
    canReschedule: Boolean(participant && ['matched','in_progress'].includes(row.status) && !reschedule),
    canRespondReschedule: Boolean(reschedule && reschedule.proposerId!==uid),
    canReview, sitterCredit, revieweeRole: isOwner ? '喂养师' : '主人' };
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
async function addReview(db, uid, body, reply) {
  const id = uuid(body.requestId, '订单编号');
  const rating = integer(body.rating,1,5,'评分');
  const tags = Array.isArray(body.tags) ? [...new Set(body.tags)] : [];
  if (tags.length > 3 || tags.some(tag => !reviewTags.includes(tag))) throw new Invalid('请检查评价标签。');
  const message = text(body.body,500,'评价内容');
  checkPrivacy(message);
  const existing = await db.prepare('SELECT 1 FROM care_reviews WHERE request_id=? AND reviewer_id=?').bind(id,uid).first();
  if (existing) return invalid('你已经评价过这个订单。',reply,409);
  let result;
  try {
    result = await db.prepare(`INSERT INTO care_reviews(request_id,reviewer_id,reviewee_id,rating,tags,body)
      SELECT r.id,?,CASE WHEN r.owner_id=? THEN o.sitter_id ELSE r.owner_id END,?,?,?
      FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
      WHERE r.id=? AND r.status='completed' AND (r.owner_id=? OR o.sitter_id=?)
      RETURNING id,rating,tags,body,created_at AS createdAt,reviewer_id AS reviewerId,reviewee_id AS revieweeId`).bind(uid,uid,rating,JSON.stringify(tags),message,id,uid,uid).first();
  } catch (error) {
    if (String(error.message).includes('UNIQUE constraint failed')) return invalid('你已经评价过这个订单。',reply,409);
    throw error;
  }
  if (!result) return invalid('订单未完成、你不是参与者，或已经提交过评价。',reply,409);
  const {reviewerId,revieweeId,...review} = result;
  return reply({accountId:uid,review:{...review,tags,own:true,role:reviewerId===uid?'评价方':'',revieweeRole:revieweeId===uid?'我':''}},201);
}

async function earnings(db, uid, reply) {
  const rows = await db.prepare(`SELECT r.status,r.updated_at AS updatedAt,
      CAST(json_extract(r.details,'$.budget') AS INTEGER) AS budget
    FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.sitter_id=? AND o.status='accepted'
    ORDER BY r.updated_at DESC`).bind(uid).all();
  const items = rows.results;
  const now = new Date(Date.now()+8*3600000), month = now.toISOString().slice(0,7);
  const completed = items.filter(item=>item.status==='completed');
  const pending = items.filter(item=>['matched','in_progress'].includes(item.status));
  const monthCompleted = completed.filter(item=>new Date(item.updatedAt*1000+8*3600000).toISOString().slice(0,7)===month);
  return reply({accountId:uid,isSitter:items.length>0,completedCount:completed.length,
    estimatedIncome:completed.reduce((sum,item)=>sum+(item.budget||0),0),pendingCount:pending.length,
    monthCompletedCount:monthCompleted.length,monthEstimatedIncome:monthCompleted.reduce((sum,item)=>sum+(item.budget||0),0)});
}
async function credit(db, uid, reply) {
  const stats = await creditStats(db, [uid]);
  return reply({accountId:uid,...(stats.get(uid) || {})});
}

function decodeReview(value) {
  if (!value) return null;
  const review = parse(value);
  return review && review.id ? {...review, tags: parse(review.tags)} : null;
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
      COUNT(CASE WHEN status='completed' AND NOT EXISTS (
        SELECT 1 FROM care_reviews v WHERE v.request_id=mine.id AND v.reviewer_id=?) THEN 1 END) AS reviewable,
      COUNT(CASE WHEN status='completed' AND EXISTS (
        SELECT 1 FROM care_reviews v WHERE v.request_id=mine.id AND v.reviewee_id=? AND v.hidden_at IS NULL) THEN 1 END) AS receivedReviews
    FROM mine`).bind(uid,uid,uid,uid).first();
  if (query.get('summary')==='1') return reply({accountId:uid,stats:totals});

  const reviewColumns = `EXISTS(SELECT 1 FROM care_reviews v WHERE v.request_id=r.id AND v.reviewer_id=?) AS reviewed,
    (SELECT json_object('id',v.id,'rating',v.rating,'tags',v.tags,'body',v.body,'createdAt',v.created_at)
      FROM care_reviews v WHERE v.request_id=r.id AND v.reviewer_id=? AND v.hidden_at IS NULL) AS myReview,
    (SELECT json_object('id',v.id,'rating',v.rating,'tags',v.tags,'body',v.body,'createdAt',v.created_at)
      FROM care_reviews v WHERE v.request_id=r.id AND v.reviewee_id=? AND v.hidden_at IS NULL) AS receivedReview`;
  const [owned, assigned] = await db.batch([
    db.prepare(`SELECT r.id,r.details,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,
        (SELECT COUNT(*) FROM care_offers o WHERE o.request_id=r.id AND o.status='pending') AS pendingOffers,
        json_extract(s.details,'$.name') AS sitter, ${reviewColumns}
      FROM care_requests r
      LEFT JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
      LEFT JOIN sitter_applications s ON s.account_id=o.sitter_id
      WHERE r.owner_id=? ORDER BY r.updated_at DESC,r.id LIMIT ? OFFSET ?`).bind(uid,uid,uid,uid,limit+1,offset),
    db.prepare(`SELECT r.id,r.details,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,
        ${ownerName} AS owner, ${reviewColumns}
      FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.sitter_id=? AND o.status='accepted'
      JOIN accounts account ON account.id=r.owner_id
      LEFT JOIN member_profiles p ON p.account_id=r.owner_id
      WHERE r.status IN ('matched','in_progress','completed','cancelled')
      ORDER BY r.updated_at DESC,r.id LIMIT ? OFFSET ?`).bind(uid,uid,uid,uid,limit+1,offset)
  ]);
  const clean = (row, role) => ({
    id: row.id, role, status: row.status, details: parse(row.details),
    createdAt: row.createdAt, updatedAt: row.updatedAt,
    owner: row.owner || null, sitter: row.sitter || null,
    pendingOffers: Number(row.pendingOffers || 0), reviewed: Boolean(row.reviewed),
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
    if (body.newDate===current.date && body.newSlot===current.slot) return invalid('新的日期和时段需要有变化。',reply);
    let result;
    try {
      result = await db.prepare(`INSERT INTO care_reschedules(request_id,proposer_id,old_date,old_slot,new_date,new_slot,note)
        VALUES(?,?,?,?,?,?,?) RETURNING id,proposer_id AS proposerId,old_date AS oldDate,old_slot AS oldSlot,new_date AS newDate,new_slot AS newSlot,note,status,created_at AS createdAt`).bind(id,uid,current.date,current.slot,body.newDate,body.newSlot,note).first();
    } catch (error) {
      if (String(error.message).includes('UNIQUE constraint failed')) return invalid('已有待处理的改期提议，请等待对方响应。',reply,409);
      throw error;
    }
    if (!result) return invalid('已有待处理的改期提议，请等待对方响应。',reply,409);
    await db.prepare(`INSERT INTO care_order_events(request_id,actor_id,kind,body) VALUES(?,?,?,?)`).bind(id,uid,'reschedule_requested',JSON.stringify({newDate:body.newDate,newSlot:body.newSlot,note})).run();
    return reply({reschedule:result},201);
  }
  if (action === 'reschedule-respond') {
    const response=choice(body.response,['accepted','rejected'],'改期响应');
    const pending=await db.prepare(`SELECT * FROM care_reschedules WHERE id=? AND request_id=? AND status='pending' AND proposer_id<>?`).bind(integer(body.rescheduleId,1,Number.MAX_SAFE_INTEGER,'改期编号'),id,uid).first();
    if (!pending) return invalid('改期提议已变化或你无权响应。',reply,409);
    const updated=await db.prepare(`UPDATE care_reschedules SET status=?,responded_at=unixepoch(),responder_id=? WHERE id=? AND status='pending' RETURNING id,status`).bind(response,uid,pending.id).first();
    if (response==='accepted') {
      const d=parse(row.details); d.date=pending.new_date; d.slot=pending.new_slot;
      await db.prepare(`UPDATE care_requests SET details=?,updated_at=unixepoch() WHERE id=? AND status IN ('matched','in_progress')`).bind(JSON.stringify(d),id).run();
      await db.prepare(`DELETE FROM care_notifications WHERE request_id=? AND kind='upcoming'`).bind(id).run();
      await db.prepare(`INSERT INTO care_notifications(account_id,request_id,kind,due_at)
        SELECT account_id,request_id,'upcoming',due_at FROM care_upcoming WHERE request_id=?`).bind(id).run();
    }
    await db.prepare(`INSERT INTO care_order_events(request_id,actor_id,kind,body) VALUES(?,?,?,?)`).bind(id,uid,'reschedule_'+response,JSON.stringify({newDate:pending.new_date,newSlot:pending.new_slot})).run();
    return reply({reschedule:updated});
  }
  return invalid('接口不存在。',reply,404);
}

const noticeTitles = {
  offer:'收到新的接单申请', matched:'主人已确认由你接单', upcoming:'服务即将开始，请核对安排',
  in_progress:'喂养师已开始服务', completed:'主人已确认服务完成', cancelled:'主人已取消订单', message:'有新的订单消息',
  record:'收到新的服务记录', review:'收到新的订单评价', reservation:'收到新预约', booking_confirmed:'预约已确认',
  booking_cancelled:'预约已取消', booking_declined:'预约未被接受', booking_completed:'预约已完成', home_upcoming:'预约即将开始',
  home_message:'收到新的预约消息', home_rating:'收到新的预约评价', home_review:'家庭发布审核结果', identity:'身份核验进度',
  incident:'安全反馈进度', sitter_review:'喂养师审核结果', report:'举报处理结果', sitter_exit:'喂养师已退出，请重新发布需求', share_review:'公开评价审核结果',
  reschedule_requested:'收到改期申请', reschedule_accepted:'改期已同意', reschedule_rejected:'改期未通过', no_show:'收到未赴约反馈'
};
async function notifications(db, uid, query, body, reply) {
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
  const group=`CASE WHEN n.kind IN ('message','home_message') THEN 'chat'
    WHEN n.kind IN ('home_review','identity','incident','sitter_review','report','share_review') THEN 'system' ELSE 'orders' END`;
  const before = cursor(query.get('before')), time = cursor(query.get('time'));
  const [stats, rows] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS unread,MAX(id) AS through,unixepoch() AS asOf FROM member_inbox
      WHERE account_id=? AND due_at<=unixepoch() AND read_at IS NULL`).bind(uid),
    db.prepare(`SELECT n.id,c.request_id AS requestId,n.kind,n.destination,n.booking,n.summary,${group} AS category,
        n.due_at AS createdAt,n.read_at AS readAt,r.details
      FROM member_inbox n LEFT JOIN care_notifications c ON c.id=n.care_id LEFT JOIN care_requests r ON r.id=c.request_id
      WHERE n.account_id=? AND n.due_at<=unixepoch() AND (?='all' OR ${group}=?) AND (n.due_at,n.id)<(?,?)
      ORDER BY n.due_at DESC,n.id DESC LIMIT ?`).bind(uid,category,category,time||Number.MAX_SAFE_INTEGER,before||Number.MAX_SAFE_INTEGER,pageSize+1)
  ]);
  const items = rows.results.slice(0,pageSize).map(({details,...n})=>{
    if (!details) return {...n,title:noticeTitles[n.kind] || '服务动态',body:n.summary};
    const d = parse(details);
    return {...n,title:noticeTitles[n.kind],body:[d.petName,d.service==='cat'?'上门喂猫':'上门遛狗',d.date,d.slot].join(' · ')};
  });
  return reply({accountId:uid,...stats.results[0],items,more:rows.results.length>pageSize});
}

async function listRequests(db, uid, reply, query) {
  const board = query.get('board') === '1';
  const offset = board ? integer(Number(query.get('offset') || 0),0,Number.MAX_SAFE_INTEGER,'分页位置') : 0;
  const serviceFilter = query.get('service') || '';
  const areaFilter = (query.get('area') || '').trim();
  const dateFilter = query.get('date') || '';
  const maxBudget = query.get('maxBudget') || '';
  if (serviceFilter && !services.includes(serviceFilter)) throw new Invalid('服务筛选无效。');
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
  let matches = 0;
  const applicationStatus = app.results[0]?.status || null;
  const sitter = applicationStatus === 'approved' && parse(app.results[0].details);
  if (sitter) {
    const open = await db.prepare(`SELECT r.id,r.details,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,
      o.status AS offerStatus, COUNT(*) OVER () AS matches
      FROM care_requests r LEFT JOIN care_offers o ON r.id=o.request_id AND o.sitter_id=?
      WHERE r.status='open' AND r.owner_id<>? AND json_extract(r.details,'$.city')=?
      AND json_extract(r.details,'$.service') IN (SELECT value FROM json_each(?))
      AND (?='' OR json_extract(r.details,'$.service')=?)
      AND (?='' OR instr(lower(json_extract(r.details,'$.area')),lower(?))>0)
      AND (?='' OR json_extract(r.details,'$.date')=?)
      AND (? IS NULL OR CAST(json_extract(r.details,'$.budget') AS INTEGER)<=?)
      AND json_extract(r.details,'$.date')>=date('now','+8 hours')
      ORDER BY json_extract(r.details,'$.date'),r.created_at DESC,r.id LIMIT ? OFFSET ?`).bind(
      uid,uid,sitter.city,JSON.stringify(sitter.services),serviceFilter,serviceFilter,areaFilter,areaFilter,
      dateFilter,dateFilter,budget,budget,board ? pageSize : 100,offset).all();
    matches = open.results[0]?.matches || 0;
    for (const row of open.results) {
      const request = cleanRequest(row);
      delete request.details.petId;
      opportunities.push({...request,hasOffer:Boolean(row.offerStatus),offerStatus:row.offerStatus});
    }
  }
  const result = {accountId:uid, isSitter:Boolean(sitter), city:sitter?.city || '', ...totals.results[0], matches, opportunities};
  if (board) return reply({...result, applicationStatus, more:offset+opportunities.length < matches});
  const offers = new Map();
  for (const row of offerRows.results) {
    if (!offers.has(row.requestId)) offers.set(row.requestId, []);
    offers.get(row.requestId).push(row);
  }
  return reply({ ...result, owned: owned.results.map(row => cleanRequest(row, offers.get(row.id) || [])),
    assigned: assigned.results.map(row => ({...cleanRequest(row), offerStatus:row.offerStatus, owner:row.owner, message:row.message})) });
}

async function createRequest(db, uid, body, reply) {
  const pet = await db.prepare('SELECT id,details FROM pets WHERE id=? AND account_id=?').bind(uuid(body.petId, '宠物'), uid).first();
  if (!pet) return invalid('请选择自己账号下的宠物档案。', reply, 409);
  const details = requestFields(body, { ...parse(pet.details), id: pet.id });
  checkPrivacy([details.city,details.area,details.petName,details.note].join('，'));
  const id = crypto.randomUUID();
  const created = await db.prepare(`INSERT INTO care_requests (id,owner_id,pet_id,details,status,created_at,updated_at)
    SELECT ?,?,?,?,'open',unixepoch(),unixepoch() WHERE (SELECT COUNT(*) FROM care_requests
      WHERE owner_id=? AND status IN ('open','matched','in_progress')) < 20
    RETURNING id,status,details,created_at AS createdAt,updated_at AS updatedAt`).bind(id,uid,pet.id,JSON.stringify(details),uid).first();
  return created ? reply({ request: cleanRequest(created) },201) : invalid('最多同时保留 20 个进行中的照护需求。',reply,409);
}
async function offer(db, uid, body, reply) {
  const sitter = await approvedApplication(db,uid);
  if (!sitter) return invalid('只有审核通过的喂养师可以申请接单。',reply,403);
  const message = text(body.message,240,'申请留言');
  checkPrivacy(message);
  const requestId = uuid(body.requestId,'需求编号'), id = crypto.randomUUID();
  const created = await db.prepare(`INSERT INTO care_offers(id,request_id,sitter_id,message,status,created_at,updated_at)
    SELECT ?,id,?,?,'pending',unixepoch(),unixepoch() FROM care_requests
    WHERE id=? AND status='open' AND owner_id<>? AND json_extract(details,'$.city')=?
    AND json_extract(details,'$.service') IN (SELECT value FROM json_each(?))
    AND json_extract(details,'$.date')>=date('now','+8 hours')
    ON CONFLICT(request_id,sitter_id) DO NOTHING RETURNING id`)
    .bind(id,uid,message,requestId,uid,sitter.city,JSON.stringify(sitter.services)).first();
  return created ? reply({offer:{id,requestId,message,status:'pending'}},201) :
    invalid('该需求已变更、已申请或超出你的服务范围。',reply,409);
}
async function updateRequest(db, uid, body, action, reply) {
  const id = uuid(body.id || body.requestId,'需求编号');
  let stmt;
  if (action === 'cancel') {
    stmt = db.prepare(`UPDATE care_requests SET status='cancelled',updated_at=unixepoch()
      WHERE id=? AND owner_id=? AND status IN ('open','matched') RETURNING id,status`).bind(id,uid);
  } else if (action === 'start') {
    stmt = db.prepare(`UPDATE care_requests SET status='in_progress',updated_at=unixepoch()
      WHERE id=? AND status='matched' AND EXISTS(SELECT 1 FROM care_offers
        WHERE request_id=? AND sitter_id=? AND status='accepted') RETURNING id,status`).bind(id,id,uid);
  } else if (action === 'complete') {
    stmt = db.prepare(`UPDATE care_requests SET status='completed',updated_at=unixepoch()
      WHERE id=? AND owner_id=? AND status='in_progress' RETURNING id,status`).bind(id,uid);
  } else if (action === 'withdraw') {
    stmt = db.prepare(`DELETE FROM care_offers WHERE request_id=? AND sitter_id=? AND status='pending'
      RETURNING id,'withdrawn' AS status`).bind(id,uid);
  } else if (action === 'confirm') {
    const accepted = await db.prepare(`UPDATE care_offers SET status='accepted',updated_at=unixepoch()
      WHERE request_id=? AND id=? AND status='pending'
      AND EXISTS(SELECT 1 FROM care_requests WHERE id=? AND owner_id=? AND status='open'
        AND json_extract(details,'$.date')>=date('now','+8 hours'))
      AND EXISTS(SELECT 1 FROM sitter_applications WHERE account_id=care_offers.sitter_id AND status='approved')
      RETURNING request_id AS id,'matched' AS status`).bind(id,uuid(body.offerId,'申请编号'),id,uid).first();
    return accepted ? reply(accepted) : invalid('申请已变更或服务日期已过，请刷新。',reply,409);
  } else return invalid('接口不存在。',reply,404);
  const result = await stmt.first();
  return result ? reply(result) : invalid('当前状态或账号无法进行该操作，请刷新。',reply,409);
}
export async function orderRoute(url, db, uid, body, reply) {
  const path = url.pathname;
  try {
    if (body && body.accountId !== uid) return invalid('当前账号已切换，请刷新页面。',reply,409);
    if (path === '/api/request-detail') return await detail(db,uid,url.searchParams,reply);
    if (path === '/api/messages') return await sendMessage(db,uid,body,reply);
    if (path === '/api/service-records') return await addRecord(db,uid,body,reply);
    if (path === '/api/reviews') return await addReview(db,uid,body,reply);
    if (path === '/api/reports') return await report(db,uid,body,reply);
    if (['/api/requests/cancel','/api/requests/reschedule','/api/requests/reschedule-respond','/api/requests/no-show','/api/requests/withdraw-service'].includes(path))
      return await scheduleEvent(db,uid,body,path.split('/').pop(),reply);
    if (path === '/api/order-center') return await orderCenter(db,uid,reply,url.searchParams);
    if (path === '/api/earnings') return await earnings(db,uid,reply);
    if (path === '/api/credit') return await credit(db,uid,reply);
    if (path.startsWith('/api/notifications')) return await notifications(db,uid,url.searchParams,body,reply);
    if (path === '/api/requests') return body ? await createRequest(db,uid,body,reply) : await listRequests(db,uid,reply,url.searchParams);
    if (path === '/api/offers') return await offer(db,uid,body,reply);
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
  const rows = await db.prepare(`SELECT s.id,s.account_id AS accountId,s.details,p.avatar FROM sitter_applications s
    LEFT JOIN member_profiles p ON p.account_id=s.account_id WHERE s.status='approved' ORDER BY s.reviewed_at DESC,s.id LIMIT 50`).bind().all();
  const credits = await creditStats(db, rows.results.map(row=>row.accountId));
  const items = rows.results.map(row => {
    const d=parse(row.details);
    return {id:row.id,name:d.name,city:d.city,area:d.area,radius:d.radius,services:d.services,
      catPrice:d.catPrice,dogPrice:d.dogPrice,days:d.days,times:d.times,experience:d.experience,
      avatar:row.avatar || 'logo',...publicCredit(credits.get(row.accountId))};
  })
    .filter(item => (!city || item.city===city) && (!service || item.services.includes(service)));
  return reply({items,total:items.length});
}
