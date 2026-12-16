import { useState, useEffect } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Icon } from '@astryxdesign/core/Icon';
import { CurrencyDollarIcon, MoonIcon, SunIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../contexts/AuthContext';

export const Login = ({
  resetToken,
  mode = 'light',
  onToggleMode,
}: {
  resetToken?: string | null;
  mode?: 'light' | 'dark';
  onToggleMode?: () => void;
}) => {
  const { login } = useAuth();
  const [view, setView] = useState<'login' | 'register' | 'forgot' | 'reset'>(
    resetToken ? 'reset' : 'login'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [signupAllowed, setSignupAllowed] = useState(true);
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [ssoProviders, setSsoProviders] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get('auth_error');
    if (authErr) {
      setError(authErr);
      params.delete('auth_error');
      const nextUrl = params.toString() ? `${window.location.pathname}?${params.toString()}` : window.location.pathname;
      window.history.replaceState({}, document.title, nextUrl);
    }

    let cancelled = false;
    fetch('/api/v1/auth/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled || !payload?.data) return;
        const { signupAllowed: allowed, needsInitialSetup: initial, ssoProviders: providers } = payload.data;
        setSignupAllowed(Boolean(allowed));
        setNeedsInitialSetup(Boolean(initial));
        if (Array.isArray(providers)) setSsoProviders(providers);
        if (!resetToken && initial) {
          setView('register');
        } else if (!resetToken && !allowed) {
          setView((prev) => (prev === 'register' ? 'login' : prev));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [resetToken]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setIsSubmitting(true);

    try {
      if (view === 'forgot') {
        const res = await fetch('/api/v1/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to send reset link');
        setInfoMessage(data.data?.message || 'If an account exists, a reset link has been sent.');
        return;
      }

      if (view === 'reset') {
        const res = await fetch('/api/v1/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: resetToken, newPassword: password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to reset password');
        window.history.replaceState({}, document.title, window.location.pathname);
        setPassword('');
        setView('login');
        setInfoMessage('Password reset successfully. Please log in.');
        return;
      }

      const isRegistering = view === 'register';
      const endpoint = isRegistering ? '/api/v1/auth/register' : '/api/v1/auth/login';
      const payload = isRegistering
        ? { email, password, name, orgName }
        : { email, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      let data;
      try {
        data = await res.json();
      } catch {
        throw new Error(`Server error: ${res.status} ${res.statusText}`);
      }

      if (!res.ok) {
        throw new Error(data?.error || 'Authentication failed');
      }

      login(data.data.token, data.data.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100svh',
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--cw-bg)',
        padding: 16,
        boxSizing: 'border-box',
        position: 'relative',
      }}
    >
      {onToggleMode && (
        <div style={{ position: 'absolute', top: 16, right: 16 }}>
          <Button
            variant="ghost"
            size="sm"
            label={mode === 'light' ? 'Dark Mode' : 'Light Mode'}
            icon={<Icon icon={mode === 'light' ? MoonIcon : SunIcon} size="sm" />}
            onClick={onToggleMode}
          />
        </div>
      )}

      <Card style={{ width: '100%', maxWidth: 420, boxShadow: 'var(--cw-shadow)' }}>
        <form onSubmit={handleSubmit}>
          <VStack gap={4} padding={6}>
            <HStack gap={3} vAlign="center">
              <div className="cw-logo-mark" style={{ width: 34, height: 34 }}>
                <CurrencyDollarIcon style={{ width: 20, height: 20 }} />
              </div>
              <VStack gap={0}>
                <Text type="body" weight="semibold">
                  CostWatcher
                </Text>
                <Text type="supporting" color="secondary">
                  AI FinOps &amp; LLM Gateway
                </Text>
              </VStack>
            </HStack>

            <Heading level={3}>
              {view === 'register'
                ? needsInitialSetup
                  ? 'Initial Admin Setup'
                  : 'Create an Account'
                : view === 'forgot'
                  ? 'Reset Your Password'
                  : view === 'reset'
                    ? 'Choose a New Password'
                    : 'Sign in to CostWatcher'}
            </Heading>

            {view === 'register' && needsInitialSetup && (
              <div className="cw-alert cw-alert--success">
                Create the first organization and owner account to initialize this CostWatcher instance.
              </div>
            )}

            {view === 'register' && (
              <>
                <TextInput label="Full Name" value={name} onChange={setName} isRequired />
                <TextInput label="Organization Name" value={orgName} onChange={setOrgName} isRequired />
              </>
            )}

            {view !== 'reset' && (
              <TextInput label="Email" type="email" value={email} onChange={setEmail} isRequired />
            )}

            {view !== 'forgot' && (
              <HStack vAlign="end" gap={2}>
                <div style={{ flexGrow: 1 }}>
                  <TextInput
                    label={view === 'reset' ? 'New Password (min 8 chars)' : 'Password'}
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={setPassword}
                    isRequired
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  label={showPassword ? 'Hide' : 'Show'}
                  onClick={() => setShowPassword(!showPassword)}
                />
              </HStack>
            )}

            {error && (
              <div className="cw-alert cw-alert--error" role="alert">
                {error}
              </div>
            )}
            {infoMessage && (
              <div className="cw-alert cw-alert--success" role="status">
                {infoMessage}
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              width="100%"
              isLoading={isSubmitting}
              label={
                view === 'register'
                  ? 'Create Organization'
                  : view === 'forgot'
                    ? 'Send Reset Link'
                    : view === 'reset'
                      ? 'Reset Password'
                      : 'Sign In'
              }
            />

            {view === 'login' && ssoProviders.length > 0 && (
              <VStack gap={2}>
                {ssoProviders.map((provider) => (
                  <Button
                    key={provider.id}
                    type="button"
                    variant="secondary"
                    width="100%"
                    label={`Sign in with ${provider.name}`}
                    onClick={() => {
                      window.location.href = '/api/v1/auth/oidc/login';
                    }}
                  />
                ))}
              </VStack>
            )}

            {view === 'login' && (
              <Button
                type="button"
                variant="ghost"
                width="100%"
                onClick={() => {
                  setError('');
                  setInfoMessage('');
                  setView('forgot');
                }}
                label="Forgot password?"
              />
            )}

            {(view !== 'login' || signupAllowed) && (
              <Button
                type="button"
                variant="ghost"
                width="100%"
                onClick={() => {
                  setError('');
                  setInfoMessage('');
                  setView(view === 'login' ? 'register' : 'login');
                }}
                label={view === 'login' ? "Don't have an account? Sign up" : 'Back to Sign In'}
              />
            )}

            {view === 'login' && !signupAllowed && (
              <Text type="supporting" color="secondary" style={{ textAlign: 'center' }}>
                Public registration is disabled. Ask your organization admin for an invite link.
              </Text>
            )}
          </VStack>
        </form>
      </Card>
    </div>
  );
};
