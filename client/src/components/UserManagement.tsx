import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, type ManagedUser } from '@photo-viewer/shared';
import { api } from '../api/client.js';

function UserForm({ user, onSave, onCancel }: {
  user?: ManagedUser;
  onSave: (message: string) => void;
  onCancel: () => void;
}) {
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const needsPassword = !user || (!user.hasPassword && !user.revokedAt);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError('');
    setPending(true);
    try {
      if (user) {
        const result = await api.updateUser(user.id, {
          displayName,
          ...(email === user.email ? {} : { email }),
          ...(password ? { password } : {}),
        });
        if (result.signInRequired) {
          window.location.replace('/');
          return;
        }
      } else {
        await api.createUser({ email, displayName, password });
      }
      onSave(user ? 'User updated.' : 'User added.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save the user.');
    } finally {
      setPassword('');
      setPending(false);
    }
  }

  return (
    <form className="account-form user-form" onSubmit={save} aria-label={user ? 'Edit user' : 'Add user'}>
      <label>Display name
        <input className="input" type="text" name="displayName" autoComplete="off" autoFocus
          value={displayName} onChange={event => setDisplayName(event.target.value)} maxLength={120} required />
      </label>
      <label>Email address
        <input className="input" type="email" name="email" autoComplete="off"
          value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required />
      </label>
      <label>{user ? 'New password' : 'Password'}
        <input className="input" type="password" name="password" autoComplete="new-password"
          value={password} onChange={event => setPassword(event.target.value)}
          minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH * 2}
          aria-describedby="user-password-help" required={needsPassword} />
        <span id="user-password-help" className="auth-note">
          {needsPassword ? `Use ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} characters.` : 'Leave blank to keep the current password.'}
        </span>
      </label>
      {error && <p className="account-error" role="alert">{error}</p>}
      <div className="user-actions">
        <button className="btn btn-primary" type="submit" disabled={pending}>
          {pending ? 'Saving…' : user ? 'Save changes' : 'Add user'}
        </button>
        <button className="btn btn-ghost" type="button" onClick={onCancel} disabled={pending}>Cancel</button>
      </div>
    </form>
  );
}

export function UserManagement({ currentUserId }: { currentUserId: string }) {
  const users = useQuery({ queryKey: ['admin-users'], queryFn: api.getUsers });
  const [editor, setEditor] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [revoking, setRevoking] = useState(false);

  function openEditor(id: string) {
    setError('');
    setStatus('');
    setEditor(id);
  }

  function saved(message: string) {
    setEditor(null);
    setStatus(message);
    void users.refetch();
  }

  async function revoke(user: ManagedUser) {
    if (revoking || !window.confirm(`Revoke access for ${user.displayName || user.email}?`)) return;
    setRevoking(true);
    setError('');
    setStatus('');
    try {
      await api.revokeUser(user.id);
      saved('Access revoked.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not revoke access.');
    } finally {
      setRevoking(false);
    }
  }

  return (
    <section className="card users-card" aria-labelledby="users-heading">
      <div className="users-heading">
        <h2 id="users-heading">Users</h2>
        {editor === null && <button className="btn btn-primary" onClick={() => openEditor('new')}>Add user</button>}
      </div>
      {editor === 'new' && <UserForm onSave={saved} onCancel={() => setEditor(null)} />}
      {status && <p className="auth-note" role="status">{status}</p>}
      {error && <p className="account-error" role="alert">{error}</p>}
      {users.isPending && <p className="auth-note">Loading users…</p>}
      {users.isError && (
        <div className="user-actions">
          <p className="account-error" role="alert">Could not load users.</p>
          <button className="btn btn-ghost" onClick={() => void users.refetch()}>Retry</button>
        </div>
      )}
      {users.data && (
        <ul className="user-list">
          {users.data.users.map(user => (
            <li key={user.id}>
              <div className="user-row">
                <div className="user-identity">
                  <strong>{user.displayName || user.email}</strong>
                  <span>{user.email}</span>
                  <span>{user.role === 'admin' ? 'Administrator' : 'User'}{user.revokedAt ? ' · Revoked' : !user.hasPassword ? ' · Password needed' : ''}</span>
                </div>
                {editor === null && (
                  <div className="user-actions">
                    <button className="btn btn-ghost" onClick={() => openEditor(user.id)}
                      aria-label={`Edit ${user.displayName || user.email}`}>Edit</button>
                    {user.id !== currentUserId && !user.revokedAt && (
                      <button className="btn btn-danger" onClick={() => void revoke(user)} disabled={revoking}
                        aria-label={`Revoke access for ${user.displayName || user.email}`}>Revoke access</button>
                    )}
                  </div>
                )}
              </div>
              {editor === user.id && <UserForm key={user.id} user={user} onSave={saved} onCancel={() => setEditor(null)} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
