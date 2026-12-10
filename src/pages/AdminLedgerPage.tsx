import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, Download, Lock, Mail, ShieldCheck } from 'lucide-react';
import { api, formatTime12h } from '../api';
import { t } from '../i18n';
import type { AdminSnapshot, LangCode } from '../types';

interface AdminLedgerPageProps {
  lang: LangCode;
  onBack: () => void;
  onRefreshPublic: () => Promise<void>;
  onToast: (msg: string) => void;
}

const SESSION_KEY = 'bhajansankara_admin_bearer';

export const AdminLedgerPage: React.FC<AdminLedgerPageProps> = ({
  lang,
  onBack,
  onRefreshPublic,
  onToast,
}) => {
  const [token, setToken] = useState<string>(() => sessionStorage.getItem(SESSION_KEY) || '');
  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [snapshot, setSnapshot] = useState<AdminSnapshot | null>(null);
  const [adminNotes, setAdminNotes] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [lastSmtpBanner, setLastSmtpBanner] = useState<{
    headline: string;
    email: string;
    status: string;
    detail: string;
  } | null>(null);

  const loadSnapshot = useCallback(
    async (bearer: string) => {
      try {
        const snap = await api.getAdminSnapshot(bearer);
        setSnapshot(snap);
      } catch {
        sessionStorage.removeItem(SESSION_KEY);
        setToken('');
        setSnapshot(null);
      }
    },
    []
  );

  useEffect(() => {
    if (token) {
      loadSnapshot(token);
    }
  }, [token, loadSnapshot]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setLoggingIn(true);
    try {
      const res = await api.adminLogin(pinInput);
      sessionStorage.setItem(SESSION_KEY, res.token);
      setToken(res.token);
      setPinInput('');
      onToast('Administrator Portal unlocked.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Incorrect code');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    if (token) {
      await api.adminLogout(token).catch(() => {});
    }
    sessionStorage.removeItem(SESSION_KEY);
    setToken('');
    setSnapshot(null);
  };

  if (!token || !snapshot) {
    return (
      <div className="view-panel">
        <div className="subpage-header">
          <div className="subpage-title-group">
            <button type="button" className="btn-back" onClick={onBack} aria-label="Back to Home">
              <ChevronLeft size={18} />
            </button>
            <div>
              <h1 className="section-title">{t(lang, 'adminTitle')}</h1>
              <p className="section-subtitle">{t(lang, 'adminSubtitle')}</p>
            </div>
          </div>
        </div>

        <div className="surface-card" style={{ maxWidth: 480, margin: '24px auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <span className="pillar-icon">
              <ShieldCheck size={16} />
            </span>
            <h2 className="surface-card-title" style={{ margin: 0 }}>
              {t(lang, 'adminAuthHeading')}
            </h2>
          </div>
          <p className="section-subtitle" style={{ marginBottom: 14 }}>
            {t(lang, 'adminAuthDesc')}
          </p>
          <form onSubmit={handleLogin} className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
            <div className="form-field">
              <label className="form-label" htmlFor="adminPinInput">
                {t(lang, 'adminAuthLabel')}
              </label>
              <input
                id="adminPinInput"
                type="password"
                className="form-input"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Enter secret password code"
                required
              />
            </div>
            {authError && (
              <div className="alert-banner alert-banner--error" style={{ marginBottom: 0 }} role="alert">
                <span>⚠</span>
                <span>{authError}</span>
              </div>
            )}
            <button type="submit" className="btn-primary" disabled={loggingIn}>
              {loggingIn ? 'Verifying...' : t(lang, 'adminAuthBtn')}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const reqList = Array.isArray(snapshot?.requests) ? snapshot.requests : [];
  const emailLogs = Array.isArray(snapshot?.email_logs) ? snapshot.email_logs : [];
  const sevaList = Array.isArray(snapshot?.seva_ledger) ? snapshot.seva_ledger : [];

  const pending = reqList.filter((r) => r.status === 'pending');
  const processed = reqList.filter((r) => r.status !== 'pending');
  const sevaTotal = sevaList.reduce((acc, s) => acc + Number(s.amount || 0), 0);

  const handleApprove = async (reqId: number) => {
    setBusyId(reqId);
    try {
      const note = adminNotes[reqId] || '';
      const res = await api.adminApprove(token, reqId, note);
      await loadSnapshot(token);
      await onRefreshPublic();
      setLastSmtpBanner({
        headline: `${res.request.request_code} Approved • Calendar Marked Red (Confirmed) • Payment Unlocked`,
        email: res.request.requester_email,
        status: res.smtp.smtp_status,
        detail: res.smtp.error_detail,
      });
      const mailNote =
        res.smtp.smtp_status === 'sent'
          ? 'Approval email sent via SMTP!'
          : `Approved! (Email status: ${res.smtp.smtp_status})`;
      onToast(`${res.request.request_code} approved — ${mailNote}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Approval failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (reqId: number) => {
    setBusyId(reqId);
    try {
      const note = adminNotes[reqId] || '';
      const res = await api.adminReject(token, reqId, note);
      await loadSnapshot(token);
      await onRefreshPublic();
      onToast(`${res.request.request_code} declined.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleResendEmail = async (reqId: number) => {
    setBusyId(reqId);
    try {
      const res = await api.resendApprovalEmail(token, reqId);
      await loadSnapshot(token);
      setLastSmtpBanner({
        headline: `${res.request.request_code} — Approval Email Retry`,
        email: res.request.requester_email,
        status: res.smtp.smtp_status,
        detail: res.smtp.error_detail,
      });
      if (res.smtp.sent) {
        onToast(`Approval email resent to ${res.request.requester_email}!`);
      } else {
        onToast(`Resend attempt finished (status: ${res.smtp.smtp_status}).`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to resend approval email');
    } finally {
      setBusyId(null);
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
            <h1 className="section-title">{t(lang, 'adminTitle')}</h1>
            <p className="section-subtitle">
              Authenticated Session • Approve requests, send multipart SMTP emails &amp; export ledger
            </p>
          </div>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
          marginBottom: 14,
        }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <span className="status-pill status-pill--yellow">{pending.length} Pending</span>
          <span className="status-pill status-pill--green">{processed.length} Processed</span>
          <span className="status-pill status-pill--navy">
            ₹{sevaTotal.toLocaleString('en-IN')} Total Seva
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-outline"
            onClick={() => api.exportLedger(token, 'csv').catch(() => onToast('Export failed'))}
          >
            <Download size={15} /> Export CSV
          </button>
          <button
            type="button"
            className="btn-outline"
            onClick={() => api.exportLedger(token, 'json').catch(() => onToast('Export failed'))}
          >
            <Download size={15} /> Export JSON
          </button>
          <button type="button" className="btn-outline" onClick={handleLogout}>
            <Lock size={15} /> {t(lang, 'adminLockBtn')}
          </button>
        </div>
      </div>

      {lastSmtpBanner && (
        <div
          className={`alert-banner ${
            lastSmtpBanner.status === 'sent'
              ? 'alert-banner--success'
              : lastSmtpBanner.status === 'failed'
              ? 'alert-banner--error'
              : 'alert-banner--warn'
          }`}
          role="status"
        >
          <Mail size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>{lastSmtpBanner.headline}</strong>
            <div style={{ fontSize: 12.5, marginTop: 2 }}>
              Recipient: <strong>{lastSmtpBanner.email}</strong> • SMTP Status:{' '}
              <strong>{lastSmtpBanner.status}</strong>
              {lastSmtpBanner.detail ? ` — ${lastSmtpBanner.detail}` : ''}
            </div>
          </div>
        </div>
      )}

      {/* Incoming Pending Requests */}
      <section className="surface-card">
        <h2 className="surface-card-title">{t(lang, 'adminIncoming')}</h2>
        <p className="section-subtitle" style={{ marginBottom: 12 }}>
          Optionally enter a custom <strong>Admin Note</strong> and click <strong>Approve</strong> to mark the calendar slot Red/Confirmed, unlock payment, and send an automated SMTP approval email.
        </p>

        {pending.length ? (
          pending.map((req) => (
            <div
              key={req.id}
              style={{
                border: '1px solid var(--gold-border)',
                borderRadius: 12,
                padding: 14,
                background: 'var(--bg-canvas)',
                marginBottom: 12,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <span className="status-pill status-pill--yellow">
                    {req.request_code} • Pending Approval
                  </span>
                  <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 20, margin: '6px 0 4px' }}>
                    {req.concept_title}
                  </h3>
                  <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
                    📅 <strong>{req.slot_date}</strong> at{' '}
                    <strong>{formatTime12h(req.slot_time)}</strong> ({req.slot_time})
                    <br />
                    👤 {req.requester_name} • ✉ {req.requester_email} • 📞 {req.phone}
                    <br />
                    📍 {req.venue}
                    {req.notes && (
                      <>
                        <br />
                        📝 {req.notes}
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  className="form-input"
                  style={{ flex: 1, minWidth: 220 }}
                  value={adminNotes[req.id] || ''}
                  onChange={(e) => setAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  placeholder="Optional Admin Note (included in approval email)..."
                />
                <button
                  type="button"
                  className="btn-primary"
                  disabled={busyId === req.id}
                  onClick={() => handleApprove(req.id)}
                >
                  {busyId === req.id ? 'Approving...' : t(lang, 'adminApproveBtn')}
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  disabled={busyId === req.id}
                  onClick={() => handleReject(req.id)}
                >
                  {t(lang, 'adminDeclineBtn')}
                </button>
              </div>
            </div>
          ))
        ) : (
          <div className="alert-banner alert-banner--success" style={{ marginBottom: 0 }}>
            <span>✓</span>
            <span>No pending requests right now.</span>
          </div>
        )}
      </section>

      {/* Processed Requests */}
      <section className="surface-card">
        <h2 className="surface-card-title">Approved, Confirmed &amp; Declined Requests</h2>
        {processed.map((req) => (
          <div
            key={req.id}
            style={{
              padding: '10px 0',
              borderBottom: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              alignItems: 'center',
            }}
          >
            <div>
              <strong>{req.concept_title}</strong> — {req.requester_name} ({req.requester_email})
              <br />
              <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                {req.slot_date} at {formatTime12h(req.slot_time)} • {req.venue}
                {req.admin_note ? ` • Note: ${req.admin_note}` : ''}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {req.status === 'approved' && (
                <span className="status-pill status-pill--green">Approved (Payment Unlocked)</span>
              )}
              {req.status === 'confirmed' && (
                <span className="status-pill status-pill--navy">
                  Confirmed ({req.payment_mode}: {req.payment_ref || 'Paid'})
                </span>
              )}
              {req.status === 'rejected' && <span className="status-pill status-pill--red">Declined</span>}
              {(req.status === 'approved' || req.status === 'confirmed') && (
                <button
                  type="button"
                  className="btn-outline"
                  disabled={busyId === req.id}
                  onClick={() => handleResendEmail(req.id)}
                  style={{ padding: '6px 10px', fontSize: 12, minHeight: 34 }}
                >
                  <Mail size={13} /> {busyId === req.id ? 'Sending...' : 'Resend Email'}
                </button>
              )}
            </div>
          </div>
        ))}
      </section>

      {/* Approval Email Logs */}
      <section className="surface-card">
        <h2 className="surface-card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Mail size={18} /> Automated Approval Email Logs
        </h2>
        {emailLogs.length ? (
          emailLogs.map((lg) => (
            <div
              key={lg.id}
              style={{
                padding: '9px 0',
                borderBottom: '1px solid var(--border-subtle)',
                display: 'flex',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <strong>{lg.subject}</strong>
                <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                  To: {lg.recipient_email} {lg.admin_note ? `• Note: ${lg.admin_note}` : ''}
                </div>
                {lg.error_detail && (
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{lg.error_detail}</div>
                )}
              </div>
              <span
                className={`status-pill ${
                  lg.smtp_status === 'sent'
                    ? 'status-pill--green'
                    : lg.smtp_status === 'failed'
                    ? 'status-pill--red'
                    : 'status-pill--yellow'
                }`}
              >
                {lg.smtp_status}
              </span>
            </div>
          ))
        ) : (
          <p className="section-subtitle">No approval emails logged yet.</p>
        )}
      </section>

      {/* Seva Ledger */}
      <section className="surface-card">
        <h2 className="surface-card-title">Annadhanam &amp; Instruments Seva Ledger</h2>
        {sevaList.map((s) => (
          <div
            key={s.id}
            style={{
              padding: '10px 0',
              borderBottom: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong>{s.donor_name}</strong> —{' '}
              <span style={{ color: 'var(--maroon)', fontWeight: 700 }}>
                ₹{Number(s.amount).toLocaleString('en-IN')}
              </span>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{s.category}</div>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                {s.sankalpam} • {s.phone}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--ink-muted)' }}>
              <div>
                <strong>{s.seva_code}</strong>
              </div>
              <div>Ref: {s.upi_txn_id}</div>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
};
