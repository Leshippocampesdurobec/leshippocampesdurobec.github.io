'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, ExternalLink, Film, Images, Play, RefreshCw, X } from 'lucide-react';
import { mediaImageSrcSet, mediaImageUrl } from '../../lib/media-images';
import { parsePublicVideoUrl, type PublicVideoLink } from '../../lib/public-video.mjs';
import { publicFeedUrl } from '../../lib/site-delivery';
import { PublicFooter, PublicHeader } from './PublicLayout';
import './photos-videos.css';

type MediaKind = 'all' | 'photo' | 'video';
type GalleryItem = {
  id: string; kind: 'photo' | 'video'; title: string; alt: string; caption: string;
  credit: string; album: string; takenAt: string; secureUrl: string; cloudName: string;
  publicId: string; video?: PublicVideoLink;
};
type Collection<T> = { status: 'loading' | 'ready' | 'error'; items: T[] };
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

function readPublishedMedia(data: unknown): GalleryItem[] {
  if (!data || typeof data !== 'object' || !('photos' in data) || !Array.isArray(data.photos)) throw new Error('Invalid media feed');
  const result: GalleryItem[] = [];
  const identifiers = new Set<string>();
  for (const raw of data.photos) {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid media entry');
    if (raw.published !== true) continue;
    const id = text(raw.id);
    const kind = raw.kind ?? 'photo';
    if (!id || identifiers.has(id) || !['photo', 'video'].includes(kind)) throw new Error('Invalid media entry');
    const secureUrl = text(raw.secureUrl);
    if (kind === 'photo' && !mediaImageUrl({ secureUrl })) throw new Error('Invalid photo');
    const video = kind === 'video' ? parsePublicVideoUrl(raw.videoUrl) : undefined;
    identifiers.add(id);
    result.push({
      id, kind, title: text(raw.title) || (kind === 'video' ? 'Vidéo du club' : 'Photo du club'),
      alt: text(raw.alt), caption: text(raw.caption), credit: text(raw.credit),
      album: text(raw.album) || 'La vie du club', takenAt: text(raw.takenAt),
      secureUrl, cloudName: text(raw.cloudName), publicId: text(raw.publicId), video,
    });
  }
  return result;
}

function usePublicCollection<T>(url: string, read: (data: unknown) => T[]) {
  const [collection, setCollection] = useState<Collection<T>>({ status: 'loading', items: [] });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    const timeout = window.setTimeout(() => abort.abort(), 20000);
    setCollection({ status: 'loading', items: [] });
    fetch(url, { signal: abort.signal, cache: 'no-store', credentials: 'omit', redirect: 'error' })
      .then(async response => {
        if (!response.ok) throw new Error('Feed unavailable');
        const items = read(await response.json());
        if (active) setCollection({ status: 'ready', items });
      })
      .catch(() => { if (active) setCollection({ status: 'error', items: [] }); })
      .finally(() => window.clearTimeout(timeout));
    return () => { active = false; window.clearTimeout(timeout); abort.abort(); };
  }, [url, read, revision]);
  return { ...collection, retry: () => setRevision(value => value + 1) };
}

function GalleryImage({ item, large = false, alt }: { item: Pick<GalleryItem, 'secureUrl' | 'cloudName' | 'publicId'>; large?: boolean; alt: string }) {
  const url = mediaImageUrl(item, large ? 1600 : 640);
  const [failedUrl, setFailedUrl] = useState('');
  if (!url || failedUrl === url) return <span className="pv-image-placeholder"><Images size={38} aria-hidden="true" /><span>{url ? 'Image indisponible' : 'Les souvenirs du club'}</span></span>;
  return <img src={url} srcSet={mediaImageSrcSet(item)} sizes={large ? '(max-width: 1100px) 94vw, 1050px' : '(max-width: 640px) 92vw, (max-width: 1000px) 45vw, 380px'} alt={alt} loading={large ? 'eager' : 'lazy'} decoding="async" onError={() => setFailedUrl(url)} />;
}

function formattedDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(value + 'T12:00:00Z');
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
}

function GalleryViewer({ items, index, onMove, onClose }: { items: GalleryItem[]; index: number; onMove: (index: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [loadedId, setLoadedId] = useState('');
  const [failedId, setFailedId] = useState('');
  const item = items[index];
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    dialog.current?.showModal();
    closeButton.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; before?.focus(); };
  }, []);
  useEffect(() => { setLoadedId(''); setFailedId(''); }, [item.id]);
  const video = item.video;
  const embedded = video?.embedUrl ? new URL(video.embedUrl) : null;
  if (embedded) { embedded.searchParams.set('autoplay', '0'); if (video?.provider === 'vimeo') embedded.searchParams.set('dnt', '1'); }
  return <dialog ref={dialog} className="pv-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    onKeyDown={event => {
      if (event.target instanceof Element && event.target.closest('video, iframe')) return;
      if (event.key === 'ArrowLeft' && index > 0) { event.preventDefault(); onMove(index - 1); }
      if (event.key === 'ArrowRight' && index < items.length - 1) { event.preventDefault(); onMove(index + 1); }
    }}>
    <div className="pv-dialog-content">
      <header className="pv-dialog-header"><div><small>{item.album} · {item.kind === 'video' ? 'Vidéo' : 'Photo'}</small><h2 id={titleId}>{item.title}</h2></div><button ref={closeButton} type="button" className="pv-icon-button" aria-label="Fermer la galerie" onClick={onClose}><X aria-hidden="true" /></button></header>
      <div className={`pv-viewer-stage${item.kind === 'video' ? ' pv-viewer-video' : ''}`}>
        {item.kind === 'photo' ? <GalleryImage key={item.id} item={item} large alt={item.alt || item.title} /> : video && <>
          {loadedId !== item.id || failedId === item.id ? <div className="pv-video-intro">
            {mediaImageUrl(item) && <GalleryImage item={item} large alt={item.alt || item.title} />}
            <div className="pv-video-intro-copy"><Film size={34} aria-hidden="true" /><h3>{failedId === item.id ? 'Le lecteur est indisponible.' : 'Un moment à partager.'}</h3>
              <p>{video.provider === 'link' ? 'Cette vidéo se regarde sur le site qui l’héberge.' : failedId === item.id ? 'Vous pouvez ouvrir la vidéo directement chez son hébergeur.' : 'Le lecteur se charge à votre demande. La vidéo ne démarre pas automatiquement.'}</p>
              {video.provider === 'link' || failedId === item.id ? <a className="pv-button" href={video.url} target="_blank" rel="noopener noreferrer">Ouvrir la vidéo <ExternalLink size={17} aria-hidden="true" /></a> : <button type="button" className="pv-button" onClick={() => setLoadedId(item.id)}><Play size={17} aria-hidden="true" />Charger le lecteur</button>}
            </div>
          </div> : video.provider === 'file' ? <video key={item.id} controls preload="none" playsInline src={video.url} poster={mediaImageUrl(item, 1200) || undefined} onError={() => setFailedId(item.id)}>Votre navigateur ne peut pas lire cette vidéo.</video> : embedded ? <iframe key={item.id} src={embedded.href} title={item.title} allow="fullscreen; picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" onError={() => setFailedId(item.id)} /> : null}
        </>}
      </div>
      <div className="pv-viewer-description">{item.caption && <p>{item.caption}</p>}<div>{formattedDate(item.takenAt) && <span>{formattedDate(item.takenAt)}</span>}{item.credit && <span>{item.kind === 'video' ? 'Vidéo' : 'Photo'} : {item.credit}</span>}{video && <a href={video.url} target="_blank" rel="noopener noreferrer">Voir chez l’hébergeur <ExternalLink size={14} aria-hidden="true" /></a>}</div></div>
      <footer className="pv-viewer-controls"><button type="button" disabled={index === 0} onClick={() => onMove(index - 1)}><ChevronLeft size={18} aria-hidden="true" />Précédent</button><span aria-live="polite">{index + 1} / {items.length}</span><button type="button" disabled={index === items.length - 1} onClick={() => onMove(index + 1)}>Suivant<ChevronRight size={18} aria-hidden="true" /></button></footer>
    </div>
  </dialog>;
}

export default function PhotosVideosPage() {
  const media = usePublicCollection(publicFeedUrl('media'), readPublishedMedia);
  const [kind, setKind] = useState<MediaKind>('all');
  const [album, setAlbum] = useState(() => {
    if (typeof window === 'undefined') return 'all';
    const requested = new URLSearchParams(window.location.search).get('album')?.trim();
    return requested && requested.length <= 1000 ? 'club:' + requested : 'all';
  });
  const [visibleCount, setVisibleCount] = useState(24);
  const [selection, setSelection] = useState<{ items: GalleryItem[]; index: number } | null>(null);
  const albumNames = useMemo(() => [...new Set(media.items.map(item => item.album))].sort((a, b) => a.localeCompare(b, 'fr')), [media.items]);
  const filteredMedia = useMemo(() => media.items.filter(item => (kind === 'all' || item.kind === kind) && (album === 'all' || album === 'club:' + item.album)), [media.items, kind, album]);
  const hasFilters = kind !== 'all' || album !== 'all';
  function changeAlbum(next: string) {
    setAlbum(next); setVisibleCount(24);
    const url = new URL(window.location.href);
    if (next.startsWith('club:')) url.searchParams.set('album', next.slice(5));
    else url.searchParams.delete('album');
    window.history.replaceState(window.history.state, '', url.href);
  }
  function changeKind(next: MediaKind) { setKind(next); setVisibleCount(24); }
  function resetFilters() { setKind('all'); changeAlbum('all'); }
  return <div className="site-page photos-videos-page">
    <a className="site-skip" href="#photos-videos-content">Aller à la galerie</a>
    <PublicHeader current="media" />
    <main id="photos-videos-content">
      <section className="pv-hero"><div className="site-container"><span className="pv-eyebrow"><Camera size={18} aria-hidden="true" />Les images du club</span><h1>Photos & <em>vidéos.</em></h1><p>Sous la surface et au bord du bassin, les moments que l’on partage.</p><div className="pv-hero-note"><Images size={17} aria-hidden="true" />Sorties, rencontres et souvenirs des Hippocampes.</div></div></section>
      <div className="site-container pv-content">
        <div className="pv-filters"><div className="pv-kind-filters" role="group" aria-label="Type de média">{([{ id: 'all', label: 'Tout voir', icon: Images }, { id: 'photo', label: 'Photos', icon: Camera }, { id: 'video', label: 'Vidéos', icon: Film }] as const).map(option => <button key={option.id} type="button" className={kind === option.id ? 'is-active' : ''} aria-pressed={kind === option.id} onClick={() => changeKind(option.id)}><option.icon size={16} aria-hidden="true" />{option.label}</button>)}</div>
          <label className="pv-album-filter"><span>Album</span><select value={album} onChange={event => changeAlbum(event.target.value)}><option value="all">Tous les albums</option>{album.startsWith('club:') && !albumNames.includes(album.slice(5)) && <option value={album}>{album.slice(5)}</option>}{albumNames.map(name => <option key={name} value={'club:' + name}>{name}</option>)}</select></label>
        </div>
        <section className="pv-section" aria-labelledby="pv-latest-title"><div className="pv-section-heading"><div><span className="pv-eyebrow">{album.startsWith('club:') ? 'Album du club' : 'La vie du club'}</span><h2 id="pv-latest-title">{album.startsWith('club:') ? album.slice(5) : 'Les moments partagés'}</h2></div>{media.status === 'ready' && filteredMedia.length > 0 && <span className="pv-count">{filteredMedia.length} média{filteredMedia.length > 1 ? 's' : ''}</span>}</div>
          {media.status === 'loading' ? <p className="pv-state" role="status">Chargement des photos et vidéos…</p> : media.status === 'error' ? <div className="pv-state pv-state-error" role="alert"><p>Les photos et vidéos ne sont pas disponibles pour le moment.</p><button type="button" onClick={media.retry}><RefreshCw size={16} aria-hidden="true" />Réessayer</button></div> : filteredMedia.length ? <><div className="pv-grid">{filteredMedia.slice(0, visibleCount).map((item, index) => <button type="button" key={item.id} className="pv-media-card" onClick={() => setSelection({ items: filteredMedia, index })} aria-label={`${item.kind === 'video' ? 'Voir la vidéo' : 'Agrandir la photo'} : ${item.title}`}><div className="pv-card-image"><GalleryImage item={item} alt={item.alt || item.title} />{item.kind === 'video' && <span className="pv-play-mark"><Play size={24} aria-hidden="true" /></span>}<span className="pv-kind-label">{item.kind === 'video' ? <Film size={13} aria-hidden="true" /> : <Camera size={13} aria-hidden="true" />}{item.kind === 'video' ? 'Vidéo' : 'Photo'}</span></div><div className="pv-card-copy"><span>{item.album}</span><h3>{item.title}</h3>{formattedDate(item.takenAt) && <small>{formattedDate(item.takenAt)}</small>}</div></button>)}</div>{filteredMedia.length > visibleCount && <div className="pv-more"><button type="button" className="pv-button" onClick={() => setVisibleCount(count => count + 24)}>Voir les médias suivants</button></div>}</> : <div className="pv-state pv-empty"><Camera size={28} aria-hidden="true" /><p>{hasFilters ? 'Aucun média publié ne correspond à cette sélection.' : 'Les prochaines photos et vidéos du club trouveront leur place ici.'}</p>{hasFilters && <button type="button" onClick={resetFilters}>Afficher tous les albums</button>}</div>}
        </section>
      </div>
    </main>
    <PublicFooter />
    {selection && <GalleryViewer items={selection.items} index={selection.index} onMove={index => setSelection(current => current ? { ...current, index } : null)} onClose={() => setSelection(null)} />}
  </div>;
}
