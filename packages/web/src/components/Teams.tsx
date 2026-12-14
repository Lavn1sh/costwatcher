import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { QuickstartPanel } from './QuickstartPanel';
import { Card } from '@astryxdesign/core/Card';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Icon } from '@astryxdesign/core/Icon';
import { KeyIcon, UserIcon, TrashIcon } from '@heroicons/react/24/outline';

export function Teams() {
  const { token, user } = useAuth();
  const toast = useToast();
  const [teams, setTeams] = useState<any[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [newTeamName, setNewTeamName] = useState('');
  
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  
  // API Keys state
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyProjectId, setNewKeyProjectId] = useState('');
  const [newKeyAllowedModels, setNewKeyAllowedModels] = useState('');
  const [newKeyRateLimitRpm, setNewKeyRateLimitRpm] = useState('');
  const [newKeyExpiresAt, setNewKeyExpiresAt] = useState('');
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [showQuickstart, setShowQuickstart] = useState(false);
  const [confirmRevokeKeyId, setConfirmRevokeKeyId] = useState<string | null>(null);

  // Projects state
  const [projects, setProjects] = useState<any[]>([]);
  const [newProjectName, setNewProjectName] = useState('');

  // Members state
  const [members, setMembers] = useState<any[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [memberRole, setMemberRole] = useState('team_member');

  // Cache state
  const [cacheEnabled, setCacheEnabled] = useState(false);
  const [cacheTtlSeconds, setCacheTtlSeconds] = useState('3600');

  // Budget state
  const [teamBudget, setTeamBudget] = useState<any | null>(null);
  const [budgetAmount, setBudgetAmount] = useState('');
  const [budgetThresholdPct, setBudgetThresholdPct] = useState('80');
  const [budgetEnforcementMode, setBudgetEnforcementMode] = useState<'alert' | 'block'>('alert');
  const [budgetRecurring, setBudgetRecurring] = useState(true);
  const [budgetMessage, setBudgetMessage] = useState('');

  useEffect(() => {
    fetchTeams();
    if (user?.role === 'org_admin' || user?.role === 'org_owner') {
      fetchAllUsers();
    }
  }, [user?.role]);

  const fetchAllUsers = async () => {
    try {
      const res = await fetch('/api/v1/org/settings', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.data?.users) {
        setAllUsers(data.data.users);
      }
    } catch (err) {
      console.error(err);
    }
  }

  const fetchTeams = async () => {
    try {
      const res = await fetch('/api/v1/teams', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.data) {
        setTeams(data.data);
      }
    } catch (err) {
      console.error('Failed to fetch teams', err);
    } finally {
      setLoading(false);
    }
  };

  const createTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const slug = newTeamName.toLowerCase().replace(/[^a-z0-9]/g, '-');
      const res = await fetch('/api/v1/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: newTeamName, slug })
      });
      if (res.ok) {
        setNewTeamName('');
        fetchTeams();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchTeamDetails = async (teamId: string, keepGeneratedKey: boolean = false) => {
    setSelectedTeamId(teamId);
    if (!keepGeneratedKey) setGeneratedKey(null);
    
    // Set cache settings for this team
    const t = teams.find(t => t.id === teamId);
    if (t) {
      setCacheEnabled(t.cache_enabled);
      setCacheTtlSeconds(t.cache_ttl_seconds?.toString() || '3600');
    }

    try {
      const [keysRes, membersRes, budgetRes, projectsRes] = await Promise.all([
        fetch(`/api/v1/teams/${teamId}/keys`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`/api/v1/teams/${teamId}/members`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`/api/v1/budgets?team_id=${teamId}`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`/api/v1/teams/${teamId}/projects`, { headers: { Authorization: `Bearer ${token}` } })
      ]);
      const keysData = await keysRes.json();
      const membersData = await membersRes.json();
      const budgetData = await budgetRes.json();
      const projectsData = await projectsRes.json();
      
      if (keysData.data) setApiKeys(keysData.data);
      if (membersData.data) setMembers(membersData.data);
      if (projectsData.data) setProjects(projectsData.data);
      const existingBudget = budgetData.data?.budgets?.find((b: any) => b.team_id === teamId) || null;
      setTeamBudget(existingBudget);
      setBudgetAmount(existingBudget ? String(existingBudget.budget_amount) : '');
      setBudgetThresholdPct(existingBudget ? String(existingBudget.alert_threshold_pct ?? 80) : '80');
      setBudgetEnforcementMode(existingBudget?.enforcement_mode === 'block' ? 'block' : 'alert');
      setBudgetRecurring(existingBudget ? Boolean(existingBudget.recurring ?? true) : true);
      setBudgetMessage('');
    } catch (err) {
      console.error(err);
    }
  };

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId || !newProjectName.trim()) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: newProjectName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to create project');
        return;
      }
      setNewProjectName('');
      toast.success('Project created');
      fetchTeamDetails(selectedTeamId, true);
    } catch {
      toast.error('Failed to create project');
    }
  };

  const deleteProject = async (projectId: string) => {
    if (!selectedTeamId) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/projects/${projectId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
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
    setBudgetMessage('');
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
      const data = await res.json();
      if (!res.ok) {
        setBudgetMessage(data.error || 'Failed to save budget');
        return;
      }
      setBudgetMessage('Monthly budget saved.');
      fetchTeamDetails(selectedTeamId, true);
    } catch (err) {
      console.error(err);
      setBudgetMessage('Failed to save budget');
    }
  };

  const removeBudget = async () => {
    if (!selectedTeamId || !teamBudget?.id) return;
    setBudgetMessage('');
    try {
      const res = await fetch(`/api/v1/budgets/${teamBudget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setBudgetMessage('Budget removed.');
        fetchTeamDetails(selectedTeamId, true);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const updateCacheSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/cache`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ cache_enabled: cacheEnabled, cache_ttl_seconds: Number(cacheTtlSeconds) })
      });
      if (res.ok) {
        toast.success('Cache settings updated');
        fetchTeams(); // refresh list to get new cache settings
      } else {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error || 'Failed to update cache settings');
      }
    } catch (err) {
      console.error(err);
    }
  };

  const createKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId) return;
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
        })
      });
      const data = await res.json();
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
    } catch (err) {
      console.error(err);
      toast.error('Failed to generate API key');
    }
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId || !selectedUserId) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ user_id: selectedUserId, role: memberRole })
      });
      if (res.ok) {
        toast.success('Member added to team');
        fetchTeamDetails(selectedTeamId);
      } else {
        const d = await res.json();
        toast.error(d.error || 'Failed to add member');
      }
    } catch (err) {
      console.error(err);
    }
  };

  const removeMember = async (userId: string) => {
    if (!selectedTeamId) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/members/${userId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        fetchTeamDetails(selectedTeamId);
      }
    } catch (err) {
      console.error(err);
    }
  }

  const deleteKey = async (keyId: string) => {
    if (!selectedTeamId) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/keys/${keyId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        setConfirmRevokeKeyId(null);
        toast.success('API key revoked');
        fetchTeamDetails(selectedTeamId);
      } else {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error || 'Failed to revoke API key');
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to revoke API key');
    }
  }

  if (loading) return <Text type="body">Loading teams...</Text>;

  const selectedTeam = teams.find(t => t.id === selectedTeamId);

  return (
    <HStack gap={6} hAlign="between" style={{ alignItems: 'flex-start' }}>
      <VStack gap={4} style={{ flex: 1 }}>
        <Card padding={6}>
          <Heading level={4} style={{ marginBottom: 16 }}>Organization Teams</Heading>
          
          <VStack gap={3} style={{ marginBottom: 24 }}>
            {teams.map(t => (
              <HStack 
                key={t.id} 
                hAlign="between" 
                vAlign="center" 
                style={{ 
                  padding: 12, 
                  border: '1px solid var(--color-border)', 
                  borderRadius: 6,
                  cursor: 'pointer',
                  backgroundColor: selectedTeamId === t.id ? 'var(--color-surface-hover, #f3f4f6)' : 'transparent'
                }}
                onClick={() => fetchTeamDetails(t.id)}
              >
                <VStack gap={1}>
                  <Text type="body" weight="semibold">{t.name}</Text>
                  <Text type="supporting" color="secondary">slug: {t.slug}</Text>
                </VStack>
                <Button variant="ghost" label="Manage" onClick={(e) => { e.stopPropagation(); fetchTeamDetails(t.id); }} />
              </HStack>
            ))}
            {teams.length === 0 && <Text type="supporting" color="secondary">No teams found.</Text>}
          </VStack>

          {(user?.role === 'org_admin' || user?.role === 'org_owner') && (
            <form onSubmit={createTeam}>
              <HStack gap={2} vAlign="end">
                <div style={{ flex: 1 }}>
                  <TextInput label="New Team Name" value={newTeamName} onChange={setNewTeamName} isRequired />
                </div>
                <Button type="submit" variant="primary" label="Create" />
              </HStack>
            </form>
          )}
        </Card>
      </VStack>

      <VStack gap={4} style={{ flex: 1 }}>
        {selectedTeamId ? (
          <>
            <Card padding={6}>
              <Heading level={4} style={{ marginBottom: 16 }}>Members of {selectedTeam?.name}</Heading>
              
              <VStack gap={3} style={{ marginBottom: 24 }}>
                {members.map(m => (
                  <HStack key={m.user_id} hAlign="between" vAlign="center" style={{ padding: 12, border: '1px solid var(--color-border)', borderRadius: 6 }}>
                    <HStack gap={3} vAlign="center">
                      <Icon icon={UserIcon} color="secondary" />
                      <VStack gap={1}>
                        <Text type="body" weight="semibold">{m.name} <span style={{fontWeight:'normal', color: 'var(--color-text-secondary)'}}>({m.email})</span></Text>
                        <Text type="supporting" color="secondary">Role: {m.role}</Text>
                      </VStack>
                    </HStack>
                    {(user?.role === 'org_admin' || user?.role === 'org_owner' || user?.role === 'team_lead') && (
                      <Button variant="ghost" label="Remove" onClick={() => removeMember(m.user_id)} icon={<Icon icon={TrashIcon} style={{color: 'red'}} />} />
                    )}
                  </HStack>
                ))}
                {members.length === 0 && <Text type="supporting" color="secondary">No members found.</Text>}
              </VStack>

              {(user?.role === 'org_admin' || user?.role === 'org_owner' || user?.role === 'team_lead') && (
                <form onSubmit={addMember}>
                  <HStack gap={2} vAlign="end">
                    <div style={{ flex: 1 }}>
                      <Text type="supporting" weight="semibold" style={{marginBottom: 4}}>Select User</Text>
                      <select 
                        value={selectedUserId} 
                        onChange={(e: any) => setSelectedUserId(e.target.value)}
                        style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 6, backgroundColor: 'transparent' }}
                      >
                        <option value="">-- Choose User --</option>
                        {allUsers.filter(u => !members.find(m => m.user_id === u.id)).map(u => (
                          <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                        ))}
                      </select>
                    </div>
                    <div style={{ width: 150 }}>
                      <Text type="supporting" weight="semibold" style={{marginBottom: 4}}>Role</Text>
                      <select 
                        value={memberRole} 
                        onChange={(e: any) => setMemberRole(e.target.value)}
                        style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 6, backgroundColor: 'transparent' }}
                      >
                        <option value="team_member">Member</option>
                        <option value="team_lead">Lead</option>
                      </select>
                    </div>
                    <Button type="submit" variant="secondary" label="Add" />
                  </HStack>
                </form>
              )}
            </Card>

            <Card padding={6}>
              <HStack hAlign="between" vAlign="center" style={{ marginBottom: 16 }}>
                <Heading level={4}>API Keys for {selectedTeam?.name}</Heading>
                <Button
                  variant="ghost"
                  label={showQuickstart ? 'Hide Quickstart' : 'Quickstart Snippets'}
                  onClick={() => setShowQuickstart((v) => !v)}
                />
              </HStack>
              
              {generatedKey && (
                <div style={{ backgroundColor: 'var(--color-data-categorical-green, #10b98120)', padding: 16, borderRadius: 8, marginBottom: 24, border: '1px solid var(--color-data-categorical-green, #10b981)' }}>
                  <Text type="body" weight="semibold" style={{ color: 'var(--color-data-categorical-green, #10b981)' }}>Save this key now! It won't be shown again.</Text>
                  <div style={{ marginTop: 8, padding: 8, backgroundColor: '#fff', color: '#111827', border: '1px solid var(--color-border)', borderRadius: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontFamily: 'monospace' }}>{generatedKey}</span>
                    <Button 
                      variant="secondary" 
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

              {!generatedKey && showQuickstart && (
                <div style={{ marginBottom: 20 }}>
                  <QuickstartPanel />
                </div>
              )}

              <VStack gap={3} style={{ marginBottom: 24 }}>
                {apiKeys.map(k => (
                  <HStack key={k.id} hAlign="between" vAlign="center" style={{ padding: 12, border: '1px solid var(--color-border)', borderRadius: 6 }}>
                    <HStack gap={3} vAlign="center">
                      <Icon icon={KeyIcon} color="secondary" />
                      <VStack gap={1}>
                        <Text type="body" weight="semibold">
                          {k.label}
                          {k.project_name && (
                            <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 500, opacity: 0.75 }}>
                              [{k.project_name}]
                            </span>
                          )}
                        </Text>
                        <Text type="supporting" color="secondary">
                          {k.key_prefix}••••••••••••••••••••••••• • {k.last_used_at ? `Last used ${new Date(k.last_used_at).toLocaleString()}` : 'Never used'}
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
                    {(user?.role === 'org_admin' || user?.role === 'org_owner' || user?.role === 'team_lead') && (
                      confirmRevokeKeyId === k.id ? (
                        <HStack gap={2}>
                          <Button variant="primary" label="Confirm Revoke" onClick={() => deleteKey(k.id)} />
                          <Button variant="ghost" label="Cancel" onClick={() => setConfirmRevokeKeyId(null)} />
                        </HStack>
                      ) : (
                        <Button variant="ghost" label="Revoke" onClick={() => setConfirmRevokeKeyId(k.id)} icon={<Icon icon={TrashIcon} style={{color: 'red'}} />} />
                      )
                    )}
                  </HStack>
                ))}
                {apiKeys.length === 0 && <Text type="supporting" color="secondary">No API keys found for this team.</Text>}
              </VStack>

              {(user?.role === 'org_admin' || user?.role === 'org_owner' || user?.role === 'team_lead') && (
                <form onSubmit={createKey}>
                  <VStack gap={3}>
                    <HStack gap={2} vAlign="end">
                      <div style={{ flex: 2 }}>
                        <TextInput label="New Key Label" value={newKeyLabel} onChange={setNewKeyLabel} placeholder="e.g. Prod Copilot" isRequired />
                      </div>
                      <div style={{ flex: 1 }}>
                        <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>Project (Optional)</Text>
                        <select
                          value={newKeyProjectId}
                          onChange={(e: any) => setNewKeyProjectId(e.target.value)}
                          style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 6, backgroundColor: 'transparent' }}
                        >
                          <option value="">All Team Projects</option>
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                      </div>
                    </HStack>
                    <HStack gap={2} vAlign="end">
                      <div style={{ flex: 2 }}>
                        <TextInput
                          label="Allowed Models (Optional, comma-separated)"
                          value={newKeyAllowedModels}
                          onChange={setNewKeyAllowedModels}
                          placeholder="e.g. gpt-4o-mini, gemini-2.5-flash"
                        />
                      </div>
                      <div style={{ width: 120 }}>
                        <TextInput
                          label="Max RPM"
                          value={newKeyRateLimitRpm}
                          onChange={setNewKeyRateLimitRpm}
                          placeholder="60"
                        />
                      </div>
                      <div style={{ width: 155 }}>
                        <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>Expires (Optional)</Text>
                        <input
                          type="date"
                          value={newKeyExpiresAt}
                          onChange={(e) => setNewKeyExpiresAt(e.target.value)}
                          style={{ width: '100%', padding: '7px 10px', border: '1px solid var(--color-border)', borderRadius: 6, backgroundColor: 'transparent' }}
                        />
                      </div>
                      <Button type="submit" variant="secondary" label="Generate" />
                    </HStack>
                  </VStack>
                </form>
              )}
            </Card>

            <Card padding={6}>
              <Heading level={4} style={{ marginBottom: 16 }}>Projects in {selectedTeam?.name}</Heading>
              <VStack gap={2} style={{ marginBottom: 16 }}>
                {projects.map((p) => (
                  <HStack key={p.id} hAlign="between" vAlign="center" style={{ padding: 10, border: '1px solid var(--color-border)', borderRadius: 6 }}>
                    <VStack gap={0}>
                      <Text type="body" weight="semibold">{p.name}</Text>
                      <Text type="supporting" color="secondary">slug: {p.slug}</Text>
                    </VStack>
                    {(user?.role === 'org_admin' || user?.role === 'org_owner' || user?.role === 'team_lead') && (
                      <Button variant="ghost" label="Delete" onClick={() => deleteProject(p.id)} icon={<Icon icon={TrashIcon} style={{ color: 'red' }} />} />
                    )}
                  </HStack>
                ))}
                {projects.length === 0 && (
                  <Text type="supporting" color="secondary">No projects yet. Create projects to attribute API keys and costs to specific apps or services.</Text>
                )}
              </VStack>
              {(user?.role === 'org_admin' || user?.role === 'org_owner' || user?.role === 'team_lead') && (
                <form onSubmit={createProject}>
                  <HStack gap={2} vAlign="end">
                    <div style={{ flex: 1 }}>
                      <TextInput label="New Project Name" value={newProjectName} onChange={setNewProjectName} placeholder="e.g. Support Chatbot" isRequired />
                    </div>
                    <Button type="submit" variant="secondary" label="Add Project" />
                  </HStack>
                </form>
              )}
            </Card>
            
            <Card padding={6}>
              <Heading level={4} style={{ marginBottom: 16 }}>Monthly Budget for {selectedTeam?.name}</Heading>
              {teamBudget && (
                <VStack gap={2} style={{ marginBottom: 20 }}>
                  <HStack hAlign="between" vAlign="center">
                    <Text type="body" weight="semibold">
                      ${Number(teamBudget.current_spend).toFixed(2)} / ${Number(teamBudget.budget_amount).toFixed(2)}
                    </Text>
                    <Text type="supporting" color="secondary">
                      {Number(teamBudget.utilization_pct).toFixed(1)}% used • Forecast: ${Number(teamBudget.forecasted_spend).toFixed(2)}
                    </Text>
                  </HStack>
                  <div style={{ width: '100%', height: 10, backgroundColor: 'var(--color-border)', borderRadius: 5, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.min(100, Number(teamBudget.utilization_pct || 0))}%`,
                        height: '100%',
                        backgroundColor:
                          Number(teamBudget.utilization_pct) >= 100
                            ? 'var(--color-data-categorical-red, #ef4444)'
                            : Number(teamBudget.utilization_pct) >= Number(teamBudget.alert_threshold_pct || 80)
                              ? 'var(--color-data-categorical-orange, #f59e0b)'
                              : 'var(--color-data-categorical-green, #10b981)',
                      }}
                    />
                  </div>
                </VStack>
              )}

              {(user?.role === 'org_admin' || user?.role === 'org_owner' || user?.role === 'team_lead') ? (
                <form onSubmit={saveBudget}>
                  <VStack gap={4}>
                    <HStack gap={3} vAlign="end">
                      <div style={{ flex: 1 }}>
                        <TextInput label="Monthly Limit (USD)" value={budgetAmount} onChange={setBudgetAmount} placeholder="1000" isRequired />
                      </div>
                      <div style={{ width: 140 }}>
                        <TextInput label="Warn At (%)" value={budgetThresholdPct} onChange={setBudgetThresholdPct} placeholder="80" isRequired />
                      </div>
                      <div style={{ width: 190 }}>
                        <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>When Exceeded</Text>
                        <select
                          value={budgetEnforcementMode}
                          onChange={(e: any) => setBudgetEnforcementMode(e.target.value)}
                          style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 6, backgroundColor: 'transparent' }}
                        >
                          <option value="alert">Alert Only (Soft)</option>
                          <option value="block">Block Requests (429)</option>
                        </select>
                      </div>
                    </HStack>
                    <HStack vAlign="center" gap={3}>
                      <input
                        type="checkbox"
                        checked={budgetRecurring}
                        onChange={(e) => setBudgetRecurring(e.target.checked)}
                        id="budgetRecurringToggle"
                        style={{ width: 16, height: 16 }}
                      />
                      <label htmlFor="budgetRecurringToggle">
                        <Text type="body">Recurring monthly (auto-rollover on the 1st of each month)</Text>
                      </label>
                    </HStack>
                    <HStack gap={2} vAlign="center">
                      <Button type="submit" variant="primary" label={teamBudget ? 'Update Budget' : 'Set Budget'} />
                      {teamBudget && (
                        <Button type="button" variant="ghost" label="Remove Budget" onClick={removeBudget} />
                      )}
                      {budgetMessage && <Text type="supporting" color="secondary">{budgetMessage}</Text>}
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
            </Card>

            <Card padding={6}>
              <Heading level={4} style={{ marginBottom: 16 }}>Cache Settings for {selectedTeam?.name}</Heading>
              {(user?.role === 'org_admin' || user?.role === 'org_owner' || user?.role === 'team_lead') ? (
                <form onSubmit={updateCacheSettings}>
                  <VStack gap={4}>
                    <HStack vAlign="center" gap={3}>
                      <input 
                        type="checkbox" 
                        checked={cacheEnabled} 
                        onChange={(e) => setCacheEnabled(e.target.checked)} 
                        id="cacheToggle"
                        style={{ width: 16, height: 16 }}
                      />
                      <label htmlFor="cacheToggle"><Text type="body" weight="medium">Enable Exact-Match Prompt Caching</Text></label>
                    </HStack>
                    <HStack gap={2} vAlign="end">
                      <div style={{ flex: 1 }}>
                        <TextInput label="Cache TTL (seconds)" value={cacheTtlSeconds} onChange={setCacheTtlSeconds} />
                      </div>
                      <Button type="submit" variant="secondary" label="Save Cache Settings" />
                    </HStack>
                  </VStack>
                </form>
              ) : (
                <VStack gap={4}>
                  <Text type="body">Caching is {cacheEnabled ? 'enabled' : 'disabled'} for this team.</Text>
                  <Text type="body">TTL: {cacheTtlSeconds} seconds</Text>
                </VStack>
              )}
            </Card>
          </>
        ) : (
          <Card padding={6} style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 300 }}>
            <Text type="supporting" color="secondary">Select a team to manage API keys and members</Text>
          </Card>
        )}
      </VStack>
    </HStack>
  );
}
