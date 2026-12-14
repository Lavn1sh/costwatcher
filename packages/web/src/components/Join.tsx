import { useState, useEffect } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Icon } from '@astryxdesign/core/Icon';
import { CurrencyDollarIcon, MoonIcon, SunIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../contexts/AuthContext';
import { SkeletonRows } from './ui';

export const Join = ({
  token,
  mode = 'light',
  onToggleMode,
}: {
  token: string;
  mode?: 'light' | 'dark';
  onToggleMode?: () => void;
}) => {
  const { login } = useAuth();
  const [inviteData, setInviteData] = useState<any>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    fetch(`/api/v1/invites/${token}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.error) {
          setError(data.error.message || data.error);
        } else {
          setInviteData(data.data);
        }
      })
      .catch(() => {
        setError('Failed to load invitation. The link may be invalid or expired.');
      });
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError('');

    try {
      const res = await fetch(`/api/v1/invites/${token}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name, password }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data?.error?.message || data?.error || 'Failed to join');
      }

      login(data.data.token, data.data.user);
      window.history.replaceState({}, document.title, window.location.pathname);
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

          {error && !inviteData ? (
            <VStack gap={4}>
              <Heading level={3}>Invalid Invitation</Heading>
              <div className="cw-alert cw-alert--error" role="alert">
                {error}
              </div>
              <Button variant="secondary" width="100%" label="Go to Sign In" onClick={() => (window.location.href = '/')} />
            </VStack>
          ) : !inviteData ? (
            <VStack gap={3}>
              <Text type="supporting" color="secondary">
                Verifying invitation...
              </Text>
              <SkeletonRows rows={3} height={36} />
            </VStack>
          ) : (
            <form onSubmit={handleSubmit}>
              <VStack gap={4}>
                <Heading level={3}>Join Organization</Heading>
                <Text type="supporting" color="secondary" style={{ lineHeight: 1.45 }}>
                  Complete your profile below to accept the invitation and access your workspace.
                </Text>

                <div
                  style={{
                    padding: 12,
                    backgroundColor: 'var(--cw-surface-subtle)',
                    border: '1px solid var(--cw-border)',
                    borderRadius: 6,
                  }}
                >
                  <Text type="supporting" color="secondary">
                    Invited Email
                  </Text>
                  <div>
                    <Text type="body" weight="semibold">
                      {inviteData.email}
                    </Text>
                  </div>
                </div>

                <TextInput label="Full Name" value={name} onChange={setName} isRequired />
                <HStack vAlign="end" gap={2}>
                  <div style={{ flexGrow: 1 }}>
                    <TextInput
                      label="Password (min 8 chars)"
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

                {error && (
                  <div className="cw-alert cw-alert--error" role="alert">
                    {error}
                  </div>
                )}

                <Button type="submit" variant="primary" width="100%" isLoading={isSubmitting} label="Accept & Join" />
              </VStack>
            </form>
          )}
        </VStack>
      </Card>
    </div>
  );
};
