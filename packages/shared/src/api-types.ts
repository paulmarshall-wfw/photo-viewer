import type {
  User,
  Folder,
  Photo,
  StoryEntry,
  ActivityEntry,
  AnnotationProgress,
  SortField,
  SortOrder,
  PeopleTag,
  Reaction,
  Comment,
  Notification,
  OnThisDayPhoto,
  AlbumDetail,
  AlbumMembership,
  AlbumSummary,
  AlbumVisibility,
  OrientationDegrees,
} from './types.js';

// Setup
export interface SetupRequest {
  // Optional when the server has a SETUP_LIBRARY_PATH env var set
  // (launcher-managed deployments where the host folder is bind-mounted).
  photosPath?: string;
  displayName: string;
  email: string;
  password: string;
}

export interface SetupStatusResponse {
  needsSetup: boolean;
  // When set, the server has been launched with a pre-bound library path
  // (e.g. AppLauncher bind-mount). The client should hide the folder picker.
  setupLibraryPath?: string | null;
}

// Auth
export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthMeResponse {
  user: User;
}

// Admin
export interface CreateUserRequest {
  email: string;
  displayName: string;
  password: string;
}

export interface UpdateUserRequest {
  email?: string;
  displayName?: string;
  password?: string;
}

export interface AdminConfigResponse {
  photosPath: string | null;
  hostPath: string | null;
  mountPath: string | null;
  runtime: 'native' | 'container';
  annotationStorage: 'local' | 'sidecar';
  available: boolean;
  busy: boolean;
  relocation: { id: string; preparedAt: string; photoCount: number; fileCount: number; backup: string } | null;
}

export interface LibraryVerificationResponse {
  success: boolean;
  photosPath: string;
  photoCount: number;
  fileCount: number;
  backup: string;
}

export interface UpdateConfigRequest {
  photosPath: string;
}

// Folders & Photos
export interface FolderContentsResponse {
  folder: Folder | null;
  subfolders: (Folder & { hasNestedPhotos: boolean })[];
  photos: Photo[];
  totalPhotos: number;
  page: number;
  limit: number;
  breadcrumbs: { name: string; path: string }[];
}

export interface FolderContentsQuery {
  sort?: SortField;
  order?: SortOrder;
  page?: number;
  limit?: number;
  personTag?: string;
}

export interface IndexRequest {
  folderPath?: string;
  includeSubfolders?: boolean;
}

export interface IndexResponse {
  status: 'started' | 'already_running';
  progress: {
    includeSubfolders?: boolean;
    phase: 'scanning' | 'indexing' | 'previews' | 'complete' | 'error';
    scannedFolders: number;
    scannedFiles: number;
    indexedFiles: number;
    totalFiles: number;
    previewsTotal: number;
    previewsDone: number;
    error?: string;
  };
}

export interface PhotoDetailResponse {
  photo: Photo;
  story: StoryEntry[];
}

// Metadata
export interface UpdateTitleRequest {
  title: string;
}

export interface UpdateCaptionRequest {
  caption: string;
}

export interface UpdateDateRequest {
  dateTaken: string;
}

export interface AddStoryRequest {
  content: string;
}

export interface EditStoryRequest {
  content: string;
}

// Search
export interface SearchQuery {
  q?: string;
  dateFrom?: string;
  dateTo?: string;
  hasTitle?: boolean;
  needsTitle?: boolean;
  hasCaption?: boolean;
  needsCaption?: boolean;
  hasStory?: boolean;
  needsStory?: boolean;
  page?: number;
  limit?: number;
}

export interface SearchResponse {
  results: (Photo & { folderName: string })[];
  total: number;
  page: number;
  limit: number;
}

// Activity
export interface ActivityResponse {
  entries: ActivityEntry[];
  total: number;
  page: number;
  limit: number;
}

// Stats
export interface StatsResponse {
  global: AnnotationProgress;
  folder?: AnnotationProgress;
}

// Reactions
export interface AddReactionRequest {
  emoji: string;
}

export interface ReactionsResponse {
  reactions: Reaction[];
}

// Comments
export interface AddCommentRequest {
  body: string;
  parentCommentId?: string;
}

export interface CommentsResponse {
  comments: Comment[];
}

// People tags
export interface AddPeopleTagRequest {
  name: string;
}

export interface PeopleTagsResponse {
  tags: PeopleTag[];
}

export interface AllPeopleTagsResponse {
  tags: PeopleTag[];
}

// Location
export interface UpdateLocationRequest {
  location: string;
}

export interface UpdateOrientationRequest {
  orientationDeg: OrientationDegrees;
}

// Follows
export interface FollowStatusResponse {
  following: boolean;
}

// Notifications
export interface NotificationsResponse {
  notifications: Notification[];
  unreadCount: number;
  total: number;
}

// On This Day
export interface OnThisDayResponse {
  photos: OnThisDayPhoto[];
  dismissed: boolean;
}

// Albums
export interface AlbumsResponse {
  albums: AlbumSummary[];
}

export interface AlbumDetailResponse {
  album: AlbumDetail;
}

export interface CreateAlbumRequest {
  name: string;
  visibility?: AlbumVisibility;
}

export interface UpdateAlbumRequest {
  name?: string;
  visibility?: AlbumVisibility;
}

export interface AlbumFolderMembershipRequest {
  folderPath: string;
}

export interface AlbumPhotoMembershipRequest {
  photoId: string;
}

export interface ItemAlbumMembershipResponse {
  albums: AlbumMembership[];
}

export interface ThumbnailJobStatus {
  state: 'running' | 'waiting' | 'paused' | 'complete' | 'error';
  total: number;
  checked: number;
  generated: number;
  cached: number;
  failed: number;
  message?: string;
}

export type ThumbnailJobAction = 'start' | 'pause' | 'resume' | 'retry';
