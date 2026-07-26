import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Card } from '@astryxdesign/core/Card';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Icon } from '@astryxdesign/core/Icon';
import { TrashIcon, LinkIcon } from '@heroicons/react/24/outline';

export function Settings() {
  const { token, user } = useAuth();
  const [org, setOrg] = useState<any>(null);
  const [providers, setProviders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [newProvider, setNewProvider] = useState('openai');
  const [newApiKey, setNewApiKey] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<'general'|'audit'>('general');
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  const fetchAuditLogs = async () => {
    try {
      const res = await fetch('/api/v1/org/audit-logs', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.data) {
        setAuditLogs(data.data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (activeTab === 'audit') fetchAuditLogs();
  }, [activeTab, token]);

  const fetchData = async () => {
    try {
      const [orgRes, provRes] = await Promise.all([
        fetch('/api/v1/org/settings', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/v1/providers', { headers: { Authorization: `Bearer ${token}` } })
      ]);
      const orgData = await orgRes.json();
      const provData = await provRes.json();
      
      if (orgData.data) {
        setOrg(orgData.data.organization);
      }
      if (provData.data) {
        setProviders(provData.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [token]);

  const connectProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/v1/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ provider: newProvider, api_key: newApiKey })
      });
      if (res.ok) {
        setNewApiKey('');
        fetchData();
      } else {
        const data = await res.json();
        alert(data.error);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const removeProvider = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/providers/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        fetchData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) return <Text type="body">Loading settings...</Text>;
  if (user?.role !== 'org_admin' && user?.role !== 'org_owner') {
    return (
      <Card padding={6}>
        <Heading level={4}>Settings</Heading>
        <Text type="body" color="secondary" style={{ marginTop: 16 }}>You do not have permission to view organization settings.</Text>
      </Card>
    );
  }

  return (
    <VStack gap={6} style={{ maxWidth: 1000, margin: '0 auto' }}>
      <HStack hAlign="between" vAlign="center">
        <VStack gap={1}>
          <Heading level={2}>Organization Settings</Heading>
          <Text type="supporting" color="secondary">Manage your organization profile and provider integrations.</Text>
        </VStack>
      </HStack>

      <HStack gap={4} style={{ borderBottom: '1px solid var(--color-border)', paddingBottom: 16 }}>
        <Button 
          variant={activeTab === 'general' ? 'primary' : 'ghost'} 
          label="General" 
          onClick={() => setActiveTab('general')} 
        />
        <Button 
          variant={activeTab === 'audit' ? 'primary' : 'ghost'} 
          label="Audit Logs" 
          onClick={() => setActiveTab('audit')} 
        />
      </HStack>

      {activeTab === 'general' && (
        <>
          <Card padding={6}>
            <Heading level={4} style={{ marginBottom: 16 }}>Organization Profile</Heading>
        {org && (
          <VStack gap={4}>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">Organization Name</Text>
              <Text type="body" weight="semibold">{org.name}</Text>
            </VStack>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">Organization Slug</Text>
              <Text type="body" weight="semibold">{org.slug}</Text>
            </VStack>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">Organization ID</Text>
              <Text type="supporting" color="secondary">{org.id}</Text>
            </VStack>
          </VStack>
        )}
      </Card>

      <Card padding={6}>
        <Heading level={4} style={{ marginBottom: 16 }}>Provider Integrations</Heading>
        <Text type="supporting" color="secondary" style={{ marginBottom: 24 }}>
          Connect your API keys from AI providers. We encrypt these securely using AES-256-GCM. 
          CostWatcher will use these keys to forward requests made by your teams.
        </Text>
        
        <VStack gap={3} style={{ marginBottom: 32 }}>
          {providers.map(p => (
            <HStack key={p.id} hAlign="between" vAlign="center" style={{ padding: 16, border: '1px solid var(--color-border)', borderRadius: 6 }}>
              <HStack gap={3} vAlign="center">
                <Icon icon={LinkIcon} color="secondary" />
                <VStack gap={1}>
                  <Text type="body" weight="semibold" style={{textTransform: 'capitalize'}}>{p.provider}</Text>
                  <Text type="supporting" color="secondary">
                    {p.team_id ? `Scoped to Team: ${p.team_id}` : 'Organization-wide Default'}
                  </Text>
                </VStack>
              </HStack>
              <Button variant="ghost" label="Disconnect" onClick={() => removeProvider(p.id)} icon={<Icon icon={TrashIcon} style={{color: 'red'}} />} />
            </HStack>
          ))}
          {providers.length === 0 && <Text type="supporting" color="secondary">No providers connected yet.</Text>}
        </VStack>

        <form onSubmit={connectProvider}>
          <HStack gap={4} vAlign="end">
            <div style={{ width: 200 }}>
              <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>Provider</Text>
              <select 
                value={newProvider}
                onChange={(e: any) => setNewProvider(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 6, backgroundColor: 'transparent' }}
              >
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="gemini">Google Gemini</option>
                <option value="groq">Groq</option>
              </select>
            </div>
            <div style={{ flex: 1 }}>
              <TextInput 
                label="API Key" 
                type="password"
                value={newApiKey} 
                onChange={setNewApiKey} 
                placeholder={`sk-...`}
                isRequired 
              />
            </div>
              <Button type="submit" variant="primary" label={isSubmitting ? "Connecting..." : "Connect Provider"} />
            </HStack>
          </form>
        </Card>
        </>
      )}

      {activeTab === 'audit' && (
        <Card padding={6}>
          <Heading level={4} style={{ marginBottom: 16 }}>Security Audit Logs</Heading>
          <Text type="supporting" color="secondary" style={{ marginBottom: 24 }}>
            A chronological history of critical administrative and security actions within your organization.
          </Text>

          <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                <th style={{ padding: '12px 0' }}><Text type="supporting" weight="semibold">Timestamp</Text></th>
                <th style={{ padding: '12px 0' }}><Text type="supporting" weight="semibold">Actor</Text></th>
                <th style={{ padding: '12px 0' }}><Text type="supporting" weight="semibold">Action</Text></th>
                <th style={{ padding: '12px 0' }}><Text type="supporting" weight="semibold">Target</Text></th>
                <th style={{ padding: '12px 0' }}><Text type="supporting" weight="semibold">Metadata</Text></th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map((log) => (
                <tr key={log.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                  <td style={{ padding: '12px 0' }}>
                    <Text type="supporting">{new Date(log.created_at).toLocaleString()}</Text>
                  </td>
                  <td style={{ padding: '12px 0' }}>
                    <Text type="supporting">{log.actor_name} ({log.actor_email})</Text>
                  </td>
                  <td style={{ padding: '12px 0' }}>
                    <Text type="supporting" weight="semibold" style={{ color: 'var(--color-primary)' }}>{log.action}</Text>
                  </td>
                  <td style={{ padding: '12px 0' }}>
                    <Text type="supporting">{log.target_type}: {log.target_id}</Text>
                  </td>
                  <td style={{ padding: '12px 0' }}>
                    <pre style={{ margin: 0, fontSize: 11, background: '#f5f5f5', padding: 4, borderRadius: 4, maxWidth: 200, overflowX: 'auto' }}>
                      {JSON.stringify(log.metadata)}
                    </pre>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {auditLogs.length === 0 && <Text type="supporting" color="secondary" style={{ marginTop: 16 }}>No audit logs found.</Text>}
        </Card>
      )}
    </VStack>
  );
}
