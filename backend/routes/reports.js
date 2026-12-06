/**
 * routes/reports.js
 */

const express = require('express');
const { requireAuth } = require('../middleware/requireAuth');
const { requirePermission } = require('../middleware/requirePermission');
const { asyncHandler } = require('../utils/asyncHandler');
const {
  revenueBetween,
  getRoomStatusOccupancy,
  getTodayCounts,
  getMonthlyTrend,
} = require('../utils/reportData');
const { sendDailyReport } = require('../mailer/dailyReport');
const { isMailConfigured } = require('../mailer/transport');

const pool = require('../db');

module.exports = function () {
  const router = express.Router();

  router.get('/stats', requireAuth, requirePermission('can_view_reports'), asyncHandler(async (req, res) => {
    const { from, to } = req.query;

    const occupancy = await getRoomStatusOccupancy(pool);

    const today = new Date().toISOString().slice(0, 10);
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

    const [revenueToday, revenueWeek, revenueMonth, revenueCustom] = await Promise.all([
      revenueBetween(pool, today, today),
      revenueBetween(pool, weekAgo, today),
      revenueBetween(pool, monthAgo, today),
      from && to ? revenueBetween(pool, from, to) : Promise.resolve(null),
    ]);

    const monthlyTrend = await getMonthlyTrend(pool);
    const todayCounts = await getTodayCounts(pool);

    const totalOccupied = occupancy.reduce((s, o) => s + o.occupied, 0);
    const totalRooms = occupancy.reduce((s, o) => s + o.total, 0);

    res.json({
      occupancy,
      revenue: {
        today: revenueToday,
        last7Days: revenueWeek,
        last30Days: revenueMonth,
        custom: revenueCustom,
      },
      monthlyTrend,
      todayCheckins: todayCounts.today_checkins ?? 0,
      todayCheckouts: todayCounts.today_checkouts ?? 0,
      pendingWalkins: todayCounts.pending_walkins ?? 0,
      totalOccupied,
      totalRooms,
    });
  }));

  // GET /reports/payments?from=YYYY-MM-DD&to=YYYY-MM-DD
  // Returns received payment totals (Today, Last 3 Days, Last 7 Days, Custom)
  // by method (Cash / UPI / Card) + recent transactions (room payments + extra bills).
  router.get('/payments', requireAuth, requirePermission('can_view_reports'), asyncHandler(async (req, res) => {
    const istNow = new Date(Date.now() + 330 * 60 * 1000);
    const today = istNow.toISOString().slice(0, 10);
    const daysAgo = (n) => new Date(istNow.getTime() - n * 86400000).toISOString().slice(0, 10);
    const from = req.query.from || today;
    const to = req.query.to || today;

    const { rows: roomPays } = await pool.query(
      `SELECT p.id, p.amount, p.method, p.note, p.created_at,
              b.booking_code, b.guest_name, 'room' AS source
       FROM payments p
       JOIN bookings b ON b.id = p.booking_id
       WHERE (p.created_at AT TIME ZONE 'Asia/Kolkata')::date >= $1
         AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::date <= $2
       ORDER BY p.created_at DESC
       LIMIT 100`,
      [from, to]
    );

    let extPays = [];
    try {
      const { rows } = await pool.query(
        `SELECT id, total_amount AS amount, payment_method AS method, note, created_at,
                bill_code AS booking_code, guest_name, 'extra' AS source
         FROM addon_bills
         WHERE payment_method <> 'foc' AND total_amount > 0
           AND (created_at AT TIME ZONE 'Asia/Kolkata')::date >= $1
           AND (created_at AT TIME ZONE 'Asia/Kolkata')::date <= $2
         ORDER BY created_at DESC
         LIMIT 100`,
        [from, to]
      );
      extPays = rows;
    } catch { /* addon_bills may not exist yet */ }

    const transactions = [...roomPays, ...extPays].sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at)
    );

    const byMethod = { cash: 0, upi: 0, card: 0 };
    let filteredTotal = 0;
    for (const t of transactions) {
      const amt = Number(t.amount) || 0;
      filteredTotal += amt;
      if (t.method && byMethod[t.method] !== undefined) byMethod[t.method] += amt;
    }

    const sumRange = async (dFrom, dTo) => {
      const { rows } = await pool.query(
        `SELECT COALESCE(SUM(amount), 0)::numeric AS total
         FROM payments
         WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date >= $1
           AND (created_at AT TIME ZONE 'Asia/Kolkata')::date <= $2`,
        [dFrom, dTo]
      );
      let ext = 0;
      try {
        const { rows: er } = await pool.query(
          `SELECT COALESCE(SUM(total_amount), 0)::numeric AS total
           FROM addon_bills
           WHERE payment_method <> 'foc'
             AND (created_at AT TIME ZONE 'Asia/Kolkata')::date >= $1
             AND (created_at AT TIME ZONE 'Asia/Kolkata')::date <= $2`,
          [dFrom, dTo]
        );
        ext = Number(er[0]?.total || 0);
      } catch { /* ignore */ }
      return Number(rows[0]?.total || 0) + ext;
    };

    const [todayTotal, last3Total, last7Total] = await Promise.all([
      sumRange(today, today),
      sumRange(daysAgo(2), today),
      sumRange(daysAgo(6), today),
    ]);

    res.json({
      summary: {
        today: todayTotal,
        last3Days: last3Total,
        last7Days: last7Total,
        filteredTotal,
        byMethod,
      },
      transactions: transactions.slice(0, 100),
    });
  }));

  // POST /reports/daily-email/test — send the daily report email right now so the
  // admin can confirm their SMTP (Gmail App Password) works without waiting for
  // the scheduled time. Admin-only. Optional { to } overrides the recipient just
  // for this test. SMTP creds come from the PC's .env (never the DB).
  router.post('/daily-email/test', requireAuth, requirePermission('can_manage_settings'), asyncHandler(async (req, res) => {
    if (!isMailConfigured()) {
      return res.status(400).json({
        error: 'SMTP_NOT_CONFIGURED',
        message: 'Set SMTP_HOST, SMTP_USER and SMTP_PASS in the Reception PC\'s .env, then restart the server.',
      });
    }
    const to = typeof req.body?.to === 'string' && req.body.to.trim() ? req.body.to.trim() : null;
    const result = await sendDailyReport(pool, { to, reason: 'manual-test' });
    if (!result.sent) {
      return res.status(400).json({ error: result.error || 'SEND_FAILED', message: result.message || null });
    }
    res.json({ sent: true, to: result.to, messageId: result.messageId || null });
  }));

  // GET /reports/audit-log
  router.get('/audit-log', requireAuth, requirePermission('can_view_audit_log'), asyncHandler(async (req, res) => {
    const { from, to, action, entityType, limit } = req.query;
    const maxRows = Math.min(Number(limit) || 200, 500);

    const { rows } = await pool.query(
      `SELECT al.*, u.full_name AS actor_name
       FROM audit_log al
       LEFT JOIN users u ON u.id = al.actor_id
       WHERE ($1::date IS NULL OR al.created_at >= $1)
         AND ($2::date IS NULL OR al.created_at <= ($2::date + INTERVAL '1 day'))
         AND ($3::text IS NULL OR al.action = $3)
         AND ($4::text IS NULL OR al.entity_type = $4)
       ORDER BY al.created_at DESC
       LIMIT $5`,
      [from || null, to || null, action || null, entityType || null, maxRows]
    );
    res.json(rows);
  }));

  // GET /reports/export — CSV download
  router.get('/export', requireAuth, requirePermission('can_view_reports'), asyncHandler(async (req, res) => {
    const { from, to, status, channel, roomTypeId, search } = req.query;

    const { rows } = await pool.query(
      `SELECT b.guest_name, b.mobile, b.channel, b.status, b.num_rooms,
              b.pax_men, b.pax_women, b.pax_children,
              b.checkin_date, b.checkout_date,
              rt.name AS room_type, r.room_number,
              b.billing_tier, b.discount_percent, b.final_amount,
              b.amount_paid, b.payment_status,
              b.sant_reference_name, b.approval_note,
              b.created_at
       FROM bookings b
       JOIN room_types rt ON rt.id = b.room_type_id
       LEFT JOIN rooms r ON r.id = b.room_id
       WHERE ($1::date IS NULL OR b.checkin_date >= $1)
         AND ($2::date IS NULL OR b.checkin_date <= $2)
         AND ($3::text IS NULL OR b.status = $3)
         AND ($4::text IS NULL OR b.channel = $4)
         AND ($5::uuid IS NULL OR b.room_type_id = $5)
         AND ($6::text IS NULL OR b.guest_name ILIKE '%' || $6 || '%' OR b.mobile ILIKE '%' || $6 || '%')
       ORDER BY b.created_at DESC
       LIMIT 5000`,
      [from || null, to || null, status || null, channel || null, roomTypeId || null, search || null]
    );

    const headers = [
      'Guest', 'Mobile', 'Channel', 'Status', 'Rooms', 'Men', 'Women', 'Children',
      'Check-in', 'Check-out', 'Room Type', 'Room', 'Billing Tier', 'Discount %',
      'Amount', 'Paid', 'Payment Status', 'Sant Reference', 'Approval Note', 'Created'
    ];

    const csvEscape = (val) => {
      if (val == null) return '';
      const s = String(val);
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? '"' + s.replace(/"/g, '""') + '"'
        : s;
    };

    const csvRows = rows.map((r) => [
      r.guest_name, r.mobile, r.channel, r.status, r.num_rooms,
      r.pax_men, r.pax_women, r.pax_children,
      r.checkin_date ? new Date(r.checkin_date).toISOString().slice(0, 10) : '',
      r.checkout_date ? new Date(r.checkout_date).toISOString().slice(0, 10) : '',
      r.room_type, r.room_number || '',
      r.billing_tier || '', r.discount_percent || 0,
      r.final_amount || 0, r.amount_paid || 0, r.payment_status || '',
      r.sant_reference_name || '', r.approval_note || '',
      r.created_at ? new Date(r.created_at).toISOString() : '',
    ].map(csvEscape).join(','));

    const csv = [headers.join(','), ...csvRows].join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bookings-export.csv"');
    res.send(csv);
  }));

  return router;
};
