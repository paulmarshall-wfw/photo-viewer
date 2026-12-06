import { ThumbnailGeneration } from '../components/shared/ThumbnailGeneration.js';
import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { IndexResponse } from '@photo-viewer/shared';
import { api } from '../api/client.js';
import { useCurrentUser, useLogout } from '../hooks/useAuth.js';
import { useTriggerIndex } from '../hooks/useFolders.js';
import { AlertTriangle, Database, LogOut, RefreshCw, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AppChrome } from '../components/layout/AppChrome.js';
import { LibraryLocation } from '../components/LibraryLocation.js';
import { UserManagement } from '../components/UserManagement.js';

function isIndexActive(progress?: IndexResponse['progress']) {
  return progress?.phase === 'scanning' || progress?.phase === 'indexing' || progress?.phase === 'previews';
}

export function AdminPage() {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const logout = useLogout();
  const queryClient = useQueryClient();
  const triggerIndex = useTriggerIndex();

  const [indexActionError, setIndexActionError] = useState<string | null>(null);
  const progressQuery = useQuery({
    queryKey: ['index-progress'],
    queryFn: api.getIndexProgress,
    enabled: user.data?.role === 'admin',
    refetchOnMount: 'always',
    refetchInterval: query => isIndexActive(query.state.data) || query.state.status === 'error' ? 1500 : false,
  });
  const indexProgress = progressQuery.data;
  const scanning = isIndexActive(indexProgress);

  useEffect(() => {
    if (indexProgress?.phase === 'complete' && indexProgress.scannedFolders > 0) {
      queryClient.invalidateQueries({ predicate: query => query.queryKey[0] !== 'index-progress' });
    }
  }, [indexProgress?.phase, indexProgress?.scannedFolders, queryClient]);

  function acceptedIndex(result: IndexResponse) {
    queryClient.setQueryData(['index-progress'], result.progress);
    void queryClient.invalidateQueries({ queryKey: ['index-progress'] });
  }

  const clearIndexMutation = useMutation({
    mutationFn: api.clearIndex,
    onSuccess: () => queryClient.invalidateQueries(),
  });

  const clearAndReindexMutation = useMutation({
    mutationFn: api.clearAndReindex,
    onSuccess: acceptedIndex,
    onError: (error) => {
      setIndexActionError(error instanceof Error ? error.message : 'Could not clear and re-index.');
    },
  });

  const indexPending = triggerIndex.isPending || clearAndReindexMutation.isPending;
  const indexBusy = indexPending || scanning;
  const handleIndex = (includeSubfolders = false) => {
    setIndexActionError(null);
    triggerIndex.mutate({ includeSubfolders }, {
      onSuccess: acceptedIndex,
      onError: (error) => setIndexActionError(error instanceof Error ? error.message : 'Could not start indexing.'),
    });
  };

  const handleClearAndReindex = () => {
    const confirmed = confirm(
      'Clear and rebuild the photo index? This deletes photo-linked comments, tags, reactions and activity. Album memberships for files and folders that still exist will be restored. To move the library without losing annotations, use Relocate Library instead.'
    );
    if (!confirmed) return;

    setIndexActionError(null);
    clearAndReindexMutation.mutate();
  };

  const clearIndex = () => {
    const confirmed = confirm(
      'Clear the photo index? This removes indexed folders, photo records, search data, cached previews, album contents, and photo-linked annotations. Original photo files will not be changed.'
    );
    if (confirmed) clearIndexMutation.mutate();
  };

  const isAdmin = user.data?.role === 'admin';

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <AppChrome onHome={() => navigate('/')} showSettings={false} />

      <main style={{ flex: 1, overflow: 'auto', padding: '32px 20px 56px' }}>
        <div style={{ maxWidth: 700, margin: '0 auto' }}>
          <div style={{ marginBottom: 24 }}>
            <h1 style={{ fontSize: 24, fontFamily: 'var(--font-display)', fontWeight: 700, letterSpacing: '-0.02em' }}>Settings</h1>
          </div>

          <section className="settings-app-actions" aria-label="App actions">
            <div>
              <button className="btn btn-danger settings-action-button" onClick={() => logout.mutate()} disabled={logout.isPending}>
                <LogOut size={16} /> Logout
              </button>
            </div>
          </section>

          {!isAdmin && (
            <section className="card">
              <p style={{ color: 'var(--text-secondary)', fontSize: 14 }}>Admin settings are only available to administrators.</p>
            </section>
          )}

          {isAdmin && (
            <>
              <LibraryLocation />
              {user.data && <UserManagement currentUserId={user.data.id} />}

              <section className="card" aria-labelledby="thumbnail-settings-heading">
                <h2 id="thumbnail-settings-heading" className="thumbnail-settings-heading">Thumbnails</h2>
                <ThumbnailGeneration />
              </section>

              {/* Indexing */}
              <section className="card">
        <h2 style={{ fontSize: 16, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-display)', fontWeight: 600, letterSpacing: '-0.01em' }}>
          <Database size={18} /> Indexing
        </h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginBottom: 14 }}>
          Scan the configured library for new or changed photos, or rebuild the index when the library needs a clean refresh.
        </p>
        <div className="settings-index-actions">
          <button
            className="btn btn-primary"
            onClick={() => handleIndex(false)}
            disabled={indexBusy || clearIndexMutation.isPending}
          >
            <RefreshCw size={14} /> Index Library
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => handleIndex(true)}
            disabled={indexBusy || clearIndexMutation.isPending}
          >
            <RefreshCw size={14} /> Index Including Subfolders
          </button>
          <button
            className="btn btn-danger"
            onClick={handleClearAndReindex}
            disabled={indexBusy || clearIndexMutation.isPending}
          >
            <AlertTriangle size={14} /> Clear + Re-index
          </button>
          <button
            className="btn btn-ghost"
            onClick={clearIndex}
            disabled={indexBusy || clearIndexMutation.isPending}
          >
            <Trash2 size={14} /> Clear Only
          </button>
        </div>

        {indexPending && <p role="status">Starting library scan…</p>}
        {!indexPending && indexProgress && (indexProgress.phase !== 'complete' || indexProgress.scannedFolders > 0) && (
          <div className="settings-index-progress" role={indexProgress.phase === 'error' ? 'alert' : 'status'}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 6 }}>
              <span>
                {indexProgress.phase === 'scanning' && `Scanning ${indexProgress.includeSubfolders ? 'including subfolders' : 'this folder'}… ${indexProgress.scannedFolders} folders, ${indexProgress.scannedFiles} files found`}
                {indexProgress.phase === 'indexing' && `Indexing... ${indexProgress.indexedFiles} of ${indexProgress.totalFiles} files`}
                {indexProgress.phase === 'previews' && `Generating previews... ${indexProgress.previewsDone} of ${indexProgress.previewsTotal}`}
                {indexProgress.phase === 'complete' && `Indexing complete - ${indexProgress.totalFiles} files processed`}
                {indexProgress.phase === 'error' && (indexProgress.error || 'Indexing failed.')}
              </span>
              {indexProgress.phase === 'complete' && <strong style={{ color: 'var(--success)' }}>Done</strong>}
              {indexProgress.phase === 'error' && <strong style={{ color: 'var(--danger)' }}>Failed</strong>}
            </div>
            {indexProgress.phase === 'previews' && indexProgress.previewsTotal > 0 && (
              <div className="settings-index-progress-bar">
                <div style={{ width: `${(indexProgress.previewsDone / indexProgress.previewsTotal) * 100}%` }} />
              </div>
            )}
            {indexProgress.phase === 'indexing' && indexProgress.totalFiles > 0 && (
              <div className="settings-index-progress-bar">
                <div style={{ width: `${Math.round((indexProgress.indexedFiles / indexProgress.totalFiles) * 100)}%` }} />
              </div>
            )}
          </div>
        )}
        {progressQuery.isError && (
          <p role="alert">Unable to check scan progress. Retrying…</p>
        )}
        {indexActionError && (
          <p role="alert" style={{ color: 'var(--danger)', fontSize: 14, marginTop: 12 }}>{indexActionError}</p>
        )}
        {clearIndexMutation.isSuccess && (
          <p style={{ color: 'var(--success)', fontSize: 14, marginTop: 12 }}>Index cleared.</p>
        )}
        {clearIndexMutation.error && (
          <p style={{ color: 'var(--danger)', fontSize: 14, marginTop: 12 }}>
            {clearIndexMutation.error instanceof Error ? clearIndexMutation.error.message : 'Failed to clear index'}
          </p>
        )}
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
