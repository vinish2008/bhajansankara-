import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  Globe,
  Heart,
  Home,
  Mail,
  MapPin,
  MessageCircle,
  Music,
  Phone,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import { LANGUAGES, t } from '../i18n';
import type { LangCode, ViewId } from '../types';

interface AllMenuDrawerProps {
  open: boolean;
  lang: LangCode;
  activeView: ViewId;
  pendingCount: number;
  onClose: () => void;
  onSelectLang: (lang: LangCode) => void;
  onNavigate: (view: ViewId) => void;
}

const CONTACT_NUMBERS = [
  {
    id: 'primary',
    label: 'Primary Contact',
    display: '+91 84389 99625',
    raw: '8438999625',
    tel: 'tel:+918438999625',
    wa: 'https://wa.me/918438999625',
  },
  {
    id: 'secondary',
    label: 'Secondary Contact',
    display: '+91 86101 37472',
    raw: '8610137472',
    tel: 'tel:+918610137472',
    wa: 'https://wa.me/918610137472',
  },
];

const SOCIAL_LINKS = [
  {
    id: 'youtube',
    name: 'YouTube',
    href: 'https://www.youtube.com/@BhajanSankara',
    label: 'Watch Bhajan Sankara on YouTube',
    className: 'social-btn social-btn--youtube',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
      </svg>
    ),
  },
  {
    id: 'instagram',
    name: 'Instagram',
    href: 'https://www.instagram.com/bhajansankara',
    label: 'Follow on Instagram',
    className: 'social-btn social-btn--instagram',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
      </svg>
    ),
  },
  {
    id: 'facebook',
    name: 'Facebook',
    href: 'https://www.facebook.com/profile.php?id=61595130227735',
    label: 'Connect on Facebook',
    className: 'social-btn social-btn--facebook',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M22.675 0h-21.35C.597 0 0 .597 0 1.326v21.348C0 23.403.597 24 1.326 24H12.82v-9.294H9.692v-3.622h3.128V8.413c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24l-1.918.001c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.622h-3.12V24h6.116c.73 0 1.323-.597 1.323-1.326V1.326C24 .597 23.405 0 22.675 0z" />
      </svg>
    ),
  },
];

export const AllMenuDrawer: React.FC<AllMenuDrawerProps> = ({
  open,
  lang,
  activeView,
  pendingCount,
  onClose,
  onSelectLang,
  onNavigate,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const handleCopy = async (id: string, text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedId(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard blocked silently
    }
  };

  const quickNavItems: { id: ViewId; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'home', label: t(lang, 'navHome'), icon: <Home size={16} /> },
    { id: 'slots', label: t(lang, 'navSlots'), icon: <Calendar size={16} /> },
    { id: 'events', label: t(lang, 'navEvents'), icon: <MapPin size={16} /> },
    { id: 'gallery', label: t(lang, 'navGallery'), icon: <Play size={16} /> },
    { id: 'lyrics', label: t(lang, 'card4Title'), icon: <Music size={16} /> },
    { id: 'seva', label: t(lang, 'navSeva'), icon: <Heart size={16} /> },
    {
      id: 'admin',
      label: t(lang, 'card6Title'),
      icon: <ShieldCheck size={16} />,
      badge: pendingCount > 0 ? pendingCount : undefined,
    },
  ];

  return (
    <div
      className="all-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Bhajan Sankara Settings and Menu"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="all-drawer-panel">
        <div className="all-drawer-header">
          <div>
            <div className="contact-popover-eyebrow">{t(lang, 'brandSub')}</div>
            <h2 className="all-drawer-title">Menu &amp; Settings</h2>
          </div>
          <button
            type="button"
            className="btn-back"
            aria-label="Close menu"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="all-drawer-body">
          {/* 1. Language Selector */}
          <section className="all-drawer-section">
            <h3 className="all-drawer-heading">
              <Globe size={14} />
              <span>{t(lang, 'langStripLabel')}</span>
            </h3>
            <div className="all-drawer-lang-grid" role="tablist" aria-label="Select display language">
              {LANGUAGES.map((item) => (
                <button
                  key={item.code}
                  type="button"
                  role="tab"
                  aria-selected={lang === item.code}
                  className={`lang-pill ${lang === item.code ? 'active' : ''}`}
                  onClick={() => onSelectLang(item.code)}
                >
                  {item.native}
                </button>
              ))}
            </div>
          </section>

          {/* 2. Quick Navigation */}
          <section className="all-drawer-section">
            <h3 className="all-drawer-heading">Quick Navigation</h3>
            <div className="all-drawer-nav-grid">
              {quickNavItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`all-drawer-nav-btn ${activeView === item.id ? 'active' : ''}`}
                  onClick={() => {
                    onNavigate(item.id);
                    onClose();
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span className="status-pill status-pill--yellow" style={{ marginLeft: 'auto' }}>
                      {item.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>

          {/* 3. Contact Us */}
          <section className="all-drawer-section">
            <h3 className="all-drawer-heading">
              <Phone size={14} />
              <span>Contact Us</span>
            </h3>
            <div className="contact-popover-list">
              {CONTACT_NUMBERS.map((item) => {
                const isCopied = copiedId === item.id;
                return (
                  <div key={item.id} className="contact-row">
                    <div className="contact-row-top">
                      <span className="contact-row-label">{item.label}</span>
                      <strong className="contact-row-number">{item.display}</strong>
                    </div>
                    <div className="contact-row-actions">
                      <a href={item.tel} className="contact-chip contact-chip--call">
                        <Phone size={12} />
                        <span>Call {item.raw}</span>
                      </a>
                      <a
                        href={item.wa}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="contact-chip contact-chip--wa"
                      >
                        <MessageCircle size={12} />
                        <span>WhatsApp</span>
                      </a>
                      <button
                        type="button"
                        className={`contact-chip ${isCopied ? 'contact-chip--copied' : ''}`}
                        onClick={() => handleCopy(item.id, item.display)}
                      >
                        {isCopied ? <Check size={12} /> : <Copy size={12} />}
                        <span>{isCopied ? 'Copied!' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <a href="mailto:bhajansankara@gmail.com" className="contact-email-link">
              <Mail size={14} />
              <span>bhajansankara@gmail.com</span>
            </a>
          </section>

          {/* 4. Social & Community Links */}
          <section className="all-drawer-section">
            <h3 className="all-drawer-heading">Social &amp; Community</h3>
            <div className="all-drawer-social-row">
              {SOCIAL_LINKS.map((s) => (
                <a
                  key={s.id}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="all-drawer-social-card"
                  title={s.label}
                  aria-label={s.label}
                >
                  <span className={s.className}>{s.icon}</span>
                  <span>{s.name}</span>
                </a>
              ))}
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
};
