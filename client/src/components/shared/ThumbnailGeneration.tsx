import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Images } from 'lucide-react';
import type { ThumbnailJobStatus } from '@photo-viewer/shared';
import { api } from '../../api/client.js';

function isActive(job?: ThumbnailJobStatus | null) {
  return job?.state === 'running' || job?.state === 'waiting';
}

interface ThumbnailGenerationProps {
  folder?: string;
  onImagesReady?: () => void;
}

export function ThumbnailGeneration({ folder, onImagesReady }: ThumbnailGenerationProps) {
  const scope = folder ?? null;
  const library = scope === null;
  const queryKey = ['thumbnail-job', scope];
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey,
    queryFn: () => api.getThumbnailJob(scope),
    refetchInterval: query => isActive(query.state.data?.job) ? 2000 : library ? false : 8000,
  });
  const action = useMutation({
    mutationFn: (next: Parameters<typeof api.changeThumbnailJob>[1]) => api.changeThumbnailJob(scope, next),
    onSuccess: result => { queryClient.setQueryData(queryKey, result); },
  });
  const job = status.data?.job;
  const active = isActive(job);
  const paused = job?.state === 'paused';
  const ready = (job?.cached ?? 0) + (job?.generated ?? 0);
  useEffect(() => {
    if (ready > 0) onImagesReady?.();
  }, [ready, onImagesReady]);

  const message = job?.message ?? (paused ? 'Paused' : job?.state === 'complete'
    ? job.generated === 0 && job.failed === 0 ? 'All thumbnails are ready.' : 'Finished'
    : active ? 'Generating thumbnails…' : '');
  const error = action.error ?? status.error;

  return (
    <div className="thumbnail-generation">
      <div className="thumbnail-generation-actions">
        <button type="button" className="btn btn-ghost" disabled={active || paused || action.isPending}
          onClick={() => action.mutate('start')}>
          <Images size={16} aria-hidden /> {library ? 'Generate All Missing Thumbnails' : 'Generate Missing Thumbnails'}
        </button>
        {library && active && (
          <button type="button" className="btn btn-ghost" disabled={action.isPending}
            onClick={() => action.mutate('pause')}>Pause</button>
        )}
        {library && paused && (
          <button type="button" className="btn btn-ghost" disabled={action.isPending}
            onClick={() => action.mutate('resume')}>Resume</button>
        )}
        {library && job?.state === 'complete' && job.failed > 0 && (
          <button type="button" className="btn btn-ghost" disabled={action.isPending}
            onClick={() => action.mutate('retry')}>Retry Failed</button>
        )}
      </div>
      {job && (
        <div className="thumbnail-generation-status" role="status">
          {message && <span>{message}</span>}
          {(library || active || job.failed > 0 || job.generated > 0) && (
            <span>{job.checked.toLocaleString()} of {job.total.toLocaleString()} checked
              {library || !active ? ` · ${job.generated.toLocaleString()} generated` : ''}
              {library ? ` · ${job.cached.toLocaleString()} already cached` : ''}
              {job.failed > 0 ? ` · ${job.failed.toLocaleString()} failed` : ''}
            </span>
          )}
        </div>
      )}
      {error && <p className="thumbnail-generation-error" role="alert">{error.message}</p>}
    </div>
  );
}
