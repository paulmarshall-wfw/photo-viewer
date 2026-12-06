import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { api } from '../api/client.js';
import { useTheme } from '../hooks/useTheme.js';
import { ThemeToggle } from '../components/shared/ThemeToggle.js';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const { theme, toggleTheme } = useTheme();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const result = await api.login({ email, password });
      queryClient.removeQueries({ predicate: query => !['auth-me', 'setup-status'].includes(String(query.queryKey[0])) });
      queryClient.setQueryData(['auth-me'], result);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not sign in.');
    } finally {
      setPassword('');
      setPending(false);
    }
  }

  return (
    <main className="auth-screen">
      <div className="auth-theme"><ThemeToggle theme={theme} onToggle={toggleTheme} /></div>
      <div className="card auth-card">
        <h1>Sign in to Photo Viewer</h1>
        {pathname.startsWith('/invite/') && <p className="auth-note">This invitation has expired. Ask your administrator for sign-in details.</p>}
        <form className="account-form" onSubmit={handleSubmit}>
          <label>Email address
            <input className="input" type="email" name="username" autoComplete="username"
              value={email} onChange={event => setEmail(event.target.value)} required />
          </label>
          <label>Password
            <input className="input" type="password" name="password" autoComplete="current-password"
              value={password} onChange={event => setPassword(event.target.value)} required />
          </label>
          {error && <p className="account-error" role="alert">{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={pending}>
            {pending ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </main>
  );
}
