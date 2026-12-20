const categories = ['使用问题','订单帮助','账号登录','安全反馈','合作建议','其他'];
const statuses = ['pending','handling','resolved','all'];
const invalid = (message, reply, status = 400) => reply({message}, status);
function text(value, max, label, min = 0) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length < min || result.length > max || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(result))
    throw new Error('请检查' + label + '的内容和长度。');
  return result;
}
function integer(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('请检查' + label + '。');
  return value;
}

export async function createTicket(db, body, reply, accountId = null) {
  try {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid('提交内容无效。', reply);
    const category = text(body.category, 20, '问题类型', 1);
    if (!categories.includes(category)) return invalid('请选择有效的问题类型。', reply);
    const subject = text(body.subject, 80, '问题标题', 2);
    const message = text(body.body, 1200, '问题描述', 5);
    const name = text(body.name, 40, '称呼');
    const contact = text(body.contact, 100, '联系方式');
    const row = await db.prepare(`INSERT INTO support_tickets(account_id,guest_name,contact,category,subject,body)
      VALUES(?,?,?,?,?,?) RETURNING id,status,created_at AS createdAt`).bind(
        accountId, name, contact, category, subject, message).first();
    // Keep the original ticket fields for backwards compatibility and also
    // record the first message in the conversation thread.
    if (accountId && row?.id) {
      await db.prepare(`INSERT INTO support_messages(ticket_id,sender_id,sender_role,body)
        VALUES(?,?,?,?)`).bind(row.id, accountId, 'user', message).run();
    }
    return reply({ticket:row}, 201);
  } catch (error) {
    if (error.message?.startsWith('请检查')) return invalid(error.message, reply);
    throw error;
  }
}

export async function myTickets(db, accountId, reply) {
  const rows = await db.prepare(`SELECT id,category,subject,status,admin_reply AS reply,created_at AS createdAt,updated_at AS updatedAt
    FROM support_tickets WHERE account_id=? ORDER BY updated_at DESC,id DESC LIMIT 20`).bind(accountId).all();
  return reply({accountId,items:rows.results});
}

function ticketId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Return a ticket and its full conversation. Older tickets predate the
// support_messages table, so their original body and admin reply are used as
// a safe fallback until a new message is added.
export async function ticketDetail(db, accountId, value, reply) {
  const id = ticketId(value);
  if (!id) return invalid('工单编号无效。', reply);
  const ticket = await db.prepare(`SELECT id,category,subject,status,body,admin_reply AS reply,
      created_at AS createdAt,updated_at AS updatedAt
    FROM support_tickets WHERE id=? AND account_id=?`).bind(id, accountId).first();
  if (!ticket) return invalid('工单不存在或无权查看。', reply, 404);
  let messages = [];
  try {
    const result = await db.prepare(`SELECT id,sender_role AS role,body,created_at AS createdAt
      FROM support_messages WHERE ticket_id=? ORDER BY id`).bind(id).all();
    messages = result.results || [];
  } catch {
    // A rolling deployment can briefly serve an older database schema.
  }
  if (!messages.length) {
    messages = [{id:'ticket-'+id, role:'user', body:ticket.body, createdAt:ticket.createdAt}];
    if (ticket.reply) messages.push({id:'reply-'+id, role:'admin', body:ticket.reply, createdAt:ticket.updatedAt});
  }
  const {body, reply: adminReply, ...summary} = ticket;
  return reply({ticket:summary, messages});
}

export async function addTicketMessage(db, accountId, body, reply) {
  try {
    const id = ticketId(body?.id);
    if (!id) return invalid('工单编号无效。', reply);
    const message = text(body?.body, 1200, '留言', 2);
    const ticket = await db.prepare(`SELECT id,status FROM support_tickets
      WHERE id=? AND account_id=?`).bind(id, accountId).first();
    if (!ticket) return invalid('工单不存在或无权操作。', reply, 404);
    if (ticket.status === 'resolved') return invalid('这条工单已经解决，请重新联系客服。', reply, 409);
    await db.prepare(`INSERT INTO support_messages(ticket_id,sender_id,sender_role,body)
      VALUES(?,?,?,?)`).bind(id, accountId, 'user', message).run();
    const updated = await db.prepare(`UPDATE support_tickets SET status='handling',updated_at=unixepoch()
      WHERE id=? AND account_id=? RETURNING id,status,updated_at AS updatedAt`).bind(id, accountId).first();
    return reply({ticket:updated});
  } catch (error) {
    if (error.message?.startsWith('请检查')) return invalid(error.message, reply);
    throw error;
  }
}

export async function adminSupport(url, db, user, body, reply) {
  const route = url.pathname.slice('/api/admin/'.length);
  if (route === 'support-action') {
    try {
      const id = integer(body?.id, '工单编号');
      const status = body?.status;
      if (!['handling','resolved'].includes(status)) return invalid('请选择处理状态。', reply);
      const response = text(body.reply, 1200, '客服回复', status === 'resolved' ? 2 : 0);
      if (body.accountId !== user.id) return invalid('登录账号已变化，请刷新页面。', reply, 409);
      const row = await db.prepare(`UPDATE support_tickets SET status=?,admin_reply=?,updated_at=unixepoch(),
        replied_at=CASE WHEN length(?)>0 THEN unixepoch() ELSE replied_at END,replied_by=?
      WHERE id=? RETURNING id,status,admin_reply AS reply,updated_at AS updatedAt`).bind(
        status,response,response,user.id,id).first();
      if (row && response) {
        await db.prepare(`INSERT INTO support_messages(ticket_id,sender_id,sender_role,body)
          VALUES(?,?,?,?)`).bind(id, user.id, 'admin', response).run();
      }
      return row ? reply({accountId:user.id,ticket:row}) : invalid('工单不存在或已变化，请刷新后重试。', reply, 409);
    } catch (error) {
      if (error.message?.startsWith('请检查')) return invalid(error.message, reply);
      throw error;
    }
  }
  if (route !== 'support') return invalid('接口不存在。', reply, 404);
  const status = url.searchParams.get('status') || 'pending';
  const q = (url.searchParams.get('q') || '').trim();
  const page = Number(url.searchParams.get('page') || 1);
  if (!statuses.includes(status) || !Number.isSafeInteger(page) || page < 1 || page > 1000000 || q.length > 60)
    return invalid('筛选条件无效。', reply);
  const where = [], params = [];
  if (status !== 'all') { where.push('t.status=?'); params.push(status); }
  if (q) {
    where.push('(instr(lower(t.subject),lower(?))>0 OR instr(lower(t.body),lower(?))>0 OR instr(lower(t.contact),lower(?))>0 OR instr(lower(COALESCE(a.display_name,t.guest_name)),lower(?))>0)');
    params.push(q,q,q,q);
  }
  const source = ` FROM support_tickets t LEFT JOIN accounts a ON a.id=t.account_id
    LEFT JOIN accounts r ON r.id=t.replied_by${where.length ? ' WHERE '+where.join(' AND ') : ''}`;
  const [count, rows] = await db.batch([
    db.prepare('SELECT COUNT(*) AS total'+source).bind(...params),
    db.prepare(`SELECT t.id,t.category,t.subject,t.body,t.contact,t.guest_name AS guestName,t.status,
      t.admin_reply AS reply,t.created_at AS createdAt,t.updated_at AS updatedAt,t.replied_at AS repliedAt,
      COALESCE(a.display_name,t.guest_name,'访客') AS username,r.display_name AS reviewer${source}
      ORDER BY (t.status='pending') DESC,t.updated_at DESC,t.id DESC LIMIT 12 OFFSET ?`).bind(...params,(page-1)*12)
  ]);
  return reply({accountId:user.id,total:count.results[0].total,page,size:12,items:rows.results});
}
