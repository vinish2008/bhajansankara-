import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  Edit3,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Pin,
  Play,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api, resolveAssetUrl } from '../api';
import { TeamPasscodeGate } from '../components/TeamPasscodeGate';
import { t } from '../i18n';
import type { BootstrapData, GalleryItem, LangCode } from '../types';
import {
  compressImageFile,
  formatBytes,
  isImageFile,
  isVideoFile,
  MAX_VIDEO_BYTES,
} from '../utils/mediaCompression';

interface GalleryPageProps {
  lang: LangCode;
  data: BootstrapData;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

interface QueuedMedia {
  id: string;
  file: File;
  originalBytes: number;
  mediaType: 'photo' | 'video';
  previewUrl: string;
}

const EVENT_CATEGORIES = [
  'Maha Periyava Anusham',
  'Ayyappa Bhajan',
  'Unchavruthi',
  'Radha Kalyanam',
  'Temple Utsavam',
  'Studio Recording',
  'Live Performance',
];

function isRealVideoUrl(url: string | undefined): boolean {
  if (!url) return false;
  return !/\.(mp3|wav|ogg|aac)(\?|$)/i.test(url);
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
  const [adminItems, setAdminItems] = useState<GalleryItem[]>([]);
  const [loadingAdminList, setLoadingAdminList] = useState(false);

  // Public filters & modal state
  const [typeFilter, setTypeFilter] = useState<'All' | 'Photos' | 'Videos'>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [activeModalItem, setActiveModalItem] = useState<GalleryItem | null>(null);

  // Photo lightbox zoom & pinch state
  const [zoom, setZoom] = useState(1);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const lastTapRef = useRef<number>(0);

  // Uploader state
  const [queued, setQueued] = useState<QueuedMedia[]>([]);
  const [fileError, setFileError] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Maha Periyava Anusham');
  const [location, setLocation] = useState('');
  const [dateLabel, setDateLabel] = useState(() => {
    const d = new Date();
    return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  });
  const [songs, setSongs] = useState('');
  const [description, setDescription] = useState('');
  const [isVisible, setIsVisible] = useState(true);
  const [isFeatured, setIsFeatured] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadLabel, setUploadLabel] = useState('');

  // Inline edit state inside admin list
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('Maha Periyava Anusham');
  const [editDate, setEditDate] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [busyItemId, setBusyItemId] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAdminGallery = useCallback(async (code: string) => {
    setLoadingAdminList(true);
    try {
      const res = await api.listGallery({ includeHidden: true, code });
      setAdminItems(Array.isArray(res.gallery) ? res.gallery : []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load gallery settings');
    } finally {
      setLoadingAdminList(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (unlockedCode) {
      loadAdminGallery(unlockedCode);
    } else {
      setAdminItems([]);
    }
  }, [unlockedCode, loadAdminGallery]);

  useEffect(() => {
    return () => {
      for (const q of queued) {
        URL.revokeObjectURL(q.previewUrl);
      }
    };
  }, [queued]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setFileError('');

    const added: QueuedMedia[] = [];
    const errors: string[] = [];

    for (const rawFile of files) {
      const video = isVideoFile(rawFile);
      const image = isImageFile(rawFile);

      if (!video && !image) {
        errors.push(`${rawFile.name}: Unsupported type (use JPG/PNG/WEBP or MP4/MOV/WEBM).`);
        continue;
      }

      if (video && rawFile.size > MAX_VIDEO_BYTES) {
        errors.push(
          `${rawFile.name} (${formatBytes(rawFile.size)}) exceeds the 500 MB video upload limit.`
        );
        continue;
      }

      const processed = image ? await compressImageFile(rawFile) : rawFile;
      if (processed.size > MAX_VIDEO_BYTES) {
        errors.push(`${rawFile.name} exceeds 500 MB limit after compression.`);
        continue;
      }

      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file: processed,
        originalBytes: rawFile.size,
        mediaType: video ? 'video' : 'photo',
        previewUrl: URL.createObjectURL(processed),
      });
    }

    if (errors.length) {
      setFileError(errors.join(' '));
    }
    if (added.length) {
      setQueued((prev) => [...prev, ...added]);
    }
  };

  const removeQueued = (id: string) => {
    setQueued((prev) => {
      const target = prev.find((q) => q.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((q) => q.id !== id);
    });
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockedCode) return;
    if (!queued.length) {
      setFileError('Please select at least one photo or video from your device.');
      return;
    }

    setUploading(true);
    setFileError('');
    setUploadProgress(0);

    try {
      for (let i = 0; i < queued.length; i++) {
        const q = queued[i];
        setUploadLabel(`Uploading ${i + 1} of ${queued.length}: ${q.file.name}`);
        const fd = new FormData();
        fd.append('file', q.file, q.file.name);
        fd.append('code', unlockedCode);
        const itemTitle =
          queued.length === 1 && title.trim()
            ? title.trim()
            : title.trim()
            ? `${title.trim()} (${i + 1})`
            : q.file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        fd.append('title', itemTitle);
        fd.append('category', category);
        fd.append('location', location.trim() || 'Chennai');
        fd.append('date_label', dateLabel.trim() || 'Dec 2026');
        fd.append('songs', songs.trim());
        fd.append('description', description.trim());
        fd.append('is_visible', isVisible ? 'true' : 'false');
        fd.append('is_featured', isFeatured ? 'true' : 'false');
        fd.append('display_order', String(i));

        await api.uploadGalleryMedia(fd, (pct, loaded, total) => {
          const overall = Math.round(((i + pct / 100) / queued.length) * 100);
          setUploadProgress(overall);
          if (typeof loaded === 'number' && typeof total === 'number' && total > 0) {
            setUploadLabel(
              `Uploading ${i + 1} of ${queued.length}: ${q.file.name} (${formatBytes(loaded)} / ${formatBytes(total)})`
            );
          }
        });
      }

      for (const q of queued) URL.revokeObjectURL(q.previewUrl);
      setQueued([]);
      setTitle('');
      setLocation('');
      setSongs('');
      setDescription('');
      setIsVisible(true);
      setIsFeatured(false);
      setUploadProgress(0);
      setUploadLabel('');

      await Promise.all([onRefresh(), loadAdminGallery(unlockedCode)]);
      onToast('Photo/Video uploaded to Studio Gallery!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      setFileError(msg);
      onToast(msg);
    } finally {
      setUploading(false);
    }
  };

  const handleToggleVisibility = async (item: GalleryItem) => {
    if (!unlockedCode) return;
    setBusyItemId(item.id);
    try {
      await api.updateGalleryItem(item.id, {
        code: unlockedCode,
        is_visible: !(item.is_visible ?? true),
      });
      await Promise.all([onRefresh(), loadAdminGallery(unlockedCode)]);
      onToast(item.is_visible ? 'Item hidden from public gallery.' : 'Item published to public gallery.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update visibility');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleToggleFeatured = async (item: GalleryItem) => {
    if (!unlockedCode) return;
    setBusyItemId(item.id);
    try {
      await api.updateGalleryItem(item.id, {
        code: unlockedCode,
        is_featured: !(item.is_featured ?? false),
      });
      await Promise.all([onRefresh(), loadAdminGallery(unlockedCode)]);
      onToast(item.is_featured ? 'Unpinned from featured.' : 'Pinned as Featured!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update featured flag');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleMoveOrder = async (index: number, delta: -1 | 1) => {
    if (!unlockedCode) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= adminItems.length) return;
    const current = adminItems[index];
    const swap = adminItems[targetIdx];
    setBusyItemId(current.id);
    try {
      await api.updateGalleryItem(current.id, {
        code: unlockedCode,
        display_order: targetIdx,
      });
      await api.updateGalleryItem(swap.id, {
        code: unlockedCode,
        display_order: index,
      });
      await Promise.all([onRefresh(), loadAdminGallery(unlockedCode)]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to reorder');
    } finally {
      setBusyItemId(null);
    }
  };

  const startEdit = (item: GalleryItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditCategory(item.category || 'Maha Periyava Anusham');
    setEditDate(item.date_label || '');
    setEditLocation(item.location || '');
    setEditDescription(item.description || '');
  };

  const handleSaveEdit = async (itemId: number) => {
    if (!unlockedCode) return;
    setBusyItemId(itemId);
    try {
      await api.updateGalleryItem(itemId, {
        code: unlockedCode,
        title: editTitle,
        category: editCategory,
        date_label: editDate,
        location: editLocation,
        description: editDescription,
      });
      setEditingId(null);
      await Promise.all([onRefresh(), loadAdminGallery(unlockedCode)]);
      onToast('Gallery details updated!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save edits');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDelete = async (item: GalleryItem) => {
    if (!unlockedCode) return;
    const ok = window.confirm(`Delete "${item.title}" from Studio Gallery permanently?`);
    if (!ok) return;
    setBusyItemId(item.id);
    try {
      await api.deleteGalleryItem(item.id, unlockedCode);
      await Promise.all([onRefresh(), loadAdminGallery(unlockedCode)]);
      onToast('Gallery item deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusyItemId(null);
    }
  };

  // Public gallery filtering & ordering
  const rawGallery = useMemo(
    () => (Array.isArray(data?.gallery) ? data.gallery : []),
    [data?.gallery]
  );

  const visibleGallery = useMemo(() => {
    return rawGallery
      .filter((item) => item.is_visible !== false)
      .sort((a, b) => {
        const featDiff = Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured));
        if (featDiff !== 0) return featDiff;
        const ordDiff = Number(a.display_order || 0) - Number(b.display_order || 0);
        if (ordDiff !== 0) return ordDiff;
        return a.id - b.id;
      });
  }, [rawGallery]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(['All', ...EVENT_CATEGORIES.slice(0, 5)]);
    for (const item of visibleGallery) {
      if (item.category) set.add(item.category);
    }
    return Array.from(set);
  }, [visibleGallery]);

  const filteredGallery = useMemo(() => {
    return visibleGallery.filter((item) => {
      const isVideo = item.media_type === 'video';
      if (typeFilter === 'Photos' && isVideo) return false;
      if (typeFilter === 'Videos' && !isVideo) return false;
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      return true;
    });
  }, [visibleGallery, typeFilter, categoryFilter]);

  const openModal = (item: GalleryItem) => {
    setZoom(1);
    setActiveModalItem(item);
  };

  // Pinch-to-zoom handlers for photo lightbox
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartZoomRef.current = zoom;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        setZoom((z) => (z > 1.2 ? 1 : 2));
      }
      lastTapRef.current = now;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const next = Math.max(1, Math.min(4, pinchStartZoomRef.current * (dist / pinchStartDistRef.current)));
      setZoom(Number(next.toFixed(2)));
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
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

      {/* Team Uploader & Studio Gallery Settings Toggle */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div className="filter-pills" style={{ marginBottom: 0 }}>
          {(['All', 'Photos', 'Videos'] as const).map((tp) => (
            <button
              key={tp}
              type="button"
              className={`filter-pill ${typeFilter === tp ? 'active' : ''}`}
              onClick={() => setTypeFilter(tp)}
            >
              {tp === 'Photos' ? '📷 Photos' : tp === 'Videos' ? '🎬 Videos' : 'All Media'}
            </button>
          ))}
        </div>

        <button type="button" className="btn-navy" onClick={() => setPubOpen((v) => !v)}>
          {pubOpen ? 'Close Studio Admin' : '+ Upload Photo / Video & Settings'}
        </button>
      </div>

      {/* Event Category Filter Pills */}
      <div className="filter-pills">
        {availableCategories.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`filter-pill ${categoryFilter === cat ? 'active' : ''}`}
            onClick={() => setCategoryFilter(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* PIN-Protected Team Gallery Uploader & Studio Gallery Settings */}
      {pubOpen && (
        <TeamPasscodeGate
          title="Studio Gallery Uploader & Settings"
          unlockedCode={unlockedCode}
          onUnlock={setUnlockedCode}
          onLock={() => setUnlockedCode(null)}
        >
          <form className="form-grid" onSubmit={handleUpload}>
            {/* Native Mobile Photo & Video Picker */}
            <div className="form-field full">
              <label className="form-label" htmlFor="galleryFileInput">
                Select Photos (JPG/PNG/WEBP) or Videos (MP4/MOV/WEBM, max 500 MB)
              </label>
              <input
                ref={fileInputRef}
                id="galleryFileInput"
                type="file"
                accept="image/*,video/*"
                multiple
                onChange={handleFilesSelected}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                className="gallery-dropzone-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={20} />
                <span>Tap to Pick Photos / Videos from Phone Gallery or Camera</span>
                <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontWeight: 500 }}>
                  Images auto-compress to 1600px (~82% quality) • Videos up to 500 MB (450 MB+ HD supported)
                </span>
              </button>
            </div>

            {fileError && (
              <div className="form-field full">
                <div className="alert-banner alert-banner--error" style={{ marginBottom: 0 }} role="alert">
                  <span>⚠</span>
                  <span>{fileError}</span>
                </div>
              </div>
            )}

            {queued.length > 0 && (
              <div className="form-field full">
                <div className="gallery-preview-grid">
                  {queued.map((q) => (
                    <div key={q.id} className="gallery-preview-tile">
                      <button
                        type="button"
                        className="gallery-preview-remove"
                        aria-label={`Remove ${q.file.name}`}
                        onClick={() => removeQueued(q.id)}
                      >
                        <X size={14} />
                      </button>
                      {q.mediaType === 'video' ? (
                        <video
                          src={q.previewUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="gallery-preview-media"
                        />
                      ) : (
                        <img
                          src={q.previewUrl}
                          alt={q.file.name}
                          className="gallery-preview-media"
                        />
                      )}
                      <div className="gallery-preview-meta">
                        <span className="status-pill status-pill--navy" style={{ fontSize: 10 }}>
                          {q.mediaType === 'video' ? 'VIDEO' : 'PHOTO'} • {formatBytes(q.file.size)}
                        </span>
                        {q.mediaType === 'photo' && q.file.size < q.originalBytes && (
                          <span style={{ fontSize: 10.5, color: 'var(--green-ink)', fontWeight: 700 }}>
                            Compressed from {formatBytes(q.originalBytes)}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="form-field">
              <label className="form-label" htmlFor="galTitle">
                Title / Event Name
              </label>
              <input
                id="galTitle"
                className="form-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Anusham Guru Vandana"
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="galCategory">
                Event Category Tag
              </label>
              <select
                id="galCategory"
                className="form-select"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {EVENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="galDate">
                Event Date
              </label>
              <input
                id="galDate"
                className="form-input"
                value={dateLabel}
                onChange={(e) => setDateLabel(e.target.value)}
                placeholder="e.g. Dec 2026"
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="galLocation">
                Performance Location
              </label>
              <input
                id="galLocation"
                className="form-input"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Mylapore Kapaleeshwarar Temple"
              />
            </div>

            <div className="form-field full">
              <label className="form-label" htmlFor="galSongs">
                Songs Performed (Optional)
              </label>
              <input
                id="galSongs"
                className="form-input"
                value={songs}
                onChange={(e) => setSongs(e.target.value)}
                placeholder="Ganesha Saranam, Jaya Jaya Sankara, Mangalam"
              />
            </div>

            <div className="form-field full">
              <label className="form-label" htmlFor="galDesc">
                Caption / Description
              </label>
              <textarea
                id="galDesc"
                className="form-textarea"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short devotional caption or ensemble note..."
              />
            </div>

            <div className="form-field full" style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
                <input
                  type="checkbox"
                  checked={isVisible}
                  onChange={(e) => setIsVisible(e.target.checked)}
                />
                Published (Visible to public)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                />
                Pin as Featured at top
              </label>
            </div>

            {uploading && (
              <div className="form-field full">
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--maroon)', marginBottom: 4 }}>
                  {uploadLabel} ({uploadProgress}%)
                </div>
                <div className="progress-track" style={{ margin: 0 }}>
                  <div className="progress-fill" style={{ width: `${uploadProgress}%`, transition: 'width 120ms linear' }} />
                </div>
              </div>
            )}

            <div className="form-field full">
              <button type="submit" className="btn-primary" disabled={uploading || queued.length === 0}>
                <Upload size={16} />
                {uploading ? `Uploading ${uploadProgress}%...` : `Upload ${queued.length || ''} to Studio Gallery`}
              </button>
            </div>
          </form>

          {/* Studio Gallery Visibility, Pinning, Ordering & Edit Controls */}
          <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border-subtle)' }}>
            <h3 className="surface-card-title" style={{ fontSize: 19, marginBottom: 8 }}>
              Studio Gallery Items &amp; Visibility Controls ({adminItems.length})
            </h3>
            {loadingAdminList ? (
              <p className="section-subtitle">Loading Studio Gallery manager...</p>
            ) : (
              <div className="gallery-admin-list">
                {adminItems.map((item, idx) => {
                  const isEditing = editingId === item.id;
                  const busy = busyItemId === item.id;
                  return (
                    <div key={item.id} className="gallery-admin-row">
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span className={`status-pill ${item.is_visible !== false ? 'status-pill--green' : 'status-pill--yellow'}`}>
                            {item.is_visible !== false ? 'Published' : 'Hidden'}
                          </span>
                          {item.is_featured && (
                            <span className="status-pill status-pill--navy">★ Featured</span>
                          )}
                          <span className="status-pill status-pill--navy">
                            {item.media_type === 'video' ? '🎬 Video' : '📷 Photo'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '4px 10px', minHeight: 36, fontSize: 12 }}
                            disabled={busy || idx === 0}
                            onClick={() => handleMoveOrder(idx, -1)}
                            title="Move Up"
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '4px 10px', minHeight: 36, fontSize: 12 }}
                            disabled={busy || idx === adminItems.length - 1}
                            onClick={() => handleMoveOrder(idx, 1)}
                            title="Move Down"
                          >
                            <ArrowDown size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '4px 10px', minHeight: 36, fontSize: 12 }}
                            disabled={busy}
                            onClick={() => handleToggleVisibility(item)}
                          >
                            {item.is_visible !== false ? <EyeOff size={14} /> : <Eye size={14} />}
                            {item.is_visible !== false ? 'Hide' : 'Publish'}
                          </button>
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '4px 10px', minHeight: 36, fontSize: 12 }}
                            disabled={busy}
                            onClick={() => handleToggleFeatured(item)}
                          >
                            <Pin size={14} />
                            {item.is_featured ? 'Unpin' : 'Pin'}
                          </button>
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '4px 10px', minHeight: 36, fontSize: 12 }}
                            onClick={() => (isEditing ? setEditingId(null) : startEdit(item))}
                          >
                            <Edit3 size={14} />
                            {isEditing ? 'Cancel' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '4px 10px', minHeight: 36, fontSize: 12, color: 'var(--red-ink)', borderColor: '#FCA5A5' }}
                            disabled={busy}
                            onClick={() => handleDelete(item)}
                          >
                            <Trash2 size={14} />
                            Delete
                          </button>
                        </div>
                      </div>

                      {!isEditing ? (
                        <div style={{ marginTop: 6 }}>
                          <strong>{item.title}</strong>
                          <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                            {item.category} • {item.date_label} • {item.location}
                          </div>
                        </div>
                      ) : (
                        <div className="form-grid" style={{ marginTop: 10 }}>
                          <div className="form-field">
                            <label className="form-label">Title</label>
                            <input
                              className="form-input"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                            />
                          </div>
                          <div className="form-field">
                            <label className="form-label">Category</label>
                            <select
                              className="form-select"
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value)}
                            >
                              {EVENT_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="form-field">
                            <label className="form-label">Date</label>
                            <input
                              className="form-input"
                              value={editDate}
                              onChange={(e) => setEditDate(e.target.value)}
                            />
                          </div>
                          <div className="form-field">
                            <label className="form-label">Location</label>
                            <input
                              className="form-input"
                              value={editLocation}
                              onChange={(e) => setEditLocation(e.target.value)}
                            />
                          </div>
                          <div className="form-field full">
                            <label className="form-label">Caption / Description</label>
                            <input
                              className="form-input"
                              value={editDescription}
                              onChange={(e) => setEditDescription(e.target.value)}
                            />
                          </div>
                          <div className="form-field full">
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={busy}
                              onClick={() => handleSaveEdit(item.id)}
                            >
                              Save Changes
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </TeamPasscodeGate>
      )}

      {/* Public Studio Gallery Grid */}
      {filteredGallery.length === 0 ? (
        <div className="surface-card" style={{ textAlign: 'center', padding: 28 }}>
          No media items match the selected filter yet.
        </div>
      ) : (
        <div className="cards-stack">
          {filteredGallery.map((item) => {
            const isVideo = item.media_type === 'video';
            return (
              <article key={item.id} className="gallery-card">
                <div className="gallery-thumb-wrap">
                  {isVideo && isRealVideoUrl(item.video_url) ? (
                    <video
                      src={resolveAssetUrl(item.video_url)}
                      muted
                      playsInline
                      preload="metadata"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <img
                      src={resolveAssetUrl(item.image_url)}
                      alt={item.title}
                      loading="lazy"
                    />
                  )}

                  {item.is_featured && (
                    <span className="gallery-featured-badge">★ Featured</span>
                  )}

                  <span className="gallery-type-badge">
                    {isVideo ? (
                      <>
                        <Film size={12} /> VIDEO
                      </>
                    ) : (
                      <>
                        <ImageIcon size={12} /> PHOTO
                      </>
                    )}
                  </span>

                  <button
                    type="button"
                    className="gallery-play-btn"
                    onClick={() => openModal(item)}
                    aria-label={isVideo ? `Play ${item.title}` : `Zoom ${item.title}`}
                  >
                    <span className="play-circle">
                      {isVideo ? <Play size={22} fill="currentColor" /> : <ZoomIn size={22} />}
                    </span>
                  </button>
                </div>
                <div className="gallery-body">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                    <span className="status-pill status-pill--navy">{item.category}</span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-muted)' }}>
                      {item.date_label}
                    </span>
                  </div>
                  <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 20, margin: '0 0 5px' }}>
                    {item.title}
                  </h3>
                  <div style={{ fontSize: 12.5, color: 'var(--maroon)', fontWeight: 600, marginBottom: 6 }}>
                    📍 {item.location}
                  </div>
                  {item.description && (
                    <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginBottom: 8 }}>
                      {item.description}
                    </div>
                  )}
                  {item.songs && (
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 10 }}>
                      <strong>Songs:</strong> {item.songs}
                    </div>
                  )}
                  <button type="button" className="btn-outline" onClick={() => openModal(item)}>
                    {isVideo ? '▶ Watch Video' : '🔍 Open Full-Screen Lightbox'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Full-Screen Photo Lightbox (Pinch/Zoom) & HTML5 Video Player Modal */}
      {activeModalItem && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveModalItem(null);
          }}
        >
          <div
            className={`modal-dialog ${
              activeModalItem.media_type !== 'video' ? 'modal-dialog--lightbox' : ''
            }`}
          >
            <div className="modal-header">
              <div style={{ minWidth: 0 }}>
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

            {activeModalItem.media_type === 'video' && isRealVideoUrl(activeModalItem.video_url) ? (
              <div className="lightbox-video-wrap">
                <video
                  controls
                  autoPlay
                  playsInline
                  preload="metadata"
                  style={{ width: '100%', maxHeight: '62vh', borderRadius: 12, background: '#000' }}
                  src={resolveAssetUrl(activeModalItem.video_url)}
                />
              </div>
            ) : (
              <>
                <div
                  className="lightbox-stage"
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                >
                  <img
                    src={resolveAssetUrl(activeModalItem.image_url)}
                    alt={activeModalItem.title}
                    style={{
                      transform: `scale(${zoom})`,
                      transition: pinchStartDistRef.current ? 'none' : 'transform 0.16s ease-out',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    Pinch or double-tap image to zoom ({Math.round(zoom * 100)}%)
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn-outline"
                      style={{ padding: '4px 10px', minHeight: 36 }}
                      onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(2))))}
                      aria-label="Zoom out"
                    >
                      <ZoomOut size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-outline"
                      style={{ padding: '4px 10px', minHeight: 36, fontSize: 12 }}
                      onClick={() => setZoom(1)}
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      className="btn-outline"
                      style={{ padding: '4px 10px', minHeight: 36 }}
                      onClick={() => setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(2))))}
                      aria-label="Zoom in"
                    >
                      <ZoomIn size={15} />
                    </button>
                  </div>
                </div>
                {activeModalItem.video_url && !isRealVideoUrl(activeModalItem.video_url) && (
                  <div
                    style={{
                      background: 'var(--bg-canvas)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 12,
                      padding: 10,
                      marginBottom: 10,
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--maroon)', marginBottom: 6 }}>
                      Audio Recording Preview
                    </div>
                    <audio
                      controls
                      style={{ width: '100%' }}
                      src={resolveAssetUrl(activeModalItem.video_url, './assets/bgm.mp3')}
                    />
                  </div>
                )}
              </>
            )}

            <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
              <strong>📍 {activeModalItem.location}</strong>
              {activeModalItem.description && (
                <div style={{ marginTop: 4 }}>{activeModalItem.description}</div>
              )}
            </div>

            {activeModalItem.songs && (
              <div style={{ marginTop: 10 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                  Songs / Keerthanams Performed
                </div>
                <div className="filter-pills" style={{ marginBottom: 0 }}>
                  {activeModalItem.songs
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
            )}
          </div>
        </div>
      )}
    </div>
  );
};
