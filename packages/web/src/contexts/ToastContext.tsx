import React, { createContext, useContext, useState, useCallback } from 'react';

type ToastVariant = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextType {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

const VARIANT_STYLES: Record<ToastVariant, { bg: string; border: string; text: string }> = {
  success: { bg: 'var(--cw-surface)', border: 'var(--cw-accent)', text: 'var(--cw-accent-text)' },
  error: { bg: 'var(--cw-surface)', border: 'var(--cw-red)', text: 'var(--cw-red-text)' },
  info: { bg: 'var(--cw-surface)', border: 'var(--cw-blue)', text: 'var(--cw-blue-text)' },
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (message: string, variant: ToastVariant) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [...prev.slice(-4), { id, message, variant }]);
      window.setTimeout(() => dismiss(id), 4500);
    },
    [dismiss]
  );

  const value: ToastContextType = {
    success: (msg) => push(msg, 'success'),
    error: (msg) => push(msg, 'error'),
    info: (msg) => push(msg, 'info'),
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 9999,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            maxWidth: 380,
          }}
        >
          {toasts.map((t) => {
            const palette = VARIANT_STYLES[t.variant];
            return (
              <div
                key={t.id}
                style={{
                  backgroundColor: palette.bg,
                  color: 'var(--cw-text)',
                  border: `1px solid ${palette.border}`,
                  borderLeft: `4px solid ${palette.border}`,
                  borderRadius: 8,
                  padding: '10px 14px',
                  boxShadow: 'var(--cw-shadow)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  fontSize: 13,
                  lineHeight: 1.4,
                }}
              >
                <span style={{ color: palette.text, fontWeight: 500 }}>{t.message}</span>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss notification"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--cw-text-secondary)',
                    cursor: 'pointer',
                    fontWeight: 700,
                    padding: '0 4px',
                  }}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within a ToastProvider');
  return ctx;
};
