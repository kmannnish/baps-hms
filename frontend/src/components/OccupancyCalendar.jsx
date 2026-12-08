import React, { useMemo, useState } from 'react';
import { CalendarDays, Users, ArrowDownLeft, ArrowUpRight, BedDouble } from 'lucide-react';
import { fmtDate } from '../lib/datetime';

/**
 * OccupancyCalendar
 *
 * Shared across ALL roles (Reception, Swami Ji, Admin) so every portal shows the
 * exact same accurate room-type occupancy and guest list.
 *
 * Tapping any date selects it and displays a detailed breakdown panel below:
 *   1. Availability by Room Type (occupied / total + free count)
 *   2. Full guest list for that date: Arrivals, Staying, and Departures
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function OccupancyCalendar({
  bookings = [],
  occupancy = { roomTypes: [], days: [] },
  calendarMonth,
  onChangeMonth,
}) {
  const { year, month } = calendarMonth;
  const todayStr = new Date().toISOString().slice(0, 10);
  const defaultSel =
    todayStr.startsWith(`${year}-${String(month + 1).padStart(2, '0')}`)
      ? todayStr
      : `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const [selectedDate, setSelectedDate] = useState(defaultSel);

  const typeNameById = useMemo(() => {
    const n = {};
    (occupancy.roomTypes || []).forEach((t) => { n[t.id] = t.name; });
    return n;
  }, [occupancy]);

  const occByDate = useMemo(() => {
    const m = {};
    (occupancy.days || []).forEach((d) => {
      const byType = (d.byType || []).map((bt) => ({
        name: typeNameById[bt.roomTypeId] || '—',
        occupied: Number(bt.occupied) || 0,
        total: Number(bt.total) || 0,
      }));
      const occupied = byType.reduce((s, t) => s + t.occupied, 0);
      const total = byType.reduce((s, t) => s + t.total, 0);
      m[d.date] = { occupied, total, byType };
    });
    return m;
  }, [occupancy, typeNameById]);

  const dayMap = useMemo(() => {
    const m = {};
    const firstDowDate = `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const daysCount = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= daysCount; d++) {
      const ds = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      m[ds] = { arrivals: [], staying: [], departures: [] };
    }
    void firstDowDate;

    (bookings || []).forEach((b) => {
      const arrival = b.checkin_date?.slice(0, 10);
      const departure = b.checkout_date?.slice(0, 10);
      if (!arrival || !departure) return;
      if (m[arrival]) m[arrival].arrivals.push(b);
      if (m[departure]) m[departure].departures.push(b);
      // Staying on intermediate nights: arrival < d < departure
      Object.keys(m).forEach((ds) => {
        if (ds > arrival && ds < departure) {
          m[ds].staying.push(b);
        }
      });
    });
    return m;
  }, [bookings, year, month]);

  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const prev = () => {
    const d = new Date(year, month - 1, 1);
    const nextMonth = { year: d.getFullYear(), month: d.getMonth() };
    setSelectedDate(`${nextMonth.year}-${String(nextMonth.month + 1).padStart(2, '0')}-01`);
    onChangeMonth(nextMonth);
  };
  const next = () => {
    const d = new Date(year, month + 1, 1);
    const nextMonth = { year: d.getFullYear(), month: d.getMonth() };
    setSelectedDate(`${nextMonth.year}-${String(nextMonth.month + 1).padStart(2, '0')}-01`);
    onChangeMonth(nextMonth);
  };

  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const selCell = dayMap[selectedDate] || { arrivals: [], staying: [], departures: [] };
  const selOcc = occByDate[selectedDate] || { occupied: 0, total: 0, byType: [] };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <button onClick={prev} className="border border-[#2B1610]/15 bg-white px-3 py-1.5 text-sm text-[#2B1610]/70 hover:text-[#2B1610]">
          ‹ Prev
        </button>
        <h3 className="font-serif text-lg text-[#2B1610]">{MONTHS[month]} {year}</h3>
        <button onClick={next} className="border border-[#2B1610]/15 bg-white px-3 py-1.5 text-sm text-[#2B1610]/70 hover:text-[#2B1610]">
          Next ›
        </button>
      </div>

      <div className="flex items-center gap-4 text-xs mb-3 flex-wrap">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#4A6D5C] inline-block" /> Arrivals</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#C77A34] inline-block" /> Departures</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#2B1610]/40 inline-block" /> Rooms taken / total</span>
        <span className="text-[#2B1610]/50 ml-auto">Tap any date to see room-type availability &amp; guest list below</span>
      </div>

      <div className="grid grid-cols-7 text-center text-[10px] uppercase tracking-wide text-[#2B1610]/40 mb-1">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => <span key={d} className="py-1">{d}</span>)}
      </div>

      <div className="grid grid-cols-7 gap-px bg-[#2B1610]/10 border border-[#2B1610]/10">
        {cells.map((day, i) => {
          if (!day) return <div key={`e${i}`} className="bg-[#F8F4EC] h-20 sm:h-24" />;
          const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const cell = dayMap[dateStr];
          const occ = occByDate[dateStr];
          const isToday = dateStr === todayStr;
          const isSelected = dateStr === selectedDate;
          const full = occ && occ.total > 0 && occ.occupied >= occ.total;
          return (
            <button
              type="button"
              key={dateStr}
              onClick={() => setSelectedDate(dateStr)}
              className={`text-left bg-[#F8F4EC] h-20 sm:h-24 p-1 sm:p-1.5 cursor-pointer hover:bg-[#2B1610]/5 relative flex flex-col justify-start ${
                isSelected
                  ? 'ring-2 ring-inset ring-[#2B1610] bg-white'
                  : isToday
                  ? 'ring-2 ring-inset ring-[#B8792F]'
                  : ''
              }`}
            >
              <span className={`text-xs ${isSelected || isToday ? 'text-[#B8792F] font-semibold' : 'text-[#2B1610]/70'}`}>
                {day}
              </span>
              {occ && occ.total > 0 && (
                <span className={`block mt-0.5 text-[10px] px-1 py-0.5 text-center w-full ${
                  full ? 'bg-[#8C3B3B] text-white' : 'bg-[#2B1610]/10 text-[#2B1610]/80'
                }`}>
                  {occ.occupied}/{occ.total}
                </span>
              )}
              {cell?.arrivals.length > 0 && (
                <span className="block mt-0.5 text-[10px] bg-[#4A6D5C] text-white px-1 py-0.5 text-center w-full">
                  {cell.arrivals.length} in
                </span>
              )}
              {cell?.departures.length > 0 && (
                <span className="block mt-0.5 text-[10px] bg-[#C77A34] text-white px-1 py-0.5 text-center w-full">
                  {cell.departures.length} out
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Detailed Breakdown Panel Below Calendar for Tapped Date */}
      <div className="mt-5 border border-[#2B1610]/15 bg-white/70 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 flex-wrap border-b border-[#2B1610]/10 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#B8792F]" />
            <h4 className="font-serif text-base sm:text-lg text-[#2B1610]">
              {fmtDate(selectedDate)}
            </h4>
          </div>
          {selOcc.total > 0 && (
            <span className="text-xs text-[#2B1610]/70">
              Total taken: <b>{selOcc.occupied}</b> / {selOcc.total} · Free: <b className="text-[#4A6D5C]">{Math.max(0, selOcc.total - selOcc.occupied)}</b>
            </span>
          )}
        </div>

        {/* By Room Type Availability */}
        {selOcc.byType.length > 0 && (
          <div className="mb-5">
            <p className="text-xs uppercase tracking-wide text-[#2B1610]/50 mb-2">Availability by Room Type</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {selOcc.byType.map((t, idx) => {
                const free = Math.max(0, t.total - t.occupied);
                const isFull = t.total > 0 && free === 0;
                return (
                  <div key={idx} className={`border p-2.5 ${isFull ? 'border-[#8C3B3B]/30 bg-[#8C3B3B]/5' : 'border-[#2B1610]/10 bg-[#F8F4EC]/70'}`}>
                    <p className="text-xs font-medium text-[#2B1610]">{t.name}</p>
                    <p className="text-xs text-[#2B1610]/60 mt-0.5">
                      {t.occupied}/{t.total} taken ·{' '}
                      <span className={isFull ? 'text-[#8C3B3B] font-semibold' : 'text-[#4A6D5C] font-semibold'}>
                        {free} free
                      </span>
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Guest List for Selected Date */}
        <div>
          <p className="text-xs uppercase tracking-wide text-[#2B1610]/50 mb-2 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" /> Guests on {fmtDate(selectedDate)}
          </p>
          {selCell.arrivals.length === 0 && selCell.staying.length === 0 && selCell.departures.length === 0 ? (
            <p className="text-sm text-[#2B1610]/45">No arrivals, in-house stays, or departures on this date.</p>
          ) : (
            <div className="space-y-2">
              {selCell.arrivals.map((b) => (
                <CalendarGuestRow key={`arr-${b.id}`} booking={b} type="arrival" />
              ))}
              {selCell.staying.map((b) => (
                <CalendarGuestRow key={`stay-${b.id}`} booking={b} type="staying" />
              ))}
              {selCell.departures.map((b) => (
                <CalendarGuestRow key={`dep-${b.id}`} booking={b} type="departure" />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function CalendarGuestRow({ booking: b, type }) {
  const badge =
    type === 'arrival'
      ? { label: 'Arriving', cls: 'bg-[#4A6D5C]/15 text-[#4A6D5C]', Icon: ArrowDownLeft }
      : type === 'departure'
      ? { label: 'Departing', cls: 'bg-[#C77A34]/15 text-[#C77A34]', Icon: ArrowUpRight }
      : { label: 'Staying', cls: 'bg-[#2B1610]/10 text-[#2B1610]/80', Icon: BedDouble };
  const Icon = badge.Icon;
  return (
    <div className="border border-[#2B1610]/10 bg-white px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2 flex-wrap">
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium uppercase ${badge.cls}`}>
          <Icon className="w-3 h-3" /> {badge.label}
        </span>
        {b.booking_code && (
          <span className="font-mono text-[10px] bg-[#2B1610]/5 text-[#2B1610]/70 px-1.5 py-0.5">{b.booking_code}</span>
        )}
        <span className="font-serif text-sm text-[#2B1610]">{b.guest_name}</span>
        {b.mobile && <span className="text-[#2B1610]/50">({b.mobile})</span>}
      </div>
      <div className="flex items-center gap-2 text-[#2B1610]/70 shrink-0">
        <span>{b.room_type_name || 'Room'}{b.num_rooms > 1 ? ` × ${b.num_rooms}` : ''}</span>
        <span className="uppercase text-[10px] px-1.5 py-0.5 bg-[#2B1610]/5 text-[#2B1610]/60">{b.status}</span>
      </div>
    </div>
  );
}
