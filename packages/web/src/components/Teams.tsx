import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Card } from '@astryxdesign/core/Card';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Icon } from '@astryxdesign/core/Icon';
import { KeyIcon, UserIcon, TrashIcon } from '@heroicons/react/24/outline';

export function Teams() {
  const { token, user } = useAuth();
  const [teams, setTeams] = useState<any[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [newTeamName, setNewTeamName] = useState('');
  
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  
  // API Keys state
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);

  // Members state
  const [members, setMembers] = useState<any[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [memberRole, setMemberRole] = useState('team_member');

  // Cache state
  const [cacheEnabled, setCacheEnabled] = useState(false);
  const [cacheTtlSeconds, setCacheTtlSeconds] = useState('3600');

  useEffect(() => {
    fetchTeams();
    fetchAllUsers();
  }, []);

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
      const [keysRes, membersRes] = await Promise.all([
        fetch(`/api/v1/teams/${teamId}/keys`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`/api/v1/teams/${teamId}/members`, { headers: { Authorization: `Bearer ${token}` } })
      ]);
      const keysData = await keysRes.json();
      const membersData = await membersRes.json();
      
      if (keysData.data) setApiKeys(keysData.data);
      if (membersData.data) setMembers(membersData.data);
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
        alert('Cache settings updated!');
        fetchTeams(); // refresh list to get new cache settings
      }
    } catch (err) {
      console.error(err);
    }
  };

  const createKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ label: newKeyLabel })
      });
      const data = await res.json();
      if (data.data) {
        setNewKeyLabel('');
        setGeneratedKey(data.data.rawKey);
        fetchTeamDetails(selectedTeamId, true);
      }
    } catch (err) {
      console.error(err);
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
        fetchTeamDetails(selectedTeamId);
      } else {
        const d = await res.json();
        alert(d.error);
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
    if (!confirm('Are you sure you want to revoke this API key? This action cannot be undone and any applications using it will immediately stop working.')) return;
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeamId}/keys/${keyId}`, {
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
              <Heading level={4} style={{ marginBottom: 16 }}>API Keys for {selectedTeam?.name}</Heading>
              
              {generatedKey && (
                <div style={{ backgroundColor: 'var(--color-data-categorical-green, #10b98120)', padding: 16, borderRadius: 8, marginBottom: 24, border: '1px solid var(--color-data-categorical-green, #10b981)' }}>
                  <Text type="body" weight="semibold" style={{ color: 'var(--color-data-categorical-green, #10b981)' }}>Save this key now! It won't be shown again.</Text>
                  <div style={{ marginTop: 8, padding: 8, backgroundColor: '#fff', border: '1px solid var(--color-border)', borderRadius: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontFamily: 'monospace' }}>{generatedKey}</span>
                    <Button 
                      variant="secondary" 
                      label="Copy" 
                      onClick={() => {
                        navigator.clipboard.writeText(generatedKey);
                        const btn = document.activeElement as HTMLButtonElement;
                        if (btn) {
                          const old = btn.innerText;
                          btn.innerText = 'Copied!';
                          setTimeout(() => btn.innerText = old, 2000);
                        }
                      }}
                    />
                  </div>
                </div>
              )}

              <VStack gap={3} style={{ marginBottom: 24 }}>
                {apiKeys.map(k => (
                  <HStack key={k.id} hAlign="between" vAlign="center" style={{ padding: 12, border: '1px solid var(--color-border)', borderRadius: 6 }}>
                    <HStack gap={3} vAlign="center">
                      <Icon icon={KeyIcon} color="secondary" />
                      <VStack gap={1}>
                        <Text type="body" weight="semibold">{k.label}</Text>
                        <Text type="supporting" color="secondary">{k.key_prefix}•••••••••••••••••••••••••</Text>
                      </VStack>
                    </HStack>
                    {(user?.role === 'org_admin' || user?.role === 'org_owner' || user?.role === 'team_lead') && (
                      <Button variant="ghost" label="Revoke" onClick={() => deleteKey(k.id)} icon={<Icon icon={TrashIcon} style={{color: 'red'}} />} />
                    )}
                  </HStack>
                ))}
                {apiKeys.length === 0 && <Text type="supporting" color="secondary">No API keys found for this team.</Text>}
              </VStack>

              {(user?.role === 'org_admin' || user?.role === 'org_owner' || user?.role === 'team_lead') && (
                <form onSubmit={createKey}>
                  <HStack gap={2} vAlign="end">
                    <div style={{ flex: 1 }}>
                      <TextInput label="New Key Label" value={newKeyLabel} onChange={setNewKeyLabel} isRequired />
                    </div>
                    <Button type="submit" variant="secondary" label="Generate" />
                  </HStack>
                </form>
              )}
            </Card>
            
            <Card padding={6} style={{ marginTop: 24 }}>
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
