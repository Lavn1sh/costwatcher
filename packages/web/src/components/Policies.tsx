import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { EmptyState, ErrorBanner, FieldLabel, InlineConfirm, SkeletonRows } from './ui';
import { Card } from '@astryxdesign/core/Card';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Icon } from '@astryxdesign/core/Icon';
import { BellAlertIcon, PlusIcon } from '@heroicons/react/24/outline';

export function Policies() {
  const { token, user } = useAuth();
  const toast = useToast();
  const [policies, setPolicies] = useState<any[]>([]);
  const [channels, setChannels] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [confirmDeletePolicyId, setConfirmDeletePolicyId] = useState<string | null>(null);
  const [confirmDeleteChannelId, setConfirmDeleteChannelId] = useState<string | null>(null);
  const [newWebhookSecret, setNewWebhookSecret] = useState<string | null>(null);
  const [testingChannelId, setTestingChannelId] = useState<string | null>(null);
  const [isCreatingChannel, setIsCreatingChannel] = useState(false);
  const [isCreatingPolicy, setIsCreatingPolicy] = useState(false);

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

  const fetchData = useCallback(async () => {
    setLoadError('');
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [polRes, chanRes] = await Promise.all([
        fetch('/api/v1/policies', { headers }),
        fetch('/api/v1/policies/channels', { headers }),
      ]);
      if (!polRes.ok || !chanRes.ok) throw new Error('Failed to load policies');
      const [polData, chanData] = await Promise.all([polRes.json(), chanRes.json()]);
      setPolicies(polData.data || []);
      setChannels(chanData.data || []);
    } catch {
      setLoadError('Unable to load alert policies and notification channels.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const createChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreatingChannel(true);
    try {
      const configObj = newChannelType === 'email' ? { email: newChannelConfig } : { url: newChannelConfig };

      const res = await fetch('/api/v1/policies/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: newChannelName,
          type: newChannelType,
          config: configObj,
          ...(user?.role === 'team_lead' && user.teamId ? { team_id: user.teamId } : {}),
        }),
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
    } catch {
      toast.error('Failed to create channel');
    } finally {
      setIsCreatingChannel(false);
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
    setIsCreatingPolicy(true);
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
        ...(user?.role === 'team_lead' && user.teamId ? { team_id: user.teamId } : {}),
      };

      const res = await fetch('/api/v1/policies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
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
    } catch {
      toast.error('Failed to create policy');
    } finally {
      setIsCreatingPolicy(false);
    }
  };

  const deleteChannel = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/policies/channels/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      setConfirmDeleteChannelId(null);
      if (res.ok) {
        toast.success('Channel deleted');
        fetchData();
      } else {
        toast.error('Failed to delete channel');
      }
    } catch {
      toast.error('Failed to delete channel');
    }
  };

  const deletePolicy = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/policies/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      setConfirmDeletePolicyId(null);
      if (res.ok) {
        toast.success('Policy deleted');
        fetchData();
      } else {
        toast.error('Failed to delete policy');
      }
    } catch {
      toast.error('Failed to delete policy');
    }
  };

  if (loading) {
    return (
      <div className="cw-split-wide" style={{ maxWidth: 1080 }}>
        <Card padding={6}>
          <SkeletonRows rows={4} height={64} />
        </Card>
        <Card padding={6}>
          <SkeletonRows rows={3} height={60} />
        </Card>
      </div>
    );
  }

  if (!['org_owner', 'org_admin', 'team_lead'].includes(user?.role || '')) {
    return (
      <Card padding={6}>
        <EmptyState
          title="Insufficient permissions"
          description="Only organization owners, admins, and team leads can manage alert policies and notification channels."
        />
      </Card>
    );
  }

  return (
    <VStack gap={5} style={{ maxWidth: 1080 }}>
      <Text type="supporting" color="secondary">
        Define spend thresholds and route real-time alerts to Slack, Discord, HTTP webhooks, or email.
      </Text>

      {loadError && <ErrorBanner message={loadError} onRetry={fetchData} />}

      <div className="cw-split-wide">
        {/* POLICIES SECTION */}
        <VStack gap={5}>
          <Card padding={6}>
            <VStack gap={4}>
              <Heading level={4}>Active Policies</Heading>
              <VStack gap={3}>
                {policies.map((p) => (
                  <div key={p.id} className="cw-list-item">
                    <HStack hAlign="between" vAlign="center" gap={3} style={{ flexWrap: 'wrap' }}>
                      <VStack gap={1} style={{ minWidth: 0 }}>
                        <Text type="body" weight="semibold">
                          {p.name}
                        </Text>
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {p.condition_type === 'daily_spend_exceeds'
                            ? `Alert if daily spend exceeds $${p.condition_value.amount}`
                            : `Alert if budget utilization exceeds ${p.condition_value.percentage}%`}
                        </Text>
                        <HStack gap={2} vAlign="center" style={{ marginTop: 4, flexWrap: 'wrap' }}>
                          <span
                            className={`cw-badge ${
                              p.severity === 'critical'
                                ? 'cw-badge--danger'
                                : p.severity === 'warning'
                                  ? 'cw-badge--warning'
                                  : 'cw-badge--info'
                            }`}
                          >
                            {p.severity.toUpperCase()}
                          </span>
                          {p.channels && p.channels.length > 0 && (
                            <Text type="supporting" color="secondary">
                              Routing to: {p.channels.map((c: any) => c.name).join(', ')}
                            </Text>
                          )}
                        </HStack>
                      </VStack>
                      <InlineConfirm
                        isConfirming={confirmDeletePolicyId === p.id}
                        label="Delete"
                        confirmLabel="Confirm Delete"
                        onRequest={() => setConfirmDeletePolicyId(p.id)}
                        onConfirm={() => deletePolicy(p.id)}
                        onCancel={() => setConfirmDeletePolicyId(null)}
                      />
                    </HStack>
                  </div>
                ))}
                {policies.length === 0 && (
                  <EmptyState
                    title="No active policies"
                    description="Create a policy below to trigger automated alerts when daily spend or monthly budget utilization crosses your threshold."
                  />
                )}
              </VStack>
            </VStack>
          </Card>

          <Card padding={6}>
            <Heading level={4} style={{ marginBottom: 16 }}>
              Create New Policy
            </Heading>
            <form onSubmit={createPolicy}>
              <VStack gap={4}>
                <TextInput
                  label="Policy Name"
                  value={newPolicyName}
                  onChange={setNewPolicyName}
                  isRequired
                  placeholder="e.g. Daily Spend Spike"
                />
                <div className="cw-form-row">
                  <div style={{ flex: '1 1 200px' }}>
                    <FieldLabel htmlFor="policy-condition-select">Condition</FieldLabel>
                    <select
                      id="policy-condition-select"
                      className="cw-select"
                      value={newPolicyCondition}
                      onChange={(e) => setNewPolicyCondition(e.target.value)}
                    >
                      <option value="daily_spend_exceeds">Daily Spend Exceeds ($)</option>
                      <option value="budget_percentage_exceeds">Budget Usage Exceeds (%)</option>
                    </select>
                  </div>
                  <div style={{ flex: '1 1 160px' }}>
                    <TextInput
                      label={newPolicyCondition === 'daily_spend_exceeds' ? 'Threshold (USD)' : 'Threshold (%)'}
                      value={newPolicyAmount}
                      onChange={setNewPolicyAmount}
                      placeholder={newPolicyCondition === 'daily_spend_exceeds' ? '250' : '85'}
                      isRequired
                    />
                  </div>
                </div>
                <div className="cw-form-row">
                  <div style={{ flex: '1 1 160px' }}>
                    <FieldLabel htmlFor="policy-severity-select">Severity</FieldLabel>
                    <select
                      id="policy-severity-select"
                      className="cw-select"
                      value={newPolicySeverity}
                      onChange={(e) => setNewPolicySeverity(e.target.value)}
                    >
                      <option value="info">Info</option>
                      <option value="warning">Warning</option>
                      <option value="critical">Critical</option>
                    </select>
                  </div>
                  <div style={{ flex: '1 1 200px' }}>
                    <FieldLabel htmlFor="policy-channel-select">Notification Channel</FieldLabel>
                    <select
                      id="policy-channel-select"
                      className="cw-select"
                      value={selectedChannel}
                      onChange={(e) => setSelectedChannel(e.target.value)}
                    >
                      <option value="">All connected channels (default)</option>
                      {channels.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.type})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <Button
                    type="submit"
                    variant="primary"
                    label="Create Policy"
                    icon={<Icon icon={PlusIcon} />}
                    isLoading={isCreatingPolicy}
                  />
                </div>
              </VStack>
            </form>
          </Card>
        </VStack>

        {/* CHANNELS SECTION */}
        <VStack gap={5}>
          <Card padding={6}>
            <VStack gap={4}>
              <Heading level={4}>Notification Channels</Heading>
              {newWebhookSecret && (
                <div className="cw-callout-success">
                  <VStack gap={2}>
                    <HStack hAlign="between" vAlign="center">
                      <Text type="supporting" weight="semibold">
                        Webhook HMAC Signing Secret (shown once):
                      </Text>
                      <Button variant="ghost" size="sm" label="Dismiss" onClick={() => setNewWebhookSecret(null)} />
                    </HStack>
                    <code className="cw-inline-code" style={{ wordBreak: 'break-all' }}>
                      {newWebhookSecret}
                    </code>
                    <div>
                      <Button
                        variant="secondary"
                        size="sm"
                        label="Copy Secret"
                        onClick={() => {
                          navigator.clipboard.writeText(newWebhookSecret);
                          toast.success('Signing secret copied');
                        }}
                      />
                    </div>
                  </VStack>
                </div>
              )}
              <VStack gap={2}>
                {channels.map((c) => (
                  <div key={c.id} className="cw-list-item">
                    <HStack hAlign="between" vAlign="center" gap={2} style={{ flexWrap: 'wrap' }}>
                      <VStack gap={1} style={{ minWidth: 0 }}>
                        <HStack gap={2} vAlign="center">
                          <Icon icon={BellAlertIcon} size="sm" color="secondary" />
                          <Text type="body" weight="semibold" maxLines={1}>
                            {c.name}
                          </Text>
                        </HStack>
                        <HStack gap={2} vAlign="center" style={{ flexWrap: 'wrap' }}>
                          <span
                            className={`cw-badge ${
                              c.type === 'slack'
                                ? 'cw-badge--success'
                                : c.type === 'discord'
                                  ? 'cw-badge--info'
                                  : 'cw-badge--neutral'
                            }`}
                          >
                            {c.type.toUpperCase()}
                          </span>
                          {c.has_signing_secret && <span className="cw-badge cw-badge--neutral">HMAC-SHA256</span>}
                        </HStack>
                      </VStack>
                      <HStack gap={1} vAlign="center">
                        <Button
                          variant="ghost"
                          size="sm"
                          label="Test"
                          isLoading={testingChannelId === c.id}
                          onClick={() => testChannel(c.id)}
                        />
                        <InlineConfirm
                          isConfirming={confirmDeleteChannelId === c.id}
                          label="Delete channel"
                          confirmLabel="Confirm"
                          isIconOnly
                          onRequest={() => setConfirmDeleteChannelId(c.id)}
                          onConfirm={() => deleteChannel(c.id)}
                          onCancel={() => setConfirmDeleteChannelId(null)}
                        />
                      </HStack>
                    </HStack>
                  </div>
                ))}
                {channels.length === 0 && (
                  <EmptyState
                    title="No channels connected"
                    description="Connect a Slack or Discord webhook below to receive alerts in real time."
                  />
                )}
              </VStack>
            </VStack>
          </Card>

          <Card padding={6}>
            <Heading level={4} style={{ marginBottom: 16 }}>
              Add Channel
            </Heading>
            <form onSubmit={createChannel}>
              <VStack gap={3}>
                <TextInput
                  label="Channel Name"
                  value={newChannelName}
                  onChange={setNewChannelName}
                  placeholder="e.g. #finops-alerts"
                  isRequired
                />
                <div style={{ width: '100%' }}>
                  <FieldLabel htmlFor="channel-type-select">Channel Type</FieldLabel>
                  <select
                    id="channel-type-select"
                    className="cw-select"
                    value={newChannelType}
                    onChange={(e) => setNewChannelType(e.target.value)}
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
                <Text type="supporting" color="secondary" style={{ lineHeight: 1.45 }}>
                  Connected channels automatically receive all anomaly, budget, and policy alerts for your organization.
                </Text>
                <div>
                  <Button type="submit" variant="primary" label="Add Channel" isLoading={isCreatingChannel} />
                </div>
              </VStack>
            </form>
          </Card>
        </VStack>
      </div>
    </VStack>
  );
}
