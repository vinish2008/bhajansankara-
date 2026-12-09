import React, { useState } from 'react';
import { ChevronLeft, Play, X } from 'lucide-react';
import { api, resolveAssetUrl } from '../api';
import { TeamPasscodeGate } from '../components/TeamPasscodeGate';
import { t } from '../i18n';
import type { BootstrapData, GalleryItem, LangCode } from '../types';

interface GalleryPageProps {
  lang: LangCode;
  data: BootstrapData;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const GalleryPage: React.FC<GalleryPageProps> = ({
  lang,
  data,
  onBack,
  onRefresh,
  onToast,
}) => {
  const [pubOpen, setPubOpen] = useState(false);
  const [unlockedCode, setUnlockedCode] = useState<string | null>(null);
  const [activeModalItem, setActiveModalItem] = useState<GalleryItem | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Studio Recording');
  const [location, setLocation] = useState('');
  const [dateLabel, setDateLabel] = useState('Dec 2026 • 18:00');
  const [songs, setSongs] = useState('');
  const [description, setDescription] = useState('');

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockedCode) return;
    try {
      await api.createGallery({
        code: unlockedCode,
        title,
        category,
        location,
        date_label: dateLabel,
        songs,
        description,
      });
      setTitle('');
      setLocation('');
      setSongs('');
      setDescription('');
      setPubOpen(false);
      await onRefresh();
      onToast('Performance uploaded to Studio Gallery!');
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
            <h1 className="section-title">{t(lang, 'card3Title')}</h1>
            <p className="section-subtitle">{t(lang, 'gallerySubtitle')}</p>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}>
        <button type="button" className="btn-navy" onClick={() => setPubOpen((v) => !v)}>
          {pubOpen ? 'Close Team Uploader' : '+ Team Gallery Uploader'}
        </button>
      </div>

      {pubOpen && (
        <TeamPasscodeGate
          title="Team Gallery Uploader"
          unlockedCode={unlockedCode}
          onUnlock={setUnlockedCode}
          onLock={() => setUnlockedCode(null)}
        >
          <form className="form-grid" onSubmit={handleUpload}>
            <div className="form-field">
              <label className="form-label">Recording Title</label>
              <input
                className="form-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="e.g. Margazhi Unchavritti Bhajan"
              />
            </div>
            <div className="form-field">
              <label className="form-label">Category</label>
              <select
                className="form-select"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option>Studio Recording</option>
                <option>Live Performance</option>
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Performance Location</label>
              <input
                className="form-input"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                required
                placeholder="e.g. Mylapore Kapaleeshwarar Tank"
              />
            </div>
            <div className="form-field">
              <label className="form-label">Date &amp; Duration</label>
              <input
                className="form-input"
                value={dateLabel}
                onChange={(e) => setDateLabel(e.target.value)}
              />
            </div>
            <div className="form-field full">
              <label className="form-label">Songs Performed</label>
              <input
                className="form-input"
                value={songs}
                onChange={(e) => setSongs(e.target.value)}
                required
                placeholder="Ganesha Saranam, Jaya Jaya Sankara, Mangalam"
              />
            </div>
            <div className="form-field full">
              <label className="form-label">Ragam &amp; Ensemble Note</label>
              <input
                className="form-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Nattai & Kalyani — Vocal + Mridangam"
              />
            </div>
            <div className="form-field full">
              <button type="submit" className="btn-primary">
                Upload to Gallery
              </button>
            </div>
          </form>
        </TeamPasscodeGate>
      )}

      <div className="cards-stack">
        {(Array.isArray(data?.gallery) ? data.gallery : []).map((item) => (
          <article key={item.id} className="gallery-card">
            <div className="gallery-thumb-wrap">
              <img src={resolveAssetUrl(item.image_url)} alt={item.title} loading="lazy" />
              <button
                type="button"
                className="gallery-play-btn"
                onClick={() => setActiveModalItem(item)}
                aria-label={`Play ${item.title}`}
              >
                <span className="play-circle">
                  <Play size={22} fill="currentColor" />
                </span>
              </button>
            </div>
            <div className="gallery-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                <span className="status-pill status-pill--navy">{item.category}</span>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-muted)' }}>
                  {item.date_label}
                </span>
              </div>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 20, margin: '0 0 5px' }}>
                {item.title}
              </h3>
              <div style={{ fontSize: 12.5, color: 'var(--maroon)', fontWeight: 600, marginBottom: 8 }}>
                📍 {item.location}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginBottom: 10 }}>
                <strong>Songs:</strong> {item.songs}
              </div>
              <button type="button" className="btn-outline" onClick={() => setActiveModalItem(item)}>
                ▶ Open Playback Modal
              </button>
            </div>
          </article>
        ))}
      </div>

      {activeModalItem && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveModalItem(null);
          }}
        >
          <div className="modal-dialog">
            <div className="modal-header">
              <div>
                <span className="status-pill status-pill--navy">
                  {activeModalItem.category} • {activeModalItem.date_label}
                </span>
                <h3 className="surface-card-title" style={{ marginTop: 6 }}>
                  {activeModalItem.title}
                </h3>
              </div>
              <button
                type="button"
                className="btn-back"
                onClick={() => setActiveModalItem(null)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-stage">
              <img src={resolveAssetUrl(activeModalItem.image_url)} alt="" />
              <div className="modal-stage-overlay">
                <div style={{ fontSize: 13, fontWeight: 700, color: '#F4C97A' }}>
                  📍 {activeModalItem.location}
                </div>
                <div style={{ fontSize: 13, marginTop: 4 }}>{activeModalItem.description}</div>
              </div>
            </div>
            <div
              style={{
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 12,
                padding: 12,
                marginBottom: 12,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--maroon)', marginBottom: 6 }}>
                Audio / Concert Stage Preview
              </div>
              <audio
                controls
                autoPlay
                style={{ width: '100%' }}
                src={resolveAssetUrl(activeModalItem.video_url, './assets/bgm.mp3')}
              />
            </div>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                Songs / Keerthanams Performed
              </div>
              <div className="filter-pills" style={{ marginBottom: 0 }}>
                {(activeModalItem.songs || '')
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .map((s) => (
                    <span key={s} className="filter-pill">
                      {s}
                    </span>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
