import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { Card } from '@astryxdesign/core/Card';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Icon } from '@astryxdesign/core/Icon';
import { TrashIcon, BellAlertIcon, PlusIcon } from '@heroicons/react/24/outline';

export function Policies() {
  const { token, user } = useAuth();
  const toast = useToast();
  const [policies, setPolicies] = useState<any[]>([]);
  const [channels, setChannels] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDeletePolicyId, setConfirmDeletePolicyId] = useState<string | null>(null);
  const [confirmDeleteChannelId, setConfirmDeleteChannelId] = useState<string | null>(null);
  const [newWebhookSecret, setNewWebhookSecret] = useState<string | null>(null);
  const [testingChannelId, setTestingChannelId] = useState<string | null>(null);

  // New Channel State
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelType, setNewChannelType] = useState('slack');
  const [newChannelConfig, setNewChannelConfig] = useState('');

  // New Policy State
  const [newPolicyName, setNewPolicyName] = useState('');
  const [newPolicyCondition, setNewPolicyCondition] = useState('daily_spend_exceeds');
  const [newPolicyAmount, setNewPolicyAmount] = useState('');
  const [newPolicySeverity, setNewPolicySeverity] = useState('warning');
  const [selectedChannel, setSelectedChannel] = useState('');

  const fetchData = async () => {
    try {
      const [polRes, chanRes] = await Promise.all([
        fetch('/api/v1/policies', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/v1/policies/channels', { headers: { Authorization: `Bearer ${token}` } })
      ]);
      const polData = await polRes.json();
      const chanData = await chanRes.json();
      if (polData.data) setPolicies(polData.data);
      if (chanData.data) setChannels(chanData.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [token]);

  const createChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      let configObj = {};
      if (newChannelType === 'email') configObj = { email: newChannelConfig };
      else configObj = { url: newChannelConfig };

      const res = await fetch('/api/v1/policies/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: newChannelName,
          type: newChannelType,
          config: configObj,
          ...(user?.role === 'team_lead' && user.teamId ? { team_id: user.teamId } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to create channel');
        return;
      }
      if (data.data?.signing_secret) {
        setNewWebhookSecret(data.data.signing_secret);
      }
      toast.success('Notification channel added');
      setNewChannelName('');
      setNewChannelConfig('');
      fetchData();
    } catch (err) {
      console.error(err);
    }
  };

  const testChannel = async (channelId: string) => {
    setTestingChannelId(channelId);
    try {
      const res = await fetch(`/api/v1/policies/channels/${channelId}/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Test delivery failed');
        return;
      }
      toast.success(data.data?.message || 'Test alert delivered');
    } catch {
      toast.error('Test delivery failed');
    } finally {
      setTestingChannelId(null);
    }
  };

  const createPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      let conditionValue = {};
      if (newPolicyCondition === 'daily_spend_exceeds') {
        conditionValue = { amount: Number(newPolicyAmount) };
      } else if (newPolicyCondition === 'budget_percentage_exceeds') {
        conditionValue = { percentage: Number(newPolicyAmount) };
      }

      const body = {
        name: newPolicyName,
        condition_type: newPolicyCondition,
        condition_value: conditionValue,
        severity: newPolicySeverity,
        channel_ids: selectedChannel ? [selectedChannel] : [],
        ...(user?.role === 'team_lead' && user.teamId ? { team_id: user.teamId } : {})
      };

      const res = await fetch('/api/v1/policies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Failed to create policy');
        return;
      }
      toast.success('Policy created');
      setNewPolicyName('');
      setNewPolicyAmount('');
      fetchData();
    } catch (err) {
      console.error(err);
    }
  };

  const deleteChannel = async (id: string) => {
    const res = await fetch(`/api/v1/policies/channels/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    setConfirmDeleteChannelId(null);
    if (res.ok) {
      toast.success('Channel deleted');
      fetchData();
    } else {
      toast.error('Failed to delete channel');
    }
  };

  const deletePolicy = async (id: string) => {
    const res = await fetch(`/api/v1/policies/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    setConfirmDeletePolicyId(null);
    if (res.ok) {
      toast.success('Policy deleted');
      fetchData();
    } else {
      toast.error('Failed to delete policy');
    }
  };

  if (loading) return <Text type="body">Loading policies...</Text>;
  
  if (!['org_owner', 'org_admin', 'team_lead'].includes(user?.role || '')) {
    return <Text type="body" color="secondary">You do not have permission to view this page.</Text>;
  }

  return (
    <VStack gap={6} style={{ maxWidth: 1000, margin: '0 auto' }}>
      <VStack gap={1}>
        <Heading level={2}>Policies & Notifications</Heading>
        <Text type="supporting" color="secondary">Define custom thresholds and route alerts to external channels.</Text>
      </VStack>

      <HStack gap={6} style={{ alignItems: 'flex-start' }}>
        
        {/* POLICIES SECTION */}
        <VStack gap={4} style={{ flex: 2 }}>
          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={4}>Active Policies</Heading>
              {policies.map(p => (
                <Card key={p.id} style={{ padding: 16, border: '1px solid var(--color-border)' }}>
                  <HStack hAlign="between" vAlign="center">
                    <VStack gap={1}>
                      <Text type="body" weight="semibold">{p.name}</Text>
                      <Text type="supporting" color="secondary">
                        {p.condition_type === 'daily_spend_exceeds' 
                          ? `Alert if daily spend > $${p.condition_value.amount}` 
                          : `Alert if budget utilization > ${p.condition_value.percentage}%`}
                      </Text>
                      <HStack gap={2} vAlign="center" style={{ marginTop: 8 }}>
                        <span className={`cw-badge ${p.severity === 'critical' ? 'cw-badge--danger' : p.severity === 'warning' ? 'cw-badge--warning' : 'cw-badge--info'}`}>
                          {p.severity.toUpperCase()}
                        </span>
                        {p.channels && p.channels.length > 0 && (
                          <Text type="supporting" color="secondary">Routing to: {p.channels.map((c: any) => c.name).join(', ')}</Text>
                        )}
                      </HStack>
                    </VStack>
                    {confirmDeletePolicyId === p.id ? (
                      <HStack gap={2}>
                        <Button variant="primary" label="Confirm" onClick={() => deletePolicy(p.id)} />
                        <Button variant="ghost" label="Cancel" onClick={() => setConfirmDeletePolicyId(null)} />
                      </HStack>
                    ) : (
                      <Button variant="ghost" onClick={() => setConfirmDeletePolicyId(p.id)} icon={<Icon icon={TrashIcon} style={{color: 'red'}} />} label="Delete" />
                    )}
                  </HStack>
                </Card>
              ))}
              {policies.length === 0 && <Text type="supporting" color="secondary">No active policies found.</Text>}
            </VStack>
          </Card>

          <Card padding={5}>
            <Heading level={4} style={{ marginBottom: 16 }}>Create New Policy</Heading>
            <form onSubmit={createPolicy}>
              <VStack gap={4}>
                <TextInput label="Policy Name" value={newPolicyName} onChange={setNewPolicyName} isRequired placeholder="e.g. Daily Spend Anomaly" />
                <HStack gap={4}>
                  <div style={{ flex: 1 }}>
                    <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>Condition</Text>
                    <select 
                      className="cw-select"
                      value={newPolicyCondition}
                      onChange={(e: any) => setNewPolicyCondition(e.target.value)}
                    >
                      <option value="daily_spend_exceeds">Daily Spend Exceeds ($)</option>
                      <option value="budget_percentage_exceeds">Budget Usage Exceeds (%)</option>
                    </select>
                  </div>
                  <div style={{ flex: 1 }}>
                    <TextInput label="Threshold Value" value={newPolicyAmount} onChange={setNewPolicyAmount} isRequired />
                  </div>
                </HStack>
                <HStack gap={4}>
                  <div style={{ flex: 1 }}>
                    <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>Severity</Text>
                    <select 
                      className="cw-select"
                      value={newPolicySeverity}
                      onChange={(e: any) => setNewPolicySeverity(e.target.value)}
                    >
                      <option value="info">Info</option>
                      <option value="warning">Warning</option>
                      <option value="critical">Critical</option>
                    </select>
                  </div>
                  <div style={{ flex: 1 }}>
                    <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>Notification Channel</Text>
                    <select 
                      className="cw-select"
                      value={selectedChannel}
                      onChange={(e: any) => setSelectedChannel(e.target.value)}
                    >
                      <option value="">(None)</option>
                      {channels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                </HStack>
                <Button type="submit" variant="primary" label="Create Policy" icon={<Icon icon={PlusIcon} />} style={{ alignSelf: 'flex-start' }} />
              </VStack>
            </form>
          </Card>
        </VStack>

        {/* CHANNELS SECTION */}
        <VStack gap={4} style={{ flex: 1 }}>
          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={4}>Notification Channels</Heading>
              {newWebhookSecret && (
                <div className="cw-callout-success">
                  <VStack gap={2}>
                    <HStack hAlign="between" vAlign="center">
                      <Text type="supporting" weight="semibold">Webhook HMAC Signing Secret (shown once):</Text>
                      <Button variant="ghost" label="Dismiss" onClick={() => setNewWebhookSecret(null)} />
                    </HStack>
                    <code className="cw-inline-code" style={{ wordBreak: 'break-all' }}>{newWebhookSecret}</code>
                    <Button
                      variant="secondary"
                      label="Copy Secret"
                      onClick={() => {
                        navigator.clipboard.writeText(newWebhookSecret);
                        toast.success('Signing secret copied');
                      }}
                    />
                  </VStack>
                </div>
              )}
              {channels.map(c => (
                <HStack key={c.id} hAlign="between" vAlign="center" style={{ padding: 12, border: '1px solid var(--cw-border)', borderRadius: 8 }}>
                  <VStack gap={1}>
                    <HStack gap={2} vAlign="center">
                      <Icon icon={BellAlertIcon} size="sm" color="secondary" />
                      <Text type="body" weight="semibold">{c.name}</Text>
                    </HStack>
                    <HStack gap={2} vAlign="center">
                      <span className={`cw-badge ${c.type === 'slack' ? 'cw-badge--success' : c.type === 'discord' ? 'cw-badge--info' : 'cw-badge--neutral'}`}>
                        {c.type.toUpperCase()}
                      </span>
                      {c.has_signing_secret && <span className="cw-badge cw-badge--neutral">HMAC-SHA256</span>}
                    </HStack>
                  </VStack>
                  <HStack gap={1} vAlign="center">
                    <Button
                      variant="ghost"
                      label={testingChannelId === c.id ? 'Testing...' : 'Test'}
                      onClick={() => testChannel(c.id)}
                    />
                    {confirmDeleteChannelId === c.id ? (
                      <HStack gap={1}>
                        <Button variant="primary" label="Confirm" onClick={() => deleteChannel(c.id)} />
                        <Button variant="ghost" label="Cancel" onClick={() => setConfirmDeleteChannelId(null)} />
                      </HStack>
                    ) : (
                      <Button variant="ghost" onClick={() => setConfirmDeleteChannelId(c.id)} icon={<Icon icon={TrashIcon} style={{color: 'red'}} />} label="" />
                    )}
                  </HStack>
                </HStack>
              ))}
              {channels.length === 0 && <Text type="supporting" color="secondary">No channels configured.</Text>}
            </VStack>
          </Card>

          <Card padding={5}>
            <Heading level={4} style={{ marginBottom: 16 }}>Add Channel</Heading>
            <form onSubmit={createChannel}>
              <VStack gap={3}>
                <TextInput label="Channel Name" value={newChannelName} onChange={setNewChannelName} isRequired />
                <div style={{ width: '100%' }}>
                  <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>Channel Type</Text>
                  <select 
                    className="cw-select"
                    value={newChannelType}
                    onChange={(e: any) => setNewChannelType(e.target.value)}
                  >
                    <option value="slack">Slack Incoming Webhook</option>
                    <option value="discord">Discord Webhook</option>
                    <option value="webhook">Generic HTTP Webhook (HMAC-Signed)</option>
                    <option value="email">Email (SMTP)</option>
                  </select>
                </div>
                <TextInput
                  label={newChannelType === 'email' ? 'Email Address' : 'Webhook URL'}
                  placeholder={
                    newChannelType === 'slack'
                      ? 'https://hooks.slack.com/services/...'
                      : newChannelType === 'discord'
                        ? 'https://discord.com/api/webhooks/...'
                        : newChannelType === 'email'
                          ? 'alerts@company.com'
                          : 'https://api.company.com/webhooks/costwatcher'
                  }
                  value={newChannelConfig}
                  onChange={setNewChannelConfig}
                  isRequired
                />
                <Text type="supporting" color="secondary">
                  Connected channels automatically receive all anomaly, budget, and policy alerts for your organization.
                </Text>
                <Button type="submit" variant="secondary" label="Add Channel" />
              </VStack>
            </form>
          </Card>
        </VStack>
      </HStack>
    </VStack>
  );
}
