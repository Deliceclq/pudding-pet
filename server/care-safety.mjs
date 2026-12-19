const participant=` FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
  WHERE r.id=? AND ? IN (r.owner_id,o.sitter_id)`;
const active=participant+" AND r.status IN ('matched','in_progress')";

export async function safetyDetails(db,id,uid) {
  const [contact,keys,alerts]=await db.batch([
    db.prepare(`SELECT label,phone FROM care_contacts WHERE request_id IN (SELECT r.id${active})`).bind(id,uid),
    db.prepare(`SELECT step,at FROM care_handoffs WHERE request_id IN (SELECT r.id${participant}) ORDER BY step`).bind(id,uid),
    db.prepare(`SELECT id,pet_alert AS type,body,status,created_at AS at,reporter_id=? AS own FROM care_reports
      WHERE request_id IN (SELECT r.id${participant}) AND pet_alert IS NOT NULL ORDER BY id DESC LIMIT 20`).bind(uid,id,uid)
  ]);
  return {contact:contact.results[0]||null,keys:keys.results,alerts:alerts.results};
}

export async function careSafety(db,uid,b,reply,checkPrivacy){
  const fail=(message,status=400)=>reply({message},status);
  const id=b.requestId;
  const result=row=>row?reply({accountId:uid,ok:true}):fail('请核对订单权限和最新进度，再试一次。',409);
  if(b.action==='public-identity'){
    if(b.show===false){
      await db.prepare('DELETE FROM sitter_public_identity WHERE account_id=?').bind(uid).run();
      return reply({accountId:uid,ok:true});
    }
    if(b.show!==true || b.consent!==true)return fail('公开核验标识需要本人单独同意。');
    return result(await db.prepare(`INSERT OR IGNORE INTO sitter_public_identity(account_id)
      SELECT account_id FROM sitter_applications WHERE account_id=? AND status='approved'
        AND (EXISTS(SELECT 1 FROM identity_checks WHERE member=? AND status='approved')
          OR EXISTS(SELECT 1 FROM online_identity_flows WHERE account_id=? AND status='verified')) RETURNING account_id`)
      .bind(uid,uid,uid).first());
  }
  if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))return fail('请选择订单。');
  if(b.action==='contact'){
    if(b.remove===true)return result(await db.prepare(`DELETE FROM care_contacts WHERE request_id IN
      (SELECT r.id${active} AND r.owner_id=?) RETURNING request_id`).bind(id,uid,uid).first());
    const label=typeof b.label==='string'?b.label.trim():'';
    if(!/^[\p{L}· ]{1,16}$/u.test(label)||typeof b.phone!=='string'||!/^1[3-9]\d{9}$/.test(b.phone)||b.consent!==true)
      return fail('请填写联系人称呼、11 位手机号并确认已获其同意。');
    return result(await db.prepare(`INSERT INTO care_contacts(request_id,label,phone)
      SELECT r.id,?,?${active} AND r.owner_id=?
      ON CONFLICT(request_id) DO UPDATE SET label=excluded.label,phone=excluded.phone,consent_at=unixepoch()
      RETURNING request_id`).bind(label,b.phone,id,uid,uid).first());
  }
  if(b.action==='key'){
    if(![1,2,3,4].includes(b.step))return fail('请核对交接步骤。');
    return result(await db.prepare(`INSERT OR IGNORE INTO care_handoffs(request_id,step,actor)
      SELECT r.id,?,?${participant}
      AND ?=CASE WHEN ? IN (1,4) THEN r.owner_id ELSE o.sitter_id END
      AND (? > 1 OR r.status IN ('matched','in_progress'))
      AND (SELECT count(*) FROM care_handoffs WHERE request_id=r.id)=?-1 RETURNING step`)
      .bind(b.step,uid,id,uid,uid,b.step,b.step,b.step).first());
  }
  if(b.action==='alert'){
    const message=typeof b.message==='string'?b.message.trim():'';
    if(!['身体不适','受伤或误食','宠物走失','行为异常','其他异常'].includes(b.type) ||
      message.length<2||message.length>400||/[\0-\x08\x0b-\x1f]/.test(message))return fail('请选择异常类型并填写 2 到 400 字的情况说明。');
    checkPrivacy(message);
    return result(await db.prepare(`INSERT INTO care_reports(request_id,reporter_id,category,pet_alert,body)
      SELECT r.id,?,'safety',?,?${active} AND NOT EXISTS(SELECT 1 FROM care_reports h
        WHERE h.request_id=r.id AND h.reporter_id=? AND h.pet_alert=? AND h.body=? AND h.created_at>unixepoch()-60)
      RETURNING id`).bind(uid,b.type,'【'+b.type+'】'+message,id,uid,uid,b.type,'【'+b.type+'】'+message).first());
  }
  return fail('请选择安全操作。');
}
