/**
 * routes/rooms.js
 */

const express = require('express');
const { requireAuth } = require('../middleware/requireAuth');
const { requirePermission } = require('../middleware/requirePermission');
const { asyncHandler } = require('../utils/asyncHandler');

const pool = require('../db');

module.exports = function (io) {
  const router = express.Router();

  router.get('/board', asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT f.id AS floor_id, f.name AS floor_name, f.sort_order,
              r.id AS room_id, r.room_number, r.status, r.bed_count, r.has_bathroom, r.room_type_id,
              rt.name AS room_type, rt.is_shared, rt.is_hall,
              br.beds_used,
              b.id AS booking_id, b.guest_name, b.mobile, b.checkout_date,
              b.pax_men, b.pax_women, b.pax_children,
              b.dine_breakfast, b.dine_lunch, b.dine_dinner,
              b.billing_tier, b.discount_percent, b.final_amount, b.is_paid,
              b.amount_paid, b.payment_status, b.id_document_url
       FROM floors f
       LEFT JOIN rooms r ON r.floor_id = f.id
       LEFT JOIN room_types rt ON rt.id = r.room_type_id
       LEFT JOIN booking_rooms br ON br.room_id = r.id
       LEFT JOIN bookings b ON b.id = br.booking_id AND b.status = 'checked_in'
       ORDER BY f.sort_order, r.room_number, b.created_at`
    );

    const floors = [];
    const byFloor = new Map();
    const roomsById = new Map();
    for (const row of rows) {
      if (!byFloor.has(row.floor_id)) {
        const floor = { id: row.floor_id, name: row.floor_name, rooms: [] };
        byFloor.set(row.floor_id, floor);
        floors.push(floor);
      }
      if (row.room_id) {
        let roomObj = roomsById.get(row.room_id);
        if (!roomObj) {
          roomObj = {
            id: row.room_id,
            roomNumber: row.room_number,
            roomTypeId: row.room_type_id,
            roomType: row.room_type,
            isShared: !!row.is_shared,
            isHall: !!row.is_hall,
            status: row.status,
            bedCount: row.bed_count,
            occupiedCount: 0,
            hasBathroom: row.has_bathroom,
            activeGuests: [],
            bookingId: null,
            guestName: null,
            checkoutTime: null,
          };
          roomsById.set(row.room_id, roomObj);
          byFloor.get(row.floor_id).rooms.push(roomObj);
        }
        if (row.booking_id) {
          const bedsUsed = Number(row.beds_used) || 1;
          roomObj.occupiedCount += bedsUsed;
          const guestEntry = {
            bookingId: row.booking_id,
            guestName: row.guest_name,
            mobile: row.mobile,
            bedsUsed,
            checkoutTime: row.checkout_date,
            paxMen: row.pax_men,
            paxWomen: row.pax_women,
            paxChildren: row.pax_children,
            dineBreakfast: row.dine_breakfast,
            dineLunch: row.dine_lunch,
            dineDinner: row.dine_dinner,
            billingTier: row.billing_tier,
            discountPercent: row.discount_percent,
            finalAmount: row.final_amount,
            isPaid: row.is_paid,
            amountPaid: row.amount_paid,
            paymentStatus: row.payment_status,
            idDocumentUrl: row.id_document_url,
          };
          roomObj.activeGuests.push(guestEntry);
          if (!roomObj.bookingId) {
            Object.assign(roomObj, guestEntry);
          }
          // Self-heal rooms that have active checked-in guests but were left 'ready'
          if (!roomObj.isShared && roomObj.status === 'ready') {
            roomObj.status = 'occupied';
            pool.query(`UPDATE rooms SET status = 'occupied' WHERE id = $1`, [roomObj.id]).catch(() => {});
          }
        }
      }
    }
    res.json(floors);
  }));

  router.get('/available', requireAuth, requirePermission('can_checkin_checkout'), asyncHandler(async (req, res) => {
    const { roomTypeId } = req.query;
    const { rows } = await pool.query(
      `SELECT r.id, r.room_number, r.bed_count, r.has_bathroom, f.name AS floor_name,
              rt.is_shared, rt.is_hall,
              COALESCE(SUM(CASE WHEN b.status = 'checked_in' THEN br.beds_used ELSE 0 END), 0)::int AS occupied_beds,
              GREATEST(0, r.bed_count - COALESCE(SUM(CASE WHEN b.status = 'checked_in' THEN br.beds_used ELSE 0 END), 0))::int AS available_beds
       FROM rooms r
       JOIN floors f ON f.id = r.floor_id
       JOIN room_types rt ON rt.id = r.room_type_id
       LEFT JOIN booking_rooms br ON br.room_id = r.id
       LEFT JOIN bookings b ON b.id = br.booking_id
       WHERE r.room_type_id = $1 AND r.status <> 'maintenance'
       GROUP BY r.id, f.sort_order, f.name, rt.is_shared, rt.is_hall
       HAVING (rt.is_shared = false AND r.status = 'ready')
           OR (rt.is_shared = true AND (r.bed_count - COALESCE(SUM(CASE WHEN b.status = 'checked_in' THEN br.beds_used ELSE 0 END), 0)) > 0)
       ORDER BY f.sort_order, r.room_number`,
      [roomTypeId]
    );
    res.json(rows);
  }));

  router.post('/:id/status', requireAuth, requirePermission('can_checkin_checkout'), asyncHandler(async (req, res) => {
    const { status } = req.body;
    const { rows } = await pool.query(
      `UPDATE rooms SET status = $1 WHERE id = $2 RETURNING *`,
      [status, req.params.id]
    );
    io.emit('room:status_changed', { roomId: req.params.id, status });
    res.json(rows[0]);
  }));

  // ---- Luggage tokens ---------------------------------------------------
  // Each token is a printable claim check (LG-0001, ...) handed to a guest at
  // checkout for the bags they leave in the luggage hall. "Bags in hall" is the
  // sum of bag_count over open tokens — there is no separate manual counter.
  let luggageTableReady = false;
  const ensureLuggageTable = async () => {
    if (luggageTableReady) return;
    await pool.query(`
      CREATE SEQUENCE IF NOT EXISTS luggage_token_seq;
      CREATE TABLE IF NOT EXISTS luggage_tokens (
        id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        token_code   VARCHAR(16) UNIQUE NOT NULL
                       DEFAULT ('LG-' || lpad(nextval('luggage_token_seq')::text, 4, '0')),
        booking_id   UUID REFERENCES bookings(id) ON DELETE SET NULL,
        guest_name   VARCHAR(128) NOT NULL,
        mobile       VARCHAR(20),
        bag_count    INTEGER NOT NULL DEFAULT 1 CHECK (bag_count >= 1),
        status       VARCHAR(16) NOT NULL DEFAULT 'open'
                       CHECK (status IN ('open', 'collected')),
        note         TEXT DEFAULT '',
        issued_by    UUID REFERENCES users(id),
        issued_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        collected_by UUID REFERENCES users(id),
        collected_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_luggage_tokens_status ON luggage_tokens (status);
    `);
    luggageTableReady = true;
  };

  const emitLuggage = async () => {
    await ensureLuggageTable();
    const { rows } = await pool.query(
      `SELECT COALESCE(SUM(bag_count), 0)::int AS count FROM luggage_tokens WHERE status = 'open'`
    );
    io.emit('luggage:updated', { count: rows[0].count });
  };

  // GET open tokens + total bag count for the luggage-hall view.
  router.get('/luggage', requireAuth, asyncHandler(async (req, res) => {
    await ensureLuggageTable();
    const { rows } = await pool.query(
      `SELECT id, token_code, booking_id, guest_name, mobile, bag_count, note, issued_at
       FROM luggage_tokens
       WHERE status = 'open'
       ORDER BY issued_at DESC`
    );
    const count = rows.reduce((sum, r) => sum + (r.bag_count || 0), 0);
    res.json({ count, tokens: rows });
  }));

  // Issue a luggage token for a guest (typically as they check out).
  router.post('/luggage/tokens', requireAuth, requirePermission('can_manage_luggage'), asyncHandler(async (req, res) => {
    await ensureLuggageTable();
    const guestName = String(req.body.guestName || '').trim();
    if (!guestName) {
      return res.status(400).json({ error: 'GUEST_NAME_REQUIRED', message: 'Guest name is required to issue a luggage token.' });
    }
    const mobile = String(req.body.mobile || '').trim() || null;
    const note = String(req.body.note || '').trim();
    // Only accept a booking link that looks like a UUID; anything else is ignored
    // so a stray value can't turn into a 500 from a bad cast.
    const rawBooking = String(req.body.bookingId || '').trim();
    const bookingId = /^[0-9a-f-]{36}$/i.test(rawBooking) ? rawBooking : null;
    let bagCount = parseInt(req.body.bagCount, 10);
    if (!Number.isFinite(bagCount) || bagCount < 1) bagCount = 1;

    const { rows } = await pool.query(
      `INSERT INTO luggage_tokens (booking_id, guest_name, mobile, bag_count, note, issued_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, token_code, booking_id, guest_name, mobile, bag_count, note, status, issued_at`,
      [bookingId, guestName, mobile, bagCount, note, req.user.id]
    );
    await emitLuggage();
    res.status(201).json(rows[0]);
  }));

  // Mark a token collected — the guest returned and took their bags back.
  router.patch('/luggage/tokens/:id/collect', requireAuth, requirePermission('can_manage_luggage'), asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      `UPDATE luggage_tokens
       SET status = 'collected', collected_by = $1, collected_at = now()
       WHERE id = $2 AND status = 'open'
       RETURNING id, token_code, guest_name, bag_count, status, collected_at`,
      [req.user.id, req.params.id]
    );
    if (!rows[0]) {
      return res.status(404).json({ error: 'TOKEN_NOT_FOUND_OR_COLLECTED', message: 'That token was not found or has already been collected.' });
    }
    await emitLuggage();
    res.json(rows[0]);
  }));

  return router;
};
