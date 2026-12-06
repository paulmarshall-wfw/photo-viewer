import { useState } from 'react';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '@photo-viewer/shared';
import { useSetup, useSetupStatus } from '../hooks/useAuth.js';
import { FolderPicker } from '../components/shared/FolderPicker.js';
import { useTheme } from '../hooks/useTheme.js';
import { ThemeToggle } from '../components/shared/ThemeToggle.js';

export function SetupPage() {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [photosPath, setPhotosPath] = useState('');
  const setup = useSetup();
  const status = useSetupStatus();
  const { theme, toggleTheme } = useTheme();

  // When the server is launched with SETUP_LIBRARY_PATH set (typically by
  // AppLauncher with a host bind-mount), the host folder has already been
  // chosen — we hide the in-app picker and let the server use its env value.
  const presetLibraryPath = status.data?.setupLibraryPath ?? null;
  const pickerHidden = !!presetLibraryPath;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (setup.isPending) return;
    setError('');
    try {
      await setup.mutateAsync({
        email,
        displayName,
        password,
        ...(pickerHidden ? {} : { photosPath }),
      });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Setup failed.');
    } finally {
      setup.reset();
      setPassword('');
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-theme">
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </div>
      <div className="card auth-card">
        <h1>Set up Photo Viewer</h1>

        <form onSubmit={handleSubmit} className="account-form">
          <label>Display name
            <input className="input" type="text" name="name" autoComplete="name"
              value={displayName} onChange={event => setDisplayName(event.target.value)} maxLength={120} required />
          </label>
          <label>Email address
            <input className="input" type="email" name="username" autoComplete="username"
              value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required />
          </label>
          <label>Password
            <input className="input" type="password" name="password" autoComplete="new-password"
              value={password} onChange={event => setPassword(event.target.value)}
              minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH * 2} aria-describedby="setup-password-help" required />
            <span id="setup-password-help" className="auth-note">Use {PASSWORD_MIN_LENGTH}–{PASSWORD_MAX_LENGTH} characters.</span>
          </label>

          {pickerHidden ? (
            <div>
              <label style={{ display: 'block', marginBottom: 6, fontWeight: 600, fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Photo Library</label>
              <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: 0 }}>
                The photo library is configured by the server administrator. No further folder selection is needed.
              </p>
            </div>
          ) : (
            <div>
              <label style={{ display: 'block', marginBottom: 6, fontWeight: 600, fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Photos Location</label>
              <FolderPicker value={photosPath} onChange={setPhotosPath} />
              <p style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 4 }}>
                Browse to or type the full path to your photos folder
              </p>
            </div>
          )}

          {error && <p className="account-error" role="alert">{error}</p>}

          <button className="btn btn-primary" type="submit" disabled={setup.isPending}>
            {setup.isPending ? 'Setting up...' : 'Start Using Photo Viewer'}
          </button>
        </form>
      </div>
    </div>
  );
}
