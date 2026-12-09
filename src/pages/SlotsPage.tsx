import React, { useMemo, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { api, checkClientTimeConflict, formatTime12h } from '../api';
import { UpiQrCard } from '../components/UpiQrCard';
import { t } from '../i18n';
import type { BootstrapData, CalendarSlot, LangCode } from '../types';

interface SlotsPageProps {
  lang: LangCode;
  data: BootstrapData;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const QUICK_SLOTS = ['06:30', '09:00', '16:30', '18:00', '19:30'];

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function getTodayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function getDefaultDateISO() {
  const d = new Date();
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 2);
  return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())}`;
}

export const SlotsPage: React.FC<SlotsPageProps> = ({ lang, data, onBack, onRefresh, onToast }) => {
  const defaultDate = useMemo(() => getDefaultDateISO(), []);
  const [calYear, setCalYear] = useState(() => Number(defaultDate.slice(0, 4)));
  const [calMonth, setCalMonth] = useState(() => Number(defaultDate.slice(5, 7)) - 1);
  const [selectedDate, setSelectedDate] = useState(defaultDate);
  const [selectedTime, setSelectedTime] = useState('18:00');

  const [requesterName, setRequesterName] = useState('');
  const [requesterEmail, setRequesterEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [conceptChoice, setConceptChoice] = useState('Ayyappa Bhajans');
  const [customConcept, setCustomConcept] = useState('');
  const [venue, setVenue] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');

  const [settlementModes, setSettlementModes] = useState<Record<number, string>>({});
  const [settlementRefs, setSettlementRefs] = useState<Record<number, string>>({});

  const todayISO = getTodayISO();

  const safeSlots = useMemo(
    () => (Array.isArray(data?.calendar_slots) ? data.calendar_slots : []),
    [data?.calendar_slots]
  );

  const safePublicRequests = Array.isArray(data?.public_requests) ? data.public_requests : [];

  const slotsByDate = useMemo(() => {
    const map: Record<string, CalendarSlot[]> = {};
    for (const s of safeSlots) {
      if (!map[s.slot_date]) map[s.slot_date] = [];
      map[s.slot_date].push(s);
    }
    return map;
  }, [safeSlots]);

  const conflict = useMemo(
    () => checkClientTimeConflict(safeSlots, selectedDate, selectedTime),
    [safeSlots, selectedDate, selectedTime]
  );

  const firstDayWeekday = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

  const getDayColorStatus = (iso: string): 'free' | 'moderate' | 'booked' => {
    const list = slotsByDate[iso] || [];
    if (list.some((s) => s.status === 'confirmed')) return 'booked'; // Red = Booked / Confirmed
    if (list.some((s) => s.status === 'pending')) return 'moderate'; // Yellow = Pending Approval
    return 'free'; // Green = Available
  };

  const selSlots = slotsByDate[selectedDate] || [];
  const selStatus = getDayColorStatus(selectedDate);

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError('');
    setSubmitting(true);
    const resolvedConcept =
      conceptChoice === 'Other' ? customConcept.trim() || 'Sampradaya Bhajan' : conceptChoice;
    try {
      const created = await api.createRequest({
        requester_name: requesterName,
        requester_email: requesterEmail,
        phone,
        concept_title: resolvedConcept,
        slot_date: selectedDate,
        slot_time: selectedTime,
        venue: venue.trim() || 'To be finalized',
        notes,
      });
      setRequesterName('');
      setRequesterEmail('');
      setPhone('');
      setCustomConcept('');
      setVenue('');
      setNotes('');
      await onRefresh();
      onToast(`Request ${created.request_code} submitted (Pending Approval • Slot marked Yellow).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit request';
      setServerError(msg);
      onToast(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSettle = async (reqId: number, e: React.FormEvent) => {
    e.preventDefault();
    const mode = settlementModes[reqId] || 'UPI / QR';
    const ref = settlementRefs[reqId] || '';
    try {
      await api.completePayment(reqId, mode, ref);
      await onRefresh();
      onToast(`Payment confirmed via ${mode}!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Settlement failed');
    }
  };

  return (
    <div className="view-panel">
      <div className="subpage-header">
        <div className="subpage-title-group">
          <button type="button" className="btn-back" onClick={onBack} aria-label="Back to Home">
            <ChevronLeft size={18} />
          </button>
          <div>
            <h1 className="section-title">{t(lang, 'card1Title')}</h1>
            <p className="section-subtitle">{t(lang, 'calSubtitle')}</p>
          </div>
        </div>
      </div>

      <div className="slots-layout">
        {/* Calendar */}
        <div className="surface-card">
          <div className="cal-header">
            <button
              type="button"
              className="btn-outline"
              aria-label="Previous Month"
              onClick={() => {
                if (calMonth === 0) {
                  setCalMonth(11);
                  setCalYear((y) => y - 1);
                } else {
                  setCalMonth((m) => m - 1);
                }
              }}
            >
              ‹
            </button>
            <h2 className="cal-month-title">
              {MONTHS[calMonth]} {calYear}
            </h2>
            <button
              type="button"
              className="btn-outline"
              aria-label="Next Month"
              onClick={() => {
                if (calMonth === 11) {
                  setCalMonth(0);
                  setCalYear((y) => y + 1);
                } else {
                  setCalMonth((m) => m + 1);
                }
              }}
            >
              ›
            </button>
          </div>

          <div className="cal-legend">
            <span className="cal-legend-item">
              <span className="dot dot--green" /> {t(lang, 'statusFree')}
            </span>
            <span className="cal-legend-item">
              <span className="dot dot--yellow" /> {t(lang, 'statusModerate')}
            </span>
            <span className="cal-legend-item">
              <span className="dot dot--red" /> {t(lang, 'statusBooked')}
            </span>
          </div>

          <div className="cal-weekdays">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="cal-weekday">
                {d}
              </div>
            ))}
          </div>

          <div className="cal-days">
            {Array.from({ length: firstDayWeekday }).map((_, idx) => (
              <div key={`empty-${idx}`} className="cal-day empty" aria-hidden="true" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const iso = `${calYear}-${pad2(calMonth + 1)}-${pad2(day)}`;
              const status = getDayColorStatus(iso);
              const isPast = iso < todayISO;
              const isSelected = iso === selectedDate;
              return (
                <button
                  key={iso}
                  type="button"
                  className={`cal-day ${status} ${isPast ? 'past' : ''} ${isSelected ? 'selected' : ''}`}
                  onClick={() => setSelectedDate(iso)}
                >
                  <span>{day}</span>
                  <span className="cal-day-sub">
                    {status === 'free' ? 'Free' : status === 'moderate' ? 'Pending' : 'Booked'}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong>Selected Date: {selectedDate}</strong>
              <span
                className={`status-pill ${
                  selStatus === 'free'
                    ? 'status-pill--green'
                    : selStatus === 'moderate'
                    ? 'status-pill--yellow'
                    : 'status-pill--red'
                }`}
              >
                {selStatus === 'free'
                  ? t(lang, 'statusFree')
                  : selStatus === 'moderate'
                  ? t(lang, 'statusModerate')
                  : t(lang, 'statusBooked')}
              </span>
            </div>
            <div className="slot-chip-list">
              {selSlots.length ? (
                selSlots.map((s) => (
                  <div key={s.id} className="slot-existing-item">
                    <strong>
                      {formatTime12h(s.slot_time)} ({s.slot_time}) —{' '}
                      {s.status === 'confirmed' ? t(lang, 'statusBooked') : t(lang, 'statusModerate')}
                    </strong>
                    <div style={{ color: 'var(--ink-muted)', fontSize: 12 }}>
                      ±3h conflict guard active around {s.slot_time}
                    </div>
                  </div>
                ))
              ) : (
                <div className="alert-banner alert-banner--success" style={{ margin: 0 }}>
                  <span>✓</span>
                  <span>All time slots are available on {selectedDate}.</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* User Request Application Form */}
        <div className="surface-card">
          <span className="status-pill status-pill--navy">{t(lang, 'stage1Badge')}</span>
          <h2 className="surface-card-title" style={{ marginTop: 8 }}>
            {t(lang, 'formHeading')}
          </h2>
          <p className="section-subtitle" style={{ marginBottom: 12 }}>
            {t(lang, 'formSubheading')}
          </p>

          {(conflict.conflict || serverError) && (
            <div id="conflictAlert" className="alert-banner alert-banner--error" role="alert">
              <span>⚠</span>
              <span>{serverError || conflict.reason}</span>
            </div>
          )}

          {!conflict.conflict && !serverError && (
            <div className="alert-banner alert-banner--info">
              <span>🛡</span>
              <span>
                <strong>±3h Buffer Clear:</strong> {selectedTime} ({formatTime12h(selectedTime)}) on{' '}
                {selectedDate} is open.
              </span>
            </div>
          )}

          <form className="form-grid" onSubmit={handleSubmitRequest}>
            <div className="form-field">
              <label className="form-label" htmlFor="reqName">
                {t(lang, 'formName')}
              </label>
              <input
                id="reqName"
                className="form-input"
                value={requesterName}
                onChange={(e) => setRequesterName(e.target.value)}
                placeholder="e.g. Sri Venkatraman"
                required
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="reqEmail">
                {t(lang, 'formEmail')}
              </label>
              <input
                id="reqEmail"
                type="email"
                className="form-input"
                value={requesterEmail}
                onChange={(e) => setRequesterEmail(e.target.value)}
                placeholder="devotee@example.com"
                required
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="reqConcept">
                {t(lang, 'formConcept')}
              </label>
              <select
                id="reqConcept"
                className="form-select"
                value={conceptChoice}
                onChange={(e) => setConceptChoice(e.target.value)}
              >
                <option value="Ayyappa Bhajans">Ayyappa Bhajans</option>
                <option value="Sastha Kalyanam">Sastha Kalyanam</option>
                <option value="Sampradaya Bhajans">Sampradaya Bhajans</option>
                <option value="Radha Kalyanam">Radha Kalyanam</option>
                <option value="Sabha / Temple Concert">Sabha / Temple Concert</option>
                <option value="Other">Other (Specify Concept)</option>
              </select>
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="reqPhone">
                {t(lang, 'formPhone')}
              </label>
              <input
                id="reqPhone"
                type="tel"
                className="form-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98400 XXXXX"
              />
            </div>

            {conceptChoice === 'Other' && (
              <div className="form-field full">
                <label className="form-label" htmlFor="reqCustomConcept">
                  Specify Program / Concept
                </label>
                <input
                  id="reqCustomConcept"
                  className="form-input"
                  value={customConcept}
                  onChange={(e) => setCustomConcept(e.target.value)}
                  placeholder="e.g. Guru Aradhana Nama Sankirtanam"
                  required
                />
              </div>
            )}

            <div className="form-field">
              <label className="form-label" htmlFor="reqDate">
                {t(lang, 'formDate')}
              </label>
              <input
                id="reqDate"
                type="date"
                className="form-input"
                value={selectedDate}
                onChange={(e) => {
                  const v = e.target.value;
                  setSelectedDate(v);
                  const [y, m] = v.split('-').map(Number);
                  if (y && m) {
                    setCalYear(y);
                    setCalMonth(m - 1);
                  }
                }}
                required
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="reqTime">
                {t(lang, 'formTime')}
              </label>
              <input
                id="reqTime"
                type="time"
                className="form-input"
                value={selectedTime}
                onChange={(e) => {
                  setServerError('');
                  setSelectedTime(e.target.value);
                }}
                required
              />
            </div>
            <div className="form-field full">
              <span className="form-label">Quick Preferred Slots</span>
              <div className="filter-pills" style={{ marginBottom: 0 }}>
                {QUICK_SLOTS.map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    className={`filter-pill ${selectedTime === slot ? 'active' : ''}`}
                    onClick={() => {
                      setServerError('');
                      setSelectedTime(slot);
                    }}
                  >
                    {formatTime12h(slot)}
                  </button>
                ))}
              </div>
            </div>
            <div className="form-field full">
              <label className="form-label" htmlFor="reqVenue">
                {t(lang, 'formVenue')}
              </label>
              <input
                id="reqVenue"
                className="form-input"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="Mandapam / Temple / Residence address"
                required
              />
            </div>
            <div className="form-field full">
              <label className="form-label" htmlFor="reqNotes">
                {t(lang, 'formNotes')}
              </label>
              <textarea
                id="reqNotes"
                className="form-textarea"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Gathering details, Unchavritti or Dolotsavam notes"
              />
            </div>
            <div className="form-field full">
              <button type="submit" className="btn-primary" disabled={conflict.conflict || submitting}>
                {submitting ? 'Submitting...' : t(lang, 'formSubmit')}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* User Status & Unlocked Post-Approval Payment Tracker */}
      <section style={{ marginTop: 20 }}>
        <h2 className="section-title" style={{ marginBottom: 10 }}>
          {t(lang, 'trackerHeading')}
        </h2>
        {safePublicRequests.map((req) => {
          const activeMode = settlementModes[req.id] || 'UPI / QR';
          return (
            <div key={req.id} className="surface-card" style={{ marginBottom: 12 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                  alignItems: 'center',
                }}
              >
                <div>
                  <strong style={{ fontSize: 15 }}>{req.concept_title}</strong>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    {req.request_code} • {req.slot_date} at {formatTime12h(req.slot_time)} ({req.slot_time})
                  </div>
                </div>
                {req.status === 'pending' && (
                  <span className="status-pill status-pill--yellow">
                    Pending Administrator Approval (₹0 Due)
                  </span>
                )}
                {req.status === 'approved' && (
                  <span className="status-pill status-pill--green">{t(lang, 'stage2Badge')}</span>
                )}
                {req.status === 'confirmed' && (
                  <span className="status-pill status-pill--navy">
                    Confirmed ({req.payment_mode || 'Settled'})
                  </span>
                )}
                {req.status === 'rejected' && (
                  <span className="status-pill status-pill--red">Declined</span>
                )}
              </div>

              <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 8 }}>
                <strong>Requester:</strong> {req.requester_name} • <strong>Venue:</strong> {req.venue}
                {req.admin_note && (
                  <div style={{ marginTop: 4, color: 'var(--maroon)', fontWeight: 600 }}>
                    Administrator Note: {req.admin_note}
                  </div>
                )}
              </div>

              {req.payment_unlocked && !req.paid && req.status === 'approved' && (
                <div className="settlement-box">
                  <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--green-ink)' }}>
                    ✓ Request Approved! Complete Your Settlement Mode Below:
                  </div>
                  <div className="settlement-modes">
                    {['UPI / QR', 'Bank NEFT', 'At-Venue'].map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`mode-btn ${activeMode === m ? 'active' : ''}`}
                        onClick={() => setSettlementModes((prev) => ({ ...prev, [req.id]: m }))}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <div
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 10,
                      padding: 12,
                      marginBottom: 10,
                    }}
                  >
                    {activeMode === 'UPI / QR' && (
                      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                        <UpiQrCard />
                        <div style={{ fontSize: 13, flex: 1, minWidth: 190 }}>
                          <strong>UPI ID:</strong> bhajansankara@okaxis
                          <br />
                          <strong>Payee:</strong> Bhajan Sankara Trust
                        </div>
                      </div>
                    )}
                    {activeMode === 'Bank NEFT' && (
                      <div style={{ fontSize: 13 }}>
                        <strong>Account Name:</strong> Bhajan Sankara Cultural Collective
                        <br />
                        <strong>Account No:</strong> 50100482910441 • <strong>IFSC:</strong> HDFC0000141
                      </div>
                    )}
                    {activeMode === 'At-Venue' && (
                      <div style={{ fontSize: 13 }}>
                        <strong>At-Venue Settlement:</strong> Present Dakshina to the Bhagavathar lead on{' '}
                        {req.slot_date}.
                      </div>
                    )}
                  </div>
                  <form
                    onSubmit={(e) => handleSettle(req.id, e)}
                    style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
                  >
                    <input
                      className="form-input"
                      style={{ flex: 1, minWidth: 180 }}
                      value={settlementRefs[req.id] || ''}
                      onChange={(e) => setSettlementRefs((prev) => ({ ...prev, [req.id]: e.target.value }))}
                      placeholder={activeMode === 'At-Venue' ? 'Optional note' : 'Enter UPI UTR / NEFT Ref'}
                    />
                    <button type="submit" className="btn-primary">
                      Confirm {activeMode}
                    </button>
                  </form>
                </div>
              )}

              {req.paid && (
                <div className="alert-banner alert-banner--success" style={{ marginTop: 10, marginBottom: 0 }}>
                  <span>✓</span>
                  <span>
                    <strong>Confirmed &amp; Settled:</strong> {req.payment_mode} • Ref:{' '}
                    {req.payment_ref || 'Recorded'}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
};
