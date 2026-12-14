import { useState } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { useAuth } from '../contexts/AuthContext';

export const Login = () => {
  const { login } = useAuth();
  const [isRegistering, setIsRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const endpoint = isRegistering ? '/api/v1/auth/register' : '/api/v1/auth/login';
    const payload = isRegistering 
      ? { email, password, name, orgName }
      : { email, password };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });

      let data;
      try {
        data = await res.json();
      } catch (e) {
        throw new Error(`Server error: ${res.status} ${res.statusText}`);
      }
      
      if (!res.ok) {
        throw new Error(data?.error || 'Authentication failed');
      }

      login(data.data.token, data.data.user);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div style={{ height: '100svh', width: '100vw', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--color-surface)' }}>
      <Card style={{ width: 400 }}>
        <form onSubmit={handleSubmit}>
          <VStack gap={4} padding={6}>
            <Heading level={3}>{isRegistering ? 'Create an Account' : 'Welcome to CostWatcher'}</Heading>
            {isRegistering && (
              <>
                <TextInput 
                  label="Full Name" 
                  value={name} 
                  onChange={setName} 
                  isRequired 
                />
                <TextInput 
                  label="Organization Name" 
                  value={orgName} 
                  onChange={setOrgName} 
                  isRequired 
                />
              </>
            )}
            <TextInput 
              label="Email" 
              type="email" 
              value={email} 
              onChange={setEmail} 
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
            
            {error && <Text type="body" style={{ color: 'red' }}>{error}</Text>}

            <Button type="submit" variant="primary" label={isRegistering ? 'Sign Up' : 'Log In'} style={{ width: '100%' }} />

            <Button 
              type="button" 
              variant="ghost" 
              onClick={() => setIsRegistering(!isRegistering)} 
              label={isRegistering ? 'Already have an account? Log in' : "Don't have an account? Sign up"}
              style={{ width: '100%' }}
            />
          </VStack>
        </form>
      </Card>
    </div>
  );
};
