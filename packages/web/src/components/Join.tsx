import { useState, useEffect } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { useAuth } from '../contexts/AuthContext';

export const Join = ({ token }: { token: string }) => {
  const { login } = useAuth();
  const [inviteData, setInviteData] = useState<any>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    // Validate token
    fetch(`/api/v1/invites/${token}`)
      .then(res => res.json())
      .then(data => {
        if (data.error) {
          setError(data.error.message);
        } else {
          setInviteData(data.data);
        }
      })
      .catch(() => {
        setError('Failed to load invitation. Link may be invalid or expired.');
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
        body: JSON.stringify({ name, password })
      });

      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data?.error?.message || 'Failed to join');
      }

      // Automatically log the user in
      login(data.data.token, data.data.user);
      
      // Clean up the URL parameter
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div style={{ height: '100svh', width: '100vw', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--cw-bg)', padding: 16, boxSizing: 'border-box' }}>
      <Card style={{ width: '100%', maxWidth: 420, boxShadow: 'var(--cw-shadow)' }}>
        {error ? (
          <VStack gap={4} padding={6}>
            <Heading level={3}>Invalid Invitation</Heading>
            <Text type="body" style={{ color: 'var(--cw-red-text)' }}>{error}</Text>
            <Button variant="secondary" label="Go to Login" onClick={() => window.location.href = '/'} />
          </VStack>
        ) : !inviteData ? (
          <VStack gap={4} padding={6}>
            <Text type="body">Verifying invitation...</Text>
          </VStack>
        ) : (
          <form onSubmit={handleSubmit}>
            <VStack gap={4} padding={6}>
              <Heading level={3}>Join Organization</Heading>
              <Text type="body" color="secondary">
                You have been invited to join an organization. Complete your profile to accept the invitation.
              </Text>
              
              <div style={{ padding: 12, backgroundColor: 'var(--cw-surface-subtle)', border: '1px solid var(--cw-border)', borderRadius: 6 }}>
                <Text type="supporting" color="secondary">Email Address</Text>
                <Text type="body" weight="semibold">{inviteData.email}</Text>
              </div>

              <TextInput 
                label="Full Name" 
                value={name} 
                onChange={setName} 
                isRequired 
              />
              <HStack vAlign="end" gap={2}>
                <div style={{ flexGrow: 1 }}>
                  <TextInput 
                    label="Password" 
                    type={showPassword ? 'text' : 'password'} 
                    value={password} 
                    onChange={setPassword} 
                    isRequired 
                  />
                </div>
                <Button 
                  type="button" 
                  variant="secondary" 
                  label={showPassword ? "Hide" : "Show"} 
                  onClick={() => setShowPassword(!showPassword)}
                />
              </HStack>
              
              <Button type="submit" variant="primary" label={isSubmitting ? "Joining..." : "Join"} />
            </VStack>
          </form>
        )}
      </Card>
    </div>
  );
};
