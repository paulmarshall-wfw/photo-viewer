import type {
  SetupStatusResponse,
  AuthMeResponse,
  SetupRequest,
  LoginRequest,
  CreateUserRequest,
  UpdateUserRequest,
  ManagedUser,
  AdminConfigResponse,
  LibraryVerificationResponse,
  UpdateConfigRequest,
  IndexRequest,
  IndexResponse,
  ThumbnailJobAction,
  ThumbnailJobStatus,
  AlbumsResponse,
  AlbumDetailResponse,
  CreateAlbumRequest,
  UpdateAlbumRequest,
  ItemAlbumMembershipResponse,
  AlbumSummary,
} from '@photo-viewer/shared';

const BASE = '/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = {
    ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
    ...options?.headers,
  };

  const res = await fetch(`${BASE}${path}`, {
    credentials: 'include',
    headers,
    ...options,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.error || 'Request failed');
  }

  return res.json();
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

// Setup
export const api = {
  getSetupStatus: () => request<SetupStatusResponse>('/setup/status'),

  setup: (data: SetupRequest) =>
    request<AuthMeResponse>('/setup', { method: 'POST', body: JSON.stringify(data) }),

  // Auth
  getMe: () => request<AuthMeResponse>('/auth/me'),

  login: (data: LoginRequest) =>
    request<AuthMeResponse>('/auth/login', { method: 'POST', body: JSON.stringify(data) }),

  logout: () => request<{ success: boolean }>('/auth/logout', { method: 'POST', body: '{}' }),

  // Admin
  getUsers: () => request<{ users: ManagedUser[] }>('/admin/users'),

  createUser: (data: CreateUserRequest) =>
    request<{ user: ManagedUser }>('/admin/users', { method: 'POST', body: JSON.stringify(data) }),

  updateUser: (id: string, data: UpdateUserRequest) =>
    request<{ user: ManagedUser; signInRequired: boolean }>(`/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),

  revokeUser: (id: string) =>
    request<{ success: boolean }>(`/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  browseDirectories: (dirPath?: string) =>
    request<{ currentPath: string; parentPath: string | null; directories: { name: string; path: string }[]; volumes: { name: string; path: string }[] }>(
      `/browse-directories${dirPath ? `?path=${encodeURIComponent(dirPath)}` : ''}`
    ),

  getConfig: () => request<AdminConfigResponse>('/admin/config'),

  prepareLibraryRelocation: () => request<AdminConfigResponse>('/admin/library/prepare', { method: 'POST', body: '{}' }),

  verifyLibraryRelocation: (photosPath: string) => request<LibraryVerificationResponse>('/admin/library/verify', { method: 'POST', body: JSON.stringify({ photosPath }) }),

  completeLibraryRelocation: (photosPath: string) => request<LibraryVerificationResponse>('/admin/library/complete', { method: 'POST', body: JSON.stringify({ photosPath }) }),

  cancelLibraryRelocation: () => request<LibraryVerificationResponse>('/admin/library/cancel', { method: 'POST', body: '{}' }),

  updateConfig: (data: UpdateConfigRequest) =>
    request<{ success: boolean; photosPath: string }>('/admin/config', { method: 'PUT', body: JSON.stringify(data) }),

  clearIndex: () =>
    request<{ success: boolean }>('/admin/index/clear', { method: 'POST', body: '{}' }),

  clearAndReindex: () =>
    request<IndexResponse>('/admin/index/clear-and-reindex', { method: 'POST', body: '{}' }),

  triggerIndex: (data: IndexRequest) =>
    request<IndexResponse>('/index', { method: 'POST', body: JSON.stringify(data) }),

  getIndexProgress: () => request<IndexResponse['progress']>('/index/progress'),

  getThumbnailJob: (folder: string | null) => request<{ job: ThumbnailJobStatus | null }>(
    folder === null ? '/thumbnail-jobs' : `/thumbnail-jobs?folder=${encodeURIComponent(folder)}`,
  ),

  changeThumbnailJob: (folder: string | null, action: ThumbnailJobAction) =>
    request<{ job: ThumbnailJobStatus | null }>('/thumbnail-jobs', {
      method: 'POST',
      body: JSON.stringify({ action, folder: folder ?? undefined }),
    }),

  // Albums
  getAlbums: () => request<AlbumsResponse>('/albums'),

  createAlbum: (data: CreateAlbumRequest) =>
    request<AlbumSummary>('/albums', { method: 'POST', body: JSON.stringify(data) }),

  getAlbum: (id: string) => request<AlbumDetailResponse>(`/albums/${id}`),

  updateAlbum: (id: string, data: UpdateAlbumRequest) =>
    request<AlbumSummary>(`/albums/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  deleteAlbum: (id: string) =>
    request<{ success: boolean }>(`/albums/${id}`, { method: 'DELETE' }),

  getAlbumMembership: (item: { photoId?: string; folderPath?: string }) => {
    const params = new URLSearchParams();
    if (item.photoId) params.set('photoId', item.photoId);
    if (item.folderPath) params.set('folderPath', item.folderPath);
    return request<ItemAlbumMembershipResponse>(`/albums/membership?${params.toString()}`);
  },

  addFolderToAlbum: (albumId: string, folderPath: string) =>
    request<{ success: boolean }>(`/albums/${albumId}/folders`, { method: 'POST', body: JSON.stringify({ folderPath }) }),

  removeFolderFromAlbum: (albumId: string, folderPath: string) =>
    request<{ success: boolean }>(`/albums/${albumId}/folders`, { method: 'DELETE', body: JSON.stringify({ folderPath }) }),

  addPhotoToAlbum: (albumId: string, photoId: string) =>
    request<{ success: boolean }>(`/albums/${albumId}/photos`, { method: 'POST', body: JSON.stringify({ photoId }) }),

  removePhotoFromAlbum: (albumId: string, photoId: string) =>
    request<{ success: boolean }>(`/albums/${albumId}/photos/${photoId}`, { method: 'DELETE' }),
};
