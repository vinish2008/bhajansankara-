import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';

interface TeamPasscodeGateProps {
  title: string;
  unlockedCode: string | null;
  onUnlock: (code: string) => void;
  onLock: () => void;
  children: React.ReactNode;
}

const VERIFY_TIMEOUT_MS = 3000;

export const TeamPasscodeGate: React.FC<TeamPasscodeGateProps> = ({
  title,
  unlockedCode,
  onUnlock,
  onLock,
  children,
}) => {
  const [inputCode, setInputCode] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (unlockedCode) {
    return (
      <div className="surface-card" style={{ borderColor: 'var(--maroon)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <strong style={{ color: 'var(--maroon)' }}>✓ {title} (Unlocked)</strong>
          <button type="button" className="btn-outline" onClick={onLock}>
            Lock
          </button>
        </div>
        {children}
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputCode.trim();
    if (!trimmed) {
      setError('Please enter the team secret code');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);

    setChecking(true);
    setError('');
    try {
      await api.verifyTeamCode(trimmed, controller.signal);
      onUnlock(trimmed);
      setInputCode('');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Verification timed out — ensure the backend server is running on port 8787.');
      } else {
        setError(err instanceof Error ? err.message : 'Incorrect code');
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setChecking(false);
    }
  };

  return (
    <div className="team-gate-box">
      <strong style={{ display: 'block', marginBottom: 6 }}>🔐 {title} — Team Access Required</strong>
      <form className="team-gate-row" onSubmit={handleSubmit}>
        <input
          type="password"
          className="form-input"
          style={{ maxWidth: 240 }}
          value={inputCode}
          onChange={(e) => setInputCode(e.target.value)}
          placeholder="Enter team secret code"
          required
        />
        <button type="submit" className="btn-primary" disabled={checking}>
          {checking ? 'Verifying...' : 'Verify Code'}
        </button>
      </form>
      {error && (
        <div style={{ color: 'var(--red-ink)', fontSize: 13, fontWeight: 700, marginTop: 6 }} role="alert">
          {error}
        </div>
      )}
    </div>
  );
};
