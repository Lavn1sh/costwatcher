import { useState, useEffect } from 'react';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Icon } from '@astryxdesign/core/Icon';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { PlusIcon } from '@heroicons/react/24/outline';

export function Users() {
  const { token, user } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('team_member');
  const [isInviting, setIsInviting] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(null);
  const [confirmRemoveUserId, setConfirmRemoveUserId] = useState<string | null>(null);

  const fetchUsers = () => {
    fetch('/api/v1/org/settings', {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        if (data.data && data.data.users) {
          setUsers(data.data.users);
        }
      })
      .catch(console.error);
  };

  useEffect(() => {
    if (token) fetchUsers();
  }, [token]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/v1/invites', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}` 
        },
        body: JSON.stringify({ email: inviteEmail, role: inviteRole })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || 'Invite failed');
      
      const inviteUrl = `${window.location.origin}/?invite=${data.data.token}`;
      setGeneratedInviteUrl(inviteUrl);
      toast.success('Invitation link generated');
      
      setInviteEmail('');
      setIsInviting(false);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      const res = await fetch(`/api/v1/org/users/${userId}/role`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}` 
        },
        body: JSON.stringify({ role: newRole })
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to update role');
      }
      toast.success('User role updated');
      fetchUsers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleRemoveUser = async (userId: string) => {
    try {
      const res = await fetch(`/api/v1/org/users/${userId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      setConfirmRemoveUserId(null);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to remove user');
      }
      toast.success('User removed from organization');
      fetchUsers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const filteredUsers = users.filter(u => 
    u.name.toLowerCase().includes(search.toLowerCase()) || 
    u.email.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <VStack gap={6} style={{ width: '100%', maxWidth: 1000, margin: '0 auto' }}>
      <HStack hAlign="between" vAlign="center">
        <VStack gap={1}>
          <Heading level={2}>Users</Heading>
          <Text type="supporting" color="secondary">Manage your organization members and roles.</Text>
        </VStack>
        {(user?.role === 'org_admin' || user?.role === 'org_owner') && (
          <Button variant="primary" onClick={() => setIsInviting(!isInviting)} label="Invite User" icon={<Icon icon={PlusIcon} />} />
        )}
      </HStack>

      {generatedInviteUrl && (
        <Card padding={4} style={{ border: '1px solid var(--color-data-categorical-green, #10b981)' }}>
          <VStack gap={2}>
            <HStack hAlign="between" vAlign="center">
              <Text type="body" weight="semibold">Share this invitation link:</Text>
              <Button variant="ghost" label="Dismiss" onClick={() => setGeneratedInviteUrl(null)} />
            </HStack>
            <HStack gap={2} vAlign="center">
              <code style={{ flex: 1, fontSize: 12, padding: 8, borderRadius: 4, border: '1px solid var(--color-border)', overflowX: 'auto' }}>
                {generatedInviteUrl}
              </code>
              <Button
                variant="secondary"
                label="Copy Link"
                onClick={() => {
                  navigator.clipboard.writeText(generatedInviteUrl);
                  toast.success('Invite link copied to clipboard');
                }}
              />
            </HStack>
          </VStack>
        </Card>
      )}

      {isInviting && (
        <Card padding={6} style={{ borderLeft: '4px solid var(--color-primary)' }}>
          <form onSubmit={handleInvite}>
            <VStack gap={4}>
              <Heading level={4}>Send Invitation</Heading>
              <HStack gap={4} vAlign="end">
                <div style={{ flex: 1 }}>
                  <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>Email Address</Text>
                  <input 
                    type="email" 
                    placeholder="colleague@example.com" 
                    value={inviteEmail}
                    onChange={(e: any) => setInviteEmail(e.target.value)}
                    required
                    style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 6 }}
                  />
                </div>
                <div style={{ width: 200 }}>
                  <Text type="supporting" weight="semibold" style={{ marginBottom: 4 }}>Role</Text>
                  <select 
                    value={inviteRole}
                    onChange={(e: any) => setInviteRole(e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 6 }}
                  >
                    <option value="team_member">Team Member</option>
                    <option value="team_lead">Team Lead</option>
                    <option value="org_admin">Org Admin</option>
                  </select>
                </div>
                <Button variant="primary" type="submit" label="Send Invite" />
              </HStack>
            </VStack>
          </form>
        </Card>
      )}

      <Card padding={0}>
        <div style={{ padding: 16, borderBottom: '1px solid var(--color-border)' }}>
          <input 
            placeholder="Search users..." 
            value={search}
            onChange={(e: any) => setSearch(e.target.value)}
            style={{ width: '100%', maxWidth: 300, padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 6 }}
          />
        </div>
        <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--color-border)', backgroundColor: 'var(--color-background-subtle)' }}>
              <th style={{ padding: '12px 16px' }}><Text type="supporting" weight="semibold" color="secondary">Name</Text></th>
              <th style={{ padding: '12px 16px' }}><Text type="supporting" weight="semibold" color="secondary">Email</Text></th>
              <th style={{ padding: '12px 16px' }}><Text type="supporting" weight="semibold" color="secondary">Role</Text></th>
              <th style={{ padding: '12px 16px' }}><Text type="supporting" weight="semibold" color="secondary">Joined</Text></th>
              {(user?.role === 'org_admin' || user?.role === 'org_owner') && (
                <th style={{ padding: '12px 16px' }}><Text type="supporting" weight="semibold" color="secondary">Actions</Text></th>
              )}
            </tr>
          </thead>
          <tbody>
            {filteredUsers.map(u => {
              const canRemove =
                (user?.role === 'org_admin' || user?.role === 'org_owner') &&
                u.id !== user?.id &&
                !(user?.role === 'org_admin' && u.role === 'org_owner');
              return (
              <tr key={u.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                <td style={{ padding: '12px 16px' }}><Text type="body" weight="medium">{u.name}</Text></td>
                <td style={{ padding: '12px 16px' }}><Text type="body" color="secondary">{u.email}</Text></td>
                <td style={{ padding: '12px 16px' }}>
                  {(user?.role === 'org_admin' || user?.role === 'org_owner') ? (
                    <select 
                      value={u.role}
                      onChange={(e: any) => handleRoleChange(u.id, e.target.value)}
                      disabled={u.role === 'org_owner' && user?.role !== 'org_owner'}
                      style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--color-border)' }}
                    >
                      <option value="team_member">Team Member</option>
                      <option value="team_lead">Team Lead</option>
                      <option value="org_admin">Org Admin</option>
                      {u.role === 'org_owner' && <option value="org_owner">Org Owner</option>}
                    </select>
                  ) : (
                    <Text type="body">{u.role}</Text>
                  )}
                </td>
                <td style={{ padding: '12px 16px' }}>
                  <Text type="body" color="secondary">
                    {new Date(u.created_at).toLocaleDateString()}
                  </Text>
                </td>
                {(user?.role === 'org_admin' || user?.role === 'org_owner') && (
                  <td style={{ padding: '12px 16px' }}>
                    {canRemove ? (
                      confirmRemoveUserId === u.id ? (
                        <HStack gap={2}>
                          <Button variant="primary" label="Confirm" onClick={() => handleRemoveUser(u.id)} />
                          <Button variant="ghost" label="Cancel" onClick={() => setConfirmRemoveUserId(null)} />
                        </HStack>
                      ) : (
                        <Button variant="ghost" label="Remove" onClick={() => setConfirmRemoveUserId(u.id)} />
                      )
                    ) : (
                      <Text type="supporting" color="secondary">—</Text>
                    )}
                  </td>
                )}
              </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </VStack>
  );
}
