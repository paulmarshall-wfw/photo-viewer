import { useState, useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Search } from 'lucide-react';
import type { Photo } from '@photo-viewer/shared';
import { AppChrome } from '../components/layout/AppChrome.js';
import { FilterPanel } from '../components/search/FilterPanel.js';
import { ThumbnailGrid } from '../components/photos/ThumbnailGrid.js';

interface SearchPageProps {
  initialQuery: string;
  onBack: () => void;
  onHome: () => void;
  onSearch: (query: string) => void;
  onPhotoSelect: (photo: Photo, allPhotos: Photo[]) => void;
}

export function SearchPage({ initialQuery, onBack, onHome, onSearch, onPhotoSelect }: SearchPageProps) {
  const [locationParams, setLocationParams] = useSearchParams();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const query = initialQuery;
  const [draftQuery, setDraftQuery] = useState(initialQuery);
  useEffect(() => { setDraftQuery(initialQuery); }, [initialQuery]);
  const dateFrom = locationParams.get('dateFrom') ?? '';
  const dateTo = locationParams.get('dateTo') ?? '';
  const needsTitle = locationParams.get('needsTitle') === 'true';
  const needsCaption = locationParams.get('needsCaption') === 'true';
  const needsStory = locationParams.get('needsStory') === 'true';

  function setFilter(name: string, value: string | boolean) {
    const next = new URLSearchParams(locationParams);
    if (value) next.set(name, String(value));
    else next.delete(name);
    setLocationParams(next, { replace: true });
  }

  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (dateFrom) params.set('dateFrom', dateFrom);
  if (dateTo) params.set('dateTo', dateTo);
  if (needsTitle) params.set('needsTitle', 'true');
  if (needsCaption) params.set('needsCaption', 'true');
  if (needsStory) params.set('needsStory', 'true');

  const searchQuery = useQuery<{ results: (Photo & { folderName: string })[]; total: number }>({
    queryKey: ['search', query, dateFrom, dateTo, needsTitle, needsCaption, needsStory],
    queryFn: async () => {
      const res = await fetch(`/api/search?${params.toString()}`, { credentials: 'include' });
      return res.json();
    },
    enabled: !!(query || dateFrom || dateTo || needsTitle || needsCaption || needsStory),
  });

  const handlePhotoClick = useCallback((photo: Photo) => {
    const allPhotos = searchQuery.data?.results || [];
    onPhotoSelect(photo, allPhotos);
  }, [searchQuery.data, onPhotoSelect]);

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const nextQuery = draftQuery.trim();
    if (!nextQuery) return;
    onSearch(nextQuery);
  };

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <AppChrome onHome={onHome} />

      <div className="search-taskbar">
        <button className="btn btn-ghost" onClick={onBack} style={{ padding: '4px 8px' }}>
          <ArrowLeft size={16} /> Back
        </button>
        <form className="search-taskbar-form" onSubmit={handleSearchSubmit}>
          <Search size={14} className="search-taskbar-icon" />
          <input
            className="input"
            value={draftQuery}
            onChange={(event) => setDraftQuery(event.target.value)}
            placeholder="Search photos..."
            style={{ height: 34, paddingLeft: 30, fontSize: 13 }}
          />
        </form>
        <span className="search-result-count">
          {searchQuery.data && (
            `${searchQuery.data.total} result${searchQuery.data.total !== 1 ? 's' : ''}`
          )}
        </span>
      </div>

      <div style={{ padding: '0 24px' }}>
        <FilterPanel
          dateFrom={dateFrom} dateTo={dateTo}
          needsTitle={needsTitle} needsCaption={needsCaption} needsStory={needsStory}
          onDateFromChange={value => setFilter('dateFrom', value)} onDateToChange={value => setFilter('dateTo', value)}
          onNeedsTitleChange={value => setFilter('needsTitle', value)} onNeedsCaptionChange={value => setFilter('needsCaption', value)}
          onNeedsStoryChange={value => setFilter('needsStory', value)}
        />
      </div>

      <div ref={scrollContainerRef} style={{ flex: 1, overflow: 'auto', padding: 24 }}>
        {searchQuery.isLoading && <p style={{ color: 'var(--text-muted)' }}>Searching...</p>}
        {searchQuery.data && (
          <ThumbnailGrid photos={searchQuery.data.results} onPhotoClick={handlePhotoClick} scrollContainerRef={scrollContainerRef} />
        )}
      </div>
    </div>
  );
}
