const scoreLabels = [
  [90, '表现优秀'],
  [75, '表现稳定'],
  [60, '需要关注'],
  [0, '风险较高']
];

export function creditSummary(row = {}) {
  const {completedCount=0, serviceCount=0, reviewCount=0, avgRating=null, cancelledCount=0, noShowCount=0, rescheduleCount=0} = row;
  const ratingBonus = reviewCount ? (avgRating - 3) * Math.min(reviewCount, 5) : 0;
  const score = 80 + Math.min(completedCount,10) + ratingBonus - cancelledCount*8 - noShowCount*15;
  const creditScore = Math.max(0, Math.min(100, Math.round(score)));
  const fresh = !completedCount && !cancelledCount && !noShowCount;
  return {
    creditScore, creditLabel: fresh ? '新入驻' : scoreLabels.find(([min]) => creditScore >= min)[1],
    completedCount, serviceCount, reviewCount, avgRating: reviewCount ? Number(avgRating.toFixed(2)) : null,
    reliabilityRate: (completedCount + cancelledCount + noShowCount) ? Math.round(completedCount / (completedCount + cancelledCount + noShowCount) * 100) : null,
    cancelledCount, noShowCount, rescheduleCount, tagCounts: Object.create(null)
  };
}

export function publicCredit({creditScore,creditLabel,completedCount,serviceCount,reviewCount,avgRating,reliabilityRate,tagCounts}) {
  return {creditScore,creditLabel,completedCount,serviceCount,reviewCount,avgRating,reliabilityRate,tags:Object.keys(tagCounts).slice(0,3)};
}

// 所有查询都以最终被确认的喂养师为准。先按订单合并异常，避免爽约和退出叠加。
export async function creditStats(db, accountIds) {
  const ids = [...new Set(accountIds.filter(id => typeof id === 'string'))];
  if (!ids.length) return new Map();
  const marks = ids.map(() => '?').join(',');
  const orders = `FROM care_offers o JOIN care_requests r ON r.id=o.request_id
    LEFT JOIN care_reviews v ON v.request_id=r.id AND r.status='completed'
      AND v.reviewer_id=r.owner_id AND v.reviewee_id=o.sitter_id AND v.hidden_at IS NULL`;
  const eligible = `o.status='accepted' AND o.sitter_id IN (${marks})`;
  const [stats,tags] = await db.batch([
    db.prepare(`WITH per_order AS (
      SELECT o.sitter_id AS accountId,r.status,v.rating,
        (SELECT COUNT(*) FROM care_reschedules s WHERE s.request_id=r.id AND s.status='accepted') AS changes,
        (SELECT MAX(CASE WHEN c.kind='no_show' AND c.decision='count' THEN 15
                         WHEN c.kind='cancelled' AND COALESCE(c.decision,'count')='count' THEN 8 ELSE 0 END)
           FROM care_credit_cases c WHERE c.request_id=r.id AND c.sitter_id=o.sitter_id) AS penalty
      ${orders} WHERE ${eligible}
    ) SELECT accountId,COUNT(*) AS serviceCount,SUM(status='completed') AS completedCount,COUNT(rating) AS reviewCount,
      AVG(rating) AS avgRating,SUM(changes) AS rescheduleCount,
      COUNT(*) FILTER (WHERE penalty=8) AS cancelledCount,COUNT(*) FILTER (WHERE penalty=15) AS noShowCount
      FROM per_order GROUP BY accountId`).bind(...ids),
    db.prepare(`SELECT o.sitter_id AS accountId,t.value AS tag,COUNT(*) AS total
      ${orders} JOIN json_each(v.tags) t
      WHERE ${eligible} AND v.id IS NOT NULL AND t.type='text'
      GROUP BY o.sitter_id,t.value ORDER BY total DESC,MIN(v.id),MIN(t.key),tag`).bind(...ids)
  ]);
  const result = new Map(ids.map(id => [id, creditSummary()]));
  for (const row of stats.results) result.set(row.accountId,creditSummary(row));
  for (const {accountId,tag,total} of tags.results) result.get(accountId).tagCounts[tag] = total;
  return result;
}
