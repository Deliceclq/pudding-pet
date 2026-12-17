const requestStates = {
  open: '待接单', matched: '待服务', in_progress: '服务中', completed: '已完成', cancelled: '已取消'
};
const offerStates = { pending: '待确认', accepted: '已确认', rejected: '未选中', withdrawn: '已撤回' };
const services = ['cat', 'dog'];
const slots = ['上午', '下午', '晚上'];
const text = (value, max, label, min = 0) => {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length < min || result.length > max || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(result)) {
    throw new Error('请检查' + label + '的内容和长度。');
  }
  return result;
};
const choice = (value, values, label) => {
  if (!values.includes(value)) throw new Error('请选择' + label + '。');
  return value;
};
const integer = (value, min, max, label) => {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error('请检查' + label + '。');
  return value;
};
const uuid = (value, label) => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/.test(value)) throw new Error('请检查' + label + '。');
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
  if (!validDate(data.date)) throw new Error('服务日期需为未来 90 天内的有效日期。');
  const slot = choice(data.slot, slots, '上门时段');
  const budget = integer(data.budget, 1, 9999, '预算');
  const note = text(data.note, 500, '照护说明');
  if (pet.species === 'cat' && service !== 'cat') throw new Error('这只猫咪请选择上门喂猫。');
  if (pet.species === 'dog' && service !== 'dog') throw new Error('这只狗狗请选择上门遛狗。');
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
  return { id: row.id, sitter: row.sitter, message: row.message, status: row.status,
    statusLabel: offerStates[row.status] || row.status, createdAt: row.createdAt };
}
function cleanRequest(row, offers = []) {
  return { id: row.id, details: parse(row.details), status: row.status,
    statusLabel: requestStates[row.status] || row.status, createdAt: row.createdAt,
    updatedAt: row.updatedAt, offers: offers.map(cleanOffer) };
}

async function listRequests(db, uid, reply) {
  const [owned, offerRows, app, assigned] = await db.batch([
    db.prepare('SELECT id,details,status,created_at AS createdAt,updated_at AS updatedAt FROM care_requests WHERE owner_id=? ORDER BY created_at DESC LIMIT 50').bind(uid),
    db.prepare(`SELECT o.id,o.request_id AS requestId,o.message,o.status,o.created_at AS createdAt,
      a.display_name AS sitter FROM care_offers o JOIN accounts a ON a.id=o.sitter_id
      WHERE o.request_id IN (SELECT id FROM care_requests WHERE owner_id=?) ORDER BY o.created_at`).bind(uid),
    db.prepare("SELECT details FROM sitter_applications WHERE account_id=? AND status='approved'").bind(uid),
    db.prepare(`SELECT r.id,r.details,r.status,r.created_at AS createdAt,r.updated_at AS updatedAt,
      o.status AS offerStatus,a.display_name AS sitter,o.message
      FROM care_requests r JOIN care_offers o ON o.request_id=r.id JOIN accounts a ON a.id=r.owner_id
      WHERE o.sitter_id=? AND o.status='accepted' ORDER BY r.updated_at DESC LIMIT 50`).bind(uid)
  ]);
  const offers = new Map();
  for (const row of offerRows.results) {
    if (!offers.has(row.requestId)) offers.set(row.requestId, []);
    offers.get(row.requestId).push(row);
  }
  const opportunities = [];
  const sitter = app.results[0] && parse(app.results[0].details);
  if (sitter) {
    const open = await db.prepare(`SELECT id,details,status,created_at AS createdAt,updated_at AS updatedAt
      FROM care_requests WHERE status='open' AND owner_id<>? ORDER BY created_at LIMIT 50`).bind(uid).all();
    for (const row of open.results) {
      const d = parse(row.details);
      if (d.city === sitter.city && sitter.services?.includes(d.service)) {
        const existing = await db.prepare("SELECT status FROM care_offers WHERE request_id=? AND sitter_id=?").bind(row.id, uid).first();
        opportunities.push({ ...cleanRequest(row), hasOffer: Boolean(existing), offerStatus: existing?.status || null });
      }
    }
  }
  return reply({ accountId: uid, isSitter: Boolean(sitter), owned: owned.results.map(row => cleanRequest(row, offers.get(row.id) || [])), opportunities,
    assigned: assigned.results.map(row => ({...cleanRequest(row), offerStatus:row.offerStatus, owner:row.sitter, message:row.message})) });
}

async function createRequest(db, uid, body, reply) {
  if (body?.accountId !== uid) return invalid('当前账号已切换，请刷新页面。', reply, 409);
  let pet;
  try { pet = await db.prepare('SELECT id,details FROM pets WHERE id=? AND account_id=?').bind(uuid(body.petId, '宠物'), uid).first(); }
  catch (error) { return invalid(error.message, reply); }
  if (!pet) return invalid('请选择自己账号下的宠物档案。', reply, 409);
  try {
    const details = requestFields(body, { ...parse(pet.details), id: pet.id });
    const now = Math.floor(Date.now() / 1000), id = crypto.randomUUID();
    const created = await db.prepare(`INSERT INTO care_requests (id,owner_id,pet_id,details,status,created_at,updated_at)
      SELECT ?,?,?,?,'open',?,? WHERE (SELECT COUNT(*) FROM care_requests WHERE owner_id=? AND status IN ('open','matched','in_progress')) < 20
      RETURNING id,status`).bind(id,uid,pet.id,JSON.stringify(details),now,now,uid).first();
    return created ? reply({ request: cleanRequest({ ...created, details: JSON.stringify(details), createdAt: now, updatedAt: now }) }, 201) : invalid('最多同时保留 20 个进行中的照护需求。', reply, 409);
  } catch (error) { return invalid(error.message, reply); }
}
async function offer(db, uid, body, reply) {
  if (body?.accountId !== uid) return invalid('当前账号已切换，请刷新页面。', reply, 409);
  const sitter = await approvedApplication(db, uid);
  if (!sitter) return invalid('只有审核通过的喂养师可以申请接单。', reply, 403);
  let message;
  try { message = text(body.message, 240, '申请留言'); uuid(body.requestId, '需求编号'); }
  catch (error) { return invalid(error.message, reply); }
  const request = await db.prepare("SELECT id,details,status,owner_id FROM care_requests WHERE id=?").bind(body.requestId).first();
  if (!request || request.status !== 'open' || request.owner_id === uid) return invalid('该需求已变更，暂时不能申请。', reply, 409);
  const details = parse(request.details);
  if (details.city !== sitter.city || !sitter.services?.includes(details.service)) return invalid('你的服务范围与该需求不匹配。', reply, 409);
  const now = Math.floor(Date.now() / 1000), id = crypto.randomUUID();
  const created = await db.prepare(`INSERT INTO care_offers (id,request_id,sitter_id,message,status,created_at,updated_at)
    VALUES (?,?,?,?,'pending',?,?) ON CONFLICT(request_id,sitter_id) DO NOTHING RETURNING id`).bind(id,body.requestId,uid,message,now,now).first();
  return created ? reply({ offer: { id, requestId: body.requestId, message, status: 'pending' } }, 201) : invalid('你已经申请过这个需求。', reply, 409);
}
async function updateRequest(db, uid, body, action, reply) {
  if (body?.accountId !== uid) return invalid('当前账号已切换，请刷新页面。', reply, 409);
  let id; try { id = uuid(body.id || body.requestId, '需求编号'); } catch (error) { return invalid(error.message, reply); }
  const request = await db.prepare('SELECT id,status,owner_id FROM care_requests WHERE id=?').bind(id).first();
  if (!request) return invalid('需求不存在或已删除。', reply, 404);
  const now = Math.floor(Date.now() / 1000);
  if (action === 'cancel') {
    if (request.owner_id !== uid || !['open','matched'].includes(request.status)) return invalid('当前状态不能取消需求。', reply, 409);
    const result = await db.batch([
      db.prepare("UPDATE care_requests SET status='cancelled',updated_at=? WHERE id=? AND owner_id=? AND status IN ('open','matched') RETURNING id,status").bind(now,id,uid),
      db.prepare("UPDATE care_offers SET status='rejected',updated_at=? WHERE request_id=? AND status IN ('pending','accepted')").bind(now,id)
    ]);
    return result[0].results[0] ? reply(result[0].results[0]) : invalid('需求状态已变化，请刷新。', reply, 409);
  }
  if (action === 'start') {
    const result = await db.prepare(`UPDATE care_requests SET status='in_progress',updated_at=? WHERE id=? AND status='matched'
      AND EXISTS(SELECT 1 FROM care_offers WHERE request_id=? AND sitter_id=? AND status='accepted') RETURNING id,status`).bind(now,id,id,uid).first();
    return result ? reply(result) : invalid('只有已确认的喂养师可以开始服务。', reply, 409);
  }
  if (action === 'complete') {
    const result = await db.prepare("UPDATE care_requests SET status='completed',updated_at=? WHERE id=? AND owner_id=? AND status='in_progress' RETURNING id,status").bind(now,id,uid).first();
    return result ? reply(result) : invalid('当前状态不能标记完成。', reply, 409);
  }
  if (action === 'withdraw') {
    const result = await db.prepare("UPDATE care_offers SET status='withdrawn',updated_at=? WHERE request_id=? AND sitter_id=? AND status='pending' RETURNING id,status").bind(now,id,uid).first();
    return result ? reply(result) : invalid('申请状态已变化，请刷新。', reply, 409);
  }
  return invalid('接口不存在。', reply, 404);
}
async function confirm(db, uid, body, reply) {
  if (body?.accountId !== uid) return invalid('当前账号已切换，请刷新页面。', reply, 409);
  let requestId, offerId;
  try { requestId=uuid(body.requestId,'需求编号'); offerId=uuid(body.offerId,'申请编号'); } catch (error) { return invalid(error.message, reply); }
  const request = await db.prepare("SELECT id FROM care_requests WHERE id=? AND owner_id=? AND status='open'").bind(requestId,uid).first();
  const offer = await db.prepare("SELECT id FROM care_offers WHERE id=? AND request_id=? AND status='pending'").bind(offerId,requestId).first();
  if (!request || !offer) return invalid('申请已变更，请刷新后重新选择。', reply, 409);
  const now = Math.floor(Date.now() / 1000);
  const matched = await db.prepare("UPDATE care_requests SET status='matched',updated_at=? WHERE id=? AND owner_id=? AND status='open' RETURNING id,status").bind(now,requestId,uid).first();
  if (!matched) return invalid('需求状态已变化，请刷新。', reply, 409);
  await db.batch([
    db.prepare("UPDATE care_offers SET status='accepted',updated_at=? WHERE id=? AND request_id=? AND status='pending'").bind(now,offerId,requestId),
    db.prepare("UPDATE care_offers SET status='rejected',updated_at=? WHERE request_id=? AND id<>? AND status='pending'").bind(now,requestId,offerId)
  ]);
  return reply({id:requestId,status:'matched'});
}
export async function orderRoute(path, db, uid, body, reply) {
  try {
    if (path === '/api/requests' && body === null) return listRequests(db,uid,reply);
    if (path === '/api/requests') return createRequest(db,uid,body,reply);
    if (path === '/api/offers') return offer(db,uid,body,reply);
    if (path === '/api/requests/confirm') return confirm(db,uid,body,reply);
    if (path === '/api/requests/cancel') return updateRequest(db,uid,body,'cancel',reply);
    if (path === '/api/requests/start') return updateRequest(db,uid,body,'start',reply);
    if (path === '/api/requests/complete') return updateRequest(db,uid,body,'complete',reply);
    if (path === '/api/offers/withdraw') return updateRequest(db,uid,body,'withdraw',reply);
    return invalid('接口不存在。',reply,404);
  } catch (error) { return invalid(error.message || '请求失败，请稍后重试。',reply,400); }
}
export async function sitterRoute(url, db, reply) {
  if (url.pathname !== '/api/sitters' || url.searchParams.get('status') === 'all') return invalid('接口不存在。',reply,404);
  const city = (url.searchParams.get('city') || '').trim();
  const service = url.searchParams.get('service') || '';
  if (city.length > 24 || (service && !services.includes(service))) return invalid('筛选条件无效。',reply);
  const rows = await db.prepare(`SELECT s.id,s.details,p.avatar FROM sitter_applications s
    LEFT JOIN member_profiles p ON p.account_id=s.account_id WHERE s.status='approved' ORDER BY s.reviewed_at DESC,s.id LIMIT 50`).bind().all();
  const items = rows.results.map(row => { const d=parse(row.details); return { id:row.id,name:d.name,city:d.city,area:d.area,radius:d.radius,services:d.services,catPrice:d.catPrice,dogPrice:d.dogPrice,days:d.days,times:d.times,experience:d.experience,avatar:row.avatar || 'logo' }; })
    .filter(item => (!city || item.city===city) && (!service || item.services.includes(service)));
  return reply({items,total:items.length});
}
