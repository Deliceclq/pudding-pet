// Public, aggregate-only homepage data. Individual accounts, addresses and
// order details never leave the database through this endpoint.
function parseTags(value) {
  try { return Array.isArray(JSON.parse(value)) ? JSON.parse(value) : []; } catch { return []; }
}

export async function publicStats(db, reply) {
  const [care, homes, pets, sitters, reviews, reviewCount] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS orders,
      COUNT(CASE WHEN json_extract(details,'$.service')='cat' THEN 1 END) AS catOrders,
      COUNT(CASE WHEN json_extract(details,'$.service')='dog' THEN 1 END) AS dogOrders
      FROM care_requests WHERE status='completed'`),
    db.prepare(`SELECT COUNT(*) AS orders,
      COALESCE(SUM(CASE WHEN json_array_length(json_extract(details,'$.animals'))>0
        THEN json_array_length(json_extract(details,'$.animals')) ELSE 0 END),0) AS pets
      FROM home_bookings WHERE status='completed'`),
    db.prepare(`SELECT COALESCE(SUM(
      CASE WHEN json_type(json_extract(details,'$.petIds'))='array'
        THEN json_array_length(json_extract(details,'$.petIds')) ELSE (pet_id IS NOT NULL) END
      ),0) AS pets FROM care_requests WHERE status='completed'`),
    db.prepare(`SELECT COUNT(*) AS sitters FROM sitter_applications WHERE status='approved'`),
    db.prepare(`SELECT id,kind,title,rating,body,tags FROM shared_reviews
      WHERE status='approved' ORDER BY reviewed DESC,id DESC LIMIT 8`),
    db.prepare("SELECT COUNT(*) AS count FROM shared_reviews WHERE status='approved'")
  ]);
  const careRow = care.results[0] || {}, homeRow = homes.results[0] || {};
  const items = (reviews.results || []).map(row => ({
    id: row.id, kind: row.kind, title: row.title || '爪邻里订单',
    rating: Number(row.rating) || 0, body: row.body || '', tags: parseTags(row.tags)
  }));
  const completedOrders = Number(careRow.orders || 0) + Number(homeRow.orders || 0);
  return reply({
    stats: {
      servedPets: Number(pets.results[0]?.pets || 0) + Number(homeRow.pets || 0),
      completedOrders,
      approvedReviews: items.length,
      totalApprovedReviews: Number(reviewCount.results[0]?.count || 0),
      activeSitters: Number(sitters.results[0]?.sitters || 0),
      catOrders: Number(careRow.catOrders || 0),
      dogOrders: Number(careRow.dogOrders || 0)
    },
    reviews: items
  });
}
