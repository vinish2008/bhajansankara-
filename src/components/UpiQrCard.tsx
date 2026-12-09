import React from 'react';

const QR_MATRIX = [
  '1111111010101111111',
  '1000001001001000001',
  '1011101011101011101',
  '1011101001001011101',
  '1011101010101011101',
  '1000001000101000001',
  '1111111010101111111',
  '0000000011000000000',
  '1011011100110101101',
  '0100100111001010010',
  '1101111010111011011',
  '0000000010010010100',
  '1111111011011010111',
  '1000001000100101001',
  '1011101011101110110',
  '1011101001010011001',
  '1011101010111010101',
  '1000001011000100010',
  '1111111010101101111',
];

export const UpiQrCard: React.FC<{ upiId?: string }> = ({ upiId = 'bhajansankara@okaxis' }) => {
  return (
    <div
      style={{
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'center',
        background: '#FFFFFF',
        padding: '10px',
        borderRadius: '12px',
        border: '1px solid var(--gold-border)',
      }}
    >
      <svg width="126" height="126" viewBox="0 0 126 126" role="img" aria-label={`UPI QR Code for ${upiId}`}>
        <rect width="126" height="126" fill="#FFFFFF" />
        {QR_MATRIX.map((row, r) =>
          row.split('').map((cell, c) =>
            cell === '1' ? (
              <rect key={`${r}-${c}`} x={c * 6 + 6} y={r * 6 + 6} width="6" height="6" fill="#131E3A" />
            ) : null
          )
        )}
      </svg>
      <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--maroon)', marginTop: '6px' }}>
        {upiId}
      </span>
    </div>
  );
};
