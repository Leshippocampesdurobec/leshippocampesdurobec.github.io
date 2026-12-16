import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPublicDocumentTargets, inspectCmsDocuments, inspectCmsImages, readCmsCollection } from './cms-content.mjs';
import { validatePublicDocument, validatePublicPdf } from '../lib/public-documents.mjs';
import { parsePublicVideoUrl } from '../lib/public-video.mjs';
import { validateMemberCalendarConfig } from '../lib/member-calendar-config.mjs';
import { adminAlbumKey, validateAdminAlbum } from '../lib/github-admin.ts';
import { emptyPublicTeam, PUBLIC_TEAM_FEED_PATH, PUBLIC_TEAM_SOURCE_PATH, validatePublicTeam } from '../lib/public-team.mjs';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const preview = process.argv.includes('--preview');
if (process.argv.slice(2).some(arg => arg !== '--preview')) throw new Error('Option inconnue : utilisez --preview uniquement pour le dossier de vérification locale.');
const output = resolve(project, 'outputs', preview ? 'hippocampes-github-pages-preview' : 'hippocampes-github-pages');
const root = resolve(output, 'www');
const info = JSON.parse(await readFile(resolve(output, 'BUILD-INFO.json'), 'utf8'));
assert.equal(info.target, 'github-pages');
assert.equal(info.previewOnly, preview);
assert.equal(info.publishable, !preview, 'Un aperçu local ne peut pas être déployé par le workflow Pages.');
assert.equal(info.privateDataIncluded, false);
assert.equal(info.credentialsIncluded, false);
const memberCalendarConfig = validateMemberCalendarConfig(JSON.parse(await readFile(resolve(project, 'github-pages/member-calendar.config.json'), 'utf8')));
assert.equal(info.memberCalendarConfigured, memberCalendarConfig.enabled);
assert.equal(typeof info.basePath, 'string');
assert.ok(info.basePath.startsWith('/') && info.basePath.endsWith('/'));
const basePath = info.basePath;
const imagePattern = /\.(?:avif|gif|jpe?g|png|webp|bmp|tiff?|heic|heif)$/i;
const localMediaFile = resolve(project, 'github-pages/local-media.json');
const retained = existsSync(localMediaFile) ? JSON.parse(await readFile(localMediaFile, 'utf8')) : { files: [] };
assert.ok(retained && Array.isArray(retained.files), 'local-media.json doit contenir un tableau files.');
const localMedia = new Set();
for (const path of retained.files) {
  assert.ok(typeof path === 'string' && /^\/(?:images|media\/archive)\//.test(path) && !/[\u0000-\u0020?#\\]/.test(path) && !path.split('/').some(part => part === '.' || part === '..') && imagePattern.test(path), 'Image locale déclarée invalide.');
  assert.ok(!localMedia.has(path), `Image locale déclarée deux fois : ${path}`);
  localMedia.add(path);
}
for (const path of (await inspectCmsImages(project)).keys()) localMedia.add(path);
assert.equal(info.localMediaFiles, localMedia.size);
assert.deepEqual(info.localMediaPaths, [...localMedia].sort());
const publicPdfs = await inspectCmsDocuments(project);
assert.equal(info.publicPdfFiles, publicPdfs.size);
assert.deepEqual(info.publicPdfPaths, [...publicPdfs.keys()].sort());

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    assert.ok(!entry.isSymbolicLink(), 'Lien symbolique interdit dans la publication.');
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else if (entry.isFile()) files.push(path);
    else assert.fail('Fichier spécial interdit.');
  }
  return files;
}

const files = await walk(root);
const paths = new Set(files.map(path => relative(root, path).split('\\').join('/')));
for (const name of ['index.html', '404.html', '.nojekyll', 'favicon.svg', 'content/archive-index.json', 'content/public-club.json', 'content/public-media.json', 'content/public-documents.json', 'content/public-team.json', 'content/admin-content.json', 'le-club/index.html', 'activites/index.html', 'archives/index.html', 'actualites/index.html', 'photos-videos/index.html', 'agenda/index.html', 'documents/index.html', 'membres/index.html', 'admin/index.html']) assert.ok(paths.has(name), `Fichier public absent : ${name}`);
const forbidden = /(?:^|\/)(?:\.git|\.env[^/]*|\.openai|\.wrangler|club\.sqlite[^/]*|auth\.mjs|server\.mjs|package\.json)(?:\/|$)|\.(?:sqlite(?:-wal|-shm)?|pem|map)$/i;
const mediaPattern = /\.(?:avif|gif|jpe?g|png|webp|bmp|tiff?|heic|heif|mp4|webm|mov|m4v|mkv|avi|ogv)$/i;
for (const path of paths) {
  assert.ok(!forbidden.test(path), `Fichier privé ou de développement dans la publication : ${path}`);
  assert.ok(!/^(?:club|data|private|members|supabase)\/|(?:^|\/)(?:members|diplomas|roles|agenda-events|agenda-access|participation|club-records|club-documents|private-members|private-documents|membres-import-prive[^/]*)\.json$|(?:^|\/)membres_[^/]*\.xlsx$/i.test(path), `Donnée de gestion privée dans la publication : ${path}`);
  assert.ok(!/\.(?:mp4|webm|mov|m4v|mkv|avi|ogv)$/i.test(path), `Les vidéos doivent rester hébergées ailleurs : ${path}`);
  if (!preview && mediaPattern.test(path)) assert.ok(localMedia.has('/' + path), `Média local non autorisé dans la publication : ${path}`);
  if (/\.pdf$/i.test(path)) assert.ok(publicPdfs.has('/' + path), `PDF public non autorisé : ${path}`);
}
assert.equal(paths.has('PREVIEW-ONLY.txt'), preview);
for (const path of localMedia) {
  assert.ok(paths.has(path.slice(1)), `Image locale conservée absente : ${path}`);
  const source = await readFile(resolve(project, 'public', '.' + path));
  const publication = await readFile(resolve(root, '.' + path));
  assert.equal(publication.length, source.length, `Taille de l’image conservée incorrecte : ${path}`);
  const digest = value => createHash('sha256').update(value).digest('hex');
  assert.equal(digest(publication), digest(source), `L’image conservée a été altérée : ${path}`);
}
const mediaFiles = files.filter(file => mediaPattern.test(file));
if (!preview) assert.equal(mediaFiles.length, localMedia.size);
const mediaBytes = (await Promise.all(mediaFiles.map(file => stat(file)))).reduce((sum, item) => sum + item.size, 0);
assert.equal(info.mediaBytesInPublication, mediaBytes);
assert.equal([...paths].filter(path => /\.pdf$/i.test(path)).length, publicPdfs.size);
for (const path of publicPdfs.keys()) {
  assert.ok(paths.has(path.slice(1)), `PDF public absent : ${path}`);
  const source = await readFile(resolve(project, 'public', '.' + path));
  const publication = await readFile(resolve(root, '.' + path));
  validatePublicPdf(publication);
  assert.deepEqual(publication, source, `Le PDF public a été altéré : ${path}`);
}

const index = JSON.parse(await readFile(resolve(root, 'content/archive-index.json'), 'utf8'));
for (const entry of index.entries) {
  assert.ok(paths.has(`archives/${entry.id}/index.html`), `Lien direct d’archive manquant : ${entry.id}`);
  assert.ok(paths.has(`content/entries/${entry.id}.json`), `Texte d’archive manquant : ${entry.id}`);
}
assert.equal(index.entries.length, info.archivedEntries);
const feed = JSON.parse(await readFile(resolve(root, 'content/public-club.json'), 'utf8'));
assert.deepEqual(Object.keys(feed), ['news'], 'Le fichier public ne doit pas contenir les données de gestion du club.');
assert.equal(feed.news.length, info.publishedNews);
for (const item of feed.news) assert.ok(paths.has(`actualites/${item.id}/index.html`));
const mediaFeed = JSON.parse(await readFile(resolve(root, 'content/public-media.json'), 'utf8'));
assert.deepEqual(Object.keys(mediaFeed), ['photos']);
assert.equal(mediaFeed.photos.length, info.publishedPhotos);
assert.equal(new Set(mediaFeed.photos.map(item => item.id)).size, mediaFeed.photos.length, 'Les identifiants des médias doivent être uniques.');
for (const photo of mediaFeed.photos) {
  assert.deepEqual(Object.keys(photo).sort(), ['id', 'kind', 'videoUrl', 'version', 'title', 'alt', 'caption', 'credit', 'album', 'takenAt', 'published', 'secureUrl', 'publicId', 'cloudName', 'width', 'height', 'bytes', 'format', 'createdAt', 'updatedAt'].sort(), 'Le flux des médias doit contenir seulement ses propriétés publiques.');
  assert.equal(photo.published, true);
  assert.ok(photo.kind === 'photo' || photo.kind === 'video', 'Le type de média publié doit être explicite.');
  if (photo.kind === 'video') assert.equal(photo.videoUrl, parsePublicVideoUrl(photo.videoUrl).url, 'L’adresse vidéo publiée doit être valide et normalisée.');
  else { assert.equal(photo.videoUrl, ''); assert.ok(photo.secureUrl, 'Une photo doit garder son image.'); }
  if (!photo.secureUrl) {
    assert.equal(photo.kind, 'video');
    assert.equal(photo.width, 0); assert.equal(photo.height, 0); assert.equal(photo.bytes, 0); assert.equal(photo.format, '');
  }
  if (photo.secureUrl.startsWith('/')) {
    assert.ok(localMedia.has(photo.secureUrl), `Image de photothèque locale non autorisée : ${photo.secureUrl}`);
    assert.ok(paths.has(photo.secureUrl.slice(1)), `Image de photothèque absente : ${photo.secureUrl}`);
  } else if (photo.secureUrl) {
    assert.match(photo.secureUrl, /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/image\/upload\/v\d+\/hippocampes-du-robec\/[0-9a-f-]+\.(?:jpg|png|webp)$/);
  }
}
const documentsFeed = JSON.parse(await readFile(resolve(root, 'content/public-documents.json'), 'utf8'));
assert.deepEqual(Object.keys(documentsFeed), ['documents'], 'Le catalogue public ne doit pas contenir les documents nominatifs ni les adhérents.');
assert.ok(Array.isArray(documentsFeed.documents));
assert.equal(documentsFeed.documents.length, info.publishedDocuments);
const documentIds = new Set();
for (const item of documentsFeed.documents) {
  assert.match(item.id, /^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/);
  assert.ok(!documentIds.has(item.id), 'Identifiant de document public dupliqué.');
  documentIds.add(item.id);
  const { id, ...data } = item;
  assert.deepEqual(data, validatePublicDocument(data), `Fiche publique invalide ou non normalisée : ${id}`);
}
const sourceDocuments = (await readCmsCollection(project, 'documents')).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'fr'));
assert.deepEqual(documentsFeed.documents, sourceDocuments, 'Le catalogue publié doit correspondre exactement aux documents publics validés.');
assertPublicDocumentTargets(documentsFeed.documents, publicPdfs.keys(), index.entries.map(entry => entry.id));
for (const item of documentsFeed.documents) {
  if (item.url.startsWith('/')) assert.ok(paths.has(item.url.slice(1)) || paths.has(item.url.slice(1) + 'index.html'), `Destination publique absente : ${item.url}`);
}
const teamFeed = JSON.parse(await readFile(resolve(root, '.' + PUBLIC_TEAM_FEED_PATH), 'utf8'));
assert.deepEqual(teamFeed, validatePublicTeam(teamFeed), 'La présentation publique doit contenir seulement les noms et rôles, dans leur ordre publié.');
const teamSource = resolve(project, PUBLIC_TEAM_SOURCE_PATH);
const expectedTeam = existsSync(teamSource) ? validatePublicTeam(JSON.parse(await readFile(teamSource, 'utf8'))) : emptyPublicTeam();
assert.deepEqual(teamFeed, expectedTeam, 'La présentation de l’équipe doit correspondre exactement à sa source publique validée.');
assert.equal(info.publishedTeamMembers, teamFeed.members.length);
// The administration's public snapshot must stay narrowly scoped, and its
// hashes must describe source files rather than the normalized public feeds.
const adminContent = JSON.parse(await readFile(resolve(root, 'content/admin-content.json'), 'utf8'));
assert.deepEqual(Object.keys(adminContent).sort(), ['headSha', 'treeSha', 'settings', 'settingsSha', 'team', 'news', 'photos', 'albums', 'documents', 'media', 'documentFiles', 'fileShas'].sort());
assert.equal(adminContent.headSha, '');
assert.equal(adminContent.treeSha, '');
const adminPaths = new Set(['github-pages/content/site-settings.json']);
assert.deepEqual(adminContent.team, teamFeed, 'Le miroir administratif de l’équipe ne peut contenir aucune donnée supplémentaire.');
if (existsSync(teamSource)) adminPaths.add(PUBLIC_TEAM_SOURCE_PATH);
assert.deepEqual(Object.keys(adminContent.settings).sort(), ['contact', 'season', 'club', 'events', 'featuredNews', 'faq'].sort());
assert.equal(adminContent.settingsSha, adminContent.fileShas['github-pages/content/site-settings.json']);
const albumTitles = new Map(adminContent.albums.map(record => [adminAlbumKey(record.data.title), record.data.title]));
assert.equal(albumTitles.size, adminContent.albums.length, 'Les noms d’album doivent être uniques sans distinction de casse ou d’espaces.');
for (const [name, allowed] of [['news', ['title', 'date', 'excerpt', 'body', 'image', 'url']], ['photos', ['title', 'image', 'alt', 'album', 'date', 'description', 'credit', 'order', 'kind', 'videoUrl']], ['albums', ['title']], ['documents', ['title', 'description', 'category', 'season', 'url', 'date', 'format', 'order']]]) {
  assert.ok(Array.isArray(adminContent[name]));
  for (const item of adminContent[name]) {
    assert.match(item.id, /^[A-Za-z0-9][A-Za-z0-9._~-]{0,219}$/);
    assert.equal(item.path, `github-pages/content/${name}/${item.id}.json`);
    assert.deepEqual(Object.keys(item.data).sort(), [...allowed].sort(), 'Le contenu administratif exporté doit exclure les propriétés inconnues.');
    assert.equal(item.sha, adminContent.fileShas[item.path]);
    assert.ok(!adminPaths.has(item.path), 'Publication administrative dupliquée.');
    adminPaths.add(item.path);
    if (name === 'documents') {
      assert.deepEqual(item.data, validatePublicDocument(JSON.parse(await readFile(resolve(project, item.path), 'utf8'))));
      assert.ok(documentIds.has(item.id), 'Document administratif absent du catalogue public.');
    }
    if (name === 'albums') assert.deepEqual(item.data, validateAdminAlbum(JSON.parse(await readFile(resolve(project, item.path), 'utf8'))));
    if (name === 'photos') {
      const published = mediaFeed.photos.find(media => media.id === item.id);
      assert.ok(published, 'Média administratif absent du flux public.');
      for (const field of ['title', 'kind', 'videoUrl']) assert.equal(item.data[field], published[field], `Métadonnée média incohérente : ${field}`);
      assert.equal(adminAlbumKey(item.data.album), adminAlbumKey(published.album), 'Le média doit conserver son album.');
      const canonicalAlbum = albumTitles.get(adminAlbumKey(item.data.album));
      if (canonicalAlbum !== undefined) assert.equal(published.album, canonicalAlbum, 'Le nom publié doit correspondre au catalogue des albums.');
      assert.equal(item.data.image, published.secureUrl);
      assert.equal(item.data.description, published.caption);
    }
  }
}
assert.ok(Array.isArray(adminContent.media));
for (const item of adminContent.media) {
  assert.ok(localMedia.has(item.path), 'Le catalogue administratif doit contenir uniquement les images publiques conservées.');
  assert.equal(item.repoPath, 'public' + item.path);
  assert.ok(paths.has(item.path.slice(1)), 'Image administrative absente de la publication.');
  assert.equal(item.sha, adminContent.fileShas[item.repoPath]);
  assert.ok(!adminPaths.has(item.repoPath), 'Image administrative dupliquée.');
  adminPaths.add(item.repoPath);
}
assert.equal(adminContent.documents.length, documentIds.size);
assert.ok(Array.isArray(adminContent.documentFiles));
assert.equal(adminContent.documentFiles.length, publicPdfs.size);
for (const item of adminContent.documentFiles) {
  assert.deepEqual(Object.keys(item).sort(), ['path', 'repoPath', 'sha', 'size', 'name'].sort());
  assert.ok(publicPdfs.has(item.path), 'Le catalogue administratif doit contenir uniquement les PDF publics autorisés.');
  assert.equal(item.repoPath, 'public' + item.path);
  assert.equal(item.name, item.path.split('/').at(-1));
  assert.equal(item.size, publicPdfs.get(item.path).bytes);
  assert.ok(paths.has(item.path.slice(1)), 'PDF administratif absent de la publication.');
  assert.equal(item.sha, adminContent.fileShas[item.repoPath]);
  assert.ok(!adminPaths.has(item.repoPath), 'PDF administratif dupliqué.');
  adminPaths.add(item.repoPath);
}
assert.deepEqual(Object.keys(adminContent.fileShas).sort(), [...adminPaths].sort(), 'Aucun autre fichier du dépôt ne doit apparaître dans les données d’administration.');
for (const path of adminPaths) {
  const source = await readFile(resolve(project, path));
  const sha = createHash('sha1').update(`blob ${source.length}\0`).update(source).digest('hex');
  assert.equal(adminContent.fileShas[path], sha, `Le SHA de l’administration ne correspond pas au fichier source : ${path}`);
}
assert.ok((await readFile(resolve(root, 'admin/index.html'), 'utf8')).includes('noindex'), 'L’accès à l’administration ne doit pas être indexé.');
const agendaHtml = await readFile(resolve(root, 'agenda/index.html'), 'utf8');
assert.match(agendaHtml, /<title>Agenda [^<]+ — Les Hippocampes du Robec<\/title>/, 'L’agenda doit avoir un titre de page dédié.');
assert.match(agendaHtml, /<meta name="description" content="Le calendrier [^"]+"\s*\/>/, 'L’agenda doit avoir sa propre description.');
const sectionHtml = new Map();
const sectionDescriptions = new Set();
for (const [slug, label] of [['le-club', 'Le club'], ['activites', 'Nos activités'], ['documents', 'Documents'], ['photos-videos', 'Photos & vidéos']]) {
  const html = await readFile(resolve(root, `${slug}/index.html`), 'utf8');
  assert.ok(html.includes(`<title>${label.replaceAll('&', '&amp;')} — Les Hippocampes du Robec</title>`), `La page ${label} doit avoir un titre dédié.`);
  const pageDescription = html.match(/<meta name="description" content="([^"]+)"\s*\/>/)?.[1];
  assert.ok(pageDescription && pageDescription !== info.description, `La page ${label} doit avoir sa propre description.`);
  assert.ok(!sectionDescriptions.has(pageDescription), `La description de ${label} ne doit pas être celle d’une autre rubrique.`);
  sectionDescriptions.add(pageDescription);
  sectionHtml.set(slug, html);
}

let htmlPages = 0;
for (const file of files) {
  if (extname(file) === '.html') {
    htmlPages++;
    const html = await readFile(file, 'utf8');
    assert.ok(!html.includes('PAGES_METADATA'), 'Les métadonnées de publication ne sont pas résolues.');
    if (preview) assert.ok(html.includes('noindex'), 'Un aperçu local doit rester non indexable.');
    for (const match of html.matchAll(/(?:src|href)="(\/[^"#?]*)(?:[?#][^"]*)?"/g)) {
      const url = match[1];
      if (url.startsWith('//')) continue;
      assert.ok(url.startsWith(basePath), `Chemin hors du dépôt ${basePath} : ${url}`);
      const local = decodeURIComponent(url.slice(basePath.length));
      assert.ok(paths.has(local) || paths.has(local.replace(/\/?$/, '/') + 'index.html') || (!local && paths.has('index.html')), `Lien HTML absent : ${url}`);
    }
  }
  if (extname(file) === '.js') {
    const js = await readFile(file, 'utf8');
    for (const marker of ['CLOUDINARY_API_SECRET', 'PORTABLE_SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'GITHUB_PRIVATE_READ_TOKEN', 'CLUB_GITHUB_READ_TOKEN', 'CLUB_GITHUB_WRITE_TOKEN', 'GITHUB_PRIVATE_TOKEN', 'hippocampes_session', 'x-openai-account-user-id', 'node:sqlite']) assert.ok(!js.includes(marker), `Code serveur détecté dans le navigateur : ${marker}`);
  }
}
assert.equal(htmlPages, info.publicRoutes + 1, 'Les pages publiées doivent comprendre les routes et la page 404.');
if (info.domain && !preview) assert.equal((await readFile(resolve(root, 'CNAME'), 'utf8')).trim(), info.domain);
if (info.canonicalSiteUrl && !preview) {
  assert.ok(paths.has('sitemap.xml'));
  const agendaUrl = info.canonicalSiteUrl.replace(/\/$/, '') + '/agenda/';
  assert.ok(agendaHtml.includes(`<link rel="canonical" href="${agendaUrl}"`), 'L’URL canonique de l’agenda doit conserver le chemin du dépôt.');
  const sitemap = await readFile(resolve(root, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes(`<loc>${agendaUrl}</loc>`), 'L’agenda doit apparaître dans le sitemap public.');
  for (const [slug, html] of sectionHtml) {
    const canonicalUrl = info.canonicalSiteUrl.replace(/\/$/, '') + `/${slug}/`;
    assert.ok(html.includes(`<link rel="canonical" href="${canonicalUrl}"`), `L’URL canonique de ${slug} doit conserver le chemin du dépôt.`);
    assert.ok(sitemap.includes(`<loc>${canonicalUrl}</loc>`), `La page ${slug} doit apparaître dans le sitemap public.`);
  }
}
const bytes = (await Promise.all(files.map(file => stat(file)))).reduce((sum, item) => sum + item.size, 0);
assert.equal(info.files, files.length);
assert.equal(info.bytes, bytes);
console.log(JSON.stringify({ ok: true, mode: preview ? 'preview-only' : 'production', basePath, pages: info.publicRoutes, archives: index.entries.length, documents: documentsFeed.documents.length, publicPdfs: publicPdfs.size, files: files.length, bytes, localImages: localMedia.size, localMediaBytes: mediaBytes, externalMedia: info.externalMediaFiles, backendIncluded: false }));
