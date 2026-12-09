import React, { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { api } from '../api';
import { TeamPasscodeGate } from '../components/TeamPasscodeGate';
import { t } from '../i18n';
import type { BootstrapData, LangCode } from '../types';

interface EventsPageProps {
  lang: LangCode;
  data: BootstrapData;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const EventsPage: React.FC<EventsPageProps> = ({ lang, data, onBack, onRefresh, onToast }) => {
  const [filter, setFilter] = useState('All');
  const [pubOpen, setPubOpen] = useState(false);
  const [unlockedCode, setUnlockedCode] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [dateLabel, setDateLabel] = useState('');
  const [venue, setVenue] = useState('');
  const [program, setProgram] = useState('Sampradaya Bhajan');
  const [notes, setNotes] = useState('');

  const programs = ['All', 'Sampradaya Bhajan', 'Ayyappa Bhajan', 'Sastha Kalyanam', 'Radha Kalyanam'];
  const eventsList = Array.isArray(data?.events) ? data.events : [];
  const filtered =
    filter === 'All' ? eventsList : eventsList.filter((e) => e.program === filter);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockedCode) return;
    try {
      await api.createEvent({
        code: unlockedCode,
        title,
        event_date_label: dateLabel,
        venue,
        program,
        notes,
      });
      setTitle('');
      setDateLabel('');
      setVenue('');
      setNotes('');
      setPubOpen(false);
      await onRefresh();
      onToast('Confirmed event published to PostgreSQL!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Incorrect code');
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
            <h1 className="section-title">{t(lang, 'card2Title')}</h1>
            <p className="section-subtitle">{t(lang, 'eventsSubtitle')}</p>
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
        <div className="filter-pills" style={{ marginBottom: 0 }}>
          {programs.map((p) => (
            <button
              key={p}
              type="button"
              className={`filter-pill ${filter === p ? 'active' : ''}`}
              onClick={() => setFilter(p)}
            >
              {p}
            </button>
          ))}
        </div>
        <button type="button" className="btn-navy" onClick={() => setPubOpen((v) => !v)}>
          {pubOpen ? 'Close Team Publisher' : '+ Team Publisher'}
        </button>
      </div>

      {pubOpen && (
        <TeamPasscodeGate
          title="Team Event Publisher"
          unlockedCode={unlockedCode}
          onUnlock={setUnlockedCode}
          onLock={() => setUnlockedCode(null)}
        >
          <form className="form-grid" onSubmit={handlePublish}>
            <div className="form-field">
              <label className="form-label">Event Title</label>
              <input
                className="form-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Anusham Guru Bhajan"
                required
              />
            </div>
            <div className="form-field">
              <label className="form-label">Tradition / Program</label>
              <select className="form-select" value={program} onChange={(e) => setProgram(e.target.value)}>
                <option>Sampradaya Bhajan</option>
                <option>Ayyappa Bhajan</option>
                <option>Sastha Kalyanam</option>
                <option>Radha Kalyanam</option>
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Date &amp; Time Label</label>
              <input
                className="form-input"
                value={dateLabel}
                onChange={(e) => setDateLabel(e.target.value)}
                placeholder="e.g. 24 Dec 2026 • 6:30 PM"
                required
              />
            </div>
            <div className="form-field">
              <label className="form-label">Venue Address</label>
              <input
                className="form-input"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="Temple / Sabha Hall, City"
                required
              />
            </div>
            <div className="form-field full">
              <label className="form-label">Notes</label>
              <input
                className="form-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Organizer or special seva notes"
              />
            </div>
            <div className="form-field full">
              <button type="submit" className="btn-primary">
                Publish Confirmed Event
              </button>
            </div>
          </form>
        </TeamPasscodeGate>
      )}

      <div className="cards-stack">
        {filtered.map((evt) => (
          <article key={evt.id} className="event-card">
            <div className="date-box">
              <div className="date-box-month">EVT</div>
              <div className="date-box-day">#{evt.id}</div>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                <span className="status-pill status-pill--navy">{evt.program}</span>
                <span className="status-pill status-pill--green">{evt.event_date_label}</span>
              </div>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 20, margin: '2px 0 4px' }}>
                {evt.title}
              </h3>
              <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>📍 {evt.venue}</div>
              {evt.notes && (
                <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 4 }}>{evt.notes}</div>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
