import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Calendar, Heart, Home, MapPin, Menu, Play, ShieldCheck } from 'lucide-react';
import bgmUrl from './assets/bgm.mp3';
import {
  api,
  COLD_START_MESSAGE,
  EMPTY_BOOTSTRAP_DATA,
  readCachedBootstrap,
} from './api';
import { AllMenuDrawer } from './components/AllMenuDrawer';
import { CrestMedallion } from './components/CrestMedallion';
import { SplashScreen } from './components/SplashScreen';
import { t } from './i18n';
import { AdminLedgerPage } from './pages/AdminLedgerPage';
import { EventsPage } from './pages/EventsPage';
import { GalleryPage } from './pages/GalleryPage';
import { HomePage } from './pages/HomePage';
import { LyricsPage } from './pages/LyricsPage';
import { SevaPage } from './pages/SevaPage';
import { SlotsPage } from './pages/SlotsPage';
import type { BootstrapData, LangCode, ViewId } from './types';

const BGM_DURATION_MS = 5000;

const VALID_VIEWS: ViewId[] = ['home', 'slots', 'events', 'gallery', 'lyrics', 'seva', 'admin'];

function resolveViewFromLocation(): ViewId {
  const hashView = window.location.hash.replace('#', '').replace(/^\//, '').toLowerCase() as ViewId;
  if (VALID_VIEWS.includes(hashView)) return hashView;
  const pathView = window.location.pathname.replace(/^\//, '').split('/')[0].toLowerCase() as ViewId;
  if (VALID_VIEWS.includes(pathView)) return pathView;
  return 'home';
}

export const App: React.FC = () => {
  const [showSplash, setShowSplash] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [lang, setLang] = useState<LangCode>('en');
  const [view, setView] = useState<ViewId>(resolveViewFromLocation);

  const [data, setData] = useState<BootstrapData>(() => readCachedBootstrap() || EMPTY_BOOTSTRAP_DATA);
  const [syncError, setSyncError] = useState<string>('');
  const [toast, setToast] = useState<string>('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const bgmTimerRef = useRef<number | null>(null);
  const bgmFadeRef = useRef<number | null>(null);
  const bgmStartedRef = useRef(false);
  const removeGestureListenersRef = useRef<() => void>(() => {});
  const toastTimerRef = useRef<number | null>(null);
  const realtimeUnsubRef = useRef<(() => void) | null>(null);

  const stopBgm = useCallback(() => {
    removeGestureListenersRef.current();
    removeGestureListenersRef.current = () => {};

    if (bgmTimerRef.current !== null) {
      window.clearTimeout(bgmTimerRef.current);
      bgmTimerRef.current = null;
    }
    if (bgmFadeRef.current !== null) {
      window.clearTimeout(bgmFadeRef.current);
      bgmFadeRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current.volume = 0.95;
    }
  }, []);

  const startAutoFiveSecondBgm = useCallback(() => {
    if (bgmStartedRef.current) return;
    const audio = audioRef.current;
    if (!audio) return;

    audio.currentTime = 0;
    audio.volume = 0.95;

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          bgmStartedRef.current = true;
          removeGestureListenersRef.current();
          removeGestureListenersRef.current = () => {};

          if (bgmFadeRef.current !== null) window.clearTimeout(bgmFadeRef.current);
          if (bgmTimerRef.current !== null) window.clearTimeout(bgmTimerRef.current);

          bgmFadeRef.current = window.setTimeout(() => {
            if (audioRef.current && !audioRef.current.paused) {
              audioRef.current.volume = 0.35;
            }
          }, BGM_DURATION_MS - 600);

          bgmTimerRef.current = window.setTimeout(() => {
            stopBgm();
          }, BGM_DURATION_MS);
        })
        .catch(() => {
          // Browser/Android WebView blocked unmuted autoplay; gesture listener remains armed
        });
    }
  }, [stopBgm]);

  useEffect(() => {
    bgmStartedRef.current = false;

    const onFirstInteraction = () => {
      startAutoFiveSecondBgm();
    };

    document.addEventListener('pointerdown', onFirstInteraction, { capture: true });
    document.addEventListener('click', onFirstInteraction, { capture: true });
    document.addEventListener('touchstart', onFirstInteraction, { capture: true });
    document.addEventListener('keydown', onFirstInteraction, { capture: true });

    removeGestureListenersRef.current = () => {
      document.removeEventListener('pointerdown', onFirstInteraction, { capture: true });
      document.removeEventListener('click', onFirstInteraction, { capture: true });
      document.removeEventListener('touchstart', onFirstInteraction, { capture: true });
      document.removeEventListener('keydown', onFirstInteraction, { capture: true });
    };

    const mountTimer = window.setTimeout(() => {
      startAutoFiveSecondBgm();
    }, 30);

    return () => {
      window.clearTimeout(mountTimer);
      stopBgm();
    };
  }, [startAutoFiveSecondBgm, stopBgm]);

  const handleEnterApp = useCallback(() => {
    setShowSplash(false);
    if (!bgmStartedRef.current) {
      startAutoFiveSecondBgm();
    }
  }, [startAutoFiveSecondBgm]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 3200);
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const next = await api.getBootstrap();
      setData(next);
      setSyncError('');
      if (!realtimeUnsubRef.current) {
        realtimeUnsubRef.current = api.subscribeRealtime(() => {
          refreshData();
        });
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err || '');
      const msg = /abort/i.test(raw)
        ? COLD_START_MESSAGE
        : raw || COLD_START_MESSAGE;
      setSyncError(msg);
    }
  }, []);

  useEffect(() => {
    refreshData();
    return () => {
      if (realtimeUnsubRef.current) {
        realtimeUnsubRef.current();
        realtimeUnsubRef.current = null;
      }
    };
  }, [refreshData]);

  useEffect(() => {
    const onRouteChange = () => {
      setView(resolveViewFromLocation());
    };
    window.addEventListener('hashchange', onRouteChange);
    window.addEventListener('popstate', onRouteChange);
    return () => {
      window.removeEventListener('hashchange', onRouteChange);
      window.removeEventListener('popstate', onRouteChange);
    };
  }, []);

  const navigate = (nextView: ViewId) => {
    setView(nextView);
    const targetHash = `#${nextView}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const pendingCount = (Array.isArray(data?.public_requests) ? data.public_requests : []).filter(
    (r) => r.status === 'pending'
  ).length;
  const tickerText = t(lang, 'tickerText');

  const navTabs: { id: ViewId; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: t(lang, 'navHome'), icon: <Home size={20} /> },
    { id: 'slots', label: t(lang, 'navSlots'), icon: <Calendar size={20} /> },
    { id: 'events', label: t(lang, 'navEvents'), icon: <MapPin size={20} /> },
    { id: 'gallery', label: t(lang, 'navGallery'), icon: <Play size={20} /> },
    { id: 'seva', label: t(lang, 'navSeva'), icon: <Heart size={20} /> },
  ];

  const hasAnyCachedOrLiveData =
    data.db_mode !== 'connecting' ||
    data.gallery.length > 0 ||
    data.calendar_slots.length > 0 ||
    data.events.length > 0;

  return (
    <>
      {showSplash && <SplashScreen lang={lang} onEnter={handleEnterApp} />}

      {/* 1. Top Safe-Area Wrapper + Rolling Announcement Ticker */}
      <div className="top-safe-shell">
        <button
          type="button"
          className="announcement-ticker"
          aria-label="Open Concert Calendar"
          onClick={() => navigate('slots')}
        >
          <div className="ticker-track">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="ticker-item">
                <span className="ticker-dot" />
                {tickerText}
              </span>
            ))}
          </div>
        </button>
      </div>

      {/* 2. Clean Single-Row Sticky App Header Bar */}
      <header className="app-header">
        <div className="app-header-inner">
          <button type="button" className="brand-button" onClick={() => navigate('home')}>
            <CrestMedallion size="sm" />
            <div className="brand-title-wrap">
              <span className="brand-title">{t(lang, 'brandTitle')}</span>
              <span className="brand-sub">{t(lang, 'brandSub')}</span>
            </div>
          </button>

          <div className="header-actions">
            <button type="button" className="btn-book-pill" onClick={() => navigate('slots')}>
              {t(lang, 'btnBook')}
            </button>

            <button
              type="button"
              className={`btn-shield ${view === 'admin' ? 'active' : ''}`}
              aria-label="Administrator Portal"
              title="Administrator Portal"
              onClick={() => navigate('admin')}
            >
              <ShieldCheck size={18} />
              {pendingCount > 0 && <span className="pending-badge">{pendingCount}</span>}
            </button>

            <button
              type="button"
              className={`btn-all-menu ${menuOpen ? 'active' : ''}`}
              aria-label="Open Menu and Settings"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              <Menu size={16} />
              <span>All</span>
            </button>
          </div>
        </div>
      </header>

      <AllMenuDrawer
        open={menuOpen}
        lang={lang}
        activeView={view}
        pendingCount={pendingCount}
        onClose={() => setMenuOpen(false)}
        onSelectLang={setLang}
        onNavigate={navigate}
      />

      {/* Main Content */}
      <main className="main-container">
        {syncError && (
          <div className="alert-banner alert-banner--warn" role="status">
            <span>⚠</span>
            <div style={{ flex: 1 }}>
              <strong>Live Sync Pending:</strong> {syncError}
            </div>
            <button type="button" className="btn-outline" onClick={refreshData}>
              Retry
            </button>
          </div>
        )}

        {!hasAnyCachedOrLiveData && !syncError ? (
          <div className="surface-card" style={{ textAlign: 'center', padding: 36 }}>
            Syncing with Bhajan Sankara live server...
          </div>
        ) : view === 'slots' ? (
          <SlotsPage
            lang={lang}
            data={data}
            onBack={() => navigate('home')}
            onRefresh={refreshData}
            onToast={showToast}
          />
        ) : view === 'events' ? (
          <EventsPage
            lang={lang}
            data={data}
            onBack={() => navigate('home')}
            onRefresh={refreshData}
            onToast={showToast}
          />
        ) : view === 'gallery' ? (
          <GalleryPage
            lang={lang}
            data={data}
            onBack={() => navigate('home')}
            onRefresh={refreshData}
            onToast={showToast}
          />
        ) : view === 'lyrics' ? (
          <LyricsPage
            lang={lang}
            data={data}
            onBack={() => navigate('home')}
            onRefresh={refreshData}
            onToast={showToast}
          />
        ) : view === 'seva' ? (
          <SevaPage
            lang={lang}
            data={data}
            onBack={() => navigate('home')}
            onRefresh={refreshData}
            onToast={showToast}
          />
        ) : view === 'admin' ? (
          <AdminLedgerPage
            lang={lang}
            onBack={() => navigate('home')}
            onRefreshPublic={refreshData}
            onToast={showToast}
          />
        ) : (
          <HomePage lang={lang} data={data} onNavigate={navigate} />
        )}
      </main>

      {/* Fixed 5-Tab Bottom Navigation Bar */}
      <nav className="bottom-nav" aria-label="Primary Navigation">
        <div className="bottom-nav-inner">
          {navTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`nav-tab ${view === tab.id ? 'active' : ''}`}
              onClick={() => navigate(tab.id)}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </nav>

      {toast && (
        <div className="toast-container" aria-live="polite">
          <div className="toast">{toast}</div>
        </div>
      )}

      <audio ref={audioRef} preload="auto" src={bgmUrl} />
    </>
  );
};
