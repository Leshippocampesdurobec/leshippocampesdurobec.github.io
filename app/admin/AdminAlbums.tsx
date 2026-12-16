import { useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, FolderOpen, ImagePlus, Images, Pencil, Search, Upload, Video } from 'lucide-react';
import { adminAlbumKey, type AdminMedia, type AdminPhoto, type ManagedRecord } from '../../lib/github-admin';
import { mediaUrl, siteUrl } from '../../lib/site-delivery';

export type AdminAlbumView = { title: string; photos: ManagedRecord<AdminPhoto>[] };

export function albumMediaSummary(photos: readonly ManagedRecord<AdminPhoto>[]) {
  const videos = photos.filter(item => item.data.kind === 'video').length;
  const images = photos.length - videos;
  return [images ? `${images} photo${images > 1 ? 's' : ''}` : '', videos ? `${videos} vidéo${videos > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') || 'Aucun média pour le moment';
}

function AlbumImage({ path, alt = '' }: { path: string; alt?: string }) {
  return <img src={mediaUrl(path)} alt={alt} loading="lazy" onError={event => {
    const image = event.currentTarget;
    if (path.startsWith('/') && !image.dataset.fallback) {
      image.dataset.fallback = 'true';
      image.src = `https://raw.githubusercontent.com/Leshippocampesdurobec/leshippocampesdurobec.github.io/main/public${path}`;
    }
  }}/>;
}

function MediaThumbnail({ value }: { value: AdminPhoto }) {
  const isVideo = value.kind === 'video';
  return <span className="adm-album-thumb">
    {value.image ? <AlbumImage path={value.image} alt={value.alt}/> : <span className="adm-video-placeholder"><Video size={35}/><span>Vidéo</span></span>}
    <span className={`adm-media-kind ${isVideo ? 'is-video' : ''}`}>{isVideo ? <Video size={13}/> : <Images size={13}/>} {isVideo ? 'Vidéo' : 'Photo'}</span>
  </span>;
}

export function AlbumsOverview({ albums, query, onQueryChange, onOpen, onCreate, busy }: {
  albums: AdminAlbumView[]; query: string; onQueryChange: (value: string) => void; onOpen: (title: string) => void; onCreate: () => void; busy: boolean;
}) {
  const matching = albums.filter(album => `${album.title} ${album.photos.map(item => item.data.title).join(' ')}`.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr')));
  return <>
    <div className="adm-albums-toolbar">
      <h2>Mes albums <span>{albums.length}</span></h2>
      <label className="adm-search"><Search size={18}/><input aria-label="Rechercher un album" value={query} onChange={event => onQueryChange(event.target.value)} placeholder="Rechercher un album"/></label>
    </div>
    {matching.length ? <div className="adm-albums-grid">{matching.map(album => {
      const cover = album.photos.find(photo => photo.data.image)?.data;
      return <button type="button" className="adm-album-card" key={adminAlbumKey(album.title)} disabled={busy} onClick={() => onOpen(album.title)} aria-label={`Ouvrir l’album ${album.title || 'Photos sans album'}`}>
        <span className="adm-album-cover">{cover ? <AlbumImage path={cover.image}/> : <span className="adm-album-cover-empty"><FolderOpen size={42}/><span>{album.photos.length ? 'Album vidéo' : 'À remplir'}</span></span>}</span>
        <span className="adm-album-card-copy"><strong>{album.title || 'Photos sans album'}</strong><small>{albumMediaSummary(album.photos)}</small><span className="adm-album-open">Ouvrir l’album <ChevronRight size={16}/></span></span>
      </button>;
    })}</div> : <div className="adm-empty"><FolderOpen size={32}/><h3>{albums.length ? 'Aucun album trouvé.' : 'Créez votre premier album.'}</h3><p>{albums.length ? 'Essayez un autre nom ou effacez votre recherche.' : 'Donnez-lui un nom, puis ajoutez vos photos et vos vidéos.'}</p>{albums.length ? <button type="button" className="adm-btn adm-btn-subtle" onClick={() => onQueryChange('')}>Effacer la recherche</button> : <button type="button" className="adm-btn" disabled={busy} onClick={onCreate}><FolderOpen size={17}/>Créer un album</button>}</div>}
  </>;
}

export function AlbumDetails({ album, query, kind, onQueryChange, onKindChange, onBack, onRename, onAddPhotos, onAddVideo, onEdit, busy }: {
  album: AdminAlbumView; query: string; kind: 'all' | 'photo' | 'video'; onQueryChange: (value: string) => void; onKindChange: (value: 'all' | 'photo' | 'video') => void;
  onBack: () => void; onRename: () => void; onAddPhotos: () => void; onAddVideo: () => void; onEdit: (record: ManagedRecord<AdminPhoto>) => void; busy: boolean;
}) {
  const shown = album.photos.filter(({ data }) => (kind === 'all' || (data.kind || 'photo') === kind) && `${data.title} ${data.description}`.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr')))
    .sort((a, b) => a.data.order - b.data.order || b.data.date.localeCompare(a.data.date) || a.data.title.localeCompare(b.data.title, 'fr'));
  return <section className="adm-album-detail" aria-labelledby="adm-album-title">
    <button type="button" className="adm-text-link adm-album-back" disabled={busy} onClick={onBack}><ChevronLeft size={17}/>Tous les albums</button>
    <div className="adm-album-detail-heading"><div><h2 id="adm-album-title">{album.title || 'Photos sans album'}</h2><p>{albumMediaSummary(album.photos)}</p></div><div className="adm-album-links"><button type="button" className="adm-text-link" disabled={busy} onClick={onRename}><Pencil size={15}/>{album.title ? 'Renommer' : 'Nommer l’album'}</button>{album.photos.length > 0 && <a className="adm-text-link" href={siteUrl('/photos-videos/') + '?album=' + encodeURIComponent(album.title || 'La vie du club')} target="_blank" rel="noopener noreferrer">Voir sur le site <ExternalLink size={14}/></a>}</div></div>
    <div className="adm-album-add-actions"><button type="button" className="adm-btn" disabled={busy || !album.title} onClick={onAddPhotos}><Upload size={18}/>Ajouter des photos</button><button type="button" className="adm-btn adm-btn-subtle" disabled={busy || !album.title} onClick={onAddVideo}><Video size={18}/>Ajouter une vidéo</button></div>
    {!album.title && <p className="adm-form-note">Nommez cet album pour y ajouter de nouveaux souvenirs.</p>}
    {album.photos.length > 0 ? <>
      <div className="adm-album-media-toolbar"><label className="adm-search"><Search size={18}/><input aria-label="Rechercher dans cet album" value={query} onChange={event => onQueryChange(event.target.value)} placeholder="Rechercher dans cet album"/></label><select className="adm-filter-select" aria-label="Type de média dans l’album" value={kind} onChange={event => onKindChange(event.target.value as 'all' | 'photo' | 'video')}><option value="all">Photos et vidéos</option><option value="photo">Photos</option><option value="video">Vidéos</option></select></div>
      {shown.length ? <div className="adm-media-grid">{shown.map(record => <button type="button" className="adm-media-card" key={record.id} disabled={busy} onClick={() => onEdit(record)}><MediaThumbnail value={record.data}/><span><strong>{record.data.title}</strong>{record.data.date && <small>{new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).format(new Date(`${record.data.date}T12:00:00Z`))}</small>}<span className="adm-card-edit"><Pencil size={13}/>Modifier</span></span></button>)}</div> : <div className="adm-empty"><Search size={28}/><h3>Aucun média trouvé.</h3><p>Essayez un autre mot ou affichez tous les médias de cet album.</p><button type="button" className="adm-btn adm-btn-subtle" onClick={() => { onQueryChange(''); onKindChange('all'); }}>Effacer les filtres</button></div>}
    </> : <div className="adm-empty adm-album-ready"><ImagePlus size={32}/><h3>L’album est prêt à être rempli.</h3><p>Ajoutez des photos ou une vidéo avec les boutons ci-dessus. L’album apparaîtra sur le site après l’ajout et la publication de son premier média.</p></div>}
  </section>;
}

export function ExistingAlbumPhotos({ media, selected, alreadyUsed, onToggle, busy }: {
  media: AdminMedia[]; selected: string[]; alreadyUsed: ReadonlySet<string>; onToggle: (path: string) => void; busy: boolean;
}) {
  const [query, setQuery] = useState('');
  const shown = media.filter(item => item.name.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr')));
  return <div className="adm-existing-photos">
    <p className="adm-form-note">Sélectionnez les images à ajouter à cet album. Elles resteront disponibles dans les autres pages où elles sont utilisées.</p>
    <label className="adm-search"><Search size={18}/><input aria-label="Rechercher parmi les images disponibles" value={query} onChange={event => setQuery(event.target.value)} placeholder="Rechercher une image" disabled={busy}/></label>
    <div className="adm-existing-photo-grid">{shown.map(item => <label key={item.path} className={`adm-existing-photo ${selected.includes(item.path) ? 'is-selected' : ''} ${alreadyUsed.has(item.path) ? 'is-used' : ''}`}><input type="checkbox" aria-label={`Ajouter ${item.name}`} checked={selected.includes(item.path)} disabled={busy || alreadyUsed.has(item.path)} onChange={() => onToggle(item.path)}/><AlbumImage path={item.path}/><span><strong>{item.name}</strong>{alreadyUsed.has(item.path) && <small>Déjà dans cet album</small>}</span></label>)}</div>
    {!shown.length && <p className="adm-form-note">Aucune image ne correspond à cette recherche.</p>}
  </div>;
}
