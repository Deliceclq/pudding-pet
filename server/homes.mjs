import { creditSummary } from './credit.mjs';

const day = 86400000;
const stayPolicy='房主确认入住前可取消，入住后如有变动，请通过站内沟通或异常反馈处理。取消不会自动退款。已在线付款的预约可在订单中申请退款，金额及到账时间以审核和支付渠道结果为准。';
function plannedTime(value) {
  if (value==null || value==='') return '';
  check(typeof value==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value),'请检查预计入住与离店时间。');
  return value;
}
const localNow = () => new Date(Date.now()+8*3600000).toISOString();
const today = () => localNow().slice(0,10);
const shift = (d,n) => new Date(Date.parse(d)+n*day).toISOString().slice(0,10);
class Problem extends Error {
  constructor(message,status) { super(message); this.status=status; }
}
function check(ok,message,status=400) { if (!ok) throw new Problem(message,status); }
function str(s,max,min=1,privateField=false) {
  const value=typeof s==='string'?s.trim():'';
  check(value.length>=min && value.length<=max && !/[\0-\x08\x0b\x0c\x0e-\x1f]/.test(value),'请检查必填信息和字数。');
  if (!privateField) check(!/1[3-9]\d{9}|\d+(?:栋|幢|单元|号楼|室|弄|号院)|(?:路|街|巷)\d+号|门禁|门锁密码/.test(value.normalize('NFKC').replace(/[\s()·-]/g,'')),'请将详细住址仅填在专用地址栏，不要公开手机号或门禁。');
  return value;
}
function integer(n,lo,hi) {
  check(Number.isInteger(n)&&n>=lo&&n<=hi,'请检查人数、容量或价格。');
  return n;
}
function date(s) {
  check(typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
    shift(s,0)===s && s>=today() && s<=shift(today(),180),'请选择未来 180 天内的有效日期。');
  return s;
}
function each(a,max,min=1) {
  check(Array.isArray(a)&&a.length>=min&&a.length<=max,'请检查所选项目数量。');
  return a;
}
function periods(start,end) {
  const days=[];
  for (let d=start;d<end;d=shift(d,1)) days.push(d);
  return days;
}
async function pets(db,uid,ids,min) {
  const selected=[...new Set(each(ids,20,min))];
  const {results}=await db.prepare('SELECT id,details FROM pets WHERE account_id=?').bind(uid).all();
  return selected.map(id=>{
    const pet=results.find(p=>p.id===id);
    check(pet,'请从自己的宠物档案中选择。');
    const {name,species,breed,character}=JSON.parse(pet.details);
    return {name:str(name,20),species,breed:str(breed,30,0),character:str(character,100,0)};
  });
}
async function publish(db,uid,b,reply) {
  const cafe=b.kind==='cafe';
  check(cafe||b.kind==='stay','请选择家庭类型。');
  check(b.agree===true,'请阅读并确认接待约定。');
  const start=date(b.start),end=date(b.end);
  check(cafe ? start<=end : start<end,'请检查开放起止日期。');
  const animals=await pets(db,uid,b.petIds,cafe?1:0);
  check(!cafe||animals.every(p=>p.species==='cat'),'请至少选择一只猫咪。');
  const accepted=cafe?[]:[...new Set(each(b.accepted,2))];
  check(accepted.every(k=>['cat','dog'].includes(k)),'请选可接待的宠物。');
  const slots=cafe?each(b.slots,6).map(s=>str(s,11,11)).sort():[];
  const clock=/^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/;
  check(slots.every((s,i)=>clock.test(s)&&s.slice(0,5)<s.slice(6)&&(!i||s.slice(0,5)>=slots[i-1].slice(6))),'请检查场次起止时间，场次不能重叠。');
  const plans=each(b.plans,cafe?5:1).map(p=>({
    name:str(p?.name,24),cents:integer(p?.cents,0,999900),exclusive:cafe&&p.exclusive===true
  }));
  const address=str(b.address,120,4,true);
  const details={title:str(b.title,32),city:str(b.city,20),area:str(b.area,32),intro:str(b.intro,500,5),
    rules:str(b.rules,300,3),services:[...new Set(each(b.services,15,0).map(s=>str(s,18)))],
    capacity:integer(b.capacity,1,cafe?16:8),start,end,slots,plans,accepted,animals,
    care:cafe?'':str(b.care,300,4),
    space:cafe?'':str(b.space||'',30,0),presence:cafe?'':str(b.presence||'',30,0),
    household:cafe?'':str(b.household||'',30,0),otherPets:cafe?'':str(b.otherPets||'',30,0),
    facilities:cafe?[]:[...new Set(each(b.facilities||[],10,0).map(s=>str(s,30)))],
    preferences:cafe?[]:[...new Set(each(b.preferences||[],10,0).map(s=>str(s,30)))],
    emergency:cafe?'':str(b.emergency||'',300,0),
    handoff:cafe?'':str(b.handoff||'',240,0)};
  check(!JSON.stringify(details).includes(address),'公开信息中不能包含详细住址。');
  const q=b.qualification;
  check(q && ['商铺','商务公寓','办公','住宅','其他'].includes(q.use) &&
    ['自有','租赁','授权使用'].includes(q.right) &&
    ['已登记','依法无需登记','待确认'].includes(q.business) &&
    ['不提供食品','预包装食品','现场制售'].includes(q.food) && q.consent===true,'请填写场地用途、经营情况及相关授权。');
  check(typeof q.until==='string' && /^\d{4}-\d\d-\d\d$/.test(q.until) && Number.isFinite(Date.parse(q.until)) &&
    shift(q.until,0)===q.until && q.until>=end,'资质有效期须覆盖开放末日。');
  const qualification=JSON.stringify({use:q.use,right:q.right,business:q.business,food:q.food,until:q.until});
  const cover=b.cover||'';
  check(typeof cover==='string' && (!cover||(cover.length<=120000 && /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(cover))),'请选择较小的环境照片。');
  const saved=b.id ?
    await db.prepare(`UPDATE homes SET details=?,address=?,cover=?,qualification=?,checklist=NULL,status='pending',version=version+1,
      feedback='',reviewed_by=NULL,reviewed_at=NULL,updated=unixepoch()
      WHERE id=? AND host=? AND kind=? AND version=? AND NOT EXISTS(
        SELECT 1 FROM home_bookings WHERE home_id=homes.id AND status IN ('pending','confirmed'))
      RETURNING id`).bind(JSON.stringify(details),address,cover,qualification,b.id,uid,b.kind,b.version??0).first() :
    await db.prepare(`INSERT INTO homes(id,host,kind,details,address,cover,qualification)
      SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM homes WHERE host=? AND status='pending')<10 RETURNING id`)
      .bind(crypto.randomUUID(),uid,b.kind,JSON.stringify(details),address,cover,qualification,uid).first();
  check(saved,'请先处理未结束的预约，确认没有超过 10 条待审发布后刷新重试。',409);
  return reply(saved,b.id?200:201);
}
const approved=`status='approved' AND json_extract(details,'$.end')>=?`;
export async function directory(url,db,reply) {
  const q=url.searchParams, id=q.get('id');
  if (id) {
    const row=await db.prepare(`SELECT id,kind,details,cover,version FROM reviewed_homes WHERE id=? AND ${approved}`).bind(id,today()).first();
    if (!row) return reply({message:'这家暂未开放，请看看其他家庭。'},404);
    const [places,ratings,closures]=await db.batch([
      db.prepare(`SELECT arrival,departure,slot,SUM(units) AS units FROM home_bookings
        WHERE home_id=? AND status='confirmed' AND departure>? GROUP BY arrival,departure,slot`).bind(id,today()),
      db.prepare('SELECT COUNT(rating) AS reviews,ROUND(AVG(rating),2) AS score FROM home_bookings WHERE home_id=?').bind(id),
      db.prepare('SELECT day FROM home_closures WHERE home_id=? AND day>=date(\'now\',\'+8 hours\') ORDER BY day').bind(id)
    ]);
    const details=JSON.parse(row.details);
    if (row.kind==='stay') details.policy=stayPolicy;
    const hostCredit=row.kind==='stay'?await stayCredit(db,'h.host=(SELECT host FROM homes WHERE id=?)',id):null;
    return reply({...row,details,hostCredit,places:places.results,closedDays:closures.results.map(r=>r.day),...ratings.results[0]});
  }
  const kind=q.get('kind')==='stay'?'stay':'cafe';
  const {results}=await db.prepare(`SELECT id,kind,details,version,length(cover)>0 AS photo,
    (SELECT ROUND(AVG(rating),2) FROM home_bookings WHERE home_id=homes.id) AS score,
    (SELECT COALESCE(json_group_array(day),'[]') FROM home_closures c WHERE c.home_id=homes.id) AS closedDays
    FROM reviewed_homes homes WHERE kind=? AND ${approved} ORDER BY updated DESC,id LIMIT 100`).bind(kind,today()).all();
  return reply({items:results.map(r=>({...r,details:JSON.parse(r.details),closedDays:JSON.parse(r.closedDays||'[]')}))});
}
export async function homeCover(url,db,reply) {
  const row=await db.prepare(`SELECT cover FROM reviewed_homes WHERE id=? AND version=? AND ${approved}`)
    .bind(url.searchParams.get('id')||'',url.searchParams.get('v')||'',today()).first();
  if (!row?.cover) return reply({message:'暂无照片'},404);
  return new Response(Uint8Array.from(atob(row.cover.split(',')[1]),c=>c.charCodeAt(0)),
    {headers:{'Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
}

async function stayCredit(db,condition,value) {
  const stats=await db.prepare(`SELECT COUNT(*) AS completedCount,COUNT(b.rating) AS reviewCount,AVG(b.rating) AS avgRating
    FROM home_bookings b JOIN homes h ON b.home_id=h.id
    WHERE h.kind='stay' AND b.status='completed' AND ${condition}`).bind(value).first();
  const {creditScore,creditLabel,completedCount,avgRating,reviewCount}=creditSummary(stats);
  return {creditScore,creditLabel,completedCount,avgRating,reviewCount};
}

async function mine(db,uid,reply) {
  const [homes,bookings]=await db.batch([
    db.prepare(`SELECT id,kind,details,status,version,feedback,
      COALESCE((SELECT json_group_array(day) FROM home_closures c WHERE c.home_id=homes.id),'[]') AS closedDays,
      EXISTS(SELECT 1 FROM reviewed_homes r WHERE r.id=homes.id) AS reviewed
      FROM homes WHERE host=? ORDER BY updated DESC`).bind(uid),
    db.prepare(`SELECT b.id,b.home_id AS homeId,b.arrival,b.departure,b.slot,b.status,b.total,b.details,b.rating,b.comment,
      b.updated AS updatedAt,b.confirmed_at AS confirmedAt,b.checkin_at AS checkinAt,b.handover_at AS handoverAt,
      b.checkout_at AS checkoutAt,b.cancelled_by AS cancelledBy,b.host_rating AS hostRating,b.host_comment AS hostComment,
      COALESCE((SELECT json_group_array(json_object('id',x.id,'day',x.day,'body',x.body,'hasPhoto',x.hasPhoto,'version',x.version,'createdAt',x.created_at,'updatedAt',x.updated_at))
        FROM (SELECT id,day,body,length(photo)>0 AS hasPhoto,created_at,updated_at,version FROM home_stay_updates WHERE booking_id=b.id ORDER BY day,id) x),'[]') AS stayUpdates,
      CASE WHEN b.guest=? THEN (SELECT status FROM review_shares WHERE booking_id=b.id) END AS shareStatus,
      CASE WHEN b.guest=? THEN (SELECT reason FROM review_shares WHERE booking_id=b.id) END AS shareReason,
      EXISTS(SELECT 1 FROM identity_checks i WHERE i.member=b.guest AND i.status='approved') AS visitorVerified,
      h.host=? AS hosting,CASE WHEN b.guest=? AND b.status='confirmed' AND b.departure>=? THEN h.address END AS address,
      (SELECT MAX(id) FROM home_messages m WHERE m.booking_id=b.id) AS lastMessage,
      (SELECT p.id FROM payment_orders p WHERE p.order_type='home' AND p.order_id=b.id) AS paymentId,
      (SELECT p.status FROM payment_orders p WHERE p.order_type='home' AND p.order_id=b.id) AS paymentStatus,
      (SELECT p.amount_cents-COALESCE((SELECT SUM(amount_cents) FROM payment_refunds WHERE payment_id=p.id
        AND status IN ('pending','approved','processed')),0) FROM payment_orders p WHERE p.order_type='home' AND p.order_id=b.id) AS paymentAmountCents
      FROM home_bookings b JOIN homes h ON h.id=b.home_id WHERE b.guest=? OR h.host=?
      ORDER BY b.status IN ('pending','confirmed') DESC,b.updated DESC`).bind(uid,uid,uid,uid,today(),uid,uid)
  ]);
  const unpack=r=>({...r,details:JSON.parse(r.details),closedDays:JSON.parse(r.closedDays||'[]'),stayUpdates:JSON.parse(r.stayUpdates||'[]')});
  const hostCredit=homes.results.some(r=>r.kind==='stay')?await stayCredit(db,'h.host=?',uid):null;
  return reply({accountId:uid,hostCredit,homes:homes.results.map(unpack),bookings:bookings.results.map(unpack)});
}

// Every occupied night or café session must fit. Check the same predicate again in the confirmation write.
const room=`NOT EXISTS(
  SELECT 1 FROM json_each(?) d WHERE
    (SELECT COALESCE(SUM(b.units),0) FROM home_bookings b
      WHERE b.home_id=? AND b.status='confirmed' AND b.slot=?
        AND b.arrival<=d.value AND b.departure>d.value) + ? > ?
) AND NOT EXISTS (
  SELECT 1 FROM home_closures c
    WHERE c.home_id=? AND c.day IN (SELECT value FROM json_each(?))
) AND NOT EXISTS (
  SELECT 1 FROM home_bookings b JOIN homes other ON other.id=b.home_id
  WHERE other.host=? AND b.home_id<>? AND b.status='confirmed' AND b.arrival<? AND b.departure>?
    AND (b.slot='' OR ?='' OR (substr(b.slot,1,5)<substr(?,7) AND substr(b.slot,7)>substr(?,1,5)))
)`;
const capacity=(h,start,end,slot,units)=>{
  const days=JSON.stringify(periods(start,end));
  return [days,h.homeId,slot,units,h.capacity,h.homeId,days,
    h.host,h.homeId,end,start,slot,slot,slot];
};

async function reserve(db,uid,b,reply) {
  const home=await db.prepare(`SELECT id AS homeId,kind,host,details,version FROM reviewed_homes WHERE id=? AND status='approved' AND host<>?`)
    .bind(b.id,uid).first();
  check(home && b.version===home.version,'不能预约自己家，或开放信息有变化，请刷新。',409);
  const d=JSON.parse(home.details),cafe=home.kind==='cafe';
  const start=date(b.arrival),end=cafe?shift(start,1):date(b.departure);
  check(start>=d.start && (cafe?start:end)<=d.end && start<end,'日期超出开放范围。');
  const closed=await db.prepare('SELECT day FROM home_closures WHERE home_id=? AND day IN (SELECT value FROM json_each(?))')
    .bind(home.homeId,JSON.stringify(periods(start,end))).all();
  check(!closed.results.length,'所选日期包含房主临时关闭的日期，请换一个时间。',409);
  const slot=cafe?str(b.slot,11,11):'';
  check(!cafe || (d.slots.includes(slot)&&start+'T'+slot.slice(0,5)>localNow().slice(0,16)),'请选择尚未开始的场次。');
  const plan=d.plans[integer(b.plan,0,d.plans.length-1)];
  const animals=cafe?[]:await pets(db,uid,b.petIds,1);
  check(animals.every(p=>d.accepted.includes(p.species)),'请选择房主可接待的宠物。');
  check(b.agree===true,'请确认接待规则和健康要求。');
  const count=integer(cafe?b.count:animals.length,1,d.capacity);
  const units=plan.exclusive?d.capacity:count;
  const total=plan.cents*(plan.exclusive?1:count)*periods(start,end).length;
  const details={kind:home.kind,title:d.title,city:d.city,area:d.area,plan,count,animals,
    name:str(b.name,24),note:str(b.note,300,cafe?0:3),rules:d.rules,care:d.care,
    ...(cafe?{}:{requestedAt:Math.floor(Date.now()/1000),arrivalTime:plannedTime(b.arrivalTime),departureTime:plannedTime(b.departureTime)}),
    stayConditions:cafe?null:{handoff:d.handoff||'',policy:stayPolicy,services:d.services,capacity:d.capacity,accepted:d.accepted,residents:d.animals,
      space:d.space||'',presence:d.presence||'',household:d.household||'',otherPets:d.otherPets||'',
      facilities:Array.isArray(d.facilities)?d.facilities.slice(0,10):[],preferences:Array.isArray(d.preferences)?d.preferences.slice(0,10):[],emergency:d.emergency||''}};
  const row=await db.prepare(`INSERT INTO home_bookings(id,home_id,guest,arrival,departure,slot,units,total,details)
    SELECT ?,id,?,?,?,?,?,?,? FROM reviewed_homes WHERE id=? AND status='approved' AND version=? AND ${room}
      AND NOT EXISTS (SELECT 1 FROM home_bookings WHERE home_id=? AND guest=? AND status IN ('pending','confirmed')
        AND slot=? AND arrival<? AND departure>?) RETURNING id`)
    .bind(crypto.randomUUID(),uid,start,end,slot,units,total,JSON.stringify(details),b.id,b.version,
      ...capacity({...home,capacity:d.capacity},start,end,slot,units),b.id,uid,slot,end,start).first();
  check(row,'名额不足、房主已有冲突安排或已提交过预约，请换个时间。',409);
  return reply({...row,total},201);
}

async function respond(db,uid,b,reply) {
  let row;
  if (b.action==='confirm') {
    const r=await db.prepare(`SELECT h.host,json_extract(h.details,'$.capacity') AS capacity,
      b.home_id AS homeId,b.arrival,b.departure,b.slot,b.units FROM home_bookings b JOIN homes h ON h.id=b.home_id
      WHERE b.id=? AND h.host=? AND b.status='pending' AND h.status='approved'`).bind(b.id,uid).first();
    check(r && (r.slot?r.arrival+'T'+r.slot.slice(0,5)>localNow().slice(0,16):r.arrival>=today()),'已过期或预约状态变化。',409);
    row=await db.prepare(`UPDATE home_bookings SET status='confirmed',confirmed_at=unixepoch(),updated=unixepoch()
      WHERE id=? AND status='pending' AND home_id IN (SELECT id FROM reviewed_homes WHERE host=? AND status='approved')
      AND ${room} RETURNING id`).bind(b.id,uid,...capacity(r,r.arrival,r.departure,r.slot,r.units)).first();
  } else if (b.action==='decline') {
    row=await db.prepare(`UPDATE home_bookings SET status='declined',updated=unixepoch() WHERE id=? AND status='pending'
      AND home_id IN (SELECT id FROM homes WHERE host=?) RETURNING id`).bind(b.id,uid).first();
  } else if (b.action==='cancel') {
    row=await db.prepare(`UPDATE home_bookings SET status='cancelled',updated=unixepoch(),
      cancelled_by=CASE WHEN guest=? THEN 'guest' ELSE 'host' END
      WHERE id=? AND checkin_at IS NULL AND (status='pending' OR
        (status='confirmed' AND (slot='' OR arrival||'T'||substr(slot,1,5)>?)))
      AND (guest=? OR home_id IN (SELECT id FROM homes WHERE host=?)) RETURNING id`)
      .bind(uid,b.id,localNow().slice(0,16),uid,uid).first();
  } else if (b.action==='finish') {
    row=await db.prepare(`UPDATE home_bookings SET status='completed',updated=unixepoch()
      WHERE id=? AND status='confirmed' AND slot<>''
      AND (guest=? OR home_id IN (SELECT id FROM homes WHERE host=?))
      AND arrival||'T'||substr(slot,7)<=? RETURNING id`)
      .bind(b.id,uid,uid,localNow().slice(0,16)).first();
  } else if (b.action==='rate-guest') {
    row=await db.prepare(`UPDATE home_bookings SET host_rating=?,host_comment=? WHERE id=? AND slot=''
      AND home_id IN (SELECT id FROM homes WHERE host=?) AND status='completed' AND host_rating IS NULL RETURNING id`)
      .bind(integer(b.rating,1,5),str(b.comment,300,0),b.id,uid).first();
    check(row,'仅房主能在寄宿完成后评价预约人一次。',409);
  } else if (b.action==='rate') {
    row=await db.prepare(`UPDATE home_bookings SET rating=?,comment=? WHERE id=? AND guest=? AND status='completed'
      AND rating IS NULL RETURNING id`).bind(integer(b.rating,1,5),str(b.comment,300,0),b.id,uid).first();
  }
  check(row,'请核对预约状态、时间和剩余名额，同一家庭的寄宿和猫咖不能同时接待。',409);
  return reply(row);
}

async function stayPhoto(db,uid,id,reply) {
  const row=await db.prepare(`SELECT x.photo FROM home_stay_updates x JOIN home_bookings b ON b.id=x.booking_id
    JOIN homes h ON h.id=b.home_id WHERE x.id=? AND x.photo<>'' AND (b.guest=? OR h.host=?)`).bind(id,uid,uid).first();
  check(row,'照护照片不存在。',404);
  return new Response(Uint8Array.from(atob(row.photo.slice(23)),c=>c.charCodeAt(0)),{headers:{
    'Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin'
  }});
}

function carePhoto(value='') {
  if (value==='') return '';
  if (typeof value==='string' && value.length<=120000 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    try {
      const bytes=atob(value.slice(23));
      if (bytes.length>100 && bytes.endsWith('\xff\xd9')) return value;
    } catch { /* invalid base64 */ }
  }
  throw new Problem('照片格式或大小不符合要求，请重新选择。',400);
}

async function stay(db,uid,b,reply) {
  const booking=await db.prepare(`SELECT b.guest,h.host FROM home_bookings b JOIN homes h ON h.id=b.home_id
    WHERE b.id=? AND h.kind='stay' AND (b.guest=? OR h.host=?)`).bind(b.id,uid,uid).first();
  check(booking,'找不到这条家庭寄宿预约。',404);
  const current=today();
  if (b.action==='checkout') {
    check(booking.guest===uid,'只有预约人可以确认接回宠物。',403);
    const row=await db.prepare(`UPDATE home_bookings SET checkout_at=unixepoch(),status='completed',updated=unixepoch()
      WHERE id=? AND guest=? AND status='confirmed' AND checkin_at IS NOT NULL AND checkout_at IS NULL
      AND departure<=? RETURNING id,checkout_at AS checkoutAt,status`).bind(b.id,uid,current).first();
    check(row,'请在房主确认入住后，于离店日或之后确认接回，请勿重复提交。',409);
    return reply(row);
  }
  check(booking.host===uid,'只有房主可登记入住、离店和每日照护。',403);
  if (b.action==='checkin') {
    // Late confirmations keep the actual submission timestamp, including pre-migration bookings.
    const row=await db.prepare(`UPDATE home_bookings SET checkin_at=unixepoch(),updated=unixepoch()
      WHERE id=? AND status='confirmed' AND checkin_at IS NULL AND arrival<=? RETURNING id,checkin_at AS checkinAt`)
      .bind(b.id,current).first();
    check(row,'仅已确认的寄宿可从入住日起登记一次入住。',409);
    return reply(row);
  }
  if (b.action==='handover') {
    const row=await db.prepare(`UPDATE home_bookings SET handover_at=unixepoch(),updated=unixepoch()
      WHERE id=? AND status='confirmed' AND checkin_at IS NOT NULL AND handover_at IS NULL AND departure<=?
      RETURNING id,handover_at AS handoverAt`).bind(b.id,current).first();
    check(row,'请在离店日或之后登记已交接，请勿重复提交。',409);
    return reply(row);
  }
  if (b.action==='update') {
    check(typeof b.day==='string' && /^\d{4}-\d\d-\d\d$/.test(b.day) && Number.isFinite(Date.parse(b.day)) &&
      shift(b.day,0)===b.day && b.day<=current,'照护日期无效或尚未到来。');
    const body=str(b.body,500),photo=carePhoto(b.photo),version=integer(b.version??0,0,1e9);
    // A competing checkout or a stale editor must not overwrite a report.
    const row=await db.prepare(`INSERT INTO home_stay_updates(booking_id,author,day,body,photo)
      SELECT id,?,?,?,? FROM home_bookings WHERE id=? AND status='confirmed' AND checkin_at IS NOT NULL
        AND handover_at IS NULL AND arrival<=? AND departure>?
        AND COALESCE((SELECT version FROM home_stay_updates WHERE booking_id=home_bookings.id AND day=?),0)=?
      ON CONFLICT(booking_id,day) DO UPDATE SET body=excluded.body,
        photo=CASE WHEN excluded.photo='' THEN home_stay_updates.photo ELSE excluded.photo END,
        updated_at=unixepoch(),version=version+1
      RETURNING id,day,version,updated_at AS updatedAt`).bind(uid,b.day,body,photo,b.id,b.day,b.day,b.day,version).first();
    check(row,'请在入住后、交接前填写寄宿期间的记录。如已修改，请刷新重试。',409);
    return reply(row,version?200:201);
  }
  throw new Problem('寄宿操作无效。',400);
}

async function closures(db,uid,url,body,reply) {
  const id=body?.id||url.searchParams.get('id')||'';
  const home=await db.prepare('SELECT id,kind,host,details,status,version FROM homes WHERE id=? AND host=?').bind(id,uid).first();
  check(home,'找不到这条寄宿发布。',404);
  check(home.kind==='stay','接待日历目前只适用于家庭寄宿。');
  const d=JSON.parse(home.details);
  if (!body) {
    const {results}=await db.prepare('SELECT day,reason FROM home_closures WHERE home_id=? ORDER BY day').bind(id).all();
    return reply({homeId:id,version:home.version,days:results});
  }
  check(body.accountId===uid,'当前账号已切换，请刷新页面。',409);
  const closed=body.action==='close';
  check(closed||body.action==='open','请选择关闭或恢复日期。');
  const target=date(body.day);
  check(target>=d.start&&target<d.end,'只能调整开放范围内的接待日期。');
  check(body.version===home.version,'发布信息已更新，请刷新日历。',409);
  if (closed) {
    const reason=str(body.reason||'',120,0);
    const row=await db.prepare(`INSERT INTO home_closures(home_id,day,reason,updated_at)
      SELECT ?,?,?,unixepoch() WHERE NOT EXISTS(
        SELECT 1 FROM home_bookings WHERE home_id=? AND status IN ('pending','confirmed')
          AND arrival<=? AND departure>?
      ) RETURNING day,reason`).bind(id,target,reason,id,target,target).first();
    check(row,'这一天已有待确认或已确认预约，请先处理预约后再关闭。',409);
    const bumped=await db.prepare('UPDATE homes SET version=version+1,updated=unixepoch() WHERE id=? AND host=? AND version=? RETURNING version')
      .bind(id,uid,home.version).first();
    check(bumped,'发布信息已更新，请刷新日历。',409);
    return reply({homeId:id,day:row.day,reason:row.reason,version:bumped.version},201);
  }
  const row=await db.prepare('DELETE FROM home_closures WHERE home_id=? AND day=? RETURNING day,reason').bind(id,target).first();
  check(row,'这一天本来就是开放状态。',404);
  const bumped=await db.prepare('UPDATE homes SET version=version+1,updated=unixepoch() WHERE id=? AND host=? AND version=? RETURNING version')
    .bind(id,uid,home.version).first();
  check(bumped,'发布信息已更新，请刷新日历。',409);
  return reply({homeId:id,day:row.day,reason:row.reason,version:bumped.version});
}

async function chat(db,uid,id,body,reply) {
  const participants=`SELECT b.id FROM home_bookings b JOIN homes h ON h.id=b.home_id
    WHERE b.id=? AND (b.guest=? OR h.host=?)`;
  if (body) {
    const sent=await db.prepare(`INSERT INTO home_messages(author,body,booking_id)
      SELECT ?,?,id FROM (${participants} AND b.status IN ('pending','confirmed')) RETURNING id`)
      .bind(uid,str(body.message,500),id,uid,uid).first();
    check(sent,'当前无法发送消息。',409);
    return reply(sent,201);
  }
  const [messages,receipts]=await db.batch([
    db.prepare(`SELECT id,author=? AS own,body,created FROM home_messages
      WHERE booking_id IN (${participants}) ORDER BY id DESC LIMIT 100`).bind(uid,id,uid,uid),
    db.prepare("SELECT id FROM member_inbox WHERE account_id=? AND booking=? AND kind='home_message' AND read_at IS NULL").bind(uid,id)
  ]);
  return reply({accountId:uid,items:messages.results.reverse(),noticeId:receipts.results[0]?.id});
}

async function moderate(db,user,b,reply) {
  check(['approved','rejected'].includes(b.status),'请选择审核结果。');
  const note=str(b.feedback,300,b.status==='rejected'?2:0,true);
  const pass=b.status==='approved';
  const checks=['usage','operator','food','welfare','fire'];
  check(!pass || checks.every(key=>b.checklist?.[key]===true),'请逐项核实场地和接待资质。');
  const result=await db.prepare(`UPDATE homes SET status=?,feedback=?,checklist=?,reviewed_at=unixepoch(),reviewed_by=?,
    updated=unixepoch(),version=version+1 WHERE id=? AND version=? AND host<>?
    AND (?=0 OR (qualification IS NOT NULL AND json_extract(qualification,'$.business')<>'待确认'
      AND json_extract(qualification,'$.until')>=date('now','+8 hours')
      AND EXISTS (SELECT 1 FROM identity_checks WHERE member=homes.host AND status='approved')))
    AND (status='pending' OR (?='rejected' AND status IN ('approved','paused')))
    AND EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)
    RETURNING id,status`).bind(b.status,note,pass?JSON.stringify(checks):null,user.id,b.id,b.version??0,user.id,pass?1:0,b.status,user.id,user.startedAt).first();
  check(result,'请核实房主实名和场地资质，不能自审或重复审核。',409);
  return reply(result);
}

export async function homeRoute(url,db,user,body,reply) {
  const path=url.pathname,uid=user.id;
  try {
    if (body || path==='/api/admin/home-review') {
      check(body?.accountId===uid,'当前账号已切换，请刷新页面。',409);
      check(body.id===undefined || typeof body.id==='string','请检查编号。');
      if (!['/api/homes/publish','/api/homes/chat'].includes(path)) check(typeof body.id==='string','缺少编号。');
    }
    if (path==='/api/admin/home-review') return await moderate(db,user,body,reply);
    if (path==='/api/homes/mine') return await mine(db,uid,reply);
    if (path==='/api/homes/closures') return await closures(db,uid,url,body,reply);
    if (path==='/api/homes/chat') return await chat(db,uid,body?.id||url.searchParams.get('id')||'',body,reply);
    if (path==='/api/homes/stay-photo') return await stayPhoto(db,uid,url.searchParams.get('id')||'',reply);
    if (path==='/api/homes/stay') return await stay(db,uid,body,reply);
    if (path==='/api/homes/edit') {
      const row=await db.prepare('SELECT id,kind,details,version,cover,address,qualification FROM homes WHERE id=? AND host=?')
        .bind(url.searchParams.get('id')||'',uid).first();
      check(row,'无法读取发布。',404);
      return reply({...row,accountId:uid,details:JSON.parse(row.details),qualification:JSON.parse(row.qualification)});
    }
    if (path==='/api/homes/publish') return await publish(db,uid,body,reply);
    if (path==='/api/homes/book') return await reserve(db,uid,body,reply);
    if (path==='/api/homes/respond') return await respond(db,uid,body,reply);
    if (path==='/api/homes/toggle') {
      const row=await db.prepare(`UPDATE homes SET status=CASE status WHEN 'approved' THEN 'paused' ELSE 'approved' END,
        version=version+1,updated=unixepoch() WHERE id=? AND host=? AND status IN ('approved','paused') AND version=?
        RETURNING id,status`).bind(body.id,uid,body.version??0).first();
      check(row,'暂时无法更改，请刷新。',409);
      return reply(row);
    }
    return reply({message:'接口不存在。'},404);
  } catch (error) {
    if (error instanceof Problem) return reply({message:error.message},error.status);
    throw error;
  }
}
