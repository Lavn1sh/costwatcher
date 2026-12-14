import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { QuickstartPanel } from './QuickstartPanel';
import { EmptyState, ErrorBanner, FieldLabel, InlineConfirm, SkeletonRows } from './ui';
import { Card } from '@astryxdesign/core/Card';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Icon } from '@astryxdesign/core/Icon';
import { KeyIcon, UserIcon } from '@heroicons/react/24/outline';

export function Teams() {
  const { token, user } = useAuth();
  const toast = useToast();
  const isOrgAdmin = user?.role === 'org_admin' || user?.role === 'org_owner';
  const canManageTeam = isOrgAdmin || user?.role === 'team_lead';

  const [teams, setTeams] = useState<any[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [isCreatingTeam, setIsCreatingTeam] = useState(false);

  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);

  // API Keys state
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyProjectId, setNewKeyProjectId] = useState('');
  const [newKeyAllowedModels, setNewKeyAllowedModels] = useState('');
  const [newKeyRateLimitRpm, setNewKeyRateLimitRpm] = useState('');
  const [newKeyExpiresAt, setNewKeyExpiresAt] = useState('');
  const [isCreatingKey, setIsCreatingKey] = useState(false);
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [showQuickstart, setShowQuickstart] = useState(false);
  const [confirmRevokeKeyId, setConfirmRevokeKeyId] = useState<string | null>(null);

  // Projects state
  const [projects, setProjects] = useState<any[]>([]);
  const [newProjectName, setNewProjectName] = useState('');
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [confirmDeleteProjectId, setConfirmDeleteProjectId] = useState<string | null>(null);

  // Members state
  const [members, setMembers] = useState<any[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [memberRole, setMemberRole] = useState('team_member');
  const [isAddingMember, setIsAddingMember] = useState(false);
  const [confirmRemoveMemberId, setConfirmRemoveMemberId] = useState<string | null>(null);

  // Cache state
  const [cacheEnabled, setCacheEnabled] = useState(false);
  const [cacheTtlSeconds, setCacheTtlSeconds] = useState('3600');
  const [isSavingCache, setIsSavingCache] = useState(false);

  // Budget state
  const [teamBudget, setTeamBudget] = useState<any | null>(null);
  const [budgetAmount, setBudgetAmount] = useState('');
  const [budgetThresholdPct, setBudgetThresholdPct] = useState('80');
  const [budgetEnforcementMode, setBudgetEnforcementMode] = useState<'alert' | 'block'>('alert');
  const [budgetRecurring, setBudgetRecurring] = useState(true);
  const [isSavingBudget, setIsSavingBudget] = useState(false);
  const [confirmRemoveBudget, setConfirmRemoveBudget] = useState(false);

  const fetchTeamDetails = useCallback(
    async (teamId: string, keepGeneratedKey: boolean = false, teamsSnapshot?: any[]) => {
      setSelectedTeamId(teamId);
      setDetailsLoading(true);
      setConfirmRevokeKeyId(null);
      setConfirmDeleteProjectId(null);
      setConfirmRemoveMemberId(null);
      setConfirmRemoveBudget(false);
      if (!keepGeneratedKey) setGeneratedKey(null);

      const list = teamsSnapshot || teams;
      const t = list.find((item) => item.id === teamId);
      if (t) {
        setCacheEnabled(Boolean(t.cache_enabled));
        setCacheTtlSeconds(t.cache_ttl_seconds?.toString() || '3600');
      }

      try {
        const headers = { Authorization: `Bearer ${token}` };
        const [keysRes, membersRes, budgetRes, projectsRes] = await Promise.all([
          fetch(`/api/v1/teams/${teamId}/keys`, { headers }),
          fetch(`/api/v1/teams/${teamId}/members`, { headers }),
          fetch(`/api/v1/budgets?team_id=${teamId}`, { headers }),
          fetch(`/api/v1/teams/${teamId}/projects`, { headers }),
        ]);
        const [keysData, membersData, budgetData, projectsData] = await Promise.all([
          keysRes.json(),
          membersRes.json(),
          budgetRes.json(),
          projectsRes.json(),
        ]);

        setApiKeys(keysData.data || []);
        setMembers(membersData.data || []);
        setProjects(projectsData.data || []);
        const existingBudget = budgetData.data?.budgets?.find((b: any) => b.team_id === teamId) || null;
        setTeamBudget(existingBudget);
        setBudgetAmount(existingBudget ? String(existingBudget.budget_amount) : '');
        setBudgetThresholdPct(existingBudget ? String(existingBudget.alert_threshold_pct ?? 80) : '80');
        setBudgetEnforcementMode(existingBudget?.enforcement_mode === 'block' ? 'block' : 'alert');
        setBudgetRecurring(existingBudget ? Boolean(existingBudget.recurring ?? true) : true);
      } catch {
        toast.error('Failed to load team details');
      } finally {
        setDetailsLoading(false);
      }
    },
    [token, teams, toast]
  );

  const fetchAllUsers = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/org/settings', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.data?.users) setAllUsers(data.data.users);
    } catch {
      // Non-fatal for team view
    }
  }, [token]);

  const fetchTeams = useCallback(
    async (autoSelectFirst: boolean = false) => {
      setLoadError('');
      try {
        const res = await fetch('/api/v1/teams', { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error('Failed to fetch teams');
        const data = await res.json();
        const list = data.data || [];
        setTeams(list);
        if (autoSelectFirst && list.length > 0 && !selectedTeamId) {
          fetchTeamDetails(list[0].id, false, list);
        }
      } catch {
        setLoadError('Unable to load organization teams.');
      } finally {
        setLoading(false);
      }
    },
    [token, selectedTeamId, fetchTeamDetails]
  );

  useEffect(() => {
    fetchTeams(true);
    if (isOrgAdmin) fetchAllUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, isOrgAdmin]);

  const createTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim()) return;
    setIsCreatingTeam(true);
    try {
      const slug = newTeamName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const res = await fetch('/api/v1/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: newTeamName.trim(), slug }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to create team');
        return;
      }
      setNewTeamName('');
      toast.success('Team created');
      await fetchTeams(false);
      if (data.data?.id) {
        fetchTeamDetails(data.data.id);
      }
    } catch {
      toast.error('Failed to create team');
    } finally {
      setIsCreatingTeam(false);
    }
  };

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId || !newProjectName.trim()) return;
    setIsCreatingProject(true);
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: newProjectName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to create project');
        return;
      }
      setNewProjectName('');
      toast.success('Project created');
      fetchTeamDetails(selectedTeamId, true);
    } catch {
      toast.error('Failed to create project');
    } finally {
      setIsCreatingProject(false);
    }
  };

  const deleteProject = async (projectId: string) => {
    if (!selectedTeamId) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/projects/${projectId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      setConfirmDeleteProjectId(null);
      if (res.ok) {
        toast.success('Project deleted');
        fetchTeamDetails(selectedTeamId, true);
      } else {
        toast.error('Failed to delete project');
      }
    } catch {
      toast.error('Failed to delete project');
    }
  };

  const saveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId) return;
    setIsSavingBudget(true);
    try {
      const res = await fetch('/api/v1/budgets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          team_id: selectedTeamId,
          amount: Number(budgetAmount),
          alert_threshold_pct: Number(budgetThresholdPct),
          enforcement_mode: budgetEnforcementMode,
          recurring: budgetRecurring,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to save budget');
        return;
      }
      toast.success('Monthly budget saved');
      fetchTeamDetails(selectedTeamId, true);
    } catch {
      toast.error('Failed to save budget');
    } finally {
      setIsSavingBudget(false);
    }
  };

  const removeBudget = async () => {
    if (!selectedTeamId || !teamBudget?.id) return;
    try {
      const res = await fetch(`/api/v1/budgets/${teamBudget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      setConfirmRemoveBudget(false);
      if (res.ok) {
        toast.success('Budget removed');
        fetchTeamDetails(selectedTeamId, true);
      } else {
        toast.error('Failed to remove budget');
      }
    } catch {
      toast.error('Failed to remove budget');
    }
  };

  const updateCacheSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId) return;
    setIsSavingCache(true);
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/cache`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ cache_enabled: cacheEnabled, cache_ttl_seconds: Number(cacheTtlSeconds) }),
      });
      if (res.ok) {
        toast.success('Cache settings updated');
        fetchTeams(false);
      } else {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error || 'Failed to update cache settings');
      }
    } catch {
      toast.error('Failed to update cache settings');
    } finally {
      setIsSavingCache(false);
    }
  };

  const createKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId) return;
    setIsCreatingKey(true);
    try {
      const allowedModelsList = newKeyAllowedModels
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);

      const res = await fetch(`/api/v1/teams/${selectedTeamId}/keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          label: newKeyLabel,
          ...(newKeyProjectId ? { project_id: newKeyProjectId } : {}),
          ...(allowedModelsList.length > 0 ? { allowed_models: allowedModelsList } : {}),
          ...(newKeyRateLimitRpm ? { rate_limit_rpm: Number(newKeyRateLimitRpm) } : {}),
          ...(newKeyExpiresAt ? { expires_at: new Date(newKeyExpiresAt).toISOString() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to generate API key');
        return;
      }
      if (data.data) {
        setNewKeyLabel('');
        setNewKeyProjectId('');
        setNewKeyAllowedModels('');
        setNewKeyRateLimitRpm('');
        setNewKeyExpiresAt('');
        setGeneratedKey(data.data.rawKey);
        toast.success('API key generated');
        fetchTeamDetails(selectedTeamId, true);
      }
    } catch {
      toast.error('Failed to generate API key');
    } finally {
      setIsCreatingKey(false);
    }
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId || !selectedUserId) return;
    setIsAddingMember(true);
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ user_id: selectedUserId, role: memberRole }),
      });
      if (res.ok) {
        setSelectedUserId('');
        toast.success('Member added to team');
        fetchTeamDetails(selectedTeamId, true);
      } else {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error || 'Failed to add member');
      }
    } catch {
      toast.error('Failed to add member');
    } finally {
      setIsAddingMember(false);
    }
  };

  const removeMember = async (userId: string) => {
    if (!selectedTeamId) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/members/${userId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      setConfirmRemoveMemberId(null);
      if (res.ok) {
        toast.success('Member removed from team');
        fetchTeamDetails(selectedTeamId, true);
      } else {
        toast.error('Failed to remove member');
      }
    } catch {
      toast.error('Failed to remove member');
    }
  };

  const deleteKey = async (keyId: string) => {
    if (!selectedTeamId) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/keys/${keyId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      setConfirmRevokeKeyId(null);
      if (res.ok) {
        toast.success('API key revoked');
        fetchTeamDetails(selectedTeamId, true);
      } else {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error || 'Failed to revoke API key');
      }
    } catch {
      toast.error('Failed to revoke API key');
    }
  };

  if (loading) {
    return (
      <div className="cw-split">
        <Card padding={6}>
          <SkeletonRows rows={4} height={54} />
        </Card>
        <Card padding={6}>
          <SkeletonRows rows={5} height={54} />
        </Card>
      </div>
    );
  }

  const selectedTeam = teams.find((t) => t.id === selectedTeamId);

  return (
    <VStack gap={4}>
      {loadError && <ErrorBanner message={loadError} onRetry={() => fetchTeams(true)} />}

      <div className="cw-split">
        <Card padding={6}>
          <VStack gap={4}>
            <Heading level={4}>Organization Teams</Heading>

            <VStack gap={2}>
              {teams.map((t) => {
                const isSelected = selectedTeamId === t.id;
                return (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    className={`cw-list-item cw-list-item--interactive ${isSelected ? 'cw-list-item--selected' : ''}`}
                    onClick={() => fetchTeamDetails(t.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fetchTeamDetails(t.id);
                      }
                    }}
                  >
                    <HStack hAlign="between" vAlign="center" gap={2}>
                      <VStack gap={0} style={{ minWidth: 0 }}>
                        <Text type="body" weight="semibold" maxLines={1}>
                          {t.name}
                        </Text>
                        <Text type="supporting" color="secondary">
                          {t.slug}
                        </Text>
                      </VStack>
                      <span className={`cw-badge ${isSelected ? 'cw-badge--success' : 'cw-badge--neutral'}`}>
                        {isSelected ? 'Selected' : 'Manage'}
                      </span>
                    </HStack>
                  </div>
                );
              })}
              {teams.length === 0 && (
                <EmptyState
                  title="No teams created yet"
                  description="Create your first team below to issue gateway API keys, configure budgets, and group members."
                />
              )}
            </VStack>

            {isOrgAdmin && (
              <form onSubmit={createTeam}>
                <div className="cw-form-row">
                  <div style={{ flex: '1 1 180px' }}>
                    <TextInput
                      label="New Team Name"
                      value={newTeamName}
                      onChange={setNewTeamName}
                      placeholder="e.g. Platform Engineering"
                      isRequired
                    />
                  </div>
                  <Button type="submit" variant="primary" label="Create" isLoading={isCreatingTeam} />
                </div>
              </form>
            )}
          </VStack>
        </Card>

        <VStack gap={5}>
          {selectedTeamId ? (
            detailsLoading ? (
              <Card padding={6}>
                <SkeletonRows rows={6} height={48} />
              </Card>
            ) : (
              <>
                <Card padding={6}>
                  <VStack gap={4}>
                    <Heading level={4}>Members of {selectedTeam?.name}</Heading>

                    <VStack gap={2}>
                      {members.map((m) => (
                        <div key={m.user_id} className="cw-list-item">
                          <HStack hAlign="between" vAlign="center" gap={3} style={{ flexWrap: 'wrap' }}>
                            <HStack gap={3} vAlign="center" style={{ minWidth: 0 }}>
                              <Icon icon={UserIcon} color="secondary" />
                              <VStack gap={0} style={{ minWidth: 0 }}>
                                <Text type="body" weight="semibold" maxLines={1}>
                                  {m.name}
                                </Text>
                                <Text type="supporting" color="secondary" maxLines={1}>
                                  {m.email} • {m.role.replace('_', ' ')}
                                </Text>
                              </VStack>
                            </HStack>
                            {canManageTeam && (
                              <InlineConfirm
                                isConfirming={confirmRemoveMemberId === m.user_id}
                                label="Remove"
                                confirmLabel="Confirm Remove"
                                onRequest={() => setConfirmRemoveMemberId(m.user_id)}
                                onConfirm={() => removeMember(m.user_id)}
                                onCancel={() => setConfirmRemoveMemberId(null)}
                              />
                            )}
                          </HStack>
                        </div>
                      ))}
                      {members.length === 0 && (
                        <EmptyState
                          title="No team members assigned"
                          description="Assign organization users below to grant access to this team's spend and keys."
                        />
                      )}
                    </VStack>

                    {canManageTeam && (
                      <form onSubmit={addMember}>
                        <div className="cw-form-row">
                          <div style={{ flex: '1 1 220px' }}>
                            <FieldLabel htmlFor="team-member-select">Select User</FieldLabel>
                            <select
                              id="team-member-select"
                              className="cw-select"
                              value={selectedUserId}
                              onChange={(e) => setSelectedUserId(e.target.value)}
                            >
                              <option value="">-- Choose User --</option>
                              {allUsers
                                .filter((u) => !members.find((m) => m.user_id === u.id))
                                .map((u) => (
                                  <option key={u.id} value={u.id}>
                                    {u.name} ({u.email})
                                  </option>
                                ))}
                            </select>
                          </div>
                          <div style={{ flex: '0 1 150px', minWidth: 130 }}>
                            <FieldLabel htmlFor="team-member-role">Role</FieldLabel>
                            <select
                              id="team-member-role"
                              className="cw-select"
                              value={memberRole}
                              onChange={(e) => setMemberRole(e.target.value)}
                            >
                              <option value="team_member">Member</option>
                              <option value="team_lead">Lead</option>
                            </select>
                          </div>
                          <Button
                            type="submit"
                            variant="secondary"
                            label="Add"
                            isDisabled={!selectedUserId}
                            isLoading={isAddingMember}
                          />
                        </div>
                      </form>
                    )}
                  </VStack>
                </Card>

                <Card padding={6}>
                  <VStack gap={4}>
                    <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <Heading level={4}>API Keys for {selectedTeam?.name}</Heading>
                      <Button
                        variant="ghost"
                        size="sm"
                        label={showQuickstart ? 'Hide Quickstart' : 'Quickstart Snippets'}
                        onClick={() => setShowQuickstart((v) => !v)}
                      />
                    </HStack>

                    {generatedKey && (
                      <div className="cw-callout-success">
                        <Text type="body" weight="semibold" style={{ color: 'var(--cw-accent-text)' }}>
                          Save this key now — it will not be shown again.
                        </Text>
                        <div
                          style={{
                            marginTop: 10,
                            padding: '8px 12px',
                            backgroundColor: 'var(--cw-surface)',
                            color: 'var(--cw-text)',
                            border: '1px solid var(--cw-border)',
                            borderRadius: 6,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 12,
                          }}
                        >
                          <code style={{ fontFamily: 'monospace', fontSize: 13, wordBreak: 'break-all' }}>
                            {generatedKey}
                          </code>
                          <Button
                            variant="secondary"
                            size="sm"
                            label="Copy"
                            onClick={() => {
                              navigator.clipboard.writeText(generatedKey);
                              toast.success('API key copied to clipboard');
                            }}
                          />
                        </div>
                        <QuickstartPanel apiKey={generatedKey} />
                      </div>
                    )}

                    {!generatedKey && showQuickstart && <QuickstartPanel />}

                    <VStack gap={2}>
                      {apiKeys.map((k) => (
                        <div key={k.id} className="cw-list-item">
                          <HStack hAlign="between" vAlign="center" gap={3} style={{ flexWrap: 'wrap' }}>
                            <HStack gap={3} vAlign="center" style={{ minWidth: 0 }}>
                              <Icon icon={KeyIcon} color="secondary" />
                              <VStack gap={1} style={{ minWidth: 0 }}>
                                <HStack gap={2} vAlign="center" style={{ flexWrap: 'wrap' }}>
                                  <Text type="body" weight="semibold">
                                    {k.label}
                                  </Text>
                                  {k.project_name && (
                                    <span className="cw-badge cw-badge--neutral">{k.project_name}</span>
                                  )}
                                </HStack>
                                <Text type="supporting" color="secondary" hasTabularNumbers>
                                  {k.key_prefix}•••••••••••• •{' '}
                                  {k.last_used_at ? `Last used ${new Date(k.last_used_at).toLocaleString()}` : 'Never used'}
                                </Text>
                                {(k.allowed_models?.length > 0 || k.rate_limit_rpm || k.expires_at) && (
                                  <Text type="supporting" color="secondary">
                                    {[
                                      k.allowed_models?.length > 0 ? `Models: ${k.allowed_models.join(', ')}` : null,
                                      k.rate_limit_rpm ? `Max ${k.rate_limit_rpm} RPM` : null,
                                      k.expires_at ? `Expires ${new Date(k.expires_at).toLocaleDateString()}` : null,
                                    ]
                                      .filter(Boolean)
                                      .join(' • ')}
                                  </Text>
                                )}
                              </VStack>
                            </HStack>
                            {canManageTeam && (
                              <InlineConfirm
                                isConfirming={confirmRevokeKeyId === k.id}
                                label="Revoke"
                                confirmLabel="Confirm Revoke"
                                onRequest={() => setConfirmRevokeKeyId(k.id)}
                                onConfirm={() => deleteKey(k.id)}
                                onCancel={() => setConfirmRevokeKeyId(null)}
                              />
                            )}
                          </HStack>
                        </div>
                      ))}
                      {apiKeys.length === 0 && (
                        <EmptyState
                          title="No API keys for this team"
                          description="Generate a CostWatcher key below to authenticate requests to /proxy/<provider>."
                        />
                      )}
                    </VStack>

                    {canManageTeam && (
                      <form onSubmit={createKey}>
                        <VStack gap={3}>
                          <div className="cw-form-row">
                            <div style={{ flex: '2 1 200px' }}>
                              <TextInput
                                label="New Key Label"
                                value={newKeyLabel}
                                onChange={setNewKeyLabel}
                                placeholder="e.g. Prod Copilot"
                                isRequired
                              />
                            </div>
                            <div style={{ flex: '1 1 160px' }}>
                              <FieldLabel htmlFor="key-project-select">Project (Optional)</FieldLabel>
                              <select
                                id="key-project-select"
                                className="cw-select"
                                value={newKeyProjectId}
                                onChange={(e) => setNewKeyProjectId(e.target.value)}
                              >
                                <option value="">All Team Projects</option>
                                {projects.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div className="cw-form-row">
                            <div style={{ flex: '2 1 220px' }}>
                              <TextInput
                                label="Allowed Models (Optional, comma-separated)"
                                value={newKeyAllowedModels}
                                onChange={setNewKeyAllowedModels}
                                placeholder="e.g. gpt-4o-mini, gemini-2.5-flash"
                              />
                            </div>
                            <div style={{ flex: '0 1 110px', minWidth: 100 }}>
                              <TextInput
                                label="Max RPM"
                                value={newKeyRateLimitRpm}
                                onChange={setNewKeyRateLimitRpm}
                                placeholder="60"
                              />
                            </div>
                            <div style={{ flex: '0 1 155px', minWidth: 145 }}>
                              <FieldLabel htmlFor="key-expires-input">Expires (Optional)</FieldLabel>
                              <input
                                id="key-expires-input"
                                className="cw-input"
                                type="date"
                                value={newKeyExpiresAt}
                                onChange={(e) => setNewKeyExpiresAt(e.target.value)}
                              />
                            </div>
                            <Button type="submit" variant="primary" label="Generate Key" isLoading={isCreatingKey} />
                          </div>
                        </VStack>
                      </form>
                    )}
                  </VStack>
                </Card>

                <Card padding={6}>
                  <VStack gap={4}>
                    <Heading level={4}>Projects in {selectedTeam?.name}</Heading>
                    <VStack gap={2}>
                      {projects.map((p) => (
                        <div key={p.id} className="cw-list-item">
                          <HStack hAlign="between" vAlign="center" gap={3}>
                            <VStack gap={0}>
                              <Text type="body" weight="semibold">
                                {p.name}
                              </Text>
                              <Text type="supporting" color="secondary">
                                {p.slug}
                              </Text>
                            </VStack>
                            {canManageTeam && (
                              <InlineConfirm
                                isConfirming={confirmDeleteProjectId === p.id}
                                label="Delete"
                                confirmLabel="Confirm Delete"
                                onRequest={() => setConfirmDeleteProjectId(p.id)}
                                onConfirm={() => deleteProject(p.id)}
                                onCancel={() => setConfirmDeleteProjectId(null)}
                              />
                            )}
                          </HStack>
                        </div>
                      ))}
                      {projects.length === 0 && (
                        <EmptyState
                          title="No projects yet"
                          description="Create projects to scope API keys and attribute spend to individual apps or services."
                        />
                      )}
                    </VStack>
                    {canManageTeam && (
                      <form onSubmit={createProject}>
                        <div className="cw-form-row">
                          <div style={{ flex: '1 1 200px' }}>
                            <TextInput
                              label="New Project Name"
                              value={newProjectName}
                              onChange={setNewProjectName}
                              placeholder="e.g. Support Chatbot"
                              isRequired
                            />
                          </div>
                          <Button type="submit" variant="secondary" label="Add Project" isLoading={isCreatingProject} />
                        </div>
                      </form>
                    )}
                  </VStack>
                </Card>

                <Card padding={6}>
                  <VStack gap={4}>
                    <Heading level={4}>Monthly Budget for {selectedTeam?.name}</Heading>
                    {teamBudget && (
                      <VStack gap={2}>
                        <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 8 }}>
                          <Text type="body" weight="semibold" hasTabularNumbers>
                            ${Number(teamBudget.current_spend).toFixed(2)} / ${Number(teamBudget.budget_amount).toFixed(2)}
                          </Text>
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {Number(teamBudget.utilization_pct).toFixed(1)}% used • Forecast: ${Number(teamBudget.forecasted_spend).toFixed(2)}
                          </Text>
                        </HStack>
                        <div className="cw-progress-track">
                          <div
                            className="cw-progress-fill"
                            style={{
                              width: `${Math.min(100, Number(teamBudget.utilization_pct || 0))}%`,
                              backgroundColor:
                                Number(teamBudget.utilization_pct) >= 100
                                  ? 'var(--cw-red)'
                                  : Number(teamBudget.utilization_pct) >= Number(teamBudget.alert_threshold_pct || 80)
                                    ? 'var(--cw-amber)'
                                    : 'var(--cw-accent)',
                            }}
                          />
                        </div>
                      </VStack>
                    )}

                    {canManageTeam ? (
                      <form onSubmit={saveBudget}>
                        <VStack gap={4}>
                          <div className="cw-form-row">
                            <div style={{ flex: '1 1 160px' }}>
                              <TextInput
                                label="Monthly Limit (USD)"
                                value={budgetAmount}
                                onChange={setBudgetAmount}
                                placeholder="1000"
                                isRequired
                              />
                            </div>
                            <div style={{ flex: '0 1 130px', minWidth: 110 }}>
                              <TextInput
                                label="Warn At (%)"
                                value={budgetThresholdPct}
                                onChange={setBudgetThresholdPct}
                                placeholder="80"
                                isRequired
                              />
                            </div>
                            <div style={{ flex: '1 1 180px' }}>
                              <FieldLabel htmlFor="budget-enforcement-select">When Exceeded</FieldLabel>
                              <select
                                id="budget-enforcement-select"
                                className="cw-select"
                                value={budgetEnforcementMode}
                                onChange={(e) => setBudgetEnforcementMode(e.target.value as 'alert' | 'block')}
                              >
                                <option value="alert">Alert Only (Soft)</option>
                                <option value="block">Block Requests (429)</option>
                              </select>
                            </div>
                          </div>
                          <HStack vAlign="center" gap={2}>
                            <input
                              type="checkbox"
                              checked={budgetRecurring}
                              onChange={(e) => setBudgetRecurring(e.target.checked)}
                              id="budgetRecurringToggle"
                              style={{ width: 16, height: 16, accentColor: 'var(--cw-accent)' }}
                            />
                            <label htmlFor="budgetRecurringToggle" style={{ cursor: 'pointer' }}>
                              <Text type="body">Recurring monthly (auto-rollover on the 1st of each month)</Text>
                            </label>
                          </HStack>
                          <HStack gap={2} vAlign="center" style={{ flexWrap: 'wrap' }}>
                            <Button
                              type="submit"
                              variant="primary"
                              label={teamBudget ? 'Update Budget' : 'Set Budget'}
                              isLoading={isSavingBudget}
                            />
                            {teamBudget && (
                              <InlineConfirm
                                isConfirming={confirmRemoveBudget}
                                label="Remove Budget"
                                confirmLabel="Confirm Remove"
                                onRequest={() => setConfirmRemoveBudget(true)}
                                onConfirm={removeBudget}
                                onCancel={() => setConfirmRemoveBudget(false)}
                              />
                            )}
                          </HStack>
                        </VStack>
                      </form>
                    ) : (
                      <Text type="supporting" color="secondary">
                        {teamBudget
                          ? `Enforcement mode: ${teamBudget.enforcement_mode === 'block' ? 'Hard Block (429)' : 'Alert Only'}`
                          : 'No monthly budget configured for this team.'}
                      </Text>
                    )}
                  </VStack>
                </Card>

                <Card padding={6}>
                  <VStack gap={4}>
                    <Heading level={4}>Cache Settings for {selectedTeam?.name}</Heading>
                    {canManageTeam ? (
                      <form onSubmit={updateCacheSettings}>
                        <VStack gap={4}>
                          <HStack vAlign="center" gap={2}>
                            <input
                              type="checkbox"
                              checked={cacheEnabled}
                              onChange={(e) => setCacheEnabled(e.target.checked)}
                              id="cacheToggle"
                              style={{ width: 16, height: 16, accentColor: 'var(--cw-accent)' }}
                            />
                            <label htmlFor="cacheToggle" style={{ cursor: 'pointer' }}>
                              <Text type="body" weight="medium">
                                Enable Exact-Match Prompt Caching
                              </Text>
                            </label>
                          </HStack>
                          <div className="cw-form-row">
                            <div style={{ flex: '1 1 200px' }}>
                              <TextInput
                                label="Cache TTL (seconds)"
                                value={cacheTtlSeconds}
                                onChange={setCacheTtlSeconds}
                              />
                            </div>
                            <Button
                              type="submit"
                              variant="secondary"
                              label="Save Cache Settings"
                              isLoading={isSavingCache}
                            />
                          </div>
                        </VStack>
                      </form>
                    ) : (
                      <VStack gap={2}>
                        <Text type="body">Caching is {cacheEnabled ? 'enabled' : 'disabled'} for this team.</Text>
                        <Text type="supporting" color="secondary">
                          TTL: {cacheTtlSeconds} seconds
                        </Text>
                      </VStack>
                    )}
                  </VStack>
                </Card>
              </>
            )
          ) : (
            <Card padding={6}>
              <EmptyState
                title="Select a team"
                description="Choose a team on the left to manage its members, API keys, projects, monthly budget, and caching."
              />
            </Card>
          )}
        </VStack>
      </div>
    </VStack>
  );
}
