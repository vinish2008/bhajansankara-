import React, { useState } from 'react';
import { Calendar, ChevronDown, Heart, MapPin, Music, Play, ShieldCheck } from 'lucide-react';
import { CrestMedallion } from '../components/CrestMedallion';
import { t } from '../i18n';
import type { BootstrapData, LangCode, ViewId } from '../types';

interface HomePageProps {
  lang: LangCode;
  data: BootstrapData;
  onNavigate: (view: ViewId) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ lang, data, onNavigate }) => {
  const [journeyOpen, setJourneyOpen] = useState(false);

  const safeSlots = Array.isArray(data?.calendar_slots) ? data.calendar_slots : [];
  const safeRequests = Array.isArray(data?.public_requests) ? data.public_requests : [];
  const safeEvents = Array.isArray(data?.events) ? data.events : [];
  const safeGallery = Array.isArray(data?.gallery) ? data.gallery : [];
  const safeLyrics = Array.isArray(data?.lyrics) ? data.lyrics : [];
  const pendingCount = safeRequests.filter((r) => r.status === 'pending').length;

  const cards: {
    id: ViewId;
    photo: string;
    photoAlt: string;
    title: string;
    desc: string;
    pill: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'slots',
      photo: './assets/kanchi-tank-acharyas.jpg',
      photoAlt: 'Sri Kanchi Mahaperiyava & Acharyas',
      title: t(lang, 'card1Title'),
      desc: t(lang, 'card1Desc'),
      pill: `${safeSlots.length} Active Slots • ±3h Guard`,
      icon: <Calendar size={20} />,
    },
    {
      id: 'events',
      photo: './assets/kanchi-temple.png',
      photoAlt: 'Kanchipuram Temple Gopuram',
      title: t(lang, 'card2Title'),
      desc: t(lang, 'card2Desc'),
      pill: `${safeEvents.length} Confirmed Dates`,
      icon: <MapPin size={20} />,
    },
    {
      id: 'gallery',
      photo: './assets/mahaperiyava-blessing.png',
      photoAlt: 'Sri Kanchi Mahaperiyava Blessing',
      title: t(lang, 'card3Title'),
      desc: t(lang, 'card3Desc'),
      pill: `${safeGallery.length} Photo & Audio Cards`,
      icon: <Play size={20} />,
    },
    {
      id: 'lyrics',
      photo: './assets/kamakshi-mahaperiyava.png',
      photoAlt: 'Sri Kanchi Kamakshi Amman',
      title: t(lang, 'card4Title'),
      desc: t(lang, 'card4Desc'),
      pill: `${safeLyrics.length} Bhajans`,
      icon: <Music size={20} />,
    },
    {
      id: 'seva',
      photo: './assets/mahaperiyava-kamakshi.png',
      photoAlt: 'Sri Kanchi Mahaperiyava & Kamakshi Amman',
      title: t(lang, 'card5Title'),
      desc: t(lang, 'card5Desc'),
      pill: 'Instruments & Annadhanam',
      icon: <Heart size={20} />,
    },
    {
      id: 'admin',
      photo: './assets/adi-shankara.avif',
      photoAlt: 'Adi Shankaracharya Heritage',
      title: t(lang, 'card6Title'),
      desc: t(lang, 'card6Desc'),
      pill: pendingCount > 0 ? `${pendingCount} Pending Approvals` : 'Administrator PIN Lock',
      icon: <ShieldCheck size={20} />,
    },
  ];

  return (
    <div className="view-panel">
      {/* About Us & Hero Crest Banner */}
      <section className="hero-story-card" aria-labelledby="heroTitle">
        <div className="hero-top-banner">
          <CrestMedallion size="lg" />
          <div className="hero-om-eyebrow">{t(lang, 'heroEyebrow')}</div>
          <h1 id="heroTitle" className="hero-heading">
            {t(lang, 'heroTitle')}
          </h1>
          <p className="hero-motto">{t(lang, 'heroMotto')}</p>
          <p className="hero-lead">{t(lang, 'heroLead')}</p>
        </div>

        <div className="story-section-head">
          <span className="story-badge">{t(lang, 'aboutBadge')}</span>
          <button className="btn-primary" type="button" onClick={() => onNavigate('slots')}>
            {t(lang, 'btnBook')} • ₹0 Upfront
          </button>
        </div>

        {/* Visible About Us Content Paired with Minimal Text Letter Card */}
        <div className="about-letter-grid">
          <div>
            <h2
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: 22,
                margin: '0 0 8px',
                color: 'var(--maroon)',
              }}
            >
              {t(lang, 'aboutObjectiveTitle')}
            </h2>
            <p style={{ margin: '0 0 10px', fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.65 }}>
              {t(lang, 'aboutObjectiveText')}
            </p>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-muted)', fontWeight: 600 }}>
              {t(lang, 'keywordsLabel')}
            </p>
          </div>
          <aside
            aria-label="Bhajan Sankara Letter"
            style={{
              background: '#FFFFFF',
              border: '1px solid var(--gold-border)',
              borderLeft: '4px solid var(--maroon)',
              borderRadius: 'var(--radius-md)',
              padding: '16px 18px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: 17,
                fontWeight: 700,
                color: 'var(--maroon)',
              }}
            >
              {t(lang, 'letterGreeting')}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: 13.5,
                lineHeight: 1.6,
                color: 'var(--ink-secondary)',
              }}
            >
              {t(lang, 'letterBody')}
            </p>
            <div
              style={{
                marginTop: 4,
                fontSize: 12.5,
                fontWeight: 700,
                fontStyle: 'italic',
                color: 'var(--ink-primary)',
              }}
            >
              — {t(lang, 'letterSignoff')}
            </div>
          </aside>
        </div>

        <div className="pillars-grid">
          <article className="pillar-card">
            <h2 className="pillar-title">
              <span className="pillar-icon" aria-hidden="true">ॐ</span>
              {t(lang, 'pillar1Title')}
            </h2>
            <p className="pillar-text">{t(lang, 'pillar1Text')}</p>
          </article>
          <article className="pillar-card">
            <h2 className="pillar-title">
              <span className="pillar-icon" aria-hidden="true">✦</span>
              {t(lang, 'pillar2Title')}
            </h2>
            <p className="pillar-text">{t(lang, 'pillar2Text')}</p>
          </article>
          <article className="pillar-card">
            <h2 className="pillar-title">
              <span className="pillar-icon" aria-hidden="true">♫</span>
              {t(lang, 'pillar3Title')}
            </h2>
            <p className="pillar-text">{t(lang, 'pillar3Text')}</p>
          </article>
        </div>

        <div className="journey-drawer">
          <button
            className="journey-toggle"
            type="button"
            aria-expanded={journeyOpen}
            onClick={() => setJourneyOpen((v) => !v)}
          >
            <span>{t(lang, 'journeyToggle')}</span>
            <ChevronDown
              size={18}
              style={{
                transform: `rotate(${journeyOpen ? 180 : 0}deg)`,
                transition: 'transform 0.2s',
              }}
            />
          </button>
          {journeyOpen && (
            <div className="journey-content">
              <div className="journey-lineage-flex">
                <div>
                  <p style={{ margin: '0 0 10px' }}>{t(lang, 'journeyPara1')}</p>
                  <p style={{ margin: 0 }}>{t(lang, 'journeyPara2')}</p>
                </div>
                <img
                  className="journey-side-photo"
                  src="./assets/about-us.jpg"
                  alt="Bhajan Sankara Abstract & About Us"
                />
              </div>
            </div>
          )}
        </div>

        <div className="showcase-grid">
          <figure className="showcase-tile" style={{ margin: 0 }}>
            <img src="./assets/mahaperiyava-blessing.png" alt="Sri Kanchi Mahaperiyava Blessing" />
            <figcaption className="showcase-caption">Sri Kanchi Mahaperiyava</figcaption>
          </figure>
          <figure className="showcase-tile" style={{ margin: 0 }}>
            <img src="./assets/kanchi-temple.png" alt="Kanchipuram Temple" />
            <figcaption className="showcase-caption">Kanchipuram Temple</figcaption>
          </figure>
          <figure className="showcase-tile" style={{ margin: 0 }}>
            <img src="./assets/kamakshi-mahaperiyava.png" alt="Sri Kanchi Kamakshi Amman" />
            <figcaption className="showcase-caption">Sri Kanchi Kamakshi Amman</figcaption>
          </figure>
        </div>
      </section>

      {/* 6-Card Photographic Grid */}
      <section aria-labelledby="gridHeading">
        <div className="section-header-row">
          <div>
            <h2 id="gridHeading" className="section-title">
              {t(lang, 'gridHeading')}
            </h2>
            <p className="section-subtitle">{t(lang, 'gridSubheading')}</p>
          </div>
        </div>
        <div className="module-grid">
          {cards.map((c) => (
            <button key={c.id} type="button" className="module-card" onClick={() => onNavigate(c.id)}>
              <div className="module-card-photo-wrap">
                <img className="module-card-photo" src={c.photo} alt={c.photoAlt} loading="lazy" />
              </div>
              <div className="module-card-body">
                <span className="module-card-badge" aria-hidden="true">
                  {c.icon}
                </span>
                <h3 className="module-card-title">{c.title}</h3>
                <p className="module-card-desc">{c.desc}</p>
                <span className="module-card-pill">{c.pill} →</span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
