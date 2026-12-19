import { onlineState, onlineAction } from './online-identity.mjs';

const adminCheck='EXISTS(SELECT 1 FROM admin_accounts WHERE account_id=? AND granted_at<=?)';
const categories=['交接迟到','未按时接回','宠物不适','抓咬与人身安全','宠物健康或走失','环境与食品卫生','隐私与骚扰','资质或收费争议','其他'];
const clean=(s,min,max)=>typeof s==='string' && s.trim().length>=min && s.trim().length<=max &&
  !/[\0-\x08\x0b\x0c\x0e-\x1f]|\d{11}/.test(s.normalize('NFKC').replace(/[\s-]/g,''));
async function digest(id,code,pepper) {
  const input=new TextEncoder().encode([pepper,id,code].join('/'));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',input))].map(v=>v.toString(16).padStart(2,'0')).join('');
}
export async function safetyRoute(path,env,user,b,reply) {
  const db=env.DB, uid=user.id;
  const fail=(message,status=400)=>reply({message},status);
  const result=row=>row?reply(row):fail('状态已变化、核验码无效或无权操作，请刷新后重试。',409);
  if(path==='/api/safety'){
    const [identity,incidents]=await db.batch([
      db.prepare(`SELECT id,status,version,instructions,feedback,updated FROM identity_checks
        WHERE member=? ORDER BY created DESC,rowid DESC LIMIT 1`).bind(uid),
      db.prepare(`SELECT i.id,i.category,i.body,i.status,i.feedback,i.updated,i.booking,
        json_extract(b.details,'$.title') AS title FROM safety_incidents i JOIN home_bookings b ON i.booking=b.id
        WHERE i.reporter=? ORDER BY i.updated DESC LIMIT 100`).bind(uid)
    ]);
    return reply({accountId:uid,online:await onlineState(env,uid),identity:identity.results[0]||null,incidents:incidents.results});
  }
  if(b?.accountId!==uid)return fail('请检查当前账号。',409);
  const {action,id,version,feedback=''}=b;
  if(path==='/api/safety/action' && ['online-start','online-refresh'].includes(action))
    return onlineAction(env,uid,b,reply);
  if(path==='/api/safety/action' && action==='apply'){
    if(b.consent!==true)return fail('请确认核验方式与信息使用说明。');
    return result(await db.prepare(`INSERT OR IGNORE INTO identity_checks(id,member) VALUES(?,?) RETURNING id,status`)
      .bind(crypto.randomUUID(),uid).first());
  }
  if(typeof id!=='string'||id.length!==36)return fail('编号错误。');
  if(path==='/api/safety/action' && action==='incident'){
    if(!categories.includes(b.category)||!clean(b.body,4,500))return fail('请选择问题类型，说明限 4 至 500 字，请勿填写证件号或手机号。');
    const row=await db.prepare(`INSERT OR IGNORE INTO safety_incidents(id,booking,reporter,category,body)
      SELECT ?,b.id,?,?,? FROM home_bookings b JOIN homes h ON h.id=b.home_id
      WHERE b.id=? AND (h.host=? OR b.guest=?) RETURNING id,status`)
      .bind(crypto.randomUUID(),uid,b.category,b.body.trim(),id,uid,uid).first();
    return row?reply(row,201):fail('该问题正在处理，或你没有参与这笔预约。',409);
  }
  if(!Number.isSafeInteger(version))return fail('请刷新获取最新进度。');
  if(path==='/api/safety/action'){
    if(action==='withdraw'){
      return result(await db.prepare(`UPDATE identity_checks SET status='withdrawn',digest=NULL,expires=NULL,
        instructions='',version=version+1,updated=unixepoch() WHERE member=? AND id=? AND version=?
        AND status IN ('pending','approved') RETURNING id,status`).bind(uid,id,version).first());
    }
    if(action==='code'){
      const code=crypto.randomUUID().replaceAll('-','').slice(0,10).toUpperCase();
      const row=await db.prepare(`UPDATE identity_checks SET digest=?,expires=unixepoch()+600
        WHERE member=? AND id=? AND status='pending' AND version=? RETURNING expires`)
        .bind(await digest(id,code,env.AUTH_PEPPER),uid,id,version).first();
      return result(row&&{...row,code,accountId:uid});
    }
    return fail('无效操作。');
  }
  if(path!=='/api/admin/safety'||user.grantedAt==null||user.startedAt<user.grantedAt)return fail('无权操作。',403);
  const auth=[uid,user.startedAt];
  if(!clean(feedback,action==='approve'?0:2,300))return fail('请填写处理说明，限 2 到 300 字，不要填写证件号或手机号。');
  if(action==='handling'||action==='resolved'){
    return result(await db.prepare(`UPDATE safety_incidents SET status=?,feedback=?,reviewer=?,version=version+1,updated=unixepoch()
      WHERE id=? AND version=? AND status<>'resolved' AND booking IN
      (SELECT b.id FROM home_bookings b JOIN homes h ON h.id=b.home_id WHERE h.host<>? AND b.guest<>?)
      AND ${adminCheck} RETURNING id,status`).bind(action,feedback.trim(),uid,id,version,uid,uid,...auth).first());
  }
  if(action==='arrange'){
    return result(await db.prepare(`UPDATE identity_checks SET instructions=?,reviewer=?,version=version+1,
      updated=unixepoch(),digest=NULL,expires=NULL WHERE id=? AND member<>? AND status='pending'
      AND version=? AND ${adminCheck} RETURNING id,status`).bind(feedback.trim(),uid,id,uid,version,...auth).first());
  }
  const pass=action==='approve';
  if(!['approve','reject','revoke'].includes(action))return fail('请选择操作。');
  if(pass&&(!/^[0-9A-F]{10}$/.test(b.code)||b.original!==true||b.match!==true))return fail('核对本人、证件原件和现场动态码后才可通过。');
  const hash=pass?await digest(id,b.code,env.AUTH_PEPPER):'';
  return result(await db.prepare(`UPDATE identity_checks SET status=?,reviewer=?,feedback=?,updated=unixepoch(),
    instructions='',version=version+1,digest=NULL,expires=NULL WHERE id=? AND member<>? AND version=? AND status=?
      AND (?=0 OR (expires>unixepoch() AND digest=?)) AND ${adminCheck} RETURNING id,status`)
    .bind(pass?'approved':'rejected',uid,feedback.trim(),id,uid,version,action==='revoke'?'approved':'pending',
      pass?1:0,hash,...auth).first());
}
