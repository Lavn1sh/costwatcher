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
import { LinkIcon } from '@heroicons/react/24/outline';

export function Settings() {
  const { token, user, logout } = useAuth();
  const toast = useToast();
  const isOrgAdmin = user?.role === 'org_admin' || user?.role === 'org_owner';
  const isOrgOwner = user?.role === 'org_owner';
  const isSuperAdmin = Boolean(user?.isSuperAdmin);
  const [org, setOrg] = useState<any>(null);
  const [providers, setProviders] = useState<any[]>([]);
  const [loading, setLoading] = useState(isOrgAdmin);
  const [loadError, setLoadError] = useState('');

  const [newProvider, setNewProvider] = useState('openai');
  const [newApiKey, setNewApiKey] = useState('');
  const [newCustomBaseUrl, setNewCustomBaseUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmDisconnectId, setConfirmDisconnectId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'general' | 'pricing' | 'audit' | 'system' | 'billing' | 'platform' | 'security'>(
    isOrgAdmin ? 'general' : 'security'
  );
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [systemStatus, setSystemStatus] = useState<any>(null);
  const [systemLoading, setSystemLoading] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);

  // Billing state (cloud mode only)
  const [billingStatus, setBillingStatus] = useState<any>(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [launchingBillingAction, setLaunchingBillingAction] = useState<string | null>(null);

  // Platform Super-Admin state
  const [platformOverview, setPlatformOverview] = useState<any>(null);
  const [platformLoading, setPlatformLoading] = useState(false);
  const [updatingOrgPlanId, setUpdatingOrgPlanId] = useState<string | null>(null);

  // Org Export & Deletion (GDPR / Self-Serve Offboarding)
  const [exportingOrg, setExportingOrg] = useState(false);
  const [showDeleteOrg, setShowDeleteOrg] = useState(false);
  const [deleteOrgSlug, setDeleteOrgSlug] = useState('');
  const [deleteOrgPassword, setDeleteOrgPassword] = useState('');
  const [deletingOrg, setDeletingOrg] = useState(false);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Pricing Rules state
  const [pricingRules, setPricingRules] = useState<any[]>([]);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingProviderFilter, setPricingProviderFilter] = useState('all');
  const [ruleProvider, setRuleProvider] = useState('openai');
  const [ruleModel, setRuleModel] = useState('');
  const [ruleInputPerMillion, setRuleInputPerMillion] = useState('');
  const [ruleCachedInputPerMillion, setRuleCachedInputPerMillion] = useState('');
  const [ruleOutputPerMillion, setRuleOutputPerMillion] = useState('');
  const [isSavingRule, setIsSavingRule] = useState(false);
  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<string | null>(null);

  const fetchPricingRules = useCallback(async () => {
    setPricingLoading(true);
    try {
      const res = await fetch('/api/v1/pricing-rules', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.data?.rules) setPricingRules(data.data.rules);
    } catch {
      toast.error('Failed to load pricing catalog');
    } finally {
      setPricingLoading(false);
    }
  }, [token, toast]);

  const fetchAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    try {
      const res = await fetch('/api/v1/org/audit-logs', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.data) setAuditLogs(data.data);
    } catch {
      toast.error('Failed to load audit logs');
    } finally {
      setAuditLoading(false);
    }
  }, [token, toast]);

  const fetchSystemStatus = useCallback(async () => {
    setSystemLoading(true);
    try {
      const res = await fetch('/api/v1/org/system-status', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.data) setSystemStatus(data.data);
    } catch {
      toast.error('Failed to load system status');
    } finally {
      setSystemLoading(false);
    }
  }, [token, toast]);

  const fetchBillingStatus = useCallback(async () => {
    setBillingLoading(true);
    try {
      const res = await fetch('/api/v1/billing/status', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.data) setBillingStatus(data.data);
    } catch {
      // Non-fatal
    } finally {
      setBillingLoading(false);
    }
  }, [token]);

  const fetchPlatformOverview = useCallback(async () => {
    setPlatformLoading(true);
    try {
      const res = await fetch('/api/v1/admin/overview', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.data) setPlatformOverview(data.data);
    } catch {
      toast.error('Failed to load platform overview');
    } finally {
      setPlatformLoading(false);
    }
  }, [token, toast]);

  const handleCheckout = async (planTier: 'pro' | 'enterprise') => {
    setLaunchingBillingAction(planTier);
    try {
      const res = await fetch('/api/v1/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ planTier }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.data?.url) {
        toast.error(data.error || 'Failed to launch Stripe Checkout');
        return;
      }
      window.location.href = data.data.url;
    } catch {
      toast.error('Failed to launch Stripe Checkout');
    } finally {
      setLaunchingBillingAction(null);
    }
  };

  const handleBillingPortal = async () => {
    setLaunchingBillingAction('portal');
    try {
      const res = await fetch('/api/v1/billing/portal', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.data?.url) {
        toast.error(data.error || 'Failed to open Stripe billing portal');
        return;
      }
      window.location.href = data.data.url;
    } catch {
      toast.error('Failed to open Stripe billing portal');
    } finally {
      setLaunchingBillingAction(null);
    }
  };

  const handleOverrideOrgPlan = async (orgId: string, planTier: 'free' | 'pro' | 'enterprise') => {
    setUpdatingOrgPlanId(orgId);
    try {
      const res = await fetch(`/api/v1/admin/orgs/${orgId}/plan`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ planTier, status: 'active' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to update organization plan');
        return;
      }
      toast.success(`Updated plan to ${planTier}`);
      fetchPlatformOverview();
    } catch {
      toast.error('Failed to update organization plan');
    } finally {
      setUpdatingOrgPlanId(null);
    }
  };

  const handleTestSmtp = async () => {
    setTestingSmtp(true);
    try {
      const res = await fetch('/api/v1/org/system-status/test-smtp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'SMTP test failed');
        return;
      }
      toast.success(data.data?.message || 'Test email sent');
    } catch {
      toast.error('SMTP test failed');
    } finally {
      setTestingSmtp(false);
    }
  };

  const fetchData = useCallback(async () => {
    setLoadError('');
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [orgRes, provRes] = await Promise.all([
        fetch('/api/v1/org/settings', { headers }),
        fetch('/api/v1/providers', { headers }),
      ]);
      if (!orgRes.ok || !provRes.ok) throw new Error('Failed to load settings');
      const [orgData, provData] = await Promise.all([orgRes.json(), provRes.json()]);

      if (orgData.data) setOrg(orgData.data.organization);
      if (provData.data) setProviders(provData.data);
    } catch {
      setLoadError('Unable to load organization settings.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (isOrgAdmin) {
      fetchData();
      fetchBillingStatus();
    } else {
      setLoading(false);
    }
  }, [fetchData, fetchBillingStatus, isOrgAdmin]);

  useEffect(() => {
    if (activeTab === 'audit' && isOrgAdmin) fetchAuditLogs();
    if (activeTab === 'pricing' && isOrgAdmin) fetchPricingRules();
    if (activeTab === 'system' && isOrgAdmin) fetchSystemStatus();
    if (activeTab === 'billing' && isOrgAdmin) fetchBillingStatus();
    if (activeTab === 'platform' && isSuperAdmin) fetchPlatformOverview();
  }, [activeTab, isOrgAdmin, isSuperAdmin, fetchAuditLogs, fetchPricingRules, fetchSystemStatus, fetchBillingStatus, fetchPlatformOverview]);

  const createPricingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingRule(true);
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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to add pricing rule');
        return;
      }
      setRuleModel('');
      setRuleInputPerMillion('');
      setRuleCachedInputPerMillion('');
      setRuleOutputPerMillion('');
      toast.success('Pricing rule saved');
      fetchPricingRules();
    } catch {
      toast.error('Failed to add pricing rule');
    } finally {
      setIsSavingRule(false);
    }
  };

  const retirePricingRule = async (id: string) => {
    const today = new Date().toISOString().split('T')[0];
    try {
      const res = await fetch(`/api/v1/pricing-rules/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ effective_to: today }),
      });
      if (res.ok) {
        toast.success('Pricing rule retired');
        fetchPricingRules();
      } else {
        toast.error('Failed to retire pricing rule');
      }
    } catch {
      toast.error('Failed to retire pricing rule');
    }
  };

  const deletePricingRule = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/pricing-rules/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      setConfirmDeleteRuleId(null);
      if (!res.ok) {
        toast.error(data.error || 'Could not delete pricing rule');
        return;
      }
      toast.success('Pricing rule deleted');
      fetchPricingRules();
    } catch {
      toast.error('Could not delete pricing rule');
    }
  };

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
      const data = await res.json().catch(() => ({}));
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
        }),
      });
      if (res.ok) {
        setNewApiKey('');
        setNewCustomBaseUrl('');
        toast.success(`${newProvider} API key connected`);
        fetchData();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Failed to connect provider');
      }
    } catch {
      toast.error('Failed to connect provider');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportOrg = async () => {
    setExportingOrg(true);
    try {
      const res = await fetch('/api/v1/org/export', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Failed to export organization data');
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `costwatcher-export-${org?.slug || 'org'}-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Organization data exported');
    } catch {
      toast.error('Failed to export organization data');
    } finally {
      setExportingOrg(false);
    }
  };

  const handleDeleteOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeletingOrg(true);
    try {
      const res = await fetch('/api/v1/org', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        credentials: 'include',
        body: JSON.stringify({ password: deleteOrgPassword, confirmSlug: deleteOrgSlug }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to delete organization');
        return;
      }
      toast.success('Organization permanently deleted');
      await logout();
    } catch {
      toast.error('Failed to delete organization');
    } finally {
      setDeletingOrg(false);
    }
  };

  const removeProvider = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/providers/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      setConfirmDisconnectId(null);
      if (res.ok) {
        toast.success('Provider disconnected');
        fetchData();
      } else {
        toast.error('Failed to disconnect provider');
      }
    } catch {
      toast.error('Failed to disconnect provider');
    }
  };

  if (loading) {
    return (
      <VStack gap={5} style={{ maxWidth: 1000 }}>
        <Card padding={6}>
          <SkeletonRows rows={4} height={48} />
        </Card>
      </VStack>
    );
  }

  const filteredPricingRules = pricingRules.filter(
    (r) => pricingProviderFilter === 'all' || r.provider_name === pricingProviderFilter
  );

  return (
    <VStack gap={5} style={{ maxWidth: 1040 }}>
      <Text type="supporting" color="secondary">
        {isOrgAdmin
          ? 'Manage your organization profile, encrypted upstream provider keys, pricing catalog, and account security.'
          : 'Manage your account password and security settings.'}
      </Text>

      {loadError && <ErrorBanner message={loadError} onRetry={fetchData} />}

      <HStack
        gap={2}
        style={{ borderBottom: '1px solid var(--cw-border)', paddingBottom: 14, flexWrap: 'wrap' }}
      >
        {isOrgAdmin && (
          <>
            <Button
              size="sm"
              variant={activeTab === 'general' ? 'primary' : 'ghost'}
              label="General"
              onClick={() => setActiveTab('general')}
            />
            <Button
              size="sm"
              variant={activeTab === 'pricing' ? 'primary' : 'ghost'}
              label="Model Pricing"
              onClick={() => setActiveTab('pricing')}
            />
            <Button
              size="sm"
              variant={activeTab === 'audit' ? 'primary' : 'ghost'}
              label="Audit Logs"
              onClick={() => setActiveTab('audit')}
            />
            <Button
              size="sm"
              variant={activeTab === 'system' ? 'primary' : 'ghost'}
              label="System"
              onClick={() => setActiveTab('system')}
            />
            {billingStatus?.billingEnabled && (
              <Button
                size="sm"
                variant={activeTab === 'billing' ? 'primary' : 'ghost'}
                label="Billing & Plan"
                onClick={() => setActiveTab('billing')}
              />
            )}
          </>
        )}
        {isSuperAdmin && (
          <Button
            size="sm"
            variant={activeTab === 'platform' ? 'primary' : 'ghost'}
            label="Platform Admin"
            onClick={() => setActiveTab('platform')}
          />
        )}
        <Button
          size="sm"
          variant={activeTab === 'security' ? 'primary' : 'ghost'}
          label="Security"
          onClick={() => setActiveTab('security')}
        />
      </HStack>

      {activeTab === 'security' && (
        <Card padding={6}>
          <VStack gap={4} style={{ maxWidth: 420 }}>
            <VStack gap={1}>
              <Heading level={4}>Change Password</Heading>
              <Text type="supporting" color="secondary">
                Updating your password immediately revokes refresh sessions on other devices.
              </Text>
            </VStack>
            <form onSubmit={handleChangePassword}>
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
                <div>
                  <Button
                    type="submit"
                    variant="primary"
                    label="Update Password"
                    isLoading={isChangingPassword}
                  />
                </div>
              </VStack>
            </form>
          </VStack>
        </Card>
      )}

      {isOrgAdmin && activeTab === 'general' && (
        <>
          <Card padding={6}>
            <VStack gap={4}>
              <Heading level={4}>Organization Profile</Heading>
              {org && (
                <div className="cw-kpi-grid">
                  <VStack gap={1}>
                    <Text type="supporting" color="secondary">
                      Organization Name
                    </Text>
                    <Text type="body" weight="semibold">
                      {org.name}
                    </Text>
                  </VStack>
                  <VStack gap={1}>
                    <Text type="supporting" color="secondary">
                      Organization Slug
                    </Text>
                    <Text type="body" weight="semibold">
                      {org.slug}
                    </Text>
                  </VStack>
                  <VStack gap={1}>
                    <Text type="supporting" color="secondary">
                      Organization ID
                    </Text>
                    <code className="cw-inline-code">{org.id}</code>
                  </VStack>
                </div>
              )}
            </VStack>
          </Card>

          <Card padding={6}>
            <VStack gap={5}>
              <VStack gap={1}>
                <Heading level={4}>Provider Integrations</Heading>
                <Text type="supporting" color="secondary">
                  Connect upstream AI provider API keys. Keys are encrypted at rest with AES-256-GCM and used to forward proxied team requests.
                </Text>
              </VStack>

              <VStack gap={2}>
                {providers.map((p) => (
                  <div key={p.id} className="cw-list-item">
                    <HStack hAlign="between" vAlign="center" gap={3} style={{ flexWrap: 'wrap' }}>
                      <HStack gap={3} vAlign="center" style={{ minWidth: 0 }}>
                        <Icon icon={LinkIcon} color="secondary" />
                        <VStack gap={0} style={{ minWidth: 0 }}>
                          <Text type="body" weight="semibold" style={{ textTransform: 'capitalize' }}>
                            {p.provider}
                          </Text>
                          <Text type="supporting" color="secondary" maxLines={1}>
                            {p.team_id ? `Scoped to Team: ${p.team_id}` : 'Organization-wide Default'}
                            {p.custom_base_url ? ` • ${p.custom_base_url}` : ''}
                          </Text>
                        </VStack>
                      </HStack>
                      <InlineConfirm
                        isConfirming={confirmDisconnectId === p.id}
                        label="Disconnect"
                        confirmLabel="Confirm Disconnect"
                        onRequest={() => setConfirmDisconnectId(p.id)}
                        onConfirm={() => removeProvider(p.id)}
                        onCancel={() => setConfirmDisconnectId(null)}
                      />
                    </HStack>
                  </div>
                ))}
                {providers.length === 0 && (
                  <EmptyState
                    title="No providers connected yet"
                    description="Connect an OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, Together, DeepSeek, or custom OpenAI-compatible API key below."
                  />
                )}
              </VStack>

              <form onSubmit={connectProvider}>
                <VStack gap={3}>
                  <div className="cw-form-row">
                    <div style={{ flex: '0 1 220px', minWidth: 180 }}>
                      <FieldLabel htmlFor="settings-provider-select">Provider</FieldLabel>
                      <select
                        id="settings-provider-select"
                        className="cw-select"
                        value={newProvider}
                        onChange={(e) => setNewProvider(e.target.value)}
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
                    <div style={{ flex: '1 1 240px' }}>
                      <TextInput
                        label="API Key"
                        type="password"
                        value={newApiKey}
                        onChange={setNewApiKey}
                        placeholder="sk-..."
                        isRequired
                      />
                    </div>
                    <Button
                      type="submit"
                      variant="primary"
                      label="Connect Provider"
                      isLoading={isSubmitting}
                    />
                  </div>
                  <TextInput
                    label={
                      newProvider === 'custom'
                        ? 'Custom Base URL (Required)'
                        : 'Custom Base URL (Optional — e.g. Azure OpenAI / vLLM)'
                    }
                    value={newCustomBaseUrl}
                    onChange={setNewCustomBaseUrl}
                    placeholder="https://my-gateway.example.com/v1"
                    isRequired={newProvider === 'custom'}
                  />
                </VStack>
              </form>
            </VStack>
          </Card>

          {isOrgOwner && org && (
            <Card padding={6}>
              <VStack gap={4}>
                <VStack gap={1}>
                  <Heading level={4}>Data Portability &amp; Danger Zone</Heading>
                  <Text type="supporting" color="secondary">
                    Download a full JSON archive of your organization metadata and cost rollups, or permanently delete this organization and all associated data.
                  </Text>
                </VStack>

                <div className="cw-list-item">
                  <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 12 }}>
                    <VStack gap={0}>
                      <Text type="body" weight="semibold">Export Organization Data</Text>
                      <Text type="supporting" color="secondary">
                        Includes teams, users, projects, key prefixes, budgets, alerts, rollups, and audit logs (excludes secrets).
                      </Text>
                    </VStack>
                    <Button
                      variant="secondary"
                      size="sm"
                      label="Download JSON Export"
                      isLoading={exportingOrg}
                      onClick={handleExportOrg}
                    />
                  </HStack>
                </div>

                <div className="cw-list-item" style={{ borderColor: 'var(--cw-red-border)' }}>
                  <VStack gap={3}>
                    <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 12 }}>
                      <VStack gap={0}>
                        <Text type="body" weight="semibold" style={{ color: 'var(--cw-red-text)' }}>
                          Delete Organization
                        </Text>
                        <Text type="supporting" color="secondary">
                          Permanently removes {org.name}, all teams, API keys, encrypted provider keys, budgets, and usage history.
                        </Text>
                      </VStack>
                      <Button
                        variant="destructive"
                        size="sm"
                        label={showDeleteOrg ? 'Cancel' : 'Delete Organization'}
                        onClick={() => {
                          setShowDeleteOrg((v) => !v);
                          setDeleteOrgSlug('');
                          setDeleteOrgPassword('');
                        }}
                      />
                    </HStack>

                    {showDeleteOrg && (
                      <form onSubmit={handleDeleteOrg}>
                        <VStack gap={3} style={{ maxWidth: 460 }}>
                          <TextInput
                            label={`Type "${org.slug}" to confirm`}
                            value={deleteOrgSlug}
                            onChange={setDeleteOrgSlug}
                            placeholder={org.slug}
                            isRequired
                          />
                          <TextInput
                            label="Your Account Password"
                            type="password"
                            value={deleteOrgPassword}
                            onChange={setDeleteOrgPassword}
                            isRequired
                          />
                          <div>
                            <Button
                              type="submit"
                              variant="destructive"
                              label="Permanently Delete Organization"
                              isLoading={deletingOrg}
                              isDisabled={deleteOrgSlug.trim() !== org.slug || !deleteOrgPassword}
                            />
                          </div>
                        </VStack>
                      </form>
                    )}
                  </VStack>
                </div>
              </VStack>
            </Card>
          )}
        </>
      )}

      {isOrgAdmin && activeTab === 'pricing' && (
        <VStack gap={5}>
          <Card padding={6}>
            <VStack gap={4}>
              <VStack gap={1}>
                <Heading level={4}>Add or Override Model Pricing</Heading>
                <Text type="supporting" color="secondary">
                  Prices are entered in USD per 1 million tokens. Rules you create apply as organization-scoped overrides taking precedence over the global default catalog.
                </Text>
              </VStack>
              <form onSubmit={createPricingRule}>
                <div className="cw-form-row">
                  <div style={{ flex: '0 1 170px', minWidth: 150 }}>
                    <FieldLabel htmlFor="pricing-rule-provider">Provider</FieldLabel>
                    <select
                      id="pricing-rule-provider"
                      className="cw-select"
                      value={ruleProvider}
                      onChange={(e) => setRuleProvider(e.target.value)}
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
                  <div style={{ flex: '2 1 180px' }}>
                    <TextInput
                      label="Model ID"
                      value={ruleModel}
                      onChange={setRuleModel}
                      placeholder="e.g. gpt-4o"
                      isRequired
                    />
                  </div>
                  <div style={{ flex: '1 1 115px' }}>
                    <TextInput
                      label="Input ($ / 1M)"
                      value={ruleInputPerMillion}
                      onChange={setRuleInputPerMillion}
                      placeholder="2.50"
                      isRequired
                    />
                  </div>
                  <div style={{ flex: '1 1 115px' }}>
                    <TextInput
                      label="Cached ($ / 1M)"
                      value={ruleCachedInputPerMillion}
                      onChange={setRuleCachedInputPerMillion}
                      placeholder="1.25"
                    />
                  </div>
                  <div style={{ flex: '1 1 115px' }}>
                    <TextInput
                      label="Output ($ / 1M)"
                      value={ruleOutputPerMillion}
                      onChange={setRuleOutputPerMillion}
                      placeholder="10.00"
                      isRequired
                    />
                  </div>
                  <Button type="submit" variant="primary" label="Save Rule" isLoading={isSavingRule} />
                </div>
              </form>
            </VStack>
          </Card>

          <Card padding={6}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 10 }}>
                <Heading level={4}>Active Pricing Catalog</Heading>
                <select
                  className="cw-select"
                  aria-label="Filter pricing catalog by provider"
                  style={{ width: 200 }}
                  value={pricingProviderFilter}
                  onChange={(e) => setPricingProviderFilter(e.target.value)}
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

              {pricingLoading ? (
                <SkeletonRows rows={5} height={40} />
              ) : filteredPricingRules.length > 0 ? (
                <div className="cw-table-wrap">
                  <table className="cw-table">
                    <thead>
                      <tr>
                        <th>Provider</th>
                        <th>Model</th>
                        <th>Scope</th>
                        <th>Input ($ / 1M)</th>
                        <th>Cached ($ / 1M)</th>
                        <th>Output ($ / 1M)</th>
                        <th>Effective From</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPricingRules.map((r) => (
                        <tr key={r.id}>
                          <td>{r.provider_display_name || r.provider_name}</td>
                          <td style={{ fontWeight: 600 }}>{r.model}</td>
                          <td>
                            <span className={`cw-badge ${r.is_override ? 'cw-badge--info' : 'cw-badge--neutral'}`}>
                              {r.is_override ? 'Org Override' : 'Global Default'}
                            </span>
                          </td>
                          <td className="cw-num">${(Number(r.input_price_per_unit) * 1_000_000).toFixed(3)}</td>
                          <td className="cw-num" style={{ color: 'var(--cw-text-secondary)' }}>
                            {Number(r.cached_input_price_per_unit || 0) > 0
                              ? `$${(Number(r.cached_input_price_per_unit) * 1_000_000).toFixed(3)}`
                              : '—'}
                          </td>
                          <td className="cw-num">${(Number(r.output_price_per_unit) * 1_000_000).toFixed(3)}</td>
                          <td className="cw-num" style={{ color: 'var(--cw-text-secondary)', whiteSpace: 'nowrap' }}>
                            {new Date(r.effective_from).toISOString().split('T')[0]}
                          </td>
                          <td>
                            {r.is_override ? (
                              <HStack gap={1} vAlign="center">
                                <Button variant="ghost" size="sm" label="Retire" onClick={() => retirePricingRule(r.id)} />
                                <InlineConfirm
                                  isConfirming={confirmDeleteRuleId === r.id}
                                  label="Delete"
                                  confirmLabel="Confirm"
                                  onRequest={() => setConfirmDeleteRuleId(r.id)}
                                  onConfirm={() => deletePricingRule(r.id)}
                                  onCancel={() => setConfirmDeleteRuleId(null)}
                                />
                              </HStack>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                label="Override"
                                onClick={() => {
                                  setRuleProvider(r.provider_name || 'openai');
                                  setRuleModel(r.model);
                                  setRuleInputPerMillion((Number(r.input_price_per_unit) * 1_000_000).toFixed(3));
                                  setRuleCachedInputPerMillion(
                                    Number(r.cached_input_price_per_unit || 0) > 0
                                      ? (Number(r.cached_input_price_per_unit) * 1_000_000).toFixed(3)
                                      : ''
                                  );
                                  setRuleOutputPerMillion((Number(r.output_price_per_unit) * 1_000_000).toFixed(3));
                                  toast.info(`Loaded ${r.model} into the override form above`);
                                }}
                              />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState
                  title="No matching pricing rules"
                  description={
                    pricingProviderFilter === 'all'
                      ? 'Add a model pricing rule above or run database migrations to seed default pricing.'
                      : 'No pricing rules found for this provider.'
                  }
                  actionLabel={pricingProviderFilter !== 'all' ? 'Show all providers' : undefined}
                  onAction={pricingProviderFilter !== 'all' ? () => setPricingProviderFilter('all') : undefined}
                />
              )}
            </VStack>
          </Card>
        </VStack>
      )}

      {isOrgAdmin && activeTab === 'system' && (
        <VStack gap={5}>
          <Card padding={6}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 10 }}>
                <VStack gap={1}>
                  <Heading level={4}>Instance Diagnostics</Heading>
                  <Text type="supporting" color="secondary">
                    Live connectivity, BullMQ ingestion queue depth, and runtime configuration for this CostWatcher instance.
                  </Text>
                </VStack>
                <Button variant="secondary" size="sm" label="Refresh" isLoading={systemLoading} onClick={fetchSystemStatus} />
              </HStack>

              {systemLoading && !systemStatus ? (
                <SkeletonRows rows={3} height={48} />
              ) : systemStatus ? (
                <>
                  <div className="cw-kpi-grid">
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">PostgreSQL</Text>
                        <HStack gap={2} vAlign="center">
                          <span className={`cw-badge ${systemStatus.postgres.ok ? 'cw-badge--success' : 'cw-badge--danger'}`}>
                            {systemStatus.postgres.ok ? 'Healthy' : 'Error'}
                          </span>
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {systemStatus.postgres.latencyMs} ms
                          </Text>
                        </HStack>
                      </VStack>
                    </div>
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">Redis</Text>
                        <HStack gap={2} vAlign="center">
                          <span className={`cw-badge ${systemStatus.redis.ok ? 'cw-badge--success' : 'cw-badge--danger'}`}>
                            {systemStatus.redis.ok ? 'Healthy' : 'Error'}
                          </span>
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {systemStatus.redis.latencyMs} ms
                          </Text>
                        </HStack>
                      </VStack>
                    </div>
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">Deployment Mode</Text>
                        <HStack gap={2} vAlign="center">
                          <span className="cw-badge cw-badge--info">{systemStatus.deploymentMode}</span>
                          <Text type="supporting" color="secondary">v{systemStatus.version}</Text>
                        </HStack>
                      </VStack>
                    </div>
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">Signup Policy</Text>
                        <span className="cw-badge cw-badge--neutral">{systemStatus.signupMode}</span>
                      </VStack>
                    </div>
                  </div>

                  <div className="cw-kpi-grid">
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">Ingestion Queue</Text>
                        <Text type="body" weight="semibold" hasTabularNumbers>
                          {systemStatus.queue.waiting} waiting • {systemStatus.queue.active} active • {systemStatus.queue.failed} failed
                        </Text>
                      </VStack>
                    </div>
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">Usage Retention</Text>
                        <Text type="body" weight="semibold" hasTabularNumbers>
                          {systemStatus.usageRetentionDays > 0 ? `${systemStatus.usageRetentionDays} days (rollups kept)` : 'Keep forever'}
                        </Text>
                      </VStack>
                    </div>
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">OIDC / SSO</Text>
                        <span className={`cw-badge ${systemStatus.oidc.configured ? 'cw-badge--success' : 'cw-badge--neutral'}`}>
                          {systemStatus.oidc.configured ? `Enabled (${systemStatus.oidc.displayName})` : 'Not configured'}
                        </span>
                      </VStack>
                    </div>
                  </div>

                  <div className="cw-list-item">
                    <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 12 }}>
                      <VStack gap={1}>
                        <HStack gap={2} vAlign="center">
                          <Text type="body" weight="semibold">SMTP Email Delivery</Text>
                          <span className={`cw-badge ${systemStatus.smtp.configured ? 'cw-badge--success' : 'cw-badge--neutral'}`}>
                            {systemStatus.smtp.configured ? systemStatus.smtp.host : 'Not configured'}
                          </span>
                        </HStack>
                        <Text type="supporting" color="secondary">
                          Send a verification email to your account ({user?.email}) to confirm SMTP connectivity.
                        </Text>
                      </VStack>
                      <Button
                        variant="secondary"
                        size="sm"
                        label="Send Test Email"
                        isLoading={testingSmtp}
                        isDisabled={!systemStatus.smtp.configured}
                        onClick={handleTestSmtp}
                      />
                    </HStack>
                  </div>
                </>
              ) : null}
            </VStack>
          </Card>
        </VStack>
      )}

      {isOrgAdmin && activeTab === 'billing' && billingStatus?.billingEnabled && (
        <VStack gap={5}>
          {billingStatus.status === 'past_due' && (
            <div className="cw-alert cw-alert--error" role="alert">
              Your latest invoice failed. Please update your payment method in the Stripe Billing Portal
              {billingStatus.gracePeriodEndsAt
                ? ` before ${new Date(billingStatus.gracePeriodEndsAt).toLocaleDateString()} to avoid service limits.`
                : '.'}
            </div>
          )}

          <Card padding={6}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 12 }}>
                <VStack gap={1}>
                  <HStack gap={2} vAlign="center">
                    <Heading level={4}>Current Subscription</Heading>
                    <span className="cw-badge cw-badge--info" style={{ textTransform: 'uppercase' }}>
                      {billingStatus.planTier}
                    </span>
                    <span className={`cw-badge ${billingStatus.status === 'active' || billingStatus.status === 'trialing' ? 'cw-badge--success' : 'cw-badge--danger'}`}>
                      {billingStatus.status}
                    </span>
                  </HStack>
                  {billingStatus.currentPeriodEnd && (
                    <Text type="supporting" color="secondary">
                      Current period ends {new Date(billingStatus.currentPeriodEnd).toLocaleDateString()}.
                    </Text>
                  )}
                </VStack>
                {billingStatus.hasStripeCustomer && (
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Manage Subscription"
                    isLoading={launchingBillingAction === 'portal'}
                    onClick={handleBillingPortal}
                  />
                )}
              </HStack>

              {billingLoading && !billingStatus ? (
                <SkeletonRows rows={2} height={44} />
              ) : (
                <div className="cw-kpi-grid">
                  <div className="cw-list-item">
                    <VStack gap={2}>
                      <HStack hAlign="between" vAlign="center">
                        <Text type="supporting" color="secondary">Monthly Requests</Text>
                        <Text type="supporting" weight="semibold" hasTabularNumbers>
                          {Number(billingStatus.usage.monthlyRequests).toLocaleString()} /{' '}
                          {billingStatus.limits.monthlyRequestLimit
                            ? Number(billingStatus.limits.monthlyRequestLimit).toLocaleString()
                            : 'Unlimited'}
                        </Text>
                      </HStack>
                      {billingStatus.limits.monthlyRequestLimit && (
                        <div className="cw-progress-track">
                          <div
                            className="cw-progress-fill"
                            style={{
                              width: `${Math.min(100, (billingStatus.usage.monthlyRequests / billingStatus.limits.monthlyRequestLimit) * 100)}%`,
                              backgroundColor: 'var(--cw-accent)',
                            }}
                          />
                        </div>
                      )}
                    </VStack>
                  </div>
                  <div className="cw-list-item">
                    <VStack gap={2}>
                      <HStack hAlign="between" vAlign="center">
                        <Text type="supporting" color="secondary">Teams</Text>
                        <Text type="supporting" weight="semibold" hasTabularNumbers>
                          {billingStatus.usage.teamCount} / {billingStatus.limits.maxTeams ?? 'Unlimited'}
                        </Text>
                      </HStack>
                      {billingStatus.limits.maxTeams && (
                        <div className="cw-progress-track">
                          <div
                            className="cw-progress-fill"
                            style={{
                              width: `${Math.min(100, (billingStatus.usage.teamCount / billingStatus.limits.maxTeams) * 100)}%`,
                              backgroundColor: 'var(--cw-blue)',
                            }}
                          />
                        </div>
                      )}
                    </VStack>
                  </div>
                </div>
              )}
            </VStack>
          </Card>

          <div className="cw-kpi-grid">
            {(['free', 'pro', 'enterprise'] as const).map((tier) => {
              const plan = billingStatus.plans?.[tier];
              if (!plan) return null;
              const isCurrent = billingStatus.planTier === tier;
              return (
                <Card key={tier} padding={5}>
                  <VStack gap={3} height="fill">
                    <HStack hAlign="between" vAlign="center">
                      <Heading level={4}>{plan.name}</Heading>
                      {isCurrent && <span className="cw-badge cw-badge--success">Current</span>}
                    </HStack>
                    <Text type="display-2" hasTabularNumbers>
                      {plan.monthlyPriceUsd === null ? 'Custom' : `$${plan.monthlyPriceUsd}`}
                      {plan.monthlyPriceUsd !== null && (
                        <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--cw-text-secondary)' }}>/mo</span>
                      )}
                    </Text>
                    <VStack gap={1} style={{ flexGrow: 1 }}>
                      {plan.features.map((feat: string) => (
                        <Text key={feat} type="supporting" color="secondary">
                          • {feat}
                        </Text>
                      ))}
                    </VStack>
                    {tier !== 'free' && !isCurrent && billingStatus.stripeConfigured && (
                      <Button
                        variant={tier === 'pro' ? 'primary' : 'secondary'}
                        width="100%"
                        size="sm"
                        label={`Upgrade to ${plan.name}`}
                        isLoading={launchingBillingAction === tier}
                        onClick={() => handleCheckout(tier)}
                      />
                    )}
                  </VStack>
                </Card>
              );
            })}
          </div>
        </VStack>
      )}

      {isSuperAdmin && activeTab === 'platform' && (
        <VStack gap={5}>
          <Card padding={6}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 10 }}>
                <VStack gap={1}>
                  <Heading level={4}>Platform Super-Admin Console</Heading>
                  <Text type="supporting" color="secondary">
                    Multi-tenant platform metrics, queue health, and manual plan/quota overrides.
                  </Text>
                </VStack>
                <Button variant="secondary" size="sm" label="Refresh" isLoading={platformLoading} onClick={fetchPlatformOverview} />
              </HStack>

              {platformLoading && !platformOverview ? (
                <SkeletonRows rows={4} height={46} />
              ) : platformOverview ? (
                <>
                  <div className="cw-kpi-grid">
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">Organizations</Text>
                        <Text type="display-2" hasTabularNumbers>{platformOverview.totals.orgs}</Text>
                      </VStack>
                    </div>
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">Total Users</Text>
                        <Text type="display-2" hasTabularNumbers>{platformOverview.totals.users}</Text>
                      </VStack>
                    </div>
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">30d Requests</Text>
                        <Text type="display-2" hasTabularNumbers>{Number(platformOverview.totals.requests30d).toLocaleString()}</Text>
                      </VStack>
                    </div>
                    <div className="cw-list-item">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">30d Tracked Spend</Text>
                        <Text type="display-2" hasTabularNumbers>${Number(platformOverview.totals.trackedSpend30d).toFixed(2)}</Text>
                      </VStack>
                    </div>
                  </div>

                  <div className="cw-table-wrap">
                    <table className="cw-table">
                      <thead>
                        <tr>
                          <th>Organization</th>
                          <th>Teams / Users</th>
                          <th>MTD Requests</th>
                          <th>MTD Spend</th>
                          <th>Plan Tier</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {platformOverview.organizations.map((o: any) => (
                          <tr key={o.id}>
                            <td>
                              <div style={{ fontWeight: 600 }}>{o.name}</div>
                              <div style={{ fontSize: 12, color: 'var(--cw-text-secondary)' }}>{o.slug}</div>
                            </td>
                            <td className="cw-num">{o.team_count} / {o.user_count}</td>
                            <td className="cw-num">{Number(o.monthly_requests).toLocaleString()}</td>
                            <td className="cw-num" style={{ fontWeight: 600 }}>${Number(o.monthly_spend).toFixed(2)}</td>
                            <td>
                              <select
                                className="cw-select"
                                aria-label={`Plan tier for ${o.name}`}
                                style={{ width: 'auto', height: 32, padding: '0 10px' }}
                                value={o.plan_tier}
                                disabled={updatingOrgPlanId === o.id}
                                onChange={(e) =>
                                  handleOverrideOrgPlan(o.id, e.target.value as 'free' | 'pro' | 'enterprise')
                                }
                              >
                                <option value="free">Free</option>
                                <option value="pro">Pro</option>
                                <option value="enterprise">Enterprise</option>
                              </select>
                            </td>
                            <td>
                              <span className={`cw-badge ${o.subscription_status === 'active' ? 'cw-badge--success' : 'cw-badge--warning'}`}>
                                {o.subscription_status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </VStack>
          </Card>
        </VStack>
      )}

      {isOrgAdmin && activeTab === 'audit' && (
        <Card padding={6}>
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={4}>Security Audit Logs</Heading>
              <Text type="supporting" color="secondary">
                A chronological history of critical administrative and security actions within your organization.
              </Text>
            </VStack>

            {auditLoading ? (
              <SkeletonRows rows={5} height={42} />
            ) : auditLogs.length > 0 ? (
              <div className="cw-table-wrap">
                <table className="cw-table">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Target</th>
                      <th>Metadata</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="cw-num" style={{ whiteSpace: 'nowrap', color: 'var(--cw-text-secondary)', fontSize: 12.5 }}>
                          {new Date(log.created_at).toLocaleString()}
                        </td>
                        <td>
                          {log.actor_name} <span style={{ color: 'var(--cw-text-secondary)' }}>({log.actor_email})</span>
                        </td>
                        <td>
                          <span className="cw-badge cw-badge--info">{log.action}</span>
                        </td>
                        <td style={{ color: 'var(--cw-text-secondary)', fontSize: 12.5 }}>
                          {log.target_type}: {log.target_id}
                        </td>
                        <td>
                          <pre className="cw-code-block" style={{ fontSize: 11, padding: '4px 8px', maxWidth: 260 }}>
                            {JSON.stringify(log.metadata)}
                          </pre>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title="No audit logs yet"
                description="Administrative events like key creation, role changes, and provider updates are recorded here automatically."
              />
            )}
          </VStack>
        </Card>
      )}
    </VStack>
  );
}
