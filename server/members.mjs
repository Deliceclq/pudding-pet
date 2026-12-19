import { onlineState } from './online-identity.mjs';
// 身份由有效会话确定。资料字段只按白名单写入，审核结果仅由 D1 管理员修改。
class Invalid extends Error {}
function check(ok, message) {
  if (!ok) throw new Invalid(message);
}
function text(value, max, label, min = 0) {
  const s = typeof value === 'string' ? value.trim() : '';
  check((value == null || typeof value === 'string') && s.length >= min && s.length <= max &&
    !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s.replaceAll('\r\n', '\n')), '请检查' + label + '的内容和长度。');
  return s;
}
function choice(value, options, label) {
  check(options.includes(value), '请选择' + label + '。');
  return value;
}
function subset(values, options, label) {
  check(Array.isArray(values) && values.length && values.length <= options.length, '请至少选择一个' + label + '。');
  return [...new Set(values.map(v => choice(v, options, label)))];
}
function number(value, min, max, label) {
  check(Number.isInteger(value) && value >= min && value <= max, '请检查' + label + '。');
  return value;
}
const serviceRegions = {
  '深圳':['南山区','福田区','罗湖区','宝安区','龙岗区','龙华区','盐田区','坪山区','光明区','大鹏新区'],
  '上海':['徐汇区','静安区','长宁区','黄浦区','普陀区','虹口区','杨浦区','浦东新区','闵行区','宝山区','嘉定区','金山区','松江区','青浦区','奉贤区','崇明区'],
  '杭州':['西湖区','拱墅区','上城区','滨江区','萧山区','余杭区','临平区','钱塘区','富阳区','临安区'],
  '北京':['海淀区','朝阳区','东城区','西城区','丰台区','石景山区','通州区','顺义区','昌平区','大兴区','房山区','门头沟区','怀柔区','平谷区','密云区','延庆区']
};

function petFields(data) {
  const birth = text(data.birth, 7, '出生月份');
  const now = new Date(Date.now() + 8 * 3600000).toISOString().slice(0,7);
  check(!birth || (/^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(birth) && birth <= now), '请输入有效的出生月份。');
  const photo = data.photo ?? '';
  check(typeof photo === 'string' && (!photo || (photo.length <= 54000 &&
    /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(photo))), '请重新选择宠物照片。');
  const weight = data.weight ?? null;
  check(weight === null || (typeof weight === 'number' && weight > 0 && weight <= 200), '体重须大于 0 且不超过 200 公斤。');
  return {
    name: text(data.name, 20, '宠物名字', 1),
    species: choice(data.species, ['cat', 'dog', 'other'], '宠物类型'),
    breed: text(data.breed, 30, '品种'),
    sex: choice(data.sex, ['公', '母', '未知'], '性别'),
    birth, weight, photo,
    character: text(data.character, 100, '性格'),
    diet: text(data.diet, 300, '饮食习惯'),
    notes: text(data.notes, 400, '照护提醒')
  };
}

function applicationFields(data) {
  const services = subset(data.services, ['cat','dog'], '服务项目');
  check(data.agree === true, '请确认照护承诺。');
  const city = choice(text(data.city,24,'服务城市',1), Object.keys(serviceRegions), '服务城市');
  const area = choice(text(data.area,40,'服务区域',1), serviceRegions[city], '服务区域');
  return {
    name: text(data.name, 24, '称呼', 1),
    city, area,
    radius: number(data.radius, 1, 30, '服务半径'),
    services,
    catPrice: services.includes('cat') ? number(data.catPrice, 1, 999, '喂猫报价') : null,
    dogPrice: services.includes('dog') ? number(data.dogPrice, 1, 999, '遛狗报价') : null,
    days: subset(data.days, ['工作日','周末','节假日'], '空闲日期'),
    times: subset(data.times, ['上午','下午','晚上'], '时段'),
    experience: text(data.experience, 500, '照护经验', 10),
    agree: true
  };
}

async function readCenter(db, uid) {
  const [profile, pets, application, identity] = await db.batch([
    db.prepare('SELECT nickname,city,avatar,bio FROM member_profiles WHERE account_id=?').bind(uid),
    db.prepare('SELECT id,version,details FROM pets WHERE account_id=? ORDER BY created_at,id').bind(uid),
    db.prepare('SELECT id,status,submitted_at AS submittedAt,reviewed_at AS reviewedAt,feedback,details FROM sitter_applications WHERE account_id=?').bind(uid),
    db.prepare(`SELECT EXISTS(SELECT 1 FROM identity_checks WHERE member=? AND status='approved') AS inPerson,
      EXISTS(SELECT 1 FROM sitter_public_identity WHERE account_id=?) AS sharing`).bind(uid,uid)
  ]);
  let restriction=null;
  try { restriction=await db.prepare("SELECT reason,expires_at AS expiresAt FROM account_restrictions WHERE account_id=? AND status='active' AND (expires_at IS NULL OR expires_at>unixepoch())").bind(uid).first(); } catch { /* migration pending */ }
  const item = application.results[0];
  return {
    accountId: uid,
    profile: profile.results[0] || null,
    pets: pets.results.map(({id, version, details}) => ({ ...JSON.parse(details), id, version })),
    application: item ? { ...item, details: JSON.parse(item.details) } : null,
    identity:identity.results[0],restriction: restriction || null
  };
}

export async function memberRoute(path, db, uid, data, reply, env) {
  const fail = (message, code) => reply({ message }, code);
  const conflict = () => fail('资料已发生变化，请刷新后查看最新内容。', 409);
  const now = Math.floor(Date.now() / 1000);
  if (path === '/api/me') {
    const [center,online]=await Promise.all([readCenter(db,uid),onlineState(env,uid)]);
    return reply({...center,online:{status:online.status}});
  }
  if (path === '/api/referral') {
    const now = Math.floor(Date.now() / 1000);
    const current = await db.prepare(`SELECT account_id AS accountId,code,status,submitted_at AS submittedAt,
        reviewed_at AS reviewedAt,feedback FROM referral_promoters WHERE account_id=?`).bind(uid).first();
    if (!data) {
      const [invitees,rewards] = await db.batch([
        db.prepare(`SELECT i.created_at AS createdAt,a.display_name AS username FROM referral_invites i
          JOIN accounts a ON a.id=i.invitee_id WHERE i.promoter_id=? ORDER BY i.created_at DESC LIMIT 50`).bind(uid),
        db.prepare(`SELECT r.id,r.amount_cents AS amountCents,r.status,r.created_at AS createdAt,
          a.display_name AS username FROM referral_rewards r JOIN accounts a ON a.id=r.invitee_id
          WHERE r.promoter_id=? ORDER BY r.created_at DESC LIMIT 50`).bind(uid)
      ]);
      return reply({accountId:uid,promoter:current,invitees:invitees.results,rewards:rewards.results,
        totals:{invites:invitees.results.length,rewards:rewards.results.length,
          approvedCents:rewards.results.filter(r=>['approved','paid'].includes(r.status)).reduce((n,r)=>n+r.amountCents,0),
          pendingCents:rewards.results.filter(r=>r.status==='pending').reduce((n,r)=>n+r.amountCents,0)}});
    }
    if (data.accountId !== uid) return fail('当前账号已切换，请刷新页面。',409);
    if (data.action === 'apply') {
      if (current && ['pending','approved'].includes(current.status)) return conflict();
      const code='PAW'+uid.replaceAll('-','').slice(0,8).toUpperCase();
      const result=await db.prepare(`INSERT INTO referral_promoters(account_id,code,status,submitted_at)
        VALUES(?,?,'pending',?) ON CONFLICT(account_id) DO UPDATE SET code=excluded.code,status='pending',
        submitted_at=excluded.submitted_at,reviewed_at=NULL,reviewed_by=NULL,feedback='' RETURNING account_id AS accountId,code,status,submitted_at AS submittedAt`).bind(uid,code,now).first();
      return result ? reply({accountId:uid,promoter:result},201) : conflict();
    }
    if (data.action === 'withdraw') {
      const result=await db.prepare(`UPDATE referral_promoters SET status='withdrawn',reviewed_at=NULL,feedback=''
        WHERE account_id=? AND status='pending' RETURNING account_id AS accountId,code,status`).bind(uid).first();
      return result ? reply({accountId:uid,promoter:result}) : conflict();
    }
    return fail('推荐官操作无效。',400);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('请检查提交内容或照片大小。', 400);
  if (data.accountId !== uid) return fail('当前账号已切换，请刷新页面。', 409);
  try {
    if (path === '/api/profile') {
      const profile = {
        nickname: text(data.nickname, 24, '昵称', 1),
        city: text(data.city, 24, '常住城市'),
        avatar: choice(data.avatar, ['cat','dog','paw','logo'], '头像'),
        bio: text(data.bio, 160, '个人简介')
      };
      await db.prepare(`INSERT INTO member_profiles (account_id,nickname,city,avatar,bio)
        VALUES (?,?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET nickname=excluded.nickname,
        city=excluded.city,avatar=excluded.avatar,bio=excluded.bio`)
        .bind(uid,profile.nickname,profile.city,profile.avatar,profile.bio).run();
      return reply({profile});
    }
    if (path === '/api/pets/remove') {
      const result = await db.prepare('DELETE FROM pets WHERE account_id=? AND id=? AND version=? RETURNING id')
        .bind(uid,text(data.id,36,'宠物编号',36),number(data.version,1,1e9,'版本')).first();
      return result ? reply(result) : conflict();
    }
    if (path === '/api/pets') {
      const pet = petFields(data);
      if (data.id !== undefined) {
        const result = await db.prepare(`UPDATE pets SET details=?,version=version+1
          WHERE account_id=? AND id=? AND version=? RETURNING id,version`)
          .bind(JSON.stringify(pet),uid,text(data.id,36,'宠物编号',36),number(data.version,1,1e9,'版本')).first();
        return result ? reply({ pet: {...pet,...result} }) : conflict();
      }
      const id = crypto.randomUUID();
      const result = await db.prepare(`INSERT INTO pets (id,account_id,details,created_at)
        SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM pets WHERE account_id=?) < 20 RETURNING id,version`)
        .bind(id,uid,JSON.stringify(pet),Date.now(),uid).first();
      return result ? reply({ pet: {...pet,...result} },201) : fail('每个账号最多可保存 20 份宠物档案。', 409);
    }
    if (path === '/api/application/withdraw') {
      const result = await db.prepare(`UPDATE sitter_applications SET status='withdrawn',details='{}'
        WHERE account_id=? AND id=? AND status='pending' RETURNING id`)
        .bind(uid,text(data.id,36,'申请编号',36)).first();
      return result ? reply({application:{...result,status:'withdrawn',details:{}}}) : conflict();
    }
    if (path === '/api/application') {
      check(!Object.hasOwn(data,'status') && !Object.hasOwn(data,'feedback'), '不能自行设置审核结果。');
      const details = applicationFields(data);
      const id = crypto.randomUUID();
      // 每次修改均产生新的申请编号，审核旧资料时不能意外批准新内容。
      const result = data.id
        ? await db.prepare(`UPDATE sitter_applications SET id=?,details=?,status='pending',submitted_at=?,
            reviewed_at=NULL,reviewed_by=NULL,feedback='' WHERE account_id=? AND id=? AND status!='approved' RETURNING id`)
            .bind(id,JSON.stringify(details),now,uid,text(data.id,36,'申请编号',36)).first()
        : await db.prepare(`INSERT INTO sitter_applications (account_id,id,details,status,submitted_at)
            VALUES (?,?,?,'pending',?) ON CONFLICT(account_id) DO NOTHING RETURNING id`)
            .bind(uid,id,JSON.stringify(details),now).first();
      return result ? reply({application:{ id,status:'pending',details,submittedAt:now,reviewedAt:null,feedback:'' }}) : conflict();
    }
    return fail('接口不存在。', 404);
  } catch (err) {
    if (err instanceof Invalid) return fail(err.message, 400);
    throw err;
  }
}
