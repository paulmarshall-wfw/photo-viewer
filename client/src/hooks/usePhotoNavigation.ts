import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { Photo } from '@photo-viewer/shared';
import { usePhotoDetail } from './usePhotos.js';

export function usePhotoNavigation(fallbackPhotos: Photo[] = [], directPhotoId?: string) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [showInfo, setShowInfo] = useState(true);
  const photoId = directPhotoId ?? params.get('photo');
  const galleryKey = typeof location.state?.galleryKey === 'string' ? location.state.galleryKey : null;
  const galleryQueryKey = ['viewer-gallery', galleryKey];
  const gallery = queryClient.getQueryData<Photo[]>(galleryQueryKey) ?? fallbackPhotos;
  const galleryPhoto = gallery.find(item => item.id === photoId);
  const detail = usePhotoDetail(galleryPhoto ? null : photoId);
  const photo = galleryPhoto ?? detail.data?.photo;
  const allPhotos = photo && !galleryPhoto ? [...gallery, photo] : gallery;

  function openPhoto(selected: Photo, photos: Photo[]) {
    const key = crypto.getRandomValues(new Uint32Array(4)).join('-');
    queryClient.setQueryData(['viewer-gallery', key], photos.some(item => item.id === selected.id) ? photos : [selected, ...photos]);
    const next = new URLSearchParams(params);
    next.set('photo', selected.id);
    setShowInfo(true);
    setParams(next, { state: { galleryKey: key } });
  }

  function changePhoto(selected: Photo) {
    const next = new URLSearchParams(params);
    next.set('photo', selected.id);
    if (galleryKey && !gallery.some(item => item.id === selected.id)) {
      queryClient.setQueryData(['viewer-gallery', galleryKey], [...gallery, selected]);
    }
    // Next/previous and slideshow belong to the same viewer visit.
    if (directPhotoId) {
      navigate({ pathname: '/', search: next.toString() }, { replace: true });
    } else {
      setParams(next, { replace: true, state: location.state });
    }
  }

  function closePhoto() {
    if (galleryKey) {
      navigate(-1);
    } else if (directPhotoId) {
      const next = new URLSearchParams();
      if (photo?.folderPath) next.set('folder', photo.folderPath);
      navigate({ pathname: '/', search: next.toString() }, { replace: true });
    } else {
      const next = new URLSearchParams(params);
      next.delete('photo');
      setParams(next, { replace: true });
    }
  }

  function updatePhoto(id: string, updates: Partial<Photo>) {
    if (!galleryKey) return;
    queryClient.setQueryData<Photo[]>(galleryQueryKey, items => items?.map(item => item.id === id ? { ...item, ...updates } : item));
  }

  return { photoId, photo, allPhotos, detail, openPhoto, changePhoto, closePhoto, updatePhoto, showInfo, setShowInfo };
}
