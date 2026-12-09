import React, { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { api } from '../api';
import { TeamPasscodeGate } from '../components/TeamPasscodeGate';
import { t } from '../i18n';
import type { BootstrapData, LangCode } from '../types';

interface LyricsPageProps {
  lang: LangCode;
  data: BootstrapData;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const LyricsPage: React.FC<LyricsPageProps> = ({ lang, data, onBack, onRefresh, onToast }) => {
  const [langFilter, setLangFilter] = useState('All');
  const [query, setQuery] = useState('');
  const [pubOpen, setPubOpen] = useState(false);
  const [unlockedCode, setUnlockedCode] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [lyricLang, setLyricLang] = useState('Sanskrit');
  const [metadata, setMetadata] = useState('');
  const [lyricsText, setLyricsText] = useState('');

  const langs = ['All', 'Sanskrit', 'Tamil', 'Hindi / Sanskrit', 'Malayalam', 'Kannada'];
  const q = query.trim().toLowerCase();

  const lyricsList = Array.isArray(data?.lyrics) ? data.lyrics : [];
  const filtered = lyricsList.filter((item) => {
    const lm = langFilter === 'All' || item.language === langFilter;
    const qm =
      !q ||
      (item.title || '').toLowerCase().includes(q) ||
      (item.metadata || '').toLowerCase().includes(q) ||
      (item.lyrics_text || '').toLowerCase().includes(q);
    return lm && qm;
  });

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockedCode) return;
    try {
      await api.createLyric({
        code: unlockedCode,
        title,
        language: lyricLang,
        metadata: metadata || 'Sampradaya Bhajan • Adi',
        lyrics_text: lyricsText,
      });
      setTitle('');
      setMetadata('');
      setLyricsText('');
      setPubOpen(false);
      await onRefresh();
      onToast('Bhajan added to Repertoire & Lyrics Vault!');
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
            <h1 className="section-title">{t(lang, 'card4Title')}</h1>
            <p className="section-subtitle">{t(lang, 'lyricsSubtitle')}</p>
          </div>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          gap: 10,
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 12,
        }}
      >
        <input
          className="form-input"
          style={{ maxWidth: 340 }}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search bhajan, ragam, or tradition..."
        />
        <button type="button" className="btn-navy" onClick={() => setPubOpen((v) => !v)}>
          {pubOpen ? 'Close Lyrics Uploader' : '+ Team Lyrics Uploader'}
        </button>
      </div>

      <div className="filter-pills">
        {langs.map((lg) => (
          <button
            key={lg}
            type="button"
            className={`filter-pill ${langFilter === lg ? 'active' : ''}`}
            onClick={() => setLangFilter(lg)}
          >
            {lg}
          </button>
        ))}
      </div>

      {pubOpen && (
        <TeamPasscodeGate
          title="Team Lyrics Uploader"
          unlockedCode={unlockedCode}
          onUnlock={setUnlockedCode}
          onLock={() => setUnlockedCode(null)}
        >
          <form className="form-grid" onSubmit={handleUpload}>
            <div className="form-field">
              <label className="form-label">Bhajan Title</label>
              <input
                className="form-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="e.g. Panduranga Ashtakam"
              />
            </div>
            <div className="form-field">
              <label className="form-label">Language</label>
              <select
                className="form-select"
                value={lyricLang}
                onChange={(e) => setLyricLang(e.target.value)}
              >
                <option>Sanskrit</option>
                <option>Tamil</option>
                <option>Hindi / Sanskrit</option>
                <option>Malayalam</option>
                <option>Kannada</option>
              </select>
            </div>
            <div className="form-field full">
              <label className="form-label">Tradition, Ragam &amp; Talam Metadata</label>
              <input
                className="form-input"
                value={metadata}
                onChange={(e) => setMetadata(e.target.value)}
                placeholder="e.g. Sampradaya Bhajan • Mohanam • Adi"
              />
            </div>
            <div className="form-field full">
              <label className="form-label">Lyrics / Namavali Text</label>
              <textarea
                className="form-textarea"
                rows={4}
                value={lyricsText}
                onChange={(e) => setLyricsText(e.target.value)}
                required
                placeholder="Enter pallavi, charanam, or namavali lines..."
              />
            </div>
            <div className="form-field full">
              <button type="submit" className="btn-primary">
                Add to Lyrics Vault
              </button>
            </div>
          </form>
        </TeamPasscodeGate>
      )}

      <div className="cards-stack">
        {filtered.map((item) => (
          <article key={item.id} className="surface-card" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
              <span className="status-pill status-pill--navy">{item.language}</span>
              <span className="status-pill status-pill--yellow">{item.metadata}</span>
            </div>
            <h3 className="surface-card-title">{item.title}</h3>
            <div className="lyric-text-block">{item.lyrics_text}</div>
          </article>
        ))}
      </div>
    </div>
  );
};
