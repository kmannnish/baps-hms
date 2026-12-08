import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LogOut, X, DoorOpen, ClipboardList, LogIn as CheckInIcon, IndianRupee, Users, History, Eye, Printer, MessageCircle, Bell, CalendarDays, Plus, Trash2, Clock, Briefcase, CheckCircle2, Soup, Pencil, ArrowLeftRight, Phone } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import FloorBoard from '../components/FloorBoard';
import DashboardStatsStrip from '../components/DashboardStatsStrip';
import WalkInBookingPanel, { NewWalkInModal, DecisionModal } from '../components/WalkInBookingPanel';
import CurrentGuestsList from '../components/CurrentGuestsList';
import BhojanPanel from '../components/BhojanPanel';
import OccupancyCalendar from '../components/OccupancyCalendar';
import GuestDetailModal from '../components/GuestDetailModal';
import EditBookingModal from '../components/EditBookingModal';
import QRUploadTrigger from '../components/QRUploadTrigger';
import HistoryReports from '../components/HistoryReports';
import CancelBookingModal from '../components/CancelBookingModal';
import IdleScreensaver from '../components/IdleScreensaver';
import { fetchArray, fetchObject } from '../lib/api';
import { printReceipt, openWhatsAppReceipt } from '../lib/receipt';
import { fmtDate } from '../lib/datetime';
import { RECEPTION_STRINGS } from '../lib/receptionI18n';

/**
 * ReceptionPortal
 *
 * Five tabs: the live floor board (with real check-out + payment editing on
 * occupied rooms), Check-ins (assign an available room to an approved
 * booking — the room-allocation step that was previously missing entirely),
 * Walk-ins (create + record phone approvals), Current guests (a flat table
 * of everyone in-house right now), and History (the shared reports view).
 *
 * "View ID" buttons across these tabs open a single shared GuestDetailModal,
 * driven by the `viewingBookingId` state below.
 */
export default function ReceptionPortal() {
  const { user, logout, apiBaseUrl, token, socket, settings } = useAuth();
  const [tab, setTab] = useState(() => {
    try {
      const saved = sessionStorage.getItem('baps_reception_tab') || 'board';
      return saved === 'checkins' || saved === 'walkins' ? 'bookings' : saved;
    } catch { return 'board'; }
  });
  useEffect(() => {
    try { sessionStorage.setItem('baps_reception_tab', tab); } catch { /* ignore */ }
  }, [tab]);
  const [lang, setLang] = useState(() => {
    try { return localStorage.getItem('baps_reception_lang') || 'en'; } catch { return 'en'; }
  });
  const switchLang = (next) => {
    setLang(next);
    try { localStorage.setItem('baps_reception_lang', next); } catch { /* ignore */ }
  };
  const t = RECEPTION_STRINGS[lang] || RECEPTION_STRINGS.en;
  const [quickBookingOpen, setQuickBookingOpen] = useState(false);
  const [floors, setFloors] = useState([]);
  const [roomTypes, setRoomTypes] = useState([]);
  const [awaitingCheckin, setAwaitingCheckin] = useState([]);
  const [pendingApproval, setPendingApproval] = useState([]);
  const [upcomingBookings, setUpcomingBookings] = useState([]);
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [quickCheckinRoom, setQuickCheckinRoom] = useState(null);
  const [checkinBooking, setCheckinBooking] = useState(null);
  const [preferredRoomId, setPreferredRoomId] = useState(null);
  const [editingBooking, setEditingBooking] = useState(null);
  const [viewingBookingId, setViewingBookingId] = useState(null);
  const [decidingBooking, setDecidingBooking] = useState(null);
  const [cancelBooking, setCancelBooking] = useState(null); // booking pending cancellation (no-show / guest cancel)
  const [dashStats, setDashStats] = useState(null);
  const [luggage, setLuggage] = useState({ count: 0, tokens: [] });
  const [notifications, setNotifications] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [soundArmed, setSoundArmed] = useState(false);
  const [showSoundBanner, setShowSoundBanner] = useState(true);
  const [chargeRates, setChargeRates] = useState({ lateCheckoutRatePerHour: 0, extraBedRate: 0 });
  const [waTemplates, setWaTemplates] = useState({});
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = new Date(); return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [calendarBookings, setCalendarBookings] = useState([]);
  const [calendarOccupancy, setCalendarOccupancy] = useState({ roomTypes: [], days: [] });
  const audioRef = useRef(null);
  const notifSoundUrl = useRef(null);

  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const loadBoard = useCallback(async () => {
    setFloors(await fetchArray(`${apiBaseUrl}/rooms/board`));
  }, [apiBaseUrl]);

  const loadRoomTypes = useCallback(async () => {
    setRoomTypes(await fetchArray(`${apiBaseUrl}/inventory/room-types`));
  }, [apiBaseUrl]);

  const loadAwaitingCheckin = useCallback(async () => {
    setAwaitingCheckin(await fetchArray(`${apiBaseUrl}/bookings/approved-unassigned`, { headers: authHeaders }));
  }, [apiBaseUrl, token]);

  // Bookings still awaiting a decision (pending/modified, any channel) — shown on
  // the Check-ins tab for visibility only. Reception records a walk-in's phone/
  // WhatsApp decision from the Walk-ins tab; Swami Ji approves online requests.
  const loadPendingApproval = useCallback(async () => {
    setPendingApproval(await fetchArray(`${apiBaseUrl}/bookings/pending`, { headers: authHeaders }));
  }, [apiBaseUrl, token]);

  // Approved bookings arriving AFTER today. Today's unassigned approvals are the
  // "Awaiting check-in" list (/approved-unassigned is checkin_date <= today);
  // future ones only surface there on their arrival day, so list them separately.
  // /history filters on check-in date, so from = tomorrow gives strictly-future
  // arrivals; sort soonest-first (history returns newest-created first).
  const loadUpcoming = useCallback(async () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const rows = await fetchArray(`${apiBaseUrl}/bookings/history?status=approved&from=${from}`, { headers: authHeaders });
    rows.sort((a, b) => new Date(a.checkin_date) - new Date(b.checkin_date));
    setUpcomingBookings(rows);
  }, [apiBaseUrl, token]);

  const loadDashStats = useCallback(async () => {
    setDashStats(await fetchObject(`${apiBaseUrl}/reports/stats`, { headers: authHeaders }, null));
  }, [apiBaseUrl, token]);

  const loadLuggage = useCallback(async () => {
    const data = await fetchObject(`${apiBaseUrl}/rooms/luggage`, { headers: authHeaders }, null);
    setLuggage({
      count: data?.count ?? 0,
      tokens: Array.isArray(data?.tokens) ? data.tokens : [],
    });
  }, [apiBaseUrl, token]);

  // Issue a luggage-security token; returns { ok, token } or { ok:false, error }.
  const issueToken = async (payload) => {
    try {
      const res = await fetch(`${apiBaseUrl}/rooms/luggage/tokens`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: body.message || body.error || 'Could not issue token.' };
      loadLuggage();
      return { ok: true, token: body };
    } catch {
      return { ok: false, error: 'Network error — could not reach the server.' };
    }
  };

  const collectToken = async (id) => {
    try {
      const res = await fetch(`${apiBaseUrl}/rooms/luggage/tokens/${id}/collect`, {
        method: 'PATCH',
        headers: authHeaders,
      });
      if (res.ok) loadLuggage();
    } catch { /* ignore — socket/refresh will reconcile */ }
  };

  useEffect(() => { loadBoard(); loadRoomTypes(); loadAwaitingCheckin(); loadPendingApproval(); loadUpcoming(); loadDashStats(); loadLuggage(); }, [loadBoard, loadRoomTypes, loadAwaitingCheckin, loadPendingApproval, loadUpcoming, loadDashStats, loadLuggage]);

  // Load active notification sound URL on mount
  useEffect(() => {
    fetchObject(`${apiBaseUrl}/settings`).then((s) => {
      setChargeRates({
        lateCheckoutRatePerHour: Number(s.late_checkout_rate_per_hour) || 0,
        extraBedRate: Number(s.extra_bed_rate) || 0,
      });
      setWaTemplates(s.whatsapp_templates ?? {});
      const soundId = s.notification_sound_id;
      if (!soundId) return;
      fetchArray(`${apiBaseUrl}/settings/notification-sounds`, { headers: { Authorization: `Bearer ${token}` } }).then((snds) => {
        const snd = snds.find((x) => x.id === soundId);
        if (snd) notifSoundUrl.current = `${apiBaseUrl.replace('/api', '')}/uploads/sounds/${snd.filename}`;
      });
    });
  }, [apiBaseUrl, token]);

  const playNotifSound = useCallback(() => {
    if (!soundArmed) return;
    if (notifSoundUrl.current) {
      const a = new Audio(notifSoundUrl.current);
      a.play().catch(() => {});
    } else {
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        osc.connect(ctx.destination);
        osc.frequency.value = 880;
        osc.start();
        osc.stop(ctx.currentTime + 0.3);
      } catch { /* no sound */ }
    }
  }, [soundArmed]);

  const loadCalendar = useCallback(async ({ year, month }) => {
    const from = `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const last = new Date(year, month + 1, 0).getDate();
    const to = `${year}-${String(month + 1).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
    const prevFrom = new Date(Date.UTC(year, month, 1 - 30)).toISOString().slice(0, 10);
    // History powers the per-guest arrivals/staying/departures list; the calendar
    // endpoint powers the per-day "X of N rooms taken" occupancy summary.
    const [data, occ] = await Promise.all([
      fetchArray(
        `${apiBaseUrl}/bookings/history?status=pending,approved,modified,checked_in&from=${prevFrom}&to=${to}`,
        { headers: authHeaders }
      ),
      fetchObject(
        `${apiBaseUrl}/bookings/calendar?from=${from}&to=${to}`,
        { headers: authHeaders },
        { roomTypes: [], days: [] }
      ),
    ]);
    setCalendarBookings(data);
    setCalendarOccupancy(occ && Array.isArray(occ.days) ? occ : { roomTypes: [], days: [] });
  }, [apiBaseUrl, token]);

  useEffect(() => {
    if (tab === 'calendar') loadCalendar(calendarMonth);
  }, [tab, calendarMonth, loadCalendar]);

  const armSound = () => {
    setSoundArmed(true);
    setShowSoundBanner(false);
  };

  useEffect(() => {
    if (!socket) return;
    const refresh = () => { loadBoard(); loadAwaitingCheckin(); loadPendingApproval(); loadUpcoming(); loadDashStats(); };
    socket.on('room:status_changed', refresh);
    socket.on('room:created', refresh);
    socket.on('room:deleted', refresh);
    socket.on('booking:updated', refresh);
    socket.on('booking:new', refresh);
    const onLuggage = () => loadLuggage();
    socket.on('luggage:updated', onLuggage);

    const onWarning = (data) => {
      setNotifications((prev) => {
        if (prev.some((n) => n.bookingId === data.bookingId && n.type === 'warning')) return prev;
        return [{ id: `${data.bookingId}-w`, type: 'warning', bookingId: data.bookingId, message: `${data.guestName} (Room ${data.room}) — checkout in ${data.minutesRemaining} min`, dismissed: false }, ...prev];
      });
      playNotifSound();
    };
    const onOverdue = (data) => {
      setNotifications((prev) => {
        const filtered = prev.filter((n) => !(n.bookingId === data.bookingId && n.type === 'warning'));
        if (filtered.some((n) => n.bookingId === data.bookingId && n.type === 'overdue')) return filtered;
        return [{ id: `${data.bookingId}-o`, type: 'overdue', bookingId: data.bookingId, message: `${data.guestName} (Room ${data.room}) — overdue by ${data.minutesPast} min`, dismissed: false }, ...filtered];
      });
      playNotifSound();
    };
    const onMorningSummary = (data) => {
      if (!data.checkouts?.length) return;
      setNotifications((prev) => {
        if (prev.some((n) => n.type === 'morning')) return prev;
        const names = data.checkouts.map((c) => `${c.guest_name} (Rm ${c.room_number})`).join(', ');
        return [{ id: 'morning', type: 'morning', message: `Checking out today: ${names}`, dismissed: false }, ...prev];
      });
    };

    socket.on('checkout:warning', onWarning);
    socket.on('checkout:overdue', onOverdue);
    socket.on('checkout:morning_summary', onMorningSummary);

    return () => {
      socket.off('room:status_changed', refresh);
      socket.off('room:created', refresh);
      socket.off('room:deleted', refresh);
      socket.off('booking:updated', refresh);
      socket.off('booking:new', refresh);
      socket.off('luggage:updated', onLuggage);
      socket.off('checkout:warning', onWarning);
      socket.off('checkout:overdue', onOverdue);
      socket.off('checkout:morning_summary', onMorningSummary);
    };
  }, [socket, loadBoard, loadAwaitingCheckin, loadPendingApproval, loadUpcoming, loadLuggage, playNotifSound]);

  // Lightweight 30s fallback refresh so mobile/tablet browsers stay updated
  // even if a WebSocket briefly sleeps.
  useEffect(() => {
    const id = setInterval(() => {
      loadBoard();
      loadAwaitingCheckin();
      loadPendingApproval();
      loadUpcoming();
      loadDashStats();
    }, 30000);
    return () => clearInterval(id);
  }, [loadBoard, loadAwaitingCheckin, loadPendingApproval, loadUpcoming, loadDashStats]);

  const setRoomStatus = async (roomId, status) => {
    await fetch(`${apiBaseUrl}/rooms/${roomId}/status`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ status }),
    });
    setSelectedRoom(null);
    loadBoard();
  };

  // Check out an occupied room. The backend refuses with 409 UNPAID_BALANCE
  // unless `force` is set, so a guest with money still owing isn't checked out
  // by accident — the modal surfaces the balance and asks before retrying with
  // force. Returns a result object the modal drives its confirm/error UI from.
  const checkoutRoom = async (bookingId, force = false) => {
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/${bookingId}/checkout`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ force }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409 && body.error === 'UNPAID_BALANCE') {
          return { ok: false, unpaid: true, balance: Number(body.balance) || 0 };
        }
        return { ok: false, error: body.message || body.error || 'Could not check out.' };
      }
      setSelectedRoom(null);
      loadBoard();
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error — could not reach the server.' };
    }
  };

  // Flip a checked-in room's per-meal Bhojanshala opt-in. `meal` is a { key }
  // from the dining pills (dineBreakfast/dineLunch/dineDinner); the backend maps
  // that to the booking column and emits bhojan:changed so the dining panel and
  // the board reconcile. Optimism isn't needed here — the board reload is quick.
  const toggleDining = async (bookingId, meal, value) => {
    const field = { dineBreakfast: 'breakfast', dineLunch: 'lunch', dineDinner: 'dinner' }[meal.key];
    if (!field) return;
    try {
      await fetch(`${apiBaseUrl}/bookings/${bookingId}/dining`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ [field]: value }),
      });
      loadBoard();
    } catch { /* socket bhojan:changed / booking:updated will reconcile */ }
  };

  const recordPayment = async (bookingId, amount, method, note) => {
    await fetch(`${apiBaseUrl}/bookings/${bookingId}/pay`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ amount, method, note }),
    });
    loadBoard();
  };

  const editBilling = async (bookingId, billingTier, discountPercent) => {
    await fetch(`${apiBaseUrl}/bookings/${bookingId}/billing`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ billingTier, discountPercent }),
    });
    loadBoard();
  };

  // Apply late-checkout / extra-bed / freeform charges, then reflect the new
  // totals in the still-open modal (the endpoint is idempotent — it replaces
  // any charges applied on a previous attempt rather than stacking them).
  const applyCheckoutCharges = async (bookingId, payload) => {
    const res = await fetch(`${apiBaseUrl}/bookings/${bookingId}/checkout-charges`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify(payload),
    });
    const b = await res.json().catch(() => null);
    if (b && b.id) {
      setSelectedRoom((r) => (r ? {
        ...r,
        finalAmount: b.final_amount,
        amountPaid: b.amount_paid,
        paymentStatus: b.payment_status,
        isPaid: b.is_paid,
        lateCheckoutSurcharge: b.late_checkout_surcharge,
        extraCharges: b.extra_charges,
      } : r));
    }
    loadBoard();
    return b;
  };

  const completeCheckin = async (bookingId, roomIds) => {
    await fetch(`${apiBaseUrl}/bookings/${bookingId}/checkin`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ roomIds }),
    });
    setCheckinBooking(null);
    setPreferredRoomId(null);
    loadAwaitingCheckin();
    loadBoard();
  };

  const bulkCheckout = async (bookingIds) => {
    await fetch(`${apiBaseUrl}/bookings/bulk-checkout`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ bookingIds }),
    });
    loadBoard();
  };

  // Extend a checked-in guest's stay by N nights. The backend refuses (409
  // NO_VACANCY_FOR_EXTENSION) if the room type is full across the new night(s),
  // so a denied extension surfaces as a message rather than an overbooking.
  const extendStay = async (bookingId, payload) => {
    try {
      const bodyPayload = typeof payload === 'object' ? payload : { nights: payload };
      const res = await fetch(`${apiBaseUrl}/bookings/${bookingId}/extend`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(bodyPayload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: body.message || body.error || 'Could not extend the stay.' };
      }
      loadBoard();
      return { ok: true, extensionCharge: body.extensionCharge, newCheckout: body.newCheckout, nights: body.nights };
    } catch {
      return { ok: false, error: 'Network error — could not reach the server.' };
    }
  };

  const DEFAULT_APPROVED_TPL =
    `BAPS JAIPUR UTARA\nUtara confirmed for:\nName: {{name}}\nUtara ID: {{Booking ID}}\nEntry: Gate-2\nStay: {{Arrival Date}} to {{Departure Date}}\nDept. Time: 9:00 AM\nJay Swaminarayan`;

  // Build a wa.me confirmation link for an approved guest, using the admin's
  // "approved" WhatsApp template (same template Swami Ji's panel uses).
  const buildConfirmationLink = (b) => {
    const tpl = waTemplates.approved || DEFAULT_APPROVED_TPL;
    const msg = tpl
      .replace(/\{\{name\}\}/gi, b.guest_name || '')
      .replace(/\{\{status\}\}/gi, b.status || 'approved')
      .replace(/\{\{room\}\}/gi, b.room_type_name || 'your room')
      .replace(/\{\{Booking\s*ID\}\}/gi, b.booking_code || '')
      .replace(/\{\{Arrival\s*Date\}\}/gi, b.checkin_date ? fmtDate(b.checkin_date) : '')
      .replace(/\{\{Departure\s*Date\}\}/gi, b.checkout_date ? fmtDate(b.checkout_date) : '');
    const rawPhone = (b.mobile || '').replace(/\D/g, '');
    const phone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
    return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
  };

  const screensaverMinutes = Number(settings?.screensaver_idle_minutes ?? 5);

  return (
    <div className="min-h-screen bg-[#F8F4EC] overflow-x-hidden">
      <IdleScreensaver timeoutMs={screensaverMinutes * 60 * 1000} />
      <header className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#2B1610]/10 gap-2" onClick={armSound}>
        <div className="min-w-0">
          <h1 className="font-serif text-lg sm:text-xl text-[#2B1610]">Reception</h1>
          <p className="text-xs text-[#2B1610]/40 truncate">Signed in as {user?.name}</p>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 flex-wrap justify-end">
          <div className="inline-flex border border-[#2B1610]/20 bg-white text-[11px]">
            {[['en', 'EN'], ['hi', 'हिं'], ['gu', 'ગુજ']].map(([code, label]) => (
              <button
                key={code}
                type="button"
                onClick={() => switchLang(code)}
                className={`px-2 py-1.5 transition-colors ${
                  lang === code ? 'bg-[#2B1610] text-[#F8F4EC] font-medium' : 'text-[#2B1610]/70 hover:bg-[#2B1610]/5'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setQuickBookingOpen(true)}
            className="flex items-center gap-1 bg-[#2B1610] text-[#F8F4EC] px-3 py-2 text-xs sm:text-sm hover:bg-[#3d2118]"
          >
            <Plus className="w-3.5 h-3.5" /> {t.newBookingBtn}
          </button>
          {/* Notification bell */}
          <div className="relative">
            <button
              onClick={(e) => { e.stopPropagation(); armSound(); setNotifOpen((p) => !p); }}
              className="relative flex items-center justify-center w-9 h-9 border border-[#2B1610]/15 hover:bg-[#2B1610]/5"
            >
              <Bell className={`w-4 h-4 ${notifications.some((n) => !n.dismissed && n.type === 'overdue') ? 'text-[#8C3B3B] animate-pulse' : 'text-[#2B1610]/60'}`} />
              {notifications.filter((n) => !n.dismissed).length > 0 && (
                <span className="absolute -top-1 -right-1 bg-[#8C3B3B] text-white text-[9px] w-4 h-4 flex items-center justify-center rounded-full">
                  {notifications.filter((n) => !n.dismissed).length}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 top-10 w-80 bg-white border border-[#2B1610]/15 shadow-lg z-40 max-h-72 overflow-y-auto">
                <div className="flex items-center justify-between px-3 py-2 border-b border-[#2B1610]/10">
                  <span className="text-xs font-medium text-[#2B1610]/60 uppercase tracking-wide">Notifications</span>
                  <button onClick={() => setNotifications((p) => p.map((n) => ({ ...n, dismissed: true })))} className="text-xs text-[#B8792F] hover:underline">Dismiss all</button>
                </div>
                {notifications.length === 0 && (
                  <p className="text-xs text-[#2B1610]/40 text-center py-4">No notifications.</p>
                )}
                {notifications.map((n) => (
                  <div key={n.id} className={`flex items-start gap-2 px-3 py-2.5 border-b border-[#2B1610]/5 last:border-0 ${
                    n.dismissed ? 'opacity-40' : n.type === 'overdue' ? 'bg-[#8C3B3B]/5' : n.type === 'warning' ? 'bg-[#C77A34]/5' : ''
                  }`}>
                    <p className="text-xs text-[#2B1610] flex-1">{n.message}</p>
                    {!n.dismissed && (
                      <button onClick={() => setNotifications((p) => p.map((x) => x.id === n.id ? { ...x, dismissed: true } : x))} className="text-[#2B1610]/30 hover:text-[#2B1610] shrink-0">
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <button onClick={logout} className="flex items-center gap-1.5 text-sm text-[#2B1610]/50 hover:text-[#2B1610]">
            <LogOut className="w-4 h-4" /> <span className="hidden sm:inline">{t.signOut}</span>
          </button>
        </div>
      </header>

      {soundArmed === false && showSoundBanner && (
        <div className="bg-[#B8792F]/10 border-b border-[#B8792F]/20 px-6 py-2 flex items-center justify-between text-xs text-[#B8792F]">
          <span>Tap anywhere to enable sound notifications</span>
          <button onClick={() => setShowSoundBanner(false)} className="ml-4 text-[#B8792F]/60 hover:text-[#B8792F]"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <div className="px-4 sm:px-6 pt-4 sm:pt-5">
        <div className="flex gap-5 sm:gap-6 border-b border-[#2B1610]/15 mb-3 overflow-x-auto no-scrollbar">
          <TabButton active={tab === 'board'} onClick={() => setTab('board')} icon={DoorOpen}>
            {t.tabs.board}
          </TabButton>
          <TabButton active={tab === 'bookings'} onClick={() => setTab('bookings')} icon={ClipboardList}>
            {t.tabs.bookings}
            {(awaitingCheckin.length + pendingApproval.length) > 0 && (
              <span className="bg-[#8C3B3B] text-[#F8F4EC] text-[10px] px-1.5 py-0.5 rounded-full">
                {awaitingCheckin.length + pendingApproval.length}
              </span>
            )}
          </TabButton>
          <TabButton active={tab === 'guests'} onClick={() => setTab('guests')} icon={Users}>
            {t.tabs.guests}
          </TabButton>
          <TabButton active={tab === 'luggage'} onClick={() => setTab('luggage')} icon={Briefcase}>
            {t.tabs.luggage}
            {luggage.count > 0 && (
              <span className="bg-[#B8792F] text-[#F8F4EC] text-[10px] px-1.5 py-0.5 rounded-full">{luggage.count}</span>
            )}
          </TabButton>
          <TabButton active={tab === 'calendar'} onClick={() => setTab('calendar')} icon={CalendarDays}>
            {t.tabs.calendar}
          </TabButton>
          <TabButton active={tab === 'history'} onClick={() => setTab('history')} icon={History}>
            {t.tabs.history}
          </TabButton>
          <TabButton active={tab === 'bhojan'} onClick={() => setTab('bhojan')} icon={Soup}>
            {t.tabs.bhojan}
          </TabButton>
        </div>

        {/* 1-line plain helper instruction for the current tab */}
        {t.hints[tab] && (
          <p className="text-xs sm:text-sm text-[#2B1610]/70 bg-white/60 border border-[#2B1610]/10 px-3 py-2 mb-4">
            {t.hints[tab]}
          </p>
        )}

        <div className="pb-12">
          {tab === 'board' && (() => {
            const todayIso = new Date().toISOString().slice(0, 10);
            const dueCheckouts = [];
            floors.forEach((f) => {
              (f.rooms || []).forEach((r) => {
                if ((r.status === 'occupied' || r.occupiedCount > 0) && r.checkoutTime && String(r.checkoutTime).slice(0, 10) <= todayIso) {
                  dueCheckouts.push(r);
                }
              });
            });
            return (
              <>
                {dueCheckouts.length > 0 && (
                  <div className="mb-4 border border-[#C77A34]/40 bg-[#C77A34]/10 p-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-[#8A5414] mb-2">
                      {t.todaysCheckoutsTitle} ({dueCheckouts.length})
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {dueCheckouts.map((r) => (
                        <button
                          key={r.id}
                          onClick={() => setSelectedRoom(r)}
                          className="min-h-[40px] flex items-center gap-2 border border-[#8C3B3B]/30 bg-white px-3 py-1.5 text-xs sm:text-sm text-[#2B1610] hover:bg-[#8C3B3B]/5"
                        >
                          <span className="font-serif font-semibold">Rm {r.roomNumber}</span>
                          <span className="text-[#2B1610]/60 truncate max-w-[140px]">{r.guestName}</span>
                          <span className="text-[#8C3B3B] font-medium">· {t.collectAndCheckout}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <DashboardStatsStrip stats={dashStats} />
                <FloorBoard floors={floors} onSelectRoom={setSelectedRoom} />
              </>
            );
          })()}

          {tab === 'bookings' && (
            <div className="space-y-8">
              <WalkInBookingPanel
                hidePendingList
                apiBaseUrl={apiBaseUrl}
                token={token}
                roomTypes={roomTypes}
                socket={socket}
                onBookingCreated={() => {
                  loadBoard();
                  loadPendingApproval();
                  loadAwaitingCheckin();
                  loadUpcoming();
                  loadDashStats();
                }}
              />

              {/* Awaiting check-in — approved, unassigned, arriving today or earlier */}
              <section>
                <div className="flex items-center gap-2 mb-3">
                  <h3 className="font-serif text-lg text-[#2B1610]">Awaiting check-in</h3>
                  {awaitingCheckin.length > 0 && (
                    <span className="bg-[#8C3B3B] text-[#F8F4EC] text-[11px] px-2 py-0.5 rounded-full">{awaitingCheckin.length}</span>
                  )}
                </div>
                {awaitingCheckin.length === 0 ? (
                  <p className="text-sm text-[#2B1610]/40">No approved bookings waiting for a room right now.</p>
                ) : (
                  <div className="space-y-3">
                    {awaitingCheckin.map((b) => (
                      <CheckinListRow
                        key={b.id}
                        booking={b}
                        onViewId={() => setViewingBookingId(b.id)}
                        confirmationLink={buildConfirmationLink(b)}
                        onCheckin={() => setCheckinBooking(b)}
                        onEdit={() => setEditingBooking(b)}
                        onCancel={() => setCancelBooking(b)}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* Upcoming — approved, arriving after today */}
              <section>
                <div className="flex items-center gap-2 mb-3">
                  <h3 className="font-serif text-lg text-[#2B1610]">Upcoming bookings</h3>
                  {upcomingBookings.length > 0 && (
                    <span className="bg-[#4A6D5C] text-[#F8F4EC] text-[11px] px-2 py-0.5 rounded-full">{upcomingBookings.length}</span>
                  )}
                </div>
                {upcomingBookings.length === 0 ? (
                  <p className="text-sm text-[#2B1610]/40">No future bookings on the books yet.</p>
                ) : (
                  <div className="space-y-3">
                    {upcomingBookings.map((b) => (
                      <CheckinListRow
                        key={b.id}
                        booking={b}
                        badge={
                          <>
                            <span className="text-[10px] uppercase tracking-wide bg-[#4A6D5C]/15 text-[#4A6D5C] px-1.5 py-0.5">Approved</span>
                            <span className="text-[10px] uppercase tracking-wide bg-[#2B1610]/5 text-[#2B1610]/50 px-1.5 py-0.5">
                              {b.channel === 'walkin' ? 'Walk-in' : 'Online'}
                            </span>
                          </>
                        }
                        onViewId={() => setViewingBookingId(b.id)}
                        confirmationLink={buildConfirmationLink(b)}
                        onCheckin={() => setCheckinBooking(b)}
                        onEdit={() => setEditingBooking(b)}
                        onCancel={() => setCancelBooking(b)}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* Awaiting approval — pending a decision */}
              <section>
                <div className="flex items-center gap-2 mb-3">
                  <h3 className="font-serif text-lg text-[#2B1610]">Awaiting approval</h3>
                  {pendingApproval.length > 0 && (
                    <span className="bg-[#C77A34] text-[#F8F4EC] text-[11px] px-2 py-0.5 rounded-full">{pendingApproval.length}</span>
                  )}
                </div>
                {pendingApproval.length === 0 ? (
                  <p className="text-sm text-[#2B1610]/40">Nothing waiting for approval.</p>
                ) : (
                  <div className="space-y-3">
                    {pendingApproval.map((b) => {
                      const perms = user?.permissions || [];
                      const canDecide = b.channel === 'walkin'
                        ? perms.includes('can_approve_bookings')
                        : (perms.includes('can_approve_bookings') && perms.includes('can_approve_online_bookings'));
                      return (
                        <CheckinListRow
                          key={b.id}
                          booking={b}
                          badge={
                            <>
                              <span className="text-[10px] uppercase tracking-wide bg-[#B8792F]/15 text-[#B8792F] px-1.5 py-0.5">
                                {b.status === 'modified' ? 'Modified' : 'Pending'}
                              </span>
                              <span className="text-[10px] uppercase tracking-wide bg-[#2B1610]/5 text-[#2B1610]/50 px-1.5 py-0.5">
                                {b.channel === 'walkin' ? 'Walk-in' : 'Online'}
                              </span>
                            </>
                          }
                          onViewId={() => setViewingBookingId(b.id)}
                          onDecide={canDecide ? () => setDecidingBooking(b) : null}
                        />
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'luggage' && (
            <LuggagePanel luggage={luggage} onIssue={issueToken} onCollect={collectToken} />
          )}

          {tab === 'guests' && (
            <CurrentGuestsList
              floors={floors}
              onViewId={setViewingBookingId}
              onBulkCheckout={bulkCheckout}
              onToggleDining={toggleDining}
              onManage={setSelectedRoom}
            />
          )}

          {tab === 'bhojan' && (
            <BhojanPanel apiBaseUrl={apiBaseUrl} token={token} socket={socket} />
          )}

          {tab === 'history' && <HistoryReports apiBaseUrl={apiBaseUrl} token={token} canManageCheckout canModify canSetBilling canMarkPayment canCancel />}

          {tab === 'calendar' && (
            <OccupancyCalendar
              bookings={calendarBookings}
              occupancy={calendarOccupancy}
              calendarMonth={calendarMonth}
              onChangeMonth={(m) => setCalendarMonth(m)}
            />
          )}
        </div>
      </div>

      {selectedRoom && (
        <RoomActionModal
          room={selectedRoom}
          floors={floors}
          awaitingCheckin={awaitingCheckin}
          t={t}
          onClose={() => setSelectedRoom(null)}
          onViewId={(id) => { setSelectedRoom(null); setViewingBookingId(id); }}
          onQuickCheckin={(room) => { setSelectedRoom(null); setQuickCheckinRoom(room); }}
          onAssignBooking={(booking, room) => {
            setSelectedRoom(null);
            setPreferredRoomId(room.id);
            setCheckinBooking(booking);
          }}
          onSetStatus={setRoomStatus}
          onCheckout={checkoutRoom}
          onRecordPayment={recordPayment}
          onEditBilling={editBilling}
          onCheckoutCharges={applyCheckoutCharges}
          onExtendStay={extendStay}
          onRoomChanged={() => { setSelectedRoom(null); loadBoard(); loadAwaitingCheckin(); loadDashStats(); }}
          onIssueLuggage={issueToken}
          chargeRates={chargeRates}
          apiBaseUrl={apiBaseUrl}
          token={token}
        />
      )}

      {(quickCheckinRoom || quickBookingOpen) && (
        <NewWalkInModal
          roomTypes={roomTypes}
          apiBaseUrl={apiBaseUrl}
          token={token}
          initialRoom={quickCheckinRoom}
          onCancel={() => { setQuickCheckinRoom(null); setQuickBookingOpen(false); }}
          onCreate={async (payload, opts = {}) => {
            const res = await fetch(`${apiBaseUrl}/bookings/walkin`, {
              method: 'POST',
              headers: authHeaders,
              body: JSON.stringify(payload),
            });
            if (!res.ok) {
              const body = await res.json().catch(() => ({}));
              throw new Error(body.message || 'Could not check in guest. Please check the fields and try again.');
            }
            if (!opts?.keepOpen) {
              setQuickCheckinRoom(null);
              setQuickBookingOpen(false);
              loadBoard();
              loadPendingApproval();
              loadAwaitingCheckin();
              loadUpcoming();
              loadDashStats();
            }
          }}
        />
      )}

      {checkinBooking && (
        <CheckinModal
          booking={checkinBooking}
          preferredRoomId={preferredRoomId}
          apiBaseUrl={apiBaseUrl}
          token={token}
          onClose={() => { setCheckinBooking(null); setPreferredRoomId(null); }}
          onConfirm={completeCheckin}
        />
      )}

      {viewingBookingId && (
        <GuestDetailModal
          bookingId={viewingBookingId}
          apiBaseUrl={apiBaseUrl}
          token={token}
          onClose={() => setViewingBookingId(null)}
        />
      )}

      {/* Edit a confirmed booking (dates, pax, room type, bill, payment) — the
          same modal the History tab uses, opened straight from the Awaiting
          check-in / Upcoming rows so Reception needn't dig through History. */}
      {editingBooking && (
        <EditBookingModal
          booking={editingBooking}
          apiBaseUrl={apiBaseUrl}
          token={token}
          canModify
          canSetBilling
          canMarkPayment
          onClose={() => setEditingBooking(null)}
          onSaved={() => {
            setEditingBooking(null);
            loadAwaitingCheckin();
            loadUpcoming();
            loadBoard();
          }}
        />
      )}

      {cancelBooking && (
        <CancelBookingModal
          booking={cancelBooking}
          apiBaseUrl={apiBaseUrl}
          token={token}
          onClose={() => setCancelBooking(null)}
          onDone={() => {
            setCancelBooking(null);
            loadAwaitingCheckin();
            loadUpcoming();
            loadBoard();
          }}
        />
      )}

      {decidingBooking && (
        <DecisionModal
          booking={decidingBooking}
          roomTypes={roomTypes}
          apiBaseUrl={apiBaseUrl}
          token={token}
          onCancel={() => setDecidingBooking(null)}
          onDecide={async (bookingId, decision) => {
            await fetch(`${apiBaseUrl}/bookings/${bookingId}/decide`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify(decision),
            });
            setDecidingBooking(null);
            loadPendingApproval();
            loadAwaitingCheckin();
            loadUpcoming();
            loadBoard();
          }}
          onCheckedIn={() => {
            setDecidingBooking(null);
            loadPendingApproval();
            loadAwaitingCheckin();
            loadUpcoming();
            loadBoard();
          }}
        />
      )}
      {/* Sticky quick-booking button always accessible at bottom-right */}
      <button
        onClick={() => setQuickBookingOpen(true)}
        className="fixed bottom-5 right-5 z-40 flex items-center gap-1.5 bg-[#2B1610] text-[#F8F4EC] px-4 py-2.5 text-sm shadow-lg hover:bg-[#3d2118] rounded-full"
        title="Quick New Booking"
      >
        <Plus className="w-4 h-4 text-[#E3B368]" /> New Booking
      </button>
    </div>
  );
}

// A single booking row for the Check-ins tab sections. Actions are opt-in so one
// row serves "awaiting approval" (view only), "awaiting check-in" (assign room +
// confirm) and "upcoming" (view + confirm). `badge` is optional status markup.
function CheckinListRow({ booking: b, badge = null, onViewId, onDecide, confirmationLink, onCheckin, onEdit, onCancel }) {
  return (
    <div className="border border-[#2B1610]/10 bg-white/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <div className="flex items-center gap-2 flex-wrap">
          {b.booking_code && (
            <span className="font-mono text-[10px] bg-[#2B1610]/5 text-[#2B1610]/70 px-1.5 py-0.5">{b.booking_code}</span>
          )}
          <p className="font-serif text-[#2B1610]">{b.guest_name}</p>
          {badge}
          {!b.id_document_url && (
            <span className="text-[10px] uppercase tracking-wide bg-[#C77A34]/15 text-[#C77A34] px-1.5 py-0.5">No ID</span>
          )}
        </div>
        <p className="text-xs text-[#2B1610]/50">
          {b.room_type_name} · {fmtDate(b.checkin_date)} → {fmtDate(b.checkout_date)}
          {b.num_rooms > 1 ? ` · ${b.num_rooms} rooms` : ''}
        </p>
        {b.mobile && <p className="text-xs text-[#2B1610]/40">{b.mobile}</p>}
      </div>
      <div className="flex items-center gap-2 flex-wrap shrink-0">
        {b.mobile && (() => {
          const digits = String(b.mobile).replace(/\D/g, '');
          const tel = digits.length === 10 ? `+91${digits}` : `+${digits}`;
          return (
            <a
              href={`tel:${tel}`}
              className="min-h-[40px] flex items-center gap-1.5 border border-[#4A6D5C]/40 text-[#4A6D5C] px-3 py-2 text-sm hover:bg-[#4A6D5C]/10"
              title={`Call ${b.mobile}`}
            >
              <Phone className="w-4 h-4" /> Call
            </a>
          );
        })()}
        {onViewId && (
          <button
            onClick={onViewId}
            className="min-h-[40px] flex items-center gap-1.5 border border-[#2B1610]/20 text-[#2B1610]/80 px-3 py-2 text-sm hover:border-[#2B1610]/40"
          >
            <Eye className="w-4 h-4" /> View ID
          </button>
        )}
        {onDecide && (
          <button
            onClick={onDecide}
            className="min-h-[40px] flex items-center gap-1.5 bg-[#4A6D5C] text-white px-3.5 py-2 text-sm hover:opacity-90"
          >
            <CheckCircle2 className="w-4 h-4" /> Approve / Reject
          </button>
        )}
        {onEdit && (
          <button
            onClick={onEdit}
            className="min-h-[40px] flex items-center gap-1.5 border border-[#2B1610]/20 text-[#2B1610]/80 px-3 py-2 text-sm hover:border-[#2B1610]/40"
          >
            <Pencil className="w-4 h-4" /> Edit
          </button>
        )}
        {onCancel && (
          <button
            onClick={onCancel}
            className="min-h-[40px] flex items-center gap-1.5 border border-[#8C3B3B]/40 text-[#8C3B3B] px-3 py-2 text-sm hover:bg-[#8C3B3B]/10"
          >
            <X className="w-4 h-4" /> Cancel
          </button>
        )}
        {confirmationLink && (
          <a
            href={confirmationLink}
            target="_blank"
            rel="noreferrer"
            className="min-h-[40px] flex items-center gap-1.5 border border-[#4A6D5C]/40 text-[#4A6D5C] px-3 py-2 text-sm hover:bg-[#4A6D5C]/10"
          >
            <MessageCircle className="w-4 h-4" /> WhatsApp
          </a>
        )}
        {onCheckin && (
          <button
            onClick={onCheckin}
            className="min-h-[40px] flex items-center gap-1.5 bg-[#2B1610] text-[#F8F4EC] px-3.5 py-2 text-sm hover:bg-[#3d2118]"
          >
            <CheckInIcon className="w-4 h-4" /> Assign room &amp; check in
          </button>
        )}
      </div>
    </div>
  );
}

function TabButton({ active, onClick, icon: Icon, children }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 pb-3 text-sm border-b-2 -mb-px transition-colors whitespace-nowrap shrink-0 ${
        active ? 'border-[#B8792F] text-[#2B1610]' : 'border-transparent text-[#2B1610]/40'
      }`}
    >
      <Icon className="w-4 h-4 shrink-0" /> {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Room action modal — now branches by room status: ready/in_transit
// rooms get simple status-toggle actions; occupied rooms get the
// guest's billing summary plus checkout + payment editing.
// ---------------------------------------------------------------------------
function RoomActionModal({ room, floors = [], awaitingCheckin = [], t = RECEPTION_STRINGS.en, onClose, onViewId, onQuickCheckin, onAssignBooking, onSetStatus, onCheckout, onRecordPayment, onEditBilling, onCheckoutCharges, onExtendStay, onRoomChanged, onIssueLuggage, chargeRates, apiBaseUrl, token }) {
  const activeGuests = Array.isArray(room.activeGuests) && room.activeGuests.length > 0
    ? room.activeGuests
    : (room.bookingId ? [room] : []);
  const [activeGuestIdx, setActiveGuestIdx] = useState(0);
  const currentGuest = activeGuests[activeGuestIdx] || room;

  const [editingBilling, setEditingBilling] = useState(false);
  const [billingTier, setBillingTier] = useState(currentGuest.billingTier || 'paid');
  const [discountPercent, setDiscountPercent] = useState(Number(currentGuest.discountPercent) || 0);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payNote, setPayNote] = useState('');
  const [paying, setPaying] = useState(false);
  const [showPayHistory, setShowPayHistory] = useState(false);
  const [payHistory, setPayHistory] = useState([]);

  // Extend / edit checkout date (supports picking exact date + live availability check)
  const currentCheckoutIso = currentGuest.checkoutTime ? String(currentGuest.checkoutTime).slice(0, 10) : '';
  const [extendDate, setExtendDate] = useState(() => {
    if (!currentCheckoutIso) return '';
    const [y, m, d] = currentCheckoutIso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  });
  const [extendAvail, setExtendAvail] = useState(null); // { available, cap } | null
  const [extending, setExtending] = useState(false);
  const [extendMsg, setExtendMsg] = useState(null); // { ok, text }

  // Luggage token at checkout
  const [luggageBags, setLuggageBags] = useState(1);
  const [issuingLuggage, setIssuingLuggage] = useState(false);
  const [luggageMsg, setLuggageMsg] = useState(null); // { ok, text, code }

  // Change / Shift Room (same type, different type, or split stay)
  const [showChangeRoom, setShowChangeRoom] = useState(false);
  const [shiftRoomId, setShiftRoomId] = useState('');
  const [shiftMode, setShiftMode] = useState('full'); // 'full' | 'from_today'
  const [shifting, setShifting] = useState(false);
  const [shiftMsg, setShiftMsg] = useState(null);

  const shiftableRooms = [];
  (floors || []).forEach((f) => {
    (f.rooms || []).forEach((r) => {
      if (r.id === room.id || r.status === 'maintenance') return;
      const free = r.isShared
        ? Math.max(0, (r.bedCount || 1) - (r.occupiedCount || 0))
        : (r.status === 'ready' ? 1 : 0);
      if (free > 0) shiftableRooms.push({ ...r, floorName: f.name, free });
    });
  });

  const handleShiftRoom = async () => {
    if (!shiftRoomId) return;
    setShifting(true);
    setShiftMsg(null);
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/${currentGuest.bookingId}/change-room`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ newRoomId: shiftRoomId, mode: shiftMode }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setShiftMsg({ ok: false, text: body.message || body.error || 'Could not shift room.' });
        return;
      }
      onRoomChanged?.();
    } catch {
      setShiftMsg({ ok: false, text: 'Network error — could not shift room.' });
    } finally {
      setShifting(false);
    }
  };

  const [unassigning, setUnassigning] = useState(false);
  const [confirmUnassign, setConfirmUnassign] = useState(false);
  const [unassignMsg, setUnassignMsg] = useState(null);

  const handleUnassignRoom = async () => {
    setUnassigning(true);
    setUnassignMsg(null);
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/${currentGuest.bookingId}/unassign`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setUnassignMsg(body.message || body.error || 'Could not unassign room.');
        return;
      }
      onRoomChanged?.();
    } catch {
      setUnassignMsg('Network error — could not unassign room.');
    } finally {
      setUnassigning(false);
    }
  };

  // Checkout — the server refuses (409 UNPAID_BALANCE) when money is still owing
  // unless we pass force; checkoutConfirm holds the balance while we ask.
  const [checkingOut, setCheckingOut] = useState(false);
  const [checkoutConfirm, setCheckoutConfirm] = useState(null); // { balance }
  const [safeCheckoutAsk, setSafeCheckoutAsk] = useState(false);
  const [checkoutErr, setCheckoutErr] = useState(null);

  // Checkout charges (late checkout / extra beds / freeform)
  const [showCharges, setShowCharges] = useState(false);
  const [lateHours, setLateHours] = useState(0);
  const [extraBeds, setExtraBeds] = useState(0);
  const [freeform, setFreeform] = useState([]); // [{ label, amount }]
  const [chargeBase, setChargeBase] = useState(null); // pre-surcharge amount
  const [applyingCharges, setApplyingCharges] = useState(false);
  const [addonsList, setAddonsList] = useState([]);

  useEffect(() => {
    fetchArray(`${apiBaseUrl}/inventory/addons`).then(setAddonsList);
  }, [apiBaseUrl]);

  const lateRate = Number(chargeRates?.lateCheckoutRatePerHour) || 0;
  const bedRate = Number(chargeRates?.extraBedRate) || 0;

  const finalAmt = Number(currentGuest.finalAmount ?? 0);
  const amtPaid = Number(currentGuest.amountPaid ?? 0);
  const balance = Math.max(0, finalAmt - amtPaid);
  const pStatus = currentGuest.paymentStatus || (currentGuest.isPaid ? 'paid' : 'unpaid');

  const authH = { Authorization: `Bearer ${token}` };

  const loadPayHistory = async () => {
    if (showPayHistory) { setShowPayHistory(false); return; }
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/${currentGuest.bookingId}/payments`, { headers: authH });
      const data = await res.json();
      setPayHistory(Array.isArray(data) ? data : []);
    } catch { setPayHistory([]); }
    setShowPayHistory(true);
  };

  const handlePrint = async () => {
    // The PDF endpoint only needs the booking id; fetch the booking first so the
    // downloaded file can be named with its booking_code, but fall back cleanly.
    try {
      const bRes = await fetch(`${apiBaseUrl}/bookings/${currentGuest.bookingId}`, { headers: authH });
      const booking = await bRes.json();
      await printReceipt(booking?.id ? booking : { id: currentGuest.bookingId }, { apiBaseUrl, token });
    } catch {
      printReceipt({ id: currentGuest.bookingId }, { apiBaseUrl, token });
    }
  };

  const handleWhatsApp = async () => {
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/${currentGuest.bookingId}`, { headers: authH });
      const booking = await res.json();
      openWhatsAppReceipt(booking);
    } catch { /* ignore */ }
  };

  const handlePay = async () => {
    const amt = Number(payAmount);
    if (!amt || amt <= 0) return;
    setPaying(true);
    await onRecordPayment(currentGuest.bookingId, amt, payMethod, payNote);
    setPaying(false);
    setPayAmount(''); setPayNote('');
  };

  // --- Checkout charges -----------------------------------------------------
  // The backend REPLACES (does not stack) checkout charges on every apply, so
  // we prefill the form from whatever is already saved and derive the
  // pre-surcharge base to preview the new total locally.
  const lateFee = Math.max(0, Number(lateHours) || 0) * lateRate;
  const bedFee = Math.max(0, Math.floor(Number(extraBeds) || 0)) * bedRate;
  const freeformTotal = freeform.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const surchargeTotal = lateFee + bedFee + freeformTotal;
  const newTotalPreview = chargeBase === null ? null : Math.max(0, chargeBase + surchargeTotal);

  const openCharges = async () => {
    if (showCharges) { setShowCharges(false); return; }
    let priorLate = 0;
    let priorExtra = [];
    let base = finalAmt;
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/${currentGuest.bookingId}`, { headers: authH });
      const b = await res.json();
      if (b && !b.error) {
        priorLate = Number(b.late_checkout_surcharge) || 0;
        priorExtra = Array.isArray(b.extra_charges) ? b.extra_charges : [];
        const priorExtraTotal = priorExtra.reduce((s, c) => s + (Number(c?.amount) || 0), 0);
        base = Math.max(0, (Number(b.final_amount) || 0) - priorLate - priorExtraTotal);
      }
    } catch { /* fall back to the board's figures */ }
    // An "Extra bed × N" row is generated by the backend from extraBeds — pull
    // it back out so re-opening the form shows beds as beds, not as a line item.
    let beds = 0;
    const rest = [];
    priorExtra.forEach((c) => {
      const m = /^Extra bed × (\d+)$/.exec(String(c?.label ?? ''));
      if (m) beds = Number(m[1]);
      else rest.push({ label: String(c?.label ?? ''), amount: Number(c?.amount) || 0 });
    });
    setChargeBase(base);
    setLateHours(lateRate > 0 ? priorLate / lateRate : 0);
    setExtraBeds(beds);
    setFreeform(rest);
    setShowCharges(true);
  };

  const addFreeform = () => setFreeform((f) => [...f, { label: '', amount: '' }]);
  const updateFreeform = (i, patch) =>
    setFreeform((f) => f.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));
  const removeFreeform = (i) => setFreeform((f) => f.filter((_, idx) => idx !== i));

  const applyCharges = async () => {
    setApplyingCharges(true);
    await onCheckoutCharges?.(currentGuest.bookingId, {
      lateCheckoutHours: Math.max(0, Number(lateHours) || 0),
      extraBeds: Math.max(0, Math.floor(Number(extraBeds) || 0)),
      extraCharges: freeform
        .map((c) => ({ label: String(c.label || '').trim(), amount: Number(c.amount) || 0 }))
        .filter((c) => c.label && c.amount > 0),
    });
    setApplyingCharges(false);
    setShowCharges(false);
  };

  useEffect(() => {
    if (!extendDate || !currentCheckoutIso || !room.roomTypeId || extendDate <= currentCheckoutIso) {
      setExtendAvail(null);
      return;
    }
    let active = true;
    fetchObject(
      `${apiBaseUrl}/bookings/availability?roomTypeId=${room.roomTypeId}&checkin=${currentCheckoutIso}&checkout=${extendDate}&numRooms=1`,
      {},
      null
    ).then((res) => {
      if (active && res && res.available !== undefined) setExtendAvail(res);
    });
    return () => { active = false; };
  }, [extendDate, currentCheckoutIso, room.roomTypeId, apiBaseUrl]);

  const handleExtend = async () => {
    if (!extendDate) return;
    setExtending(true);
    setExtendMsg(null);
    const result = await onExtendStay?.(currentGuest.bookingId, { newCheckoutDate: extendDate });
    setExtending(false);
    if (result?.ok) {
      const diff = Number(result.extensionCharge || 0);
      setExtendMsg({
        ok: true,
        text: `Checkout updated to ${fmtDate(result.newCheckout)} (${diff >= 0 ? `+₹${diff.toLocaleString('en-IN')}` : `-₹${Math.abs(diff).toLocaleString('en-IN')}`}).`,
      });
    } else {
      setExtendMsg({ ok: false, text: result?.error || 'Could not update checkout date.' });
    }
  };

  const handleIssueLuggage = async () => {
    const bags = Math.max(1, Math.floor(Number(luggageBags) || 1));
    setIssuingLuggage(true);
    setLuggageMsg(null);
    const result = await onIssueLuggage?.({
      guestName: currentGuest.guestName,
      bookingId: currentGuest.bookingId,
      bagCount: bags,
    });
    setIssuingLuggage(false);
    if (result?.ok) {
      setLuggageMsg({ ok: true, text: 'Token issued', code: result.token?.token_code });
    } else {
      setLuggageMsg({ ok: false, text: result?.error || 'Could not issue luggage token.' });
    }
  };

  // Checkout: first attempt is un-forced; if the server reports an unpaid
  // balance we show the balance and a "check out anyway" confirm that forces it.
  const doCheckout = async (force) => {
    setCheckingOut(true);
    setCheckoutErr(null);
    const result = await onCheckout?.(currentGuest.bookingId, force);
    setCheckingOut(false);
    if (result?.ok) return; // parent closes the modal + refreshes
    if (result?.unpaid) { setCheckoutConfirm({ balance: result.balance }); return; }
    setCheckoutErr(result?.error || 'Could not check out.');
  };

  const statusBadge = pStatus === 'paid'
    ? 'bg-[#4A6D5C]/10 text-[#4A6D5C]'
    : pStatus === 'partial'
    ? 'bg-[#B8792F]/10 text-[#B8792F]'
    : 'bg-[#8C3B3B]/10 text-[#8C3B3B]';

  if (activeGuests.length > 0 && currentGuest.bookingId) {
    const hasFreeCapacity = room.isShared && (room.occupiedCount || 0) < (room.bedCount || 1);
    return (
      <div className="fixed inset-0 bg-[#2B1610]/60 flex items-center justify-center p-4 z-50">
        <div className="bg-[#F8F4EC] max-w-sm w-full p-6 relative max-h-[90vh] overflow-y-auto">
          <button onClick={onClose} className="absolute top-4 right-4 text-[#2B1610]/40 hover:text-[#2B1610]">
            <X className="w-5 h-5" />
          </button>
          <h3 className="font-serif text-lg text-[#2B1610] mb-1">
            Room {room.roomNumber}
            {room.isShared && (
              <span className="ml-2 text-xs font-sans text-[#2B1610]/50">
                ({room.occupiedCount}/{room.bedCount} {room.isHall ? 'pax' : 'beds'})
              </span>
            )}
          </h3>

          {hasFreeCapacity && onQuickCheckin && (
            <button
              onClick={() => onQuickCheckin(room)}
              className="w-full flex items-center justify-center gap-2 bg-[#4A6D5C] text-white px-3 py-2 text-xs hover:opacity-90 my-2"
            >
              <CheckInIcon className="w-3.5 h-3.5" /> Check in another guest ({(room.bedCount || 1) - (room.occupiedCount || 0)} free)
            </button>
          )}

          {activeGuests.length > 1 && (
            <div className="flex flex-wrap gap-1.5 my-2">
              {activeGuests.map((g, idx) => (
                <button
                  key={g.bookingId}
                  type="button"
                  onClick={() => {
                    setActiveGuestIdx(idx);
                    setBillingTier(g.billingTier || 'paid');
                    setDiscountPercent(Number(g.discountPercent) || 0);
                    setShowPayHistory(false);
                    setShowCharges(false);
                    setCheckoutConfirm(null);
                  }}
                  className={`px-2 py-1 text-xs border ${
                    idx === activeGuestIdx
                      ? 'bg-[#2B1610] text-[#F8F4EC] border-[#2B1610]'
                      : 'bg-white border-[#2B1610]/20 text-[#2B1610]/70'
                  }`}
                >
                  {g.guestName} ({g.bedsUsed || 1})
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 mb-1">
            <p className="text-sm text-[#2B1610]/70">{currentGuest.guestName}</p>
            {!currentGuest.idDocumentUrl && (
              <span className="text-[10px] uppercase tracking-wide bg-[#C77A34]/15 text-[#C77A34] px-1.5 py-0.5">No ID</span>
            )}
          </div>
          <p className="text-xs text-[#2B1610]/40 mb-4">
            Checkout by {fmtDate(currentGuest.checkoutTime)}
          </p>

          {/* Billing summary */}
          <div className="border border-[#2B1610]/10 p-3 mb-4">
            <div className="flex items-center justify-between text-sm mb-2">
              <span className="text-[#2B1610]/60">Billing tier</span>
              <span className="text-[#2B1610]">{currentGuest.billingTier || '—'}</span>
            </div>
            <div className="flex items-center justify-between text-sm mb-2">
              <span className="text-[#2B1610]/60">Total</span>
              <span className="text-[#2B1610] font-serif">
                {finalAmt > 0 ? `₹${finalAmt.toLocaleString('en-IN')}` : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm mb-2">
              <span className="text-[#2B1610]/60">Paid</span>
              <span className="text-[#2B1610] font-serif">₹{amtPaid.toLocaleString('en-IN')}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#2B1610]/60">Balance</span>
              <span className="font-serif font-semibold text-[#2B1610]">
                {balance > 0 ? `₹${balance.toLocaleString('en-IN')}` : '₹0'}
              </span>
            </div>
            <div className="mt-2">
              <span className={`text-xs px-2 py-0.5 uppercase tracking-wide ${statusBadge}`}>
                {pStatus}
              </span>
            </div>
          </div>

          <button
            onClick={() => onViewId?.(currentGuest.bookingId)}
            className="w-full flex items-center justify-center gap-1.5 border border-[#2B1610]/20 text-[#2B1610] py-2.5 text-sm hover:bg-[#2B1610]/5 mb-2"
          >
            <Eye className="w-3.5 h-3.5" /> View ID
          </button>

          {/* Record payment — only if balance remaining */}
          {balance > 0 && (
            <div className="border border-[#2B1610]/10 p-3 mb-3 space-y-2">
              <p className="text-xs font-medium text-[#2B1610]/60 uppercase tracking-wide">Record payment</p>
              <div className="flex gap-2">
                <input
                  type="number" min={1} max={balance} step="0.01"
                  placeholder={`Amount (max ₹${balance.toLocaleString('en-IN')})`}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm flex-1"
                />
                <button
                  type="button"
                  onClick={() => setPayAmount(String(balance))}
                  className="border border-[#4A6D5C]/40 text-[#4A6D5C] px-2.5 py-1.5 text-xs hover:bg-[#4A6D5C]/10 shrink-0"
                >
                  Full (₹{balance.toLocaleString('en-IN')})
                </button>
              </div>
              <div className="flex gap-2">
                {['cash', 'upi', 'card'].map((m) => (
                  <label
                    key={m}
                    className={`flex-1 text-center border px-2 py-1.5 text-xs cursor-pointer ${
                      payMethod === m ? 'border-[#B8792F] bg-[#B8792F]/10 text-[#2B1610]' : 'border-[#2B1610]/15 text-[#2B1610]/60'
                    }`}
                  >
                    <input type="radio" className="hidden" checked={payMethod === m} onChange={() => setPayMethod(m)} />
                    {m.toUpperCase()}
                  </label>
                ))}
              </div>
              <input
                placeholder="Note (optional)"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm w-full"
              />
              <button
                onClick={handlePay}
                disabled={paying || !payAmount || Number(payAmount) <= 0}
                className="w-full bg-[#4A6D5C] text-white py-2 text-sm hover:opacity-90 disabled:opacity-60"
              >
                {paying ? 'Recording…' : 'Record payment'}
              </button>
            </div>
          )}

          {/* Payment history toggle */}
          <button
            onClick={loadPayHistory}
            className="w-full flex items-center justify-center gap-1.5 border border-[#2B1610]/20 text-[#2B1610] py-2 text-xs hover:bg-[#2B1610]/5 mb-2"
          >
            {showPayHistory ? 'Hide' : 'Show'} payment history
          </button>
          {showPayHistory && (
            <div className="border border-[#2B1610]/10 p-2 mb-3 max-h-32 overflow-y-auto">
              {payHistory.length === 0 ? (
                <p className="text-xs text-[#2B1610]/40 text-center py-2">No payments recorded.</p>
              ) : payHistory.map((p) => (
                <div key={p.id} className="flex justify-between text-xs py-1 border-b border-[#2B1610]/5 last:border-0">
                  <span className="text-[#2B1610]/70">
                    ₹{Number(p.amount).toLocaleString('en-IN')} · {p.method}
                    {p.note ? ` · ${p.note}` : ''}
                  </span>
                  <span className="text-[#2B1610]/40">{new Date(p.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}

          {/* Billing edit */}
          {editingBilling ? (
            <div className="border border-[#2B1610]/10 p-3 mb-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                {['foc', 'discount', 'paid'].map((tier) => (
                  <label
                    key={tier}
                    className={`flex items-center gap-1.5 border px-2.5 py-1.5 text-xs cursor-pointer ${
                      billingTier === tier ? 'border-[#B8792F] bg-[#B8792F]/10 text-[#2B1610]' : 'border-[#2B1610]/15 text-[#2B1610]/60'
                    }`}
                  >
                    <input type="radio" className="hidden" checked={billingTier === tier} onChange={() => setBillingTier(tier)} />
                    {tier === 'foc' ? 'FOC' : tier === 'discount' ? 'Discount' : 'Full price'}
                  </label>
                ))}
              </div>
              {billingTier === 'discount' && (
                <div className="flex items-center border border-[#2B1610]/20 bg-white w-36">
                  <input
                    type="number" min={0} max={100} placeholder="0"
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(Math.min(100, Math.max(0, Number(e.target.value))))}
                    className="px-2 py-1.5 text-sm w-full focus:outline-none"
                  />
                  <span className="px-2 py-1.5 text-xs bg-[#2B1610]/5 text-[#2B1610]/70 border-l border-[#2B1610]/15">% off</span>
                </div>
              )}
              <button
                onClick={() => { onEditBilling(currentGuest.bookingId, billingTier, discountPercent); setEditingBilling(false); }}
                className="w-full bg-[#2B1610] text-[#F8F4EC] py-2 text-sm"
              >
                Save billing changes
              </button>
            </div>
          ) : (
            <button
              onClick={() => setEditingBilling(true)}
              className="w-full flex items-center justify-center gap-1.5 border border-[#2B1610]/20 text-[#2B1610] py-2.5 text-sm hover:bg-[#2B1610]/5 mb-2"
            >
              <IndianRupee className="w-3.5 h-3.5" /> Edit billing
            </button>
          )}

          {/* Checkout charges — late checkout, extra beds, freeform extras */}
          <button
            onClick={openCharges}
            className="w-full flex items-center justify-center gap-1.5 border border-[#B8792F]/40 text-[#B8792F] py-2.5 text-sm hover:bg-[#B8792F]/5 mb-2"
          >
            <Clock className="w-3.5 h-3.5" /> {showCharges ? 'Hide checkout charges' : 'Checkout charges'}
          </button>

          {showCharges && (
            <div className="border border-[#B8792F]/30 p-3 mb-3 space-y-3">
              <div>
                <label className="text-xs text-[#2B1610]/60 block mb-1">
                  Late checkout (hours){lateRate > 0 ? ` · ₹${lateRate.toLocaleString('en-IN')}/hr` : ' · no rate set'}
                </label>
                <input
                  type="number" min={0} step="0.5"
                  value={lateHours}
                  onChange={(e) => setLateHours(e.target.value)}
                  className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm w-full"
                />
              </div>

              <div>
                <label className="text-xs text-[#2B1610]/60 block mb-1">
                  Extra beds{bedRate > 0 ? ` · ₹${bedRate.toLocaleString('en-IN')} each` : ' · no rate set'}
                </label>
                <input
                  type="number" min={0} step="1"
                  value={extraBeds}
                  onChange={(e) => setExtraBeds(e.target.value)}
                  className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm w-full"
                />
              </div>

              <div className="space-y-2">
                {addonsList.length > 0 && (
                  <div>
                    <span className="text-xs text-[#2B1610]/60 block mb-1.5">Quick add-ons (click to add)</span>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {addonsList.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setFreeform((f) => [...f, { label: a.name, amount: Number(a.price) || 0 }])}
                          className="text-xs border border-[#B8792F]/40 bg-white px-2 py-1 text-[#2B1610] hover:bg-[#B8792F]/10"
                        >
                          + {a.name} (₹{Number(a.price).toLocaleString('en-IN')})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#2B1610]/60">Other charges</span>
                  <button
                    onClick={addFreeform}
                    className="flex items-center gap-1 text-xs text-[#B8792F] hover:underline"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                </div>
                {freeform.map((c, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      placeholder="Label"
                      value={c.label}
                      onChange={(e) => updateFreeform(i, { label: e.target.value })}
                      className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm flex-1 min-w-0"
                    />
                    <input
                      type="number" min={0} placeholder="₹"
                      value={c.amount}
                      onChange={(e) => updateFreeform(i, { amount: e.target.value })}
                      className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm w-20"
                    />
                    <button
                      onClick={() => removeFreeform(i)}
                      className="text-[#8C3B3B]/60 hover:text-[#8C3B3B] px-1"
                      aria-label="Remove charge"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="border-t border-[#2B1610]/10 pt-2 text-sm space-y-1">
                <div className="flex justify-between text-[#2B1610]/60">
                  <span>Room charges</span>
                  <span>{chargeBase === null ? '—' : `₹${chargeBase.toLocaleString('en-IN')}`}</span>
                </div>
                <div className="flex justify-between text-[#2B1610]/60">
                  <span>Extra charges</span>
                  <span>₹{surchargeTotal.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between font-serif font-semibold text-[#2B1610]">
                  <span>New total</span>
                  <span>{newTotalPreview === null ? '—' : `₹${newTotalPreview.toLocaleString('en-IN')}`}</span>
                </div>
              </div>

              <p className="text-[11px] text-[#2B1610]/40 leading-snug">
                Applying replaces any charges added earlier — it does not add to them.
              </p>

              <button
                onClick={applyCharges}
                disabled={applyingCharges}
                className="w-full bg-[#2B1610] text-[#F8F4EC] py-2 text-sm disabled:opacity-60"
              >
                {applyingCharges ? 'Applying…' : 'Apply charges'}
              </button>
            </div>
          )}

          <div className="flex gap-2 mb-2">
            <button
              onClick={handlePrint}
              className="flex-1 flex items-center justify-center gap-1.5 border border-[#2B1610]/20 text-[#2B1610] py-2.5 text-sm hover:bg-[#2B1610]/5"
            >
              <Printer className="w-3.5 h-3.5" /> Print receipt
            </button>
            <button
              onClick={handleWhatsApp}
              className="flex-1 flex items-center justify-center gap-1.5 border border-[#4A6D5C]/30 text-[#4A6D5C] py-2.5 text-sm hover:bg-[#4A6D5C]/5"
            >
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
            </button>
          </div>

          {/* Extend / Change Checkout Date — calendar picker + live future availability preview */}
          <div className="border border-[#2B1610]/10 p-3 mb-2">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-medium text-[#2B1610]/60 uppercase tracking-wide">Extend / Edit Checkout Date</p>
              {currentCheckoutIso && (
                <span className="text-[11px] text-[#2B1610]/50">Current: {fmtDate(currentCheckoutIso)}</span>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <input
                type="date"
                value={extendDate}
                onChange={(e) => setExtendDate(e.target.value)}
                className="border border-[#2B1610]/20 bg-white px-2.5 py-1.5 text-sm flex-1 min-w-[140px]"
              />
              <button
                onClick={handleExtend}
                disabled={extending || !extendDate || (extendAvail && extendAvail.available <= 0)}
                className="min-h-[38px] flex items-center justify-center gap-1.5 border border-[#4A6D5C]/40 bg-[#4A6D5C]/5 text-[#4A6D5C] px-3 py-1.5 text-sm hover:bg-[#4A6D5C]/10 disabled:opacity-50"
              >
                <CalendarDays className="w-3.5 h-3.5" /> {extending ? 'Updating…' : 'Update Checkout'}
              </button>
            </div>
            {extendAvail && (
              <p className={`text-xs mt-1.5 ${extendAvail.available > 0 ? 'text-[#4A6D5C]' : 'text-[#8C3B3B] font-medium'}`}>
                {extendAvail.available > 0
                  ? `✓ ${extendAvail.available} of ${extendAvail.cap} ${room.roomType} room(s) free until ${fmtDate(extendDate)}`
                  : `⚠️ No ${room.roomType} rooms free for those extended dates (0 of ${extendAvail.cap})`}
              </p>
            )}
            {extendMsg && (
              <p className={`text-xs mt-2 ${extendMsg.ok ? 'text-[#4A6D5C]' : 'text-[#8C3B3B]'}`}>
                {extendMsg.text}
              </p>
            )}
          </div>

          {/* Change / Shift Room — move guest to another room (101->102, Non-AC->AC, or mid-stay split) */}
          <div className="border border-[#2B1610]/10 p-3 mb-2">
            <button
              type="button"
              onClick={() => setShowChangeRoom((p) => !p)}
              className="w-full flex items-center justify-between text-xs font-medium text-[#2B1610]/70 uppercase tracking-wide"
            >
              <span className="flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#B8792F]" /> Change / Shift Room
              </span>
              <span className="text-[#B8792F]">{showChangeRoom ? 'Hide' : 'Select'}</span>
            </button>
            {showChangeRoom && (
              <div className="mt-3 space-y-2.5">
                <select
                  value={shiftRoomId}
                  onChange={(e) => setShiftRoomId(e.target.value)}
                  className="w-full border border-[#2B1610]/20 bg-white px-2.5 py-2 text-sm"
                >
                  <option value="">-- Choose ready room --</option>
                  {shiftableRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      Rm {r.roomNumber} ({r.roomType} · {r.floorName}{r.isShared ? ` · ${r.free} free` : ''})
                    </option>
                  ))}
                </select>
                {shiftRoomId && (() => {
                  const target = shiftableRooms.find((r) => r.id === shiftRoomId);
                  const diffType = target && String(target.roomTypeId) !== String(room.roomTypeId);
                  if (!diffType) return null;
                  return (
                    <div className="space-y-1.5 bg-[#F8F4EC] p-2 border border-[#2B1610]/10 text-xs">
                      <p className="font-medium text-[#2B1610]">Room type changed ({room.roomType} → {target.roomType}):</p>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="shift-mode"
                          checked={shiftMode === 'full'}
                          onChange={() => setShiftMode('full')}
                          className="accent-[#B8792F]"
                        />
                        Whole stay at {target.roomType} rate
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="shift-mode"
                          checked={shiftMode === 'from_today'}
                          onChange={() => setShiftMode('from_today')}
                          className="accent-[#B8792F]"
                        />
                        Switch from today (keep old {room.roomType} days)
                      </label>
                    </div>
                  );
                })()}
                <button
                  type="button"
                  onClick={handleShiftRoom}
                  disabled={!shiftRoomId || shifting}
                  className="w-full min-h-[38px] bg-[#2B1610] text-[#F8F4EC] py-2 text-xs hover:bg-[#3d2118] disabled:opacity-50"
                >
                  {shifting ? 'Shifting…' : 'Confirm Room Shift'}
                </button>
                {shiftMsg && (
                  <p className={`text-xs ${shiftMsg.ok ? 'text-[#4A6D5C]' : 'text-[#8C3B3B]'}`}>{shiftMsg.text}</p>
                )}
              </div>
            )}
            <div className="mt-2.5 pt-2.5 border-t border-[#2B1610]/10">
              {!confirmUnassign ? (
                <button
                  type="button"
                  onClick={() => setConfirmUnassign(true)}
                  className="w-full text-left text-xs text-[#8C3B3B] hover:underline"
                >
                  Assigned by mistake? Unassign room (move back to Awaiting check-in)
                </button>
              ) : (
                <div className="space-y-2 bg-[#8C3B3B]/5 border border-[#8C3B3B]/25 p-2.5">
                  <p className="text-xs text-[#2B1610]">
                    Release Room {room.roomNumber} and move <b>{currentGuest.guestName}</b> back to Awaiting check-in?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleUnassignRoom}
                      disabled={unassigning}
                      className="flex-1 bg-[#8C3B3B] text-white py-1.5 text-xs hover:opacity-90 disabled:opacity-50"
                    >
                      {unassigning ? 'Unassigning…' : 'Yes, Unassign Room'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmUnassign(false)}
                      disabled={unassigning}
                      className="px-3 border border-[#2B1610]/20 text-xs text-[#2B1610]/70 hover:bg-white"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {unassignMsg && <p className="text-xs text-[#8C3B3B] mt-1">{unassignMsg}</p>}
            </div>
          </div>

          {/* Luggage token — printable claim check for bags left in the hall */}
          <div className="border border-[#2B1610]/10 p-3 mb-2">
            <p className="text-xs font-medium text-[#2B1610]/60 uppercase tracking-wide mb-2">Luggage token</p>
            <div className="flex items-center gap-2">
              <label className="text-xs text-[#2B1610]/60">Bags</label>
              <input
                type="number" min={1} step="1"
                value={luggageBags}
                onChange={(e) => setLuggageBags(e.target.value)}
                className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm w-16"
              />
              <button
                onClick={handleIssueLuggage}
                disabled={issuingLuggage}
                className="flex-1 flex items-center justify-center gap-1.5 border border-[#B8792F]/40 text-[#B8792F] py-2 text-sm hover:bg-[#B8792F]/5 disabled:opacity-60"
              >
                <Briefcase className="w-3.5 h-3.5" /> {issuingLuggage ? 'Issuing…' : 'Issue luggage token'}
              </button>
            </div>
            {luggageMsg && (
              luggageMsg.ok ? (
                <div className="mt-2 border border-[#4A6D5C]/30 bg-[#4A6D5C]/5 p-2 text-center">
                  <span className="text-xs text-[#2B1610]/50">Give the guest token </span>
                  <span className="font-serif text-[#4A6D5C] font-semibold tracking-wider">{luggageMsg.code}</span>
                </div>
              ) : (
                <p className="text-xs mt-2 text-[#8C3B3B]">{luggageMsg.text}</p>
              )
            )}
          </div>

          {checkoutConfirm ? (
            <div className="border border-[#8C3B3B]/30 bg-[#8C3B3B]/5 p-3 mb-2">
              <p className="text-sm text-[#8C3B3B] mb-2">
                ₹{Number(checkoutConfirm.balance || 0).toLocaleString('en-IN')} is still unpaid. Check out anyway?
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => doCheckout(true)}
                  disabled={checkingOut}
                  className="flex-1 min-h-[40px] bg-[#8C3B3B] text-white py-2 text-sm hover:opacity-90 disabled:opacity-60"
                >
                  {checkingOut ? 'Checking out…' : 'Check out anyway'}
                </button>
                <button
                  onClick={() => { setCheckoutConfirm(null); setCheckoutErr(null); setSafeCheckoutAsk(false); }}
                  className="flex-1 min-h-[40px] border border-[#2B1610]/20 text-[#2B1610] py-2 text-sm hover:bg-[#2B1610]/5"
                >
                  Keep guest
                </button>
              </div>
            </div>
          ) : safeCheckoutAsk ? (
            <div className="border border-[#B8792F]/40 bg-[#B8792F]/10 p-3 mb-2">
              <p className="text-sm text-[#2B1610] mb-2">
                {t.confirmCheckoutAsk} <b>{currentGuest.guestName}</b> (Rm {room.roomNumber})?
                <span className="block text-xs text-[#2B1610]/70 mt-1">
                  {t.paidLabel}: ₹{Number(currentGuest.amountPaid || 0).toLocaleString('en-IN')} · {t.balanceLabel}: ₹{Math.max(0, Number(currentGuest.finalAmount || 0) - Number(currentGuest.amountPaid || 0)).toLocaleString('en-IN')}
                </span>
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => doCheckout(false)}
                  disabled={checkingOut}
                  className="flex-1 min-h-[40px] bg-[#8C3B3B] text-white py-2 text-sm hover:opacity-90 disabled:opacity-60"
                >
                  {checkingOut ? 'Checking out…' : t.confirmCheckoutBtn}
                </button>
                <button
                  onClick={() => setSafeCheckoutAsk(false)}
                  className="flex-1 min-h-[40px] border border-[#2B1610]/20 text-[#2B1610] py-2 text-sm hover:bg-[#2B1610]/5"
                >
                  {t.cancelBtn}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setSafeCheckoutAsk(true)}
              disabled={checkingOut}
              className="w-full min-h-[42px] flex items-center justify-center gap-1.5 bg-[#8C3B3B] text-white py-2.5 text-sm hover:opacity-90 mb-2 disabled:opacity-60"
            >
              <LogOut className="w-4 h-4" /> {t.checkoutBtn}
            </button>
          )}
          {checkoutErr && <p className="text-xs text-[#8C3B3B] mb-2">{checkoutErr}</p>}
        </div>
      </div>
    );
  }

  // Ready / maintenance — simple status-change actions. Only three room
  // statuses exist now (Ready, Occupied, Maintenance) — no cleaning limbo.
  const options = [
    { status: 'ready', label: 'Mark ready' },
    { status: 'maintenance', label: 'Mark under maintenance' },
  ];

  const isReady = room.status === 'ready' || room.status === 'in_transit';
  const roomTypeLower = String(room.roomType || '').trim().toLowerCase();
  const isSameRoomType = (b) => (
    (room.roomTypeId && b.room_type_id === room.roomTypeId)
    || (roomTypeLower && String(b.room_type_name || '').trim().toLowerCase() === roomTypeLower)
  );
  const matchingAwaiting = isReady ? awaitingCheckin.filter(isSameRoomType) : [];
  const otherAwaiting = isReady ? awaitingCheckin.filter((b) => !isSameRoomType(b)) : [];

  return (
    <div className="fixed inset-0 bg-[#2B1610]/60 flex items-center justify-center p-4 z-50">
      <div className="bg-[#F8F4EC] max-w-sm w-full p-6 relative max-h-[90vh] overflow-y-auto">
        <button onClick={onClose} className="absolute top-4 right-4 text-[#2B1610]/40 hover:text-[#2B1610]">
          <X className="w-5 h-5" />
        </button>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1">Room {room.roomNumber}</h3>
        <p className="text-xs text-[#2B1610]/50 mb-4">{room.roomType}</p>

        {isReady && awaitingCheckin.length > 0 && onAssignBooking && (
          <div className="mb-4 border border-[#2B1610]/15 bg-white/70 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] uppercase tracking-wider text-[#2B1610]/60 font-medium">
                Awaiting check-in ({awaitingCheckin.length})
              </span>
              {matchingAwaiting.length > 0 && (
                <span className="text-[10px] bg-[#4A6D5C]/15 text-[#4A6D5C] px-1.5 py-0.5">
                  {matchingAwaiting.length} {room.roomType}
                </span>
              )}
            </div>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {[...matchingAwaiting, ...otherAwaiting].map((b) => {
                const matches = isSameRoomType(b);
                const pax = (b.pax_men || 0) + (b.pax_women || 0) + (b.pax_children || 0);
                return (
                  <div key={b.id} className="flex items-center justify-between gap-2 border-t border-[#2B1610]/10 pt-2 first:border-t-0 first:pt-0">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#2B1610] truncate">{b.guest_name}</p>
                      <p className="text-[11px] text-[#2B1610]/55 truncate">
                        {b.room_type_name}{b.num_rooms > 1 ? ` ×${b.num_rooms}` : ''} · {pax} pax · {fmtDate(b.checkin_date)}
                      </p>
                    </div>
                    <button
                      onClick={() => onAssignBooking(b, room)}
                      className={`shrink-0 px-2.5 py-1.5 text-[11px] text-white hover:opacity-90 ${matches ? 'bg-[#4A6D5C]' : 'bg-[#2B1610]/70'}`}
                      title={matches ? `Assign Room ${room.roomNumber}` : `Check in (${b.room_type_name})`}
                    >
                      {matches ? `Assign ${room.roomNumber}` : 'Check in'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-2">
          {isReady && onQuickCheckin && (
            <button
              onClick={() => onQuickCheckin(room)}
              className="w-full flex items-center justify-center gap-2 bg-[#4A6D5C] text-white px-3 py-2.5 text-sm hover:opacity-90 mb-2"
            >
              <CheckInIcon className="w-4 h-4" /> New walk-in to Room {room.roomNumber}
            </button>
          )}
          {options.map((opt) => (
            <button
              key={opt.status}
              onClick={() => onSetStatus(room.id, opt.status)}
              className="w-full text-left border border-[#2B1610]/15 px-3 py-2.5 text-sm text-[#2B1610]/80 hover:border-[#2B1610]/30"
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Luggage hall — issue a printable claim token per bundle of bags a guest
// leaves, and see which tokens are still open. "Bags in hall" is the sum of
// open tokens' bag counts (kept live over the socket by the parent).
// ---------------------------------------------------------------------------
function LuggagePanel({ luggage, onIssue, onCollect }) {
  const [guestName, setGuestName] = useState('');
  const [mobile, setMobile] = useState('');
  const [bags, setBags] = useState(1);
  const [note, setNote] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [msg, setMsg] = useState(null); // { ok, text, code }

  const tokens = Array.isArray(luggage?.tokens) ? luggage.tokens : [];
  const count = luggage?.count ?? 0;

  const submit = async () => {
    const name = guestName.trim();
    if (!name) { setMsg({ ok: false, text: 'Guest name is required.' }); return; }
    setIssuing(true);
    setMsg(null);
    const result = await onIssue?.({
      guestName: name,
      mobile: mobile.trim(),
      bagCount: Math.max(1, Math.floor(Number(bags) || 1)),
      note: note.trim(),
    });
    setIssuing(false);
    if (result?.ok) {
      setMsg({ ok: true, text: 'Token issued', code: result.token?.token_code });
      setGuestName(''); setMobile(''); setBags(1); setNote('');
    } else {
      setMsg({ ok: false, text: result?.error || 'Could not issue token.' });
    }
  };

  return (
    <div className="grid md:grid-cols-2 gap-6">
      {/* Issue a token */}
      <div>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-12 h-12 bg-[#B8792F]/10 flex items-center justify-center">
            <Briefcase className="w-6 h-6 text-[#B8792F]" />
          </div>
          <div>
            <p className="font-serif text-2xl text-[#2B1610]">{count}</p>
            <p className="text-xs text-[#2B1610]/50 uppercase tracking-wide">
              bags in hall · {tokens.length} open token{tokens.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>
        <div className="border border-[#2B1610]/10 p-4 space-y-3">
          <p className="text-xs font-medium text-[#2B1610]/60 uppercase tracking-wide">Issue a token</p>
          <input
            placeholder="Guest name *"
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full"
          />
          <input
            placeholder="Mobile (optional)"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full"
          />
          <div className="flex items-center gap-2">
            <label className="text-xs text-[#2B1610]/60">Bags</label>
            <input
              type="number" min={1} step="1"
              value={bags}
              onChange={(e) => setBags(e.target.value)}
              className="border border-[#2B1610]/20 bg-white px-2 py-2 text-sm w-20"
            />
          </div>
          <input
            placeholder="Note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full"
          />
          <button
            onClick={submit}
            disabled={issuing}
            className="w-full bg-[#2B1610] text-[#F8F4EC] py-2.5 text-sm hover:bg-[#3d2118] disabled:opacity-60"
          >
            {issuing ? 'Issuing…' : 'Issue luggage token'}
          </button>
          {msg && (
            msg.ok ? (
              <div className="border border-[#4A6D5C]/30 bg-[#4A6D5C]/5 p-3 text-center">
                <p className="text-xs text-[#2B1610]/50 uppercase tracking-wide">Give the guest this token</p>
                <p className="font-serif text-2xl text-[#4A6D5C] tracking-wider">{msg.code}</p>
              </div>
            ) : (
              <p className="text-xs text-[#8C3B3B]">{msg.text}</p>
            )
          )}
        </div>
      </div>

      {/* Open tokens */}
      <div>
        <p className="text-xs font-medium text-[#2B1610]/60 uppercase tracking-wide mb-3">Open tokens</p>
        {tokens.length === 0 ? (
          <p className="text-sm text-[#2B1610]/40">No bags in the hall right now.</p>
        ) : (
          <div className="space-y-2">
            {tokens.map((t) => (
              <div key={t.id} className="border border-[#2B1610]/10 p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-serif text-[#B8792F]">{t.token_code}</span>
                    <span className="text-xs text-[#2B1610]/40">{t.bag_count} bag{t.bag_count === 1 ? '' : 's'}</span>
                  </div>
                  <p className="text-sm text-[#2B1610] truncate">{t.guest_name}</p>
                  {t.mobile && <p className="text-xs text-[#2B1610]/40">{t.mobile}</p>}
                  {t.note && <p className="text-xs text-[#2B1610]/40 truncate">{t.note}</p>}
                </div>
                <button
                  onClick={() => onCollect?.(t.id)}
                  className="shrink-0 border border-[#4A6D5C]/40 text-[#4A6D5C] px-3 py-2 text-xs hover:bg-[#4A6D5C]/10"
                >
                  Mark collected
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Reception Calendar — monthly grid showing arrivals, departures, in-house
// ---------------------------------------------------------------------------
// Check-in modal — the room-allocation step that was entirely missing.
// Lists rooms of the booking's room type currently 'ready' and lets
// Reception pick exactly which one the guest goes into.
// ---------------------------------------------------------------------------
function CheckinModal({ booking, preferredRoomId = null, apiBaseUrl, token, onClose, onConfirm }) {
  const [availableRooms, setAvailableRooms] = useState([]);
  const [selectedRoomIds, setSelectedRoomIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [idDocUrl, setIdDocUrl] = useState(booking.id_document_url || null);
  const [attachingId, setAttachingId] = useState(false);
  const [idError, setIdError] = useState('');
  const needed = booking.num_rooms ?? 1;
  const balance = Math.max(0, Number(booking.final_amount || 0) - Number(booking.amount_paid || 0));
  const [collectCash, setCollectCash] = useState(() => booking.billing_tier !== 'foc' && balance > 0);
  const [payAmount, setPayAmount] = useState(() => (balance > 0 ? String(balance) : ''));
  const [payMethod, setPayMethod] = useState('cash');

  useEffect(() => {
    fetchArray(`${apiBaseUrl}/rooms/available?roomTypeId=${booking.room_type_id}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then((rooms) => {
      setAvailableRooms(rooms);
      // Pre-select the clicked room from the Floor board if it matches, else the first room for 1-room bookings.
      const preferred = preferredRoomId && rooms.some((r) => r.id === preferredRoomId) ? preferredRoomId : null;
      setSelectedRoomIds(preferred ? [preferred] : (needed === 1 && rooms[0] ? [rooms[0].id] : []));
      setLoading(false);
    });
  }, [apiBaseUrl, token, booking.room_type_id, needed, preferredRoomId]);

  // Persist a captured ID photo to this booking. Online guests arrive without
  // an ID (none is collected on the public cloud form), so Reception records it
  // here at the desk via the same local-disk QR upload the app already uses.
  // The upload's imageUrl is a local '/uploads/...' path — exactly what the
  // PATCH endpoint stores. This is separate from (and not required for) the
  // room-assignment step below.
  const attachId = async (imageUrl) => {
    setAttachingId(true);
    setIdError('');
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/${booking.id}/id-document`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ idDocumentUrl: imageUrl }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        setIdError(b.message || b.error || 'Could not save the ID. Try again.');
        return;
      }
      setIdDocUrl(imageUrl);
    } catch {
      setIdError('Network error — could not save the ID.');
    } finally {
      setAttachingId(false);
    }
  };

  const toggleRoom = (id) => {
    setSelectedRoomIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (needed === 1) return [id];               // single-room: selecting replaces
      if (prev.length >= needed) return prev;       // multi-room: cap at needed
      return [...prev, id];
    });
  };

  const confirm = async () => {
    if (selectedRoomIds.length !== needed) return;
    setConfirming(true);
    await onConfirm(booking.id, selectedRoomIds);
    if (collectCash && Number(payAmount) > 0) {
      try {
        await fetch(`${apiBaseUrl}/bookings/${booking.id}/pay`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount: Number(payAmount), method: payMethod, note: 'Collected at check-in' }),
        });
      } catch { /* non-fatal */ }
    }
    setConfirming(false);
  };

  return (
    <div className="fixed inset-0 bg-[#2B1610]/60 flex items-center justify-center p-4 z-50">
      <div className="bg-[#F8F4EC] max-w-sm w-full p-6 relative">
        <button onClick={onClose} className="absolute top-4 right-4 text-[#2B1610]/40 hover:text-[#2B1610]">
          <X className="w-5 h-5" />
        </button>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1">{booking.guest_name}</h3>
        <p className="text-xs text-[#2B1610]/50 mb-1">
          Assign {needed > 1 ? `${needed} ${booking.room_type_name} rooms` : `a ${booking.room_type_name} room`}
        </p>
        {needed > 1 && (
          <p className={`text-xs mb-3 ${selectedRoomIds.length === needed ? 'text-[#4A6D5C]' : 'text-[#B8792F]'}`}>
            {selectedRoomIds.length} of {needed} selected
          </p>
        )}

        {/* Guest ID — recorded at the desk. Online bookings arrive without one
            (no IDs on the public cloud form); walk-ins may already have it. */}
        <div className="border border-[#2B1610]/10 p-3 mb-4">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-[#2B1610]/60 uppercase tracking-wide">Guest ID</p>
            {idDocUrl ? (
              <span className="flex items-center gap-1 text-xs text-[#4A6D5C]">
                <CheckCircle2 className="w-3.5 h-3.5" /> On file
              </span>
            ) : (
              <span className="text-xs text-[#C77A34]">Not recorded</span>
            )}
          </div>
          {idDocUrl ? (
            <img
              src={`${apiBaseUrl}${idDocUrl}`}
              alt="Guest ID"
              className="mx-auto max-h-32 border border-[#2B1610]/10"
            />
          ) : (
            <>
              <p className="text-xs text-[#2B1610]/50 mb-2">
                Scan the QR with a phone to photograph the guest's government ID.
              </p>
              <QRUploadTrigger apiBaseUrl={apiBaseUrl} onUploaded={attachId} />
              {attachingId && <p className="text-xs text-[#2B1610]/40 mt-2">Saving ID…</p>}
              {idError && <p className="text-xs text-[#8C3B3B] mt-2">{idError}</p>}
            </>
          )}
        </div>

        {loading ? (
          <p className="text-sm text-[#2B1610]/40 mb-4">Loading available rooms…</p>
        ) : availableRooms.length === 0 ? (
          <p className="text-sm text-[#8C3B3B] mb-4">No {booking.room_type_name} rooms are currently ready.</p>
        ) : availableRooms.length < needed ? (
          <p className="text-sm text-[#8C3B3B] mb-4">
            Only {availableRooms.length} {booking.room_type_name} room(s) ready, but this booking needs {needed}.
            Free up rooms or reduce the booking first.
          </p>
        ) : (
          <div className="max-h-64 overflow-y-auto border border-[#2B1610]/15 divide-y divide-[#2B1610]/10 mb-4">
            {availableRooms.map((r) => {
              const checked = selectedRoomIds.includes(r.id);
              const capped = !checked && needed > 1 && selectedRoomIds.length >= needed;
              return (
                <label
                  key={r.id}
                  className={`flex items-center gap-3 px-3 py-2.5 text-sm cursor-pointer ${
                    checked ? 'bg-[#B8792F]/10' : capped ? 'opacity-40 cursor-not-allowed' : 'hover:bg-[#2B1610]/5'
                  }`}
                >
                  <input
                    type={needed === 1 ? 'radio' : 'checkbox'}
                    name="checkin-room"
                    checked={checked}
                    disabled={capped}
                    onChange={() => toggleRoom(r.id)}
                    className="accent-[#B8792F]"
                  />
                  <span className="text-[#2B1610]">{r.room_number}</span>
                  <span className="text-[#2B1610]/40 text-xs">{r.floor_name}</span>
                  <span className={`ml-auto text-[10px] uppercase tracking-wide px-1.5 py-0.5 ${
                    r.has_bathroom ? 'bg-[#4A6D5C]/15 text-[#4A6D5C]' : 'bg-[#C77A34]/15 text-[#C77A34]'
                  }`}>
                    {r.has_bathroom ? 'Attached bath' : 'No bath'}
                  </span>
                </label>
              );
            })}
          </div>
        )}

        {booking.billing_tier !== 'foc' && balance > 0 && (
          <div className="border border-[#4A6D5C]/30 bg-[#4A6D5C]/5 p-3 mb-4 space-y-2">
            <label className="flex items-center gap-2 text-xs font-medium text-[#2B1610] cursor-pointer">
              <input
                type="checkbox"
                checked={collectCash}
                onChange={(e) => setCollectCash(e.target.checked)}
                className="accent-[#4A6D5C]"
              />
              Collect payment now (Balance: ₹{balance.toLocaleString('en-IN')})
            </label>
            {collectCash && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={1}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="border border-[#2B1610]/20 bg-white px-2.5 py-1.5 text-xs"
                  placeholder="Amount ₹"
                />
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-xs"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                </select>
              </div>
            )}
          </div>
        )}

        <button
          onClick={confirm}
          disabled={selectedRoomIds.length !== needed || confirming}
          className="w-full bg-[#2B1610] text-[#F8F4EC] py-2.5 text-sm hover:bg-[#3d2118] disabled:opacity-60"
        >
          {confirming ? 'Checking in…' : needed > 1 ? `Check in — ${needed} rooms` : 'Confirm check-in'}
        </button>
      </div>
    </div>
  );
}
