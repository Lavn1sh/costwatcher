import { useState, useEffect, useCallback } from 'react';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Icon } from '@astryxdesign/core/Icon';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { EmptyState, ErrorBanner, FieldLabel, InlineConfirm, SkeletonRows } from './ui';
import { PlusIcon } from '@heroicons/react/24/outline';

export function Users() {
  const { token, user } = useAuth();
  const toast = useToast();
  const isOrgAdmin = user?.role === 'org_admin' || user?.role === 'org_owner';

  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('team_member');
  const [isInviting, setIsInviting] = useState(false);
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(null);
  const [confirmRemoveUserId, setConfirmRemoveUserId] = useState<string | null>(null);

  const fetchUsers = useCallback(async () => {
    setLoadError('');
    try {
      const res = await fetch('/api/v1/org/settings', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed to load users');
      const data = await res.json();
      if (data.data?.users) setUsers(data.data.users);
    } catch {
      setLoadError('Unable to load organization members.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (token) fetchUsers();
  }, [token, fetchUsers]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSendingInvite(true);
    try {
      const res = await fetch('/api/v1/invites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message || data.error || 'Invite failed');

      const inviteUrl = `${window.location.origin}/?invite=${data.data.token}`;
      setGeneratedInviteUrl(inviteUrl);
      toast.success('Invitation link generated');

      setInviteEmail('');
      setIsInviting(false);
    } catch (err: any) {
      toast.error(err.message || 'Invite failed');
    } finally {
      setIsSendingInvite(false);
    }
  };

  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      const res = await fetch(`/api/v1/org/users/${userId}/role`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ role: newRole }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to update role');
      }
      toast.success('User role updated');
      fetchUsers();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update role');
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
      toast.error(err.message || 'Failed to remove user');
    }
  };

  const filteredUsers = users.filter(
    (u) =>
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <VStack gap={5} style={{ width: '100%', maxWidth: 1040 }}>
      <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 12 }}>
        <Text type="supporting" color="secondary">
          Manage organization members, assign RBAC roles, and send onboarding invitations.
        </Text>
        {isOrgAdmin && (
          <Button
            variant={isInviting ? 'secondary' : 'primary'}
            size="sm"
            onClick={() => setIsInviting(!isInviting)}
            label={isInviting ? 'Close Invite Form' : 'Invite User'}
            icon={isInviting ? undefined : <Icon icon={PlusIcon} />}
          />
        )}
      </HStack>

      {loadError && <ErrorBanner message={loadError} onRetry={fetchUsers} />}

      {generatedInviteUrl && (
        <div className="cw-callout-success">
          <VStack gap={2}>
            <HStack hAlign="between" vAlign="center">
              <Text type="body" weight="semibold" style={{ color: 'var(--cw-accent-text)' }}>
                Share this invitation link:
              </Text>
              <Button variant="ghost" size="sm" label="Dismiss" onClick={() => setGeneratedInviteUrl(null)} />
            </HStack>
            <HStack gap={2} vAlign="center" style={{ flexWrap: 'wrap' }}>
              <code className="cw-inline-code" style={{ flex: 1, overflowX: 'auto' }}>
                {generatedInviteUrl}
              </code>
              <Button
                variant="secondary"
                size="sm"
                label="Copy Link"
                onClick={() => {
                  navigator.clipboard.writeText(generatedInviteUrl);
                  toast.success('Invite link copied to clipboard');
                }}
              />
            </HStack>
          </VStack>
        </div>
      )}

      {isInviting && (
        <Card padding={6}>
          <form onSubmit={handleInvite}>
            <VStack gap={4}>
              <HStack gap={2} vAlign="center">
                <Heading level={4}>Send Invitation</Heading>
                <span className="cw-badge cw-badge--info">7-day expiry</span>
              </HStack>
              <div className="cw-form-row">
                <div style={{ flex: '1 1 240px' }}>
                  <FieldLabel htmlFor="invite-email-input">Email Address</FieldLabel>
                  <input
                    id="invite-email-input"
                    className="cw-input"
                    type="email"
                    placeholder="colleague@example.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    required
                  />
                </div>
                <div style={{ flex: '0 1 200px', minWidth: 160 }}>
                  <FieldLabel htmlFor="invite-role-select">Role</FieldLabel>
                  <select
                    id="invite-role-select"
                    className="cw-select"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                  >
                    <option value="team_member">Team Member</option>
                    <option value="team_lead">Team Lead</option>
                    <option value="org_admin">Org Admin</option>
                  </select>
                </div>
                <Button variant="primary" type="submit" label="Send Invite" isLoading={isSendingInvite} />
              </div>
            </VStack>
          </form>
        </Card>
      )}

      <Card padding={0}>
        <div
          style={{
            padding: '14px 16px',
            borderBottom: '1px solid var(--cw-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <input
            className="cw-input"
            type="text"
            aria-label="Filter users by name or email"
            placeholder="Filter by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ maxWidth: 300 }}
          />
          <Text type="supporting" color="secondary" hasTabularNumbers>
            {filteredUsers.length} of {users.length} member{users.length === 1 ? '' : 's'}
          </Text>
        </div>

        {loading ? (
          <div style={{ padding: 20 }}>
            <SkeletonRows rows={4} height={42} />
          </div>
        ) : filteredUsers.length > 0 ? (
          <div className="cw-table-wrap">
            <table className="cw-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Joined</th>
                  {isOrgAdmin && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const canRemove =
                    isOrgAdmin &&
                    u.id !== user?.id &&
                    !(user?.role === 'org_admin' && u.role === 'org_owner');
                  return (
                    <tr key={u.id}>
                      <td style={{ fontWeight: 500 }}>{u.name}</td>
                      <td style={{ color: 'var(--cw-text-secondary)' }}>{u.email}</td>
                      <td>
                        {isOrgAdmin ? (
                          <select
                            className="cw-select"
                            aria-label={`Role for ${u.name}`}
                            style={{ width: 'auto', height: 32, padding: '0 10px' }}
                            value={u.role}
                            onChange={(e) => handleRoleChange(u.id, e.target.value)}
                            disabled={u.role === 'org_owner' && user?.role !== 'org_owner'}
                          >
                            <option value="team_member">Team Member</option>
                            <option value="team_lead">Team Lead</option>
                            <option value="org_admin">Org Admin</option>
                            {u.role === 'org_owner' && <option value="org_owner">Org Owner</option>}
                          </select>
                        ) : (
                          <span className="cw-badge cw-badge--neutral">{u.role.replace('_', ' ')}</span>
                        )}
                      </td>
                      <td className="cw-num" style={{ color: 'var(--cw-text-secondary)', whiteSpace: 'nowrap' }}>
                        {new Date(u.created_at).toLocaleDateString()}
                      </td>
                      {isOrgAdmin && (
                        <td>
                          {canRemove ? (
                            <InlineConfirm
                              isConfirming={confirmRemoveUserId === u.id}
                              label="Remove"
                              confirmLabel="Confirm Remove"
                              onRequest={() => setConfirmRemoveUserId(u.id)}
                              onConfirm={() => handleRemoveUser(u.id)}
                              onCancel={() => setConfirmRemoveUserId(null)}
                            />
                          ) : (
                            <Text type="supporting" color="secondary">
                              —
                            </Text>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{ padding: 24 }}>
            <EmptyState
              title={search ? 'No matching users' : 'No users found'}
              description={
                search
                  ? `No organization members matched "${search}".`
                  : 'Invite your team members to start managing access.'
              }
              actionLabel={search ? 'Clear search' : undefined}
              onAction={search ? () => setSearch('') : undefined}
            />
          </div>
        )}
      </Card>
    </VStack>
  );
}
