import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { Card } from '@astryxdesign/core/Card';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Icon } from '@astryxdesign/core/Icon';
import { TrashIcon, LinkIcon } from '@heroicons/react/24/outline';

export function Settings() {
  const { token, user } = useAuth();
  const toast = useToast();
  const isOrgAdmin = user?.role === 'org_admin' || user?.role === 'org_owner';
  const [org, setOrg] = useState<any>(null);
  const [providers, setProviders] = useState<any[]>([]);
  const [loading, setLoading] = useState(isOrgAdmin);
  
  const [newProvider, setNewProvider] = useState('openai');
  const [newApiKey, setNewApiKey] = useState('');
  const [newCustomBaseUrl, setNewCustomBaseUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<'general' | 'pricing' | 'audit' | 'security'>(
    isOrgAdmin ? 'general' : 'security'
  );
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Pricing Rules state
  const [pricingRules, setPricingRules] = useState<any[]>([]);
  const [pricingProviderFilter, setPricingProviderFilter] = useState('all');
  const [ruleProvider, setRuleProvider] = useState('openai');
  const [ruleModel, setRuleModel] = useState('');
  const [ruleInputPerMillion, setRuleInputPerMillion] = useState('');
  const [ruleCachedInputPerMillion, setRuleCachedInputPerMillion] = useState('');
  const [ruleOutputPerMillion, setRuleOutputPerMillion] = useState('');
  const [pricingMessage, setPricingMessage] = useState('');

  const fetchPricingRules = async () => {
    try {
      const res = await fetch('/api/v1/pricing-rules', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.data?.rules) {
        setPricingRules(data.data.rules);
      }
    } catch (err) {
      console.error(err);
    }
  };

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
    if (activeTab === 'pricing') fetchPricingRules();
  }, [activeTab, token]);

  const createPricingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setPricingMessage('');
    try {
      const res = await fetch('/api/v1/pricing-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          provider: ruleProvider,
          model: ruleModel.trim(),
          input_price_per_million: Number(ruleInputPerMillion),
          cached_input_price_per_million: ruleCachedInputPerMillion ? Number(ruleCachedInputPerMillion) : 0,
          output_price_per_million: Number(ruleOutputPerMillion),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPricingMessage(data.error || 'Failed to add pricing rule');
        return;
      }
      setRuleModel('');
      setRuleInputPerMillion('');
      setRuleCachedInputPerMillion('');
      setRuleOutputPerMillion('');
      setPricingMessage('Pricing rule added.');
      fetchPricingRules();
    } catch (err) {
      console.error(err);
      setPricingMessage('Failed to add pricing rule');
    }
  };

  const retirePricingRule = async (id: string) => {
    setPricingMessage('');
    const today = new Date().toISOString().split('T')[0];
    try {
      const res = await fetch(`/api/v1/pricing-rules/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ effective_to: today }),
      });
      if (res.ok) {
        fetchPricingRules();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const deletePricingRule = async (id: string) => {
    setPricingMessage('');
    try {
      const res = await fetch(`/api/v1/pricing-rules/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setPricingMessage(data.error || 'Could not delete pricing rule');
        return;
      }
      fetchPricingRules();
    } catch (err) {
      console.error(err);
    }
  };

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
    if (isOrgAdmin) {
      fetchData();
    } else {
      setLoading(false);
    }
  }, [token, isOrgAdmin]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('New password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match');
      return;
    }
    setIsChangingPassword(true);
    try {
      const res = await fetch('/api/v1/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        credentials: 'include',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to update password');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password updated. Other sessions have been signed out.');
    } catch {
      toast.error('Failed to update password');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const connectProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/v1/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          provider: newProvider,
          api_key: newApiKey,
          ...(newCustomBaseUrl.trim() ? { custom_base_url: newCustomBaseUrl.trim() } : {}),
        })
      });
      if (res.ok) {
        setNewApiKey('');
        setNewCustomBaseUrl('');
        toast.success(`${newProvider} API key connected`);
        fetchData();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Failed to connect provider');
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to connect provider');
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
        toast.success('Provider disconnected');
        fetchData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) return <Text type="body">Loading settings...</Text>;

  return (
    <VStack gap={6} style={{ maxWidth: 1000, margin: '0 auto' }}>
      <HStack hAlign="between" vAlign="center">
        <VStack gap={1}>
          <Heading level={2}>{isOrgAdmin ? 'Organization Settings' : 'Account Settings'}</Heading>
          <Text type="supporting" color="secondary">
            {isOrgAdmin
              ? 'Manage your organization profile, provider integrations, pricing catalog, and account security.'
              : 'Manage your account password and security settings.'}
          </Text>
        </VStack>
      </HStack>

      <HStack gap={4} style={{ borderBottom: '1px solid var(--color-border)', paddingBottom: 16 }}>
        {isOrgAdmin && (
          <>
            <Button 
              variant={activeTab === 'general' ? 'primary' : 'ghost'} 
              label="General" 
              onClick={() => setActiveTab('general')} 
            />
            <Button 
              variant={activeTab === 'pricing' ? 'primary' : 'ghost'} 
              label="Model Pricing" 
              onClick={() => setActiveTab('pricing')} 
            />
            <Button 
              variant={activeTab === 'audit' ? 'primary' : 'ghost'} 
              label="Audit Logs" 
              onClick={() => setActiveTab('audit')} 
            />
          </>
        )}
        <Button 
          variant={activeTab === 'security' ? 'primary' : 'ghost'} 
          label="Security" 
          onClick={() => setActiveTab('security')} 
        />
      </HStack>

      {activeTab === 'security' && (
        <Card padding={6}>
          <Heading level={4} style={{ marginBottom: 8 }}>Change Password</Heading>
          <Text type="supporting" color="secondary" style={{ marginBottom: 20 }}>
            Updating your password immediately revokes refresh sessions on other devices.
          </Text>
          <form onSubmit={handleChangePassword} style={{ maxWidth: 420 }}>
            <VStack gap={4}>
              <TextInput
                label="Current Password"
                type="password"
                value={currentPassword}
                onChange={setCurrentPassword}
                isRequired
              />
              <TextInput
                label="New Password (min 8 chars)"
                type="password"
                value={newPassword}
                onChange={setNewPassword}
                isRequired
              />
              <TextInput
                label="Confirm New Password"
                type="password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                isRequired
              />
              <Button
                type="submit"
                variant="primary"
                label={isChangingPassword ? 'Updating...' : 'Update Password'}
                style={{ alignSelf: 'flex-start' }}
              />
            </VStack>
          </form>
        </Card>
      )}

      {isOrgAdmin && activeTab === 'general' && (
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
                    {p.custom_base_url ? ` • ${p.custom_base_url}` : ''}
                  </Text>
                </VStack>
              </HStack>
              <Button variant="ghost" label="Disconnect" onClick={() => removeProvider(p.id)} icon={<Icon icon={TrashIcon} style={{color: 'red'}} />} />
            </HStack>
          ))}
          {providers.length === 0 && <Text type="supporting" color="secondary">No providers connected yet.</Text>}
        </VStack>

        <form onSubmit={connectProvider}>
          <VStack gap={3}>
            <HStack gap={4} vAlign="end">
              <div style={{ width: 220 }}>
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
                  <option value="openrouter">OpenRouter</option>
                  <option value="together">Together AI</option>
                  <option value="deepseek">DeepSeek</option>
                  <option value="custom">Custom OpenAI-Compatible</option>
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <TextInput 
                  label="API Key" 
                  type="password"
                  value={newApiKey} 
                  onChange={setNewApiKey} 
                  placeholder="sk-..."
                  isRequired 
                />
              </div>
              <Button type="submit" variant="primary" label={isSubmitting ? "Connecting..." : "Connect Provider"} />
            </HStack>
            <TextInput
              label={newProvider === 'custom' ? 'Custom Base URL (Required)' : 'Custom Base URL (Optional — e.g. Azure OpenAI / vLLM)'}
              value={newCustomBaseUrl}
              onChange={setNewCustomBaseUrl}
              placeholder="https://my-gateway.example.com/v1"
              isRequired={newProvider === 'custom'}
            />
          </VStack>
        </form>
        </Card>
        </>
      )}

      {activeTab === 'pricing' && (
        <VStack gap={6}>
          <Card padding={6}>
            <Heading level={4} style={{ marginBottom: 8 }}>Add or Override Model Pricing</Heading>
            <Text type="supporting" color="secondary" style={{ marginBottom: 20 }}>
              Prices are entered in USD per 1 million tokens. Dated model snapshots (e.g. gpt-4o-2024-08-06) automatically inherit the closest matching prefix rule.
            </Text>
            <form onSubmit={createPricingRule}>
              <VStack gap={4}>
                <HStack gap={4} vAlign="end">
                  <div style={{ width: 170 }}>
                    <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>Provider</Text>
                    <select
                      value={ruleProvider}
                      onChange={(e: any) => setRuleProvider(e.target.value)}
                      style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 6, backgroundColor: 'transparent' }}
                    >
                      <option value="openai">OpenAI</option>
                      <option value="anthropic">Anthropic</option>
                      <option value="gemini">Google Gemini</option>
                      <option value="groq">Groq</option>
                      <option value="openrouter">OpenRouter</option>
                      <option value="together">Together AI</option>
                      <option value="deepseek">DeepSeek</option>
                      <option value="custom">Custom</option>
                    </select>
                  </div>
                  <div style={{ flex: 2 }}>
                    <TextInput label="Model ID" value={ruleModel} onChange={setRuleModel} placeholder="e.g. gpt-4o" isRequired />
                  </div>
                  <div style={{ flex: 1 }}>
                    <TextInput label="Input ($ / 1M)" value={ruleInputPerMillion} onChange={setRuleInputPerMillion} placeholder="2.50" isRequired />
                  </div>
                  <div style={{ flex: 1 }}>
                    <TextInput label="Cached ($ / 1M)" value={ruleCachedInputPerMillion} onChange={setRuleCachedInputPerMillion} placeholder="1.25" />
                  </div>
                  <div style={{ flex: 1 }}>
                    <TextInput label="Output ($ / 1M)" value={ruleOutputPerMillion} onChange={setRuleOutputPerMillion} placeholder="10.00" isRequired />
                  </div>
                  <Button type="submit" variant="primary" label="Save Rule" />
                </HStack>
                {pricingMessage && (
                  <Text type="supporting" color="secondary">{pricingMessage}</Text>
                )}
              </VStack>
            </form>
          </Card>

          <Card padding={6}>
            <HStack hAlign="between" vAlign="center" style={{ marginBottom: 16 }}>
              <Heading level={4}>Active Pricing Catalog</Heading>
              <select
                value={pricingProviderFilter}
                onChange={(e: any) => setPricingProviderFilter(e.target.value)}
                style={{ padding: '6px 12px', border: '1px solid var(--color-border)', borderRadius: 6, backgroundColor: 'transparent' }}
              >
                <option value="all">All Providers</option>
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="gemini">Google Gemini</option>
                <option value="groq">Groq</option>
                <option value="openrouter">OpenRouter</option>
                <option value="together">Together AI</option>
                <option value="deepseek">DeepSeek</option>
                <option value="custom">Custom</option>
              </select>
            </HStack>

            <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                  <th style={{ padding: '10px 8px' }}><Text type="supporting" weight="semibold">Provider</Text></th>
                  <th style={{ padding: '10px 8px' }}><Text type="supporting" weight="semibold">Model</Text></th>
                  <th style={{ padding: '10px 8px' }}><Text type="supporting" weight="semibold">Input ($ / 1M)</Text></th>
                  <th style={{ padding: '10px 8px' }}><Text type="supporting" weight="semibold">Cached ($ / 1M)</Text></th>
                  <th style={{ padding: '10px 8px' }}><Text type="supporting" weight="semibold">Output ($ / 1M)</Text></th>
                  <th style={{ padding: '10px 8px' }}><Text type="supporting" weight="semibold">Effective From</Text></th>
                  <th style={{ padding: '10px 8px' }}><Text type="supporting" weight="semibold">Actions</Text></th>
                </tr>
              </thead>
              <tbody>
                {pricingRules
                  .filter(r => pricingProviderFilter === 'all' || r.provider_name === pricingProviderFilter)
                  .map(r => (
                    <tr key={r.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                      <td style={{ padding: '10px 8px' }}><Text type="body">{r.provider_display_name || r.provider_name}</Text></td>
                      <td style={{ padding: '10px 8px' }}><Text type="body" weight="semibold">{r.model}</Text></td>
                      <td style={{ padding: '10px 8px' }}><Text type="body">${(Number(r.input_price_per_unit) * 1_000_000).toFixed(3)}</Text></td>
                      <td style={{ padding: '10px 8px' }}>
                        <Text type="supporting" color="secondary">
                          {Number(r.cached_input_price_per_unit || 0) > 0
                            ? `$${(Number(r.cached_input_price_per_unit) * 1_000_000).toFixed(3)}`
                            : '—'}
                        </Text>
                      </td>
                      <td style={{ padding: '10px 8px' }}><Text type="body">${(Number(r.output_price_per_unit) * 1_000_000).toFixed(3)}</Text></td>
                      <td style={{ padding: '10px 8px' }}><Text type="supporting" color="secondary">{new Date(r.effective_from).toISOString().split('T')[0]}</Text></td>
                      <td style={{ padding: '10px 8px' }}>
                        <HStack gap={2}>
                          <Button variant="ghost" label="Retire" onClick={() => retirePricingRule(r.id)} />
                          <Button variant="ghost" label="Delete" onClick={() => deletePricingRule(r.id)} icon={<Icon icon={TrashIcon} style={{ color: 'red' }} />} />
                        </HStack>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {pricingRules.length === 0 && (
              <Text type="supporting" color="secondary" style={{ marginTop: 16 }}>
                No active pricing rules found. Run database migrations or add a rule above.
              </Text>
            )}
          </Card>
        </VStack>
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
