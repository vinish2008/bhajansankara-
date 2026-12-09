import React from 'react';

interface CrestMedallionProps {
  size?: 'sm' | 'lg';
}

export const CrestMedallion: React.FC<CrestMedallionProps> = ({ size = 'sm' }) => {
  return (
    <div className={`crest-medallion crest-medallion--${size}`}>
      <img
        className="crest-photo"
        src="./app-logo.jpg"
        alt={size === 'lg' ? 'Sri Kanchi Mahaperiyava — Bhajansankara Crest' : 'Bhajansankara Crest'}
      />
    </div>
  );
};
