import React, { useState, useEffect, useRef } from 'react';
import { Save, Loader2, MessageCircleMore, FileText, Percent, Clock, Music, Play, Upload, Building2, Mail, Send, Image as ImageIcon, Soup, ShieldCheck, ClipboardCheck } from 'lucide-react';
import { fetchObject, fetchArray } from '../lib/api';

/**
 * ContentSettings
 *
 * Admin screen to edit guest-facing text (T&C popup, WhatsApp templates),
 * billing configuration (tax on/off + percentage), the bill/invoice branding
 * printed on the PDF, and the daily email report to Swami Ji.
 *
 * Reads through the AUTHENTICATED GET /settings/manage (not the public
 * GET /settings) so private keys like the daily-report recipient come back.
 * SMTP credentials are NOT settings — they live in the PC's .env only.
 *
 * props.apiBaseUrl, props.token
 */
const DEFAULT_BOOKING_WA_TEMPLATE = `:*BAPS JAIPUR UTARA BOOKING* 🇦🇹

1.Full Name :- 
2.Mobile No :- 
3.City :- 
4.Arrival Date :- 
5.Arrival Time :- 
6.Departure Date :- 
7.Departure Time :- 
8.Total Person :- 
      Gents :- 
      Ladies :- 
      Children :- 
9.Room Require :- 
      Dormitory :- 
      Non AC Room :- 
      AC Room :- 
10.Sant Ref :- 
11.AC Room - Rs 2100 /- Per day
Non AC Room - Rs 1600 /- Per day`;

export default function ContentSettings({ apiBaseUrl, token }) {
  const [terms, setTerms] = useState('');
  const [templates, setTemplates] = useState({ approved: '', rejected: '', modified: '' });
  const [bookingWaTemplate, setBookingWaTemplate] = useState(DEFAULT_BOOKING_WA_TEMPLATE);
  const [taxEnabled, setTaxEnabled] = useState(true);
  const [gstPercent, setGstPercent] = useState(5);
  const [checkinTime, setCheckinTime] = useState('14:00');
  const [checkoutTime, setCheckoutTime] = useState('11:00');
  const [sounds, setSounds] = useState([]);
  const [activeSoundId, setActiveSoundId] = useState(null);
  const [uploadingSound, setUploadingSound] = useState(false);
  const soundFileRef = useRef(null);

  // Bill / invoice branding (printed on the PDF — see backend/pdf/receipt.js).
  const [branding, setBranding] = useState({
    org_name: '', org_address: '', org_gstin: '', org_phone: '', org_email: '',
    invoice_prefix: '', org_logo_url: '',
  });
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoFileRef = useRef(null);

  // Daily email report (see backend/mailer/dailyReport.js).
  const [dailyReport, setDailyReport] = useState({ enabled: false, time: '20:00', recipient: '' });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  // Bhojanshala (dining hall) — meal timings drive the "current meal" cut-offs,
  // and the daily head-count report goes to this email / falls back to WhatsApp
  // on this mobile. SMTP creds still live in .env, same as the daily report.
  const [bhojan, setBhojan] = useState({
    breakfast_time: '07:30', breakfast_end: '09:30',
    lunch_time: '11:30', lunch_end: '14:00',
    dinner_time: '19:30', dinner_end: '21:30',
    email: '', mobile: '', report_enabled: false, report_time: '06:30',
  });

  // Feature toggle: let Reception approve/reject a pending booking on Swami Ji's
  // behalf (recording his phone/WhatsApp decision) with a mandatory note.
  const [receptionApproveOnBehalf, setReceptionApproveOnBehalf] = useState(false);
  const [screensaverMinutes, setScreensaverMinutes] = useState(5);

  // Telegram Bot settings (Swami Ji + Bhojanshala)
  const [telegram, setTelegram] = useState({
    swamiChatIds: '',
    bhojanChatIds: '',
    dailyEnabled: false,
    dailyTime: '21:00',
    bhojanEnabled: false,
    bhojanTime: '07:00',
  });

  const DEFAULT_FORM_CONFIG = {
    walkin: {
      guestCity: 'optional',
      santReferenceName: 'required',
      santReferenceMobile: 'optional',
      preferredArrivalTime: 'optional',
      preferredDepartureTime: 'optional',
      idDocument: 'optional',
    },
    online: {
      guestCity: 'optional',
      santReferenceName: 'required',
      santReferenceMobile: 'optional',
      preferredArrivalTime: 'optional',
      preferredDepartureTime: 'optional',
    },
  };
  const [formConfig, setFormConfig] = useState(DEFAULT_FORM_CONFIG);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  useEffect(() => {
    const bearer = { Authorization: `Bearer ${token}` };
    Promise.all([
      fetchObject(`${apiBaseUrl}/settings/manage`, { headers: bearer }, {}),
      fetchArray(`${apiBaseUrl}/settings/notification-sounds`, { headers: bearer }),
    ]).then(([s, snds]) => {
      setTerms(s.terms_and_conditions ?? '');
      setTemplates(s.whatsapp_templates ?? { approved: '', rejected: '', modified: '' });
      setBookingWaTemplate(s.whatsapp_booking_template || DEFAULT_BOOKING_WA_TEMPLATE);
      setTaxEnabled(s.tax_enabled !== false);
      setGstPercent(Number(s.gst_percent ?? 5));
      setCheckinTime(s.default_checkin_time ?? '14:00');
      setCheckoutTime(s.default_checkout_time ?? '11:00');
      setActiveSoundId(s.notification_sound_id ?? null);
      setBranding({
        org_name: s.org_name ?? '',
        org_address: s.org_address ?? '',
        org_gstin: s.org_gstin ?? '',
        org_phone: s.org_phone ?? '',
        org_email: s.org_email ?? '',
        invoice_prefix: s.invoice_prefix ?? '',
        org_logo_url: s.org_logo_url ?? '',
      });
      setDailyReport({
        enabled: s.daily_report_enabled === true,
        time: s.daily_report_time ?? '20:00',
        recipient: s.daily_report_recipient ?? '',
      });
      setBhojan({
        breakfast_time: s.bhojan_breakfast_time ?? '07:30',
        breakfast_end: s.bhojan_breakfast_end ?? '09:30',
        lunch_time: s.bhojan_lunch_time ?? '11:30',
        lunch_end: s.bhojan_lunch_end ?? '14:00',
        dinner_time: s.bhojan_dinner_time ?? '19:30',
        dinner_end: s.bhojan_dinner_end ?? '21:30',
        email: s.bhojanshala_email ?? '',
        mobile: s.bhojanshala_mobile ?? '',
        report_enabled: s.bhojan_report_enabled === true,
        report_time: s.bhojan_report_time ?? '06:30',
      });
      setReceptionApproveOnBehalf(s.reception_approve_on_behalf === true);
      setScreensaverMinutes(Number(s.screensaver_idle_minutes ?? 5));
      setTelegram({
        swamiChatIds: s.telegram_swami_chat_ids ?? '',
        bhojanChatIds: s.telegram_bhojan_chat_ids ?? '',
        dailyEnabled: s.telegram_daily_report_enabled === true,
        dailyTime: s.telegram_daily_report_time ?? '21:00',
        bhojanEnabled: s.telegram_bhojan_report_enabled === true,
        bhojanTime: s.telegram_bhojan_report_time ?? '07:00',
      });
      if (s.booking_form_config && typeof s.booking_form_config === 'object') {
        setFormConfig({
          walkin: { ...DEFAULT_FORM_CONFIG.walkin, ...(s.booking_form_config.walkin || {}) },
          online: { ...DEFAULT_FORM_CONFIG.online, ...(s.booking_form_config.online || {}) },
        });
      }
      setSounds(snds);
      setLoading(false);
    });
  }, [apiBaseUrl, token]);

  const save = async () => {
    setSaving(true);
    setSaved(false);
    try {
      await fetch(`${apiBaseUrl}/settings`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          terms_and_conditions: terms,
          whatsapp_templates: templates,
          whatsapp_booking_template: bookingWaTemplate,
          tax_enabled: taxEnabled,
          gst_percent: gstPercent,
          default_checkin_time: checkinTime,
          default_checkout_time: checkoutTime,
          notification_sound_id: activeSoundId,
          org_name: branding.org_name,
          org_address: branding.org_address,
          org_gstin: branding.org_gstin,
          org_phone: branding.org_phone,
          org_email: branding.org_email,
          invoice_prefix: branding.invoice_prefix,
          org_logo_url: branding.org_logo_url,
          daily_report_enabled: dailyReport.enabled,
          daily_report_time: dailyReport.time,
          daily_report_recipient: dailyReport.recipient,
          bhojan_breakfast_time: bhojan.breakfast_time,
          bhojan_breakfast_end: bhojan.breakfast_end,
          bhojan_lunch_time: bhojan.lunch_time,
          bhojan_lunch_end: bhojan.lunch_end,
          bhojan_dinner_time: bhojan.dinner_time,
          bhojan_dinner_end: bhojan.dinner_end,
          bhojanshala_email: bhojan.email,
          bhojanshala_mobile: bhojan.mobile,
          bhojan_report_enabled: bhojan.report_enabled,
          bhojan_report_time: bhojan.report_time,
          reception_approve_on_behalf: receptionApproveOnBehalf,
          screensaver_idle_minutes: Math.max(0, Number(screensaverMinutes) || 0),
          booking_form_config: formConfig,
          telegram_swami_chat_ids: telegram.swamiChatIds,
          telegram_bhojan_chat_ids: telegram.bhojanChatIds,
          telegram_daily_report_enabled: telegram.dailyEnabled,
          telegram_daily_report_time: telegram.dailyTime,
          telegram_bhojan_report_enabled: telegram.bhojanEnabled,
          telegram_bhojan_report_time: telegram.bhojanTime,
        }),
      });
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  const uploadSound = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSound(true);
    const fd = new FormData();
    fd.append('sound', file);
    fd.append('label', file.name.replace(/\.[^.]+$/, ''));
    const res = await fetch(`${apiBaseUrl}/settings/notification-sound`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    if (res.ok) {
      const newSound = await res.json();
      setSounds((prev) => [newSound, ...prev]);
      setActiveSoundId(newSound.id);
    }
    setUploadingSound(false);
    e.target.value = '';
  };

  const previewSound = (filename) => {
    const audio = new Audio(`${apiBaseUrl.replace('/api', '')}/uploads/sounds/${filename}`);
    audio.play().catch(() => {});
  };

  const uploadLogo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    const fd = new FormData();
    fd.append('logo', file);
    const res = await fetch(`${apiBaseUrl}/settings/branding-logo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    if (res.ok) {
      const { org_logo_url } = await res.json();
      setBranding((prev) => ({ ...prev, org_logo_url }));
    }
    setUploadingLogo(false);
    e.target.value = '';
  };

  const sendTestEmail = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch(`${apiBaseUrl}/reports/daily-email/test`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(dailyReport.recipient ? { to: dailyReport.recipient } : {}),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.sent) {
        setTestResult({ ok: true, message: `Sent to ${body.to}.` });
      } else {
        setTestResult({ ok: false, message: body.message || body.error || 'Could not send the test email.' });
      }
    } catch {
      setTestResult({ ok: false, message: 'Could not reach the server to send the test email.' });
    } finally {
      setTesting(false);
    }
  };

  const logoSrc = branding.org_logo_url
    ? (/^https?:\/\//i.test(branding.org_logo_url)
        ? branding.org_logo_url
        : `${apiBaseUrl.replace('/api', '')}${branding.org_logo_url}`)
    : null;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-[#2B1610]/40">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <Percent className="w-4 h-4 text-[#B8792F]" /> Tax (GST)
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-3">
          Applies to every booking's final amount at approval, check-in billing edits, and
          payment calculations across the whole system.
        </p>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={taxEnabled}
              onChange={(e) => setTaxEnabled(e.target.checked)}
              className="accent-[#B8792F]"
            />
            <span className="text-sm text-[#2B1610]/80">Charge tax on bookings</span>
          </label>
          {taxEnabled && (
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={gstPercent}
                onChange={(e) => setGstPercent(Number(e.target.value))}
                className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm w-20"
              />
              <span className="text-sm text-[#2B1610]/60">% GST</span>
            </div>
          )}
        </div>
      </div>

      {/* Bill / invoice branding — printed on the PDF bill and the daily report */}
      <div>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <Building2 className="w-4 h-4 text-[#B8792F]" /> Bill / invoice details
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-3">
          Shown in the header of the printed and emailed PDF bill. Leave a field blank to omit it.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">Organisation name</label>
            <input
              value={branding.org_name}
              onChange={(e) => setBranding({ ...branding, org_name: e.target.value })}
              placeholder="BAPS Jaipur Utara"
              className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">Address</label>
            <textarea
              value={branding.org_address}
              onChange={(e) => setBranding({ ...branding, org_address: e.target.value })}
              className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full h-16 resize-none"
            />
          </div>
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">GSTIN</label>
            <input
              value={branding.org_gstin}
              onChange={(e) => setBranding({ ...branding, org_gstin: e.target.value })}
              className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full"
            />
          </div>
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">Invoice prefix</label>
            <input
              value={branding.invoice_prefix}
              onChange={(e) => setBranding({ ...branding, invoice_prefix: e.target.value })}
              placeholder="e.g. BAPS/"
              className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full"
            />
          </div>
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">Phone</label>
            <input
              value={branding.org_phone}
              onChange={(e) => setBranding({ ...branding, org_phone: e.target.value })}
              className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full"
            />
          </div>
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">Email</label>
            <input
              value={branding.org_email}
              onChange={(e) => setBranding({ ...branding, org_email: e.target.value })}
              className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full"
            />
          </div>
        </div>
        <div className="mt-3">
          <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1.5">Logo</label>
          <div className="flex items-center gap-4">
            {logoSrc ? (
              <img src={logoSrc} alt="Organisation logo" className="h-16 w-16 object-contain border border-[#2B1610]/15 bg-white" />
            ) : (
              <div className="h-16 w-16 flex items-center justify-center border border-dashed border-[#2B1610]/20 text-[#2B1610]/30">
                <ImageIcon className="w-5 h-5" />
              </div>
            )}
            <input ref={logoFileRef} type="file" accept="image/*" className="hidden" onChange={uploadLogo} />
            <button
              type="button"
              onClick={() => logoFileRef.current?.click()}
              disabled={uploadingLogo}
              className="flex items-center gap-1.5 text-sm text-[#B8792F] hover:underline disabled:opacity-50"
            >
              {uploadingLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {branding.org_logo_url ? 'Replace logo' : 'Upload logo'}
            </button>
          </div>
        </div>
      </div>

      <div>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#B8792F]" /> Check-in &amp; checkout times
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-3">
          Default times used for checkout reminders and overdue calculations.
        </p>
        <div className="flex items-center gap-6">
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">Check-in time</label>
            <input
              type="time"
              value={checkinTime}
              onChange={(e) => setCheckinTime(e.target.value)}
              className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">Checkout time</label>
            <input
              type="time"
              value={checkoutTime}
              onChange={(e) => setCheckoutTime(e.target.value)}
              className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm"
            />
          </div>
        </div>
      </div>

      <div>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <FileText className="w-4 h-4 text-[#B8792F]" /> Terms &amp; conditions popup
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-2">
          Shown to guests before they submit the Customer Portal booking form.
        </p>
        <textarea
          value={terms}
          onChange={(e) => setTerms(e.target.value)}
          className="w-full border border-[#2B1610]/20 bg-white px-3 py-2 text-sm h-24 resize-none"
        />
      </div>

      <div>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <MessageCircleMore className="w-4 h-4 text-[#B8792F]" /> WhatsApp message templates
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-3">
          Supported tags: <code className="bg-[#2B1610]/5 px-1">{'{{name}}'}</code>,{' '}
          <code className="bg-[#2B1610]/5 px-1">{'{{Booking ID}}'}</code>,{' '}
          <code className="bg-[#2B1610]/5 px-1">{'{{Arrival Date}}'}</code>,{' '}
          <code className="bg-[#2B1610]/5 px-1">{'{{Departure Date}}'}</code>,{' '}
          <code className="bg-[#2B1610]/5 px-1">{'{{room}}'}</code>, and{' '}
          <code className="bg-[#2B1610]/5 px-1">{'{{status}}'}</code> — filled in automatically.
        </p>
        <div className="space-y-4">
          {['approved', 'rejected', 'modified'].map((key) => (
            <div key={key}>
              <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">{key}</label>
              <textarea
                value={templates[key] ?? ''}
                onChange={(e) => setTemplates({ ...templates, [key]: e.target.value })}
                className={`w-full border border-[#2B1610]/20 bg-white px-3 py-2 text-sm ${key === 'approved' ? 'h-32' : 'h-16 resize-none'}`}
              />
            </div>
          ))}
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">
              Guest Booking Request Template (1-click copy in Reception Booking tab)
            </label>
            <textarea
              value={bookingWaTemplate}
              onChange={(e) => setBookingWaTemplate(e.target.value)}
              rows={9}
              className="w-full border border-[#2B1610]/20 bg-white px-3 py-2 text-xs font-mono"
            />
          </div>
        </div>
      </div>

      {/* Daily email report to Swami Ji */}
      <div>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <Mail className="w-4 h-4 text-[#B8792F]" /> Daily email report
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-3">
          At the time below, the Reception PC emails a PDF with the day's income, bookings,
          current occupancy, and the next 7 days. SMTP credentials (a free Gmail App Password)
          are set in the PC's <code className="bg-[#2B1610]/5 px-1">.env</code> file — not here —
          and the report stays off until they're configured.
        </p>
        <div className="flex items-center gap-4 mb-3">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={dailyReport.enabled}
              onChange={(e) => setDailyReport({ ...dailyReport, enabled: e.target.checked })}
              className="accent-[#B8792F]"
            />
            <span className="text-sm text-[#2B1610]/80">Send a daily report</span>
          </label>
          <div className="flex items-center gap-1.5">
            <span className="text-sm text-[#2B1610]/60">at</span>
            <input
              type="time"
              value={dailyReport.time}
              onChange={(e) => setDailyReport({ ...dailyReport, time: e.target.value })}
              className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm"
            />
          </div>
        </div>
        <div className="mb-3">
          <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">Recipient email</label>
          <input
            type="email"
            value={dailyReport.recipient}
            onChange={(e) => setDailyReport({ ...dailyReport, recipient: e.target.value })}
            placeholder="Defaults to Swami Ji's account email"
            className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full sm:w-96"
          />
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={sendTestEmail}
            disabled={testing}
            className="flex items-center gap-1.5 border border-[#B8792F] text-[#B8792F] px-4 py-2 text-sm hover:bg-[#B8792F]/10 disabled:opacity-50"
          >
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Send test now
          </button>
          {testResult && (
            <span className={`text-sm ${testResult.ok ? 'text-[#4A6D5C]' : 'text-[#8C3B3B]'}`}>
              {testResult.message}
            </span>
          )}
        </div>
      </div>

      {/* Bhojanshala (dining hall) */}
      <div>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <Soup className="w-4 h-4 text-[#B8792F]" /> Bhojanshala (dining)
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-3">
          The dining-hall head-count view highlights the <em>current</em> meal by the time of
          day using the cut-offs below (Breakfast until the lunch time, Lunch until the dinner
          time, then Dinner). The daily count is emailed to the Bhojanshala; if email isn't set
          up it falls back to a WhatsApp link to the mobile number below.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
          {[
            ['Breakfast', 'breakfast_time', 'breakfast_end'],
            ['Lunch', 'lunch_time', 'lunch_end'],
            ['Dinner', 'dinner_time', 'dinner_end'],
          ].map(([label, startKey, endKey]) => (
            <div key={label} className="border border-[#2B1610]/10 bg-white/40 p-2.5 space-y-2">
              <p className="text-xs font-medium uppercase tracking-wide text-[#2B1610]/70">{label}</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] uppercase tracking-wide text-[#2B1610]/50 block mb-0.5">From</label>
                  <input
                    type="time"
                    value={bhojan[startKey]}
                    onChange={(e) => setBhojan({ ...bhojan, [startKey]: e.target.value })}
                    className="border border-[#2B1610]/20 bg-white px-2 py-1 text-xs w-full"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase tracking-wide text-[#2B1610]/50 block mb-0.5">To</label>
                  <input
                    type="time"
                    value={bhojan[endKey]}
                    onChange={(e) => setBhojan({ ...bhojan, [endKey]: e.target.value })}
                    className="border border-[#2B1610]/20 bg-white px-2 py-1 text-xs w-full"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">Bhojanshala email</label>
            <input
              type="email"
              value={bhojan.email}
              onChange={(e) => setBhojan({ ...bhojan, email: e.target.value })}
              placeholder="kitchen@example.org"
              className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full"
            />
          </div>
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1">WhatsApp fallback mobile</label>
            <input
              type="tel"
              value={bhojan.mobile}
              onChange={(e) => setBhojan({ ...bhojan, mobile: e.target.value })}
              placeholder="10-digit number"
              className="border border-[#2B1610]/20 bg-white px-3 py-2 text-sm w-full"
            />
          </div>
        </div>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={bhojan.report_enabled}
              onChange={(e) => setBhojan({ ...bhojan, report_enabled: e.target.checked })}
              className="accent-[#B8792F]"
            />
            <span className="text-sm text-[#2B1610]/80">Email the day's count automatically</span>
          </label>
          <div className="flex items-center gap-1.5">
            <span className="text-sm text-[#2B1610]/60">at</span>
            <input
              type="time"
              value={bhojan.report_time}
              onChange={(e) => setBhojan({ ...bhojan, report_time: e.target.value })}
              className="border border-[#2B1610]/20 bg-white px-2 py-1.5 text-sm"
            />
          </div>
        </div>
        <p className="text-xs text-[#2B1610]/40 mt-2">
          Uses the same SMTP settings as the daily report (the PC's{' '}
          <code className="bg-[#2B1610]/5 px-1">.env</code>). Reception can also send it on
          demand from the Bhojanshala tab.
        </p>
      </div>

      {/* Reception approve-on-behalf toggle */}
      <div>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#B8792F]" /> Reception approvals
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-3">
          When on, Reception can approve or reject a pending online booking on Swami Ji's
          behalf — recording his phone/WhatsApp decision — with a mandatory note of who
          approved it. Leave off to require Swami Ji to decide every online booking himself.
        </p>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={receptionApproveOnBehalf}
            onChange={(e) => setReceptionApproveOnBehalf(e.target.checked)}
            className="accent-[#B8792F]"
          />
          <span className="text-sm text-[#2B1610]/80">Let Reception approve bookings on behalf of Swami Ji</span>
        </label>
      </div>

      {/* Booking form field rules */}
      <div>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-[#B8792F]" /> Booking form fields
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-3">
          Control which fields are compulsory, optional, or hidden on the Reception walk-in form and the public guest form.
        </p>
        <div className="grid sm:grid-cols-2 gap-4">
          {[
            { channel: 'walkin', title: 'Reception desk (Walk-in)', fields: [
              ['guestCity', 'City / Address'],
              ['santReferenceName', 'Sant reference — name'],
              ['santReferenceMobile', 'Sant reference — number'],
              ['preferredArrivalTime', 'Expected arrival time'],
              ['preferredDepartureTime', 'Expected departure time'],
              ['idDocument', 'Government ID upload'],
            ] },
            { channel: 'online', title: 'Public guest portal (Online)', fields: [
              ['guestCity', 'City / Address'],
              ['santReferenceName', 'Sant reference — name'],
              ['santReferenceMobile', 'Sant reference — number'],
              ['preferredArrivalTime', 'Expected arrival time'],
              ['preferredDepartureTime', 'Expected departure time'],
            ] },
          ].map((group) => (
            <div key={group.channel} className="border border-[#2B1610]/10 p-3 space-y-2 bg-white/40">
              <p className="text-xs font-medium uppercase tracking-wide text-[#2B1610]/70 mb-2">{group.title}</p>
              {group.fields.map(([key, label]) => (
                <div key={key} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#2B1610]/80">{label}</span>
                  <select
                    value={formConfig[group.channel]?.[key] || 'optional'}
                    onChange={(e) => setFormConfig((prev) => ({
                      ...prev,
                      [group.channel]: { ...prev[group.channel], [key]: e.target.value },
                    }))}
                    className="border border-[#2B1610]/20 bg-white px-2 py-1 text-xs"
                  >
                    <option value="required">Required</option>
                    <option value="optional">Optional</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-[#2B1610]/10 pt-6">
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#B8792F]" /> Reception Idle Screensaver
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-3">
          Shows the animated Mandir screensaver in Reception after inactivity without losing typed data. Set to <b>0</b> to disable.
        </p>
        <div className="flex items-center gap-3">
          <input
            type="number"
            min={0}
            max={120}
            value={screensaverMinutes}
            onChange={(e) => setScreensaverMinutes(e.target.value)}
            className="w-24 border border-[#2B1610]/20 bg-white px-3 py-2 text-sm"
          />
          <span className="text-sm text-[#2B1610]/70">minutes (default: 5)</span>
        </div>
      </div>

      <div className="border-t border-[#2B1610]/10 pt-6">
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <Send className="w-4 h-4 text-[#B8792F]" /> Telegram Bot (Swami Ji &amp; Bhojanshala)
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-4">
          Have Swami Ji or the Bhojanshala person send <code>/start</code> to your Telegram bot to get their Chat ID, then paste it below (comma-separated for multiple).
        </p>
        <div className="grid sm:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1.5">Swami Ji Telegram Chat ID(s)</label>
            <input
              value={telegram.swamiChatIds}
              onChange={(e) => setTelegram((p) => ({ ...p, swamiChatIds: e.target.value }))}
              placeholder="e.g. 987654321"
              className="w-full border border-[#2B1610]/20 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs uppercase tracking-wide text-[#2B1610]/50 block mb-1.5">Bhojanshala Telegram Chat ID(s)</label>
            <input
              value={telegram.bhojanChatIds}
              onChange={(e) => setTelegram((p) => ({ ...p, bhojanChatIds: e.target.value }))}
              placeholder="e.g. 123456789"
              className="w-full border border-[#2B1610]/20 bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="border border-[#2B1610]/10 p-3 bg-white/40 space-y-2">
            <label className="flex items-center gap-2 text-sm text-[#2B1610] cursor-pointer">
              <input
                type="checkbox"
                checked={telegram.dailyEnabled}
                onChange={(e) => setTelegram((p) => ({ ...p, dailyEnabled: e.target.checked }))}
                className="accent-[#B8792F]"
              />
              Daily Operations Report to Swami Ji
            </label>
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#2B1610]/50">Time (IST):</span>
              <input
                type="time"
                value={telegram.dailyTime}
                onChange={(e) => setTelegram((p) => ({ ...p, dailyTime: e.target.value }))}
                className="border border-[#2B1610]/20 bg-white px-2.5 py-1 text-sm"
              />
            </div>
          </div>
          <div className="border border-[#2B1610]/10 p-3 bg-white/40 space-y-2">
            <label className="flex items-center gap-2 text-sm text-[#2B1610] cursor-pointer">
              <input
                type="checkbox"
                checked={telegram.bhojanEnabled}
                onChange={(e) => setTelegram((p) => ({ ...p, bhojanEnabled: e.target.checked }))}
                className="accent-[#B8792F]"
              />
              Daily Meal Count to Bhojanshala
            </label>
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#2B1610]/50">Time (IST):</span>
              <input
                type="time"
                value={telegram.bhojanTime}
                onChange={(e) => setTelegram((p) => ({ ...p, bhojanTime: e.target.value }))}
                className="border border-[#2B1610]/20 bg-white px-2.5 py-1 text-sm"
              />
            </div>
          </div>
        </div>
      </div>

      <div>
        <h3 className="font-serif text-lg text-[#2B1610] mb-1 flex items-center gap-2">
          <Music className="w-4 h-4 text-[#B8792F]" /> Notification sound
        </h3>
        <p className="text-xs text-[#2B1610]/50 mb-3">
          Played at Reception when a checkout reminder fires. Upload an MP3 (max 5 MB).
        </p>
        <div className="space-y-2 mb-3">
          {sounds.length === 0 && <p className="text-xs text-[#2B1610]/40">No sounds uploaded yet.</p>}
          {sounds.map((s) => (
            <div key={s.id} className="flex items-center gap-3">
              <input
                type="radio"
                name="activeSound"
                value={s.id}
                checked={activeSoundId === s.id}
                onChange={() => setActiveSoundId(s.id)}
                className="accent-[#B8792F]"
              />
              <span className="text-sm text-[#2B1610]/80 flex-1">{s.label}</span>
              <button
                type="button"
                onClick={() => previewSound(s.filename)}
                className="text-[#B8792F] hover:text-[#2B1610] flex items-center gap-1 text-xs"
              >
                <Play className="w-3 h-3" /> Play
              </button>
            </div>
          ))}
        </div>
        <input ref={soundFileRef} type="file" accept=".mp3,audio/*" className="hidden" onChange={uploadSound} />
        <button
          type="button"
          onClick={() => soundFileRef.current?.click()}
          disabled={uploadingSound}
          className="flex items-center gap-1.5 text-sm text-[#B8792F] hover:underline disabled:opacity-50"
        >
          {uploadingSound ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          Upload MP3
        </button>
      </div>

      <button
        onClick={save}
        disabled={saving}
        className="flex items-center gap-2 bg-[#2B1610] text-[#F8F4EC] px-5 py-2.5 text-sm hover:bg-[#3d2118] disabled:opacity-60"
      >
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        {saving ? 'Saving…' : saved ? 'Saved' : 'Save changes'}
      </button>
    </div>
  );
}
