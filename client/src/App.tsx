import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePhotoNavigation } from './hooks/usePhotoNavigation.js';
import { useSetupStatus, useCurrentUser } from './hooks/useAuth.js';
import { useTheme } from './hooks/useTheme.js';
import { SetupPage } from './pages/SetupPage.js';
import { LoginPage } from './pages/LoginPage.js';
import { AdminPage } from './pages/AdminPage.js';
import { ReadmePage } from './pages/ReadmePage.js';
import { BrowsePage } from './pages/BrowsePage.js';
import { ViewerPage } from './pages/ViewerPage.js';
import { SearchPage } from './pages/SearchPage.js';
import { ActivityPage } from './pages/ActivityPage.js';
import { AlbumsPage } from './pages/AlbumsPage.js';
import { ErrorBoundary } from './components/shared/ErrorBoundary.js';
import { ApiError } from './api/client.js';
import { ToastProvider } from './components/shared/Toast.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function parentFolder(path: string) {
  return path.split('/').filter(Boolean).slice(0, -1).join('/');
}

function MainApp() {
  const { theme } = useTheme();
  const currentUser = useCurrentUser();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const { photoId: directPhotoId } = useParams();
  const folderPath = params.get('folder') ?? '';
  const search = params.get('view') === 'search';
  const viewer = usePhotoNavigation([], directPhotoId);

  function goToFolder(path: string, replace = false) {
    const next = new URLSearchParams();
    if (path) next.set('folder', path);
    for (const key of ['sort', 'order']) {
      const value = params.get(key);
      if (value) next.set(key, value);
    }
    if (location.pathname !== '/' || next.toString() !== params.toString()) {
      navigate({ pathname: '/', search: next.toString() }, { replace });
    }
  }

  function handleSearch(query: string) {
    const next = new URLSearchParams(params);
    next.set('view', 'search');
    next.set('q', query);
    if (next.toString() !== params.toString()) setParams(next);
  }

  if (viewer.photo && currentUser.data) {
    return (
      <ViewerPage
        photo={viewer.photo}
        allPhotos={viewer.allPhotos}
        theme={theme}
        currentUser={currentUser.data}
        onBack={viewer.closePhoto}
        onPhotoChange={viewer.changePhoto}
        onPhotoUpdate={viewer.updatePhoto}
        onToggleInfo={() => viewer.setShowInfo(visible => !visible)}
        showInfo={viewer.showInfo}
        onHome={() => goToFolder(parentFolder(viewer.photo?.folderPath ?? ''))}
      />
    );
  }

  if (viewer.photoId && viewer.detail.isLoading) {
    return <p className="muted-text" role="status">Loading photo…</p>;
  }

  if (viewer.photoId && viewer.detail.isError) {
    return (
      <div style={{ padding: 24 }}>
        <p role="alert">Could not load this photo.</p>
        <button className="btn btn-ghost" onClick={viewer.closePhoto}>Back to gallery</button>
      </div>
    );
  }

  if (search) {
    return (
      <SearchPage
        initialQuery={params.get('q') ?? ''}
        onBack={() => goToFolder(folderPath, true)}
        onHome={() => goToFolder(parentFolder(folderPath))}
        onSearch={handleSearch}
        onPhotoSelect={viewer.openPhoto}
      />
    );
  }

  return (
    <BrowsePage
      folderPath={folderPath}
      onNavigate={goToFolder}
      onPhotoSelect={viewer.openPhoto}
      onSearch={handleSearch}
      onHome={() => goToFolder(parentFolder(folderPath))}
    />
  );
}

function ActivityRoutePage() {
  const navigate = useNavigate();
  return <ActivityPage onBack={() => navigate('/')} onHome={() => navigate('/')} />;
}

function AppRoutes() {
  const setupStatus = useSetupStatus();
  const currentUser = useCurrentUser();

  if (setupStatus.isLoading || currentUser.isLoading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <p style={{ color: 'var(--text-secondary)' }}>Loading...</p>
      </div>
    );
  }

  if (setupStatus.data?.needsSetup) {
    return <Routes><Route path="*" element={<SetupPage />} /></Routes>;
  }

  if (!currentUser.data || (currentUser.error instanceof ApiError && currentUser.error.status === 401)) {
    return <Routes><Route path="*" element={<LoginPage />} /></Routes>;
  }

  return (
    <Routes>
      <Route path="/admin" element={<AdminPage />} />
      <Route path="/readme" element={<ReadmePage />} />
      <Route path="/activity" element={<ActivityRoutePage />} />
      <Route path="/albums" element={<AlbumsPage />} />
      <Route path="/albums/:albumId" element={<AlbumsPage />} />
      <Route path="/invite/*" element={<Navigate to="/" replace />} />
      <Route path="/viewer/:photoId" element={<MainApp />} />
      <Route path="*" element={<MainApp />} />
    </Routes>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
