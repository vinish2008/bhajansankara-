import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message = error instanceof Error ? error.message : 'Unexpected application error';
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown) {
    console.error('Bhajan Sankara ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            background: '#FAF6EE',
            color: '#161B26',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: 420,
              width: '100%',
              background: '#FFFFFF',
              border: '1px solid #D9C8A9',
              borderRadius: 16,
              padding: 24,
              textAlign: 'center',
              boxShadow: '0 8px 24px rgba(74, 24, 13, 0.12)',
            }}
          >
            <img
              src="./app-logo.jpg"
              alt="Bhajan Sankara"
              style={{
                width: 72,
                height: 72,
                borderRadius: '50%',
                objectFit: 'cover',
                margin: '0 auto 12px',
                border: '2px solid #D9A441',
              }}
            />
            <h1 style={{ fontSize: 20, margin: '0 0 8px', color: '#4A180D' }}>
              Bhajan Sankara
            </h1>
            <p style={{ fontSize: 14, color: '#3B4252', margin: '0 0 16px', lineHeight: 1.5 }}>
              Something went wrong while rendering this view: {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                window.location.hash = '#home';
                window.location.reload();
              }}
              style={{
                background: '#4A180D',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: 9999,
                padding: '10px 20px',
                fontSize: 14,
                fontWeight: 700,
                cursor: 'pointer',
                minHeight: 44,
              }}
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
