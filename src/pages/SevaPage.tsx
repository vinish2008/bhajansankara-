import React, { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { api } from '../api';
import { UpiQrCard } from '../components/UpiQrCard';
import { t } from '../i18n';
import type { BootstrapData, LangCode } from '../types';

interface SevaPageProps {
  lang: LangCode;
  data: BootstrapData;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const SevaPage: React.FC<SevaPageProps> = ({ lang, data, onBack, onRefresh, onToast }) => {
  const [selectedFund, setSelectedFund] = useState('Annadhanam & Makkal Seva Sangam');
  const [amount, setAmount] = useState<number>(1116);
  const [donorName, setDonorName] = useState('');
  const [donorEmail, setDonorEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [gothram, setGothram] = useState('');
  const [nakshatram, setNakshatram] = useState('');
  const [purpose, setPurpose] = useState('');
  const [upiTxnId, setUpiTxnId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receiptBanner, setReceiptBanner] = useState<{
    sevaCode: string;
    amount: number;
    donorName: string;
    donorEmail: string;
    emailSent: boolean;
    smtpStatus: string;
  } | null>(null);

  const sevaList = Array.isArray(data?.seva_ledger) ? data.seva_ledger : [];
  const sumFor = (cat: string) =>
    sevaList.filter((s) => s.category === cat).reduce((acc, s) => acc + Number(s.amount || 0), 0);

  const funds = [
    {
      name: 'Annadhanam & Makkal Seva Sangam',
      desc: 'Sacred prasadam & Annadhanam offerings during Sampradaya Bhajans, Sastha Preethi & Radha Kalyanam.',
      raised: sumFor('Annadhanam & Makkal Seva Sangam'),
      goal: 50000,
    },
    {
      name: 'Bhajan Instruments Purchase Fund',
      desc: 'Mridangam, Harmonium, Dolki, Chipla, Thalam & Shruti Box support for ensemble & youth learners.',
      raised: sumFor('Bhajan Instruments Purchase Fund'),
      goal: 75000,
    },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    const submittedEmail = donorEmail.trim();
    const submittedName = donorName.trim();
    const submittedAmt = Number(amount);
    const sankalpam = `Gothram: ${gothram || 'Sri Kanchi Gothram'} • Nakshatram: ${
      nakshatram || 'Sarva Nakshatram'
    } • ${purpose || 'Loka Kshema & Sarva Mangalam'}`;
    try {
      const created = await api.createSeva({
        category: selectedFund,
        amount: submittedAmt,
        donor_name: submittedName,
        donor_email: submittedEmail,
        phone,
        sankalpam,
        upi_txn_id: upiTxnId || `UPI-${Date.now().toString().slice(-8)}`,
      });
      setDonorName('');
      setDonorEmail('');
      setPhone('');
      setGothram('');
      setNakshatram('');
      setPurpose('');
      setUpiTxnId('');
      onRefresh().catch(() => {
        // Keep confirmation banner visible even if background refresh times out
      });
      const emailSent = Boolean(created.email?.sent);
      const smtpStatus = created.email?.smtp_status || (submittedEmail ? 'queued' : 'skipped_no_email');
      setReceiptBanner({
        sevaCode: created.seva_code,
        amount: submittedAmt,
        donorName: submittedName,
        donorEmail: submittedEmail,
        emailSent,
        smtpStatus,
      });
      if (emailSent && submittedEmail) {
        onToast(`Seva ${created.seva_code} recorded & Thank-You greeting email sent to ${submittedEmail}!`);
      } else {
        onToast(`Seva ${created.seva_code} recorded in PostgreSQL Ledger!`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to record seva');
    } finally {
      setSubmitting(false);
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
            <h1 className="section-title">{t(lang, 'card5Title')}</h1>
            <p className="section-subtitle">{t(lang, 'sevaSubtitle')}</p>
          </div>
        </div>
      </div>

      <div className="seva-fund-grid">
        {funds.map((f) => {
          const pct = Math.min(100, Math.round((f.raised / f.goal) * 100));
          const isSel = selectedFund === f.name;
          return (
            <div
              key={f.name}
              className={`seva-fund-card ${isSel ? 'selected' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => setSelectedFund(f.name)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setSelectedFund(f.name);
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontFamily: 'var(--font-display)', fontSize: 20 }}>{f.name}</strong>
                {isSel && <span className="status-pill status-pill--green">Selected</span>}
              </div>
              <p style={{ fontSize: 13, color: 'var(--ink-secondary)', margin: '6px 0' }}>{f.desc}</p>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${pct}%` }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, color: 'var(--maroon)' }}>
                <span>₹{f.raised.toLocaleString('en-IN')} contributed</span>
                <span>Goal: ₹{f.goal.toLocaleString('en-IN')}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="slots-layout">
        <div className="surface-card">
          <h2 className="surface-card-title">Sankalpam &amp; Seva Contribution</h2>
          <p className="section-subtitle" style={{ marginBottom: 12 }}>
            Selected Fund: <strong>{selectedFund}</strong>
          </p>

          {receiptBanner && (
            <div className="alert-banner alert-banner--success" style={{ marginBottom: 14 }} role="status">
              <span>🙏</span>
              <div>
                <strong>
                  Namaskaram {receiptBanner.donorName}! Seva {receiptBanner.sevaCode} (₹
                  {receiptBanner.amount.toLocaleString('en-IN')}) recorded.
                </strong>
                <div style={{ fontSize: 12.5, marginTop: 2 }}>
                  {receiptBanner.emailSent && receiptBanner.donorEmail
                    ? `A formal Bhajan Sankara thank-you greeting email has been sent to ${receiptBanner.donorEmail}.`
                    : receiptBanner.donorEmail
                    ? `Recorded in ledger (Email status: ${receiptBanner.smtpStatus}).`
                    : 'Recorded in the Bhajan Sankara Seva ledger with blessings of Sri Kanchi Mahaperiyava.'}
                </div>
              </div>
            </div>
          )}

          <form className="form-grid" onSubmit={handleSubmit}>
            <div className="form-field full">
              <span className="form-label">Select Amount (₹)</span>
              <div className="preset-row">
                {[501, 1116, 2501, 5001].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    className={`filter-pill ${amount === amt ? 'active' : ''}`}
                    onClick={() => setAmount(amt)}
                  >
                    ₹{amt.toLocaleString('en-IN')}
                  </button>
                ))}
              </div>
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="sevaAmt">
                Amount (₹)
              </label>
              <input
                id="sevaAmt"
                type="number"
                min={101}
                className="form-input"
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                required
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="sevaName">
                Devotee Name
              </label>
              <input
                id="sevaName"
                className="form-input"
                value={donorName}
                onChange={(e) => setDonorName(e.target.value)}
                required
                placeholder="e.g. Sri Subramanian"
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="sevaEmail">
                Email Address (for instant Thank-You greeting)
              </label>
              <input
                id="sevaEmail"
                type="email"
                className="form-input"
                value={donorEmail}
                onChange={(e) => setDonorEmail(e.target.value)}
                required
                placeholder="devotee@example.com"
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="sevaPhone">
                Phone / WhatsApp
              </label>
              <input
                id="sevaPhone"
                type="tel"
                className="form-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                placeholder="+91 98400 XXXXX"
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="sevaGothram">
                Gothram
              </label>
              <input
                id="sevaGothram"
                className="form-input"
                value={gothram}
                onChange={(e) => setGothram(e.target.value)}
                placeholder="e.g. Bharadwaja"
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="sevaNakshatram">
                Nakshatram
              </label>
              <input
                id="sevaNakshatram"
                className="form-input"
                value={nakshatram}
                onChange={(e) => setNakshatram(e.target.value)}
                placeholder="e.g. Anusham / Rohini"
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="sevaPurpose">
                Sankalpam Purpose
              </label>
              <input
                id="sevaPurpose"
                className="form-input"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Family Kshemam or Guru Aradhana"
              />
            </div>
            <div className="form-field full">
              <label className="form-label" htmlFor="sevaUpi">
                UPI Transaction Ref (bhajansankara@okaxis)
              </label>
              <input
                id="sevaUpi"
                className="form-input"
                value={upiTxnId}
                onChange={(e) => setUpiTxnId(e.target.value)}
                required
                placeholder="12-digit UPI Ref / UTR"
              />
            </div>
            <div className="form-field full">
              <button type="submit" className="btn-primary" disabled={submitting}>
                {submitting ? 'Recording Seva & Sending Greeting...' : 'Record Seva & Sankalpam'}
              </button>
            </div>
          </form>
        </div>

        <div className="surface-card" style={{ textAlign: 'center' }}>
          <h2 className="surface-card-title">Instant UPI Seva Desk</h2>
          <p className="section-subtitle" style={{ marginBottom: 14 }}>
            Scan with any UPI app to offer Seva directly to Bhajan Sankara
          </p>
          <UpiQrCard />
          <div
            style={{
              marginTop: 12,
              fontSize: 13,
              color: 'var(--ink-secondary)',
              textAlign: 'left',
              background: 'var(--bg-canvas)',
              padding: 12,
              borderRadius: 10,
              border: '1px solid var(--border-subtle)',
            }}
          >
            <strong>UPI ID:</strong> bhajansankara@okaxis
            <br />
            <strong>Selected Seva:</strong> {selectedFund}
          </div>
        </div>
      </div>
    </div>
  );
};
