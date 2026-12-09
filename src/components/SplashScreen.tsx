import React from 'react';
import { t } from '../i18n';
import type { LangCode } from '../types';
import { CrestMedallion } from './CrestMedallion';

interface SplashScreenProps {
  lang?: LangCode;
  onEnter: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ lang = 'en', onEnter }) => {
  return (
    <div className="splash-overlay" role="dialog" aria-label="Welcome to Bhajan Sankara">
      <div className="splash-card">
        <CrestMedallion size="lg" />
        <div className="hero-om-eyebrow" style={{ marginTop: 14 }}>
          {t(lang, 'heroEyebrow')}
        </div>
        <h1 className="hero-heading" style={{ marginBottom: 4 }}>
          {t(lang, 'brandTitle')}
        </h1>
        <p className="hero-motto" style={{ fontSize: 17, marginBottom: 20 }}>
          {t(lang, 'heroMotto')}
        </p>

        <button
          type="button"
          className="btn-primary"
          data-splash-enter="true"
          onClick={onEnter}
        >
          {t(lang, 'splashEnterBtn')}
        </button>
      </div>
    </div>
  );
};
