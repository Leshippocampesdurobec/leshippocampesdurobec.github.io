import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CMS_MAX_IMAGE_BYTES, inspectCmsImages, readCmsCollection } from './cms-content.mjs';
import { inspectPagesMediaConfiguration } from './check-pages-media-config.mjs';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await mkdtemp(join(tmpdir(), 'hippocampes-cms-check-'));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1cAAAAASUVORK5CYII=', 'base64');
const json = value => JSON.stringify(value, null, 2) + '\n';
const cleanEnvironment = { ...process.env };
for (const key of Object.keys(cleanEnvironment)) if (key.startsWith('PAGES_') || key.startsWith('GITHUB_')) delete cleanEnvironment[key];

function run(directory, script, shouldPass = true) {
  const result = spawnSync(process.execPath, [resolve(directory, script)], { cwd: directory, env: cleanEnvironment, encoding: 'utf8' });
  const output = (result.stdout || '') + (result.stderr || '');
  if (shouldPass) assert.equal(result.status, 0, output);
  else assert.notEqual(result.status, 0, 'Un contenu invalide a été accepté.');
  return output;
}

try {
  const fixture = resolve(temporary, 'validation');
  const uploads = resolve(fixture, 'public/images/publications');
  const content = resolve(fixture, 'github-pages/content/news');
  await mkdir(uploads, { recursive: true });
  await mkdir(content, { recursive: true });
  await writeFile(resolve(uploads, '.gitkeep'), '');
  await writeFile(resolve(uploads, 'photo.png'), png);
  await writeFile(resolve(fixture, 'public/images/retained.png'), png);
  await writeFile(resolve(fixture, 'github-pages/site.config.json'), json({ mediaBaseUrl: '', mediaMap: {} }));
  await writeFile(resolve(fixture, 'github-pages/local-media.json'), json({ files: ['/images/retained.png'] }));
  await writeFile(resolve(fixture, 'github-pages/media-inventory.json'), json({ files: [{ path: '/images/retained.png' }] }));
  const images = await inspectCmsImages(fixture);
  assert.deepEqual(images.get('/images/publications/photo.png'), { width: 1, height: 1, format: 'png', bytes: png.length });
  assert.deepEqual(await inspectPagesMediaConfiguration({ projectRoot: fixture, env: {} }), { ready: true, total: 0, local: 2, configured: 0, missing: [] });

  // Each rejected upload must be excluded before a deployment can be produced.
  for (const [name, data, error] of [
    ['page.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), /Format d’image interdit/],
    ['video.mp4', Buffer.from('fichier vidéo fictif'), /Format d’image interdit/],
    ['pretend.jpg', Buffer.from('<!doctype html><script>alert(1)</script>'), /fichier JPG/],
    ['too-large.png', Buffer.alloc(CMS_MAX_IMAGE_BYTES + 1), /5 Mio/],
    ['unsafe name.png', png, /Nom de fichier/],
  ]) {
    const filename = resolve(uploads, name);
    await writeFile(filename, data);
    await assert.rejects(() => inspectPagesMediaConfiguration({ projectRoot: fixture, env: {} }), error);
    await rm(filename);
  }
  await symlink(resolve(fixture, 'public/images/retained.png'), resolve(uploads, 'linked.png'));
  await assert.rejects(() => inspectCmsImages(fixture), /Lien symbolique/);
  await rm(resolve(uploads, 'linked.png'));
  await writeFile(resolve(content, 'stable-slug.json'), json({ title: 'Un titre modifiable', id: 'ignored-id' }));
  assert.equal((await readCmsCollection(fixture, 'news'))[0].id, 'stable-slug');
  await writeFile(resolve(content, 'draft.json'), json({ title: 'Exemple', published: false }));
  await assert.rejects(() => readCmsCollection(fixture, 'news'), /brouillons privés/);
  assert.deepEqual(await readCmsCollection(fixture, 'albums'), [], 'Existing sites need no catalogue migration.');
  const albumDirectory = resolve(fixture, 'github-pages/content/albums');
  await mkdir(albumDirectory, { recursive: true });
  await writeFile(resolve(albumDirectory, 'album.json'), json({ title: '  Album de vérification  ' }));
  assert.deepEqual(await readCmsCollection(fixture, 'albums'), [{ id: 'album', title: 'Album de vérification' }]);
  await writeFile(resolve(albumDirectory, 'duplicate.json'), json({ title: 'ALBUM   DE VÉRIFICATION' }));
  await assert.rejects(() => readCmsCollection(fixture, 'albums'), /album porte déjà ce nom/);
  await rm(resolve(albumDirectory, 'duplicate.json'));
  await writeFile(resolve(albumDirectory, 'album.json'), json({ title: 'Album', privateNotes: 'non-public' }));
  await assert.rejects(() => readCmsCollection(fixture, 'albums'), /champs non pris en charge/);

  // Build an isolated copy with real publication fixtures. Nothing is added to the real site.
  const buildProject = resolve(temporary, 'site');
  await cp(project, buildProject, {
    recursive: true,
    filter: filename => {
      const top = relative(project, filename).split(sep)[0];
      return !['node_modules', 'outputs', '.git'].includes(top) && !top.startsWith('.env');
    },
  });
  const dependencies = process.env.CMS_TEST_NODE_MODULES || resolve(project, 'node_modules');
  assert.ok(existsSync(dependencies), 'Installer les dépendances avant de vérifier le CMS.');
  await symlink(dependencies, resolve(buildProject, 'node_modules'), 'dir');
  for (const directory of ['public/images/publications', 'github-pages/content/news', 'github-pages/content/photos', 'github-pages/content/albums']) await mkdir(resolve(buildProject, directory), { recursive: true });
  await writeFile(resolve(buildProject, 'github-pages/content/albums/qa-album.json'), json({ title: 'Album de vérification' }));
  await writeFile(resolve(buildProject, 'github-pages/content/albums/qa-empty-album.json'), json({ title: 'Album vide de vérification' }));
  const fixtureImage = '/images/publications/qa-cms-fixture.png';
  await writeFile(resolve(buildProject, 'public', '.' + fixtureImage), png);
  const fixtureNews = { title: 'Actualité de vérification', date: '2026-11-27', excerpt: 'Extrait de vérification.', body: 'Premier paragraphe.\n\nDeuxième paragraphe.', image: fixtureImage, url: 'https://example.org/club', privateNotes: 'fixture-never-published' };
  const newsPath = resolve(buildProject, 'github-pages/content/news/qa-cms-fixture.json');
  await writeFile(newsPath, json(fixtureNews));
  await writeFile(resolve(buildProject, 'github-pages/content/photos/qa-cms-fixture.json'), json({ title: 'Photo de vérification', alt: 'Une image de test', album: '  ALBUM   DE VÉRIFICATION  ', date: '2026-11-27', description: 'Légende de vérification', image: fixtureImage, order: 2, privateNotes: 'fixture-never-published' }));
  const fixtureVideos = [
    { id: 'qa-video-youtube', videoUrl: 'https://youtu.be/A1b2C3d4E5_?si=tracking', expectedUrl: 'https://www.youtube.com/watch?v=A1b2C3d4E5_', image: fixtureImage },
    { id: 'qa-video-vimeo', videoUrl: 'https://player.vimeo.com/video/123456789?h=abc123def4', expectedUrl: 'https://vimeo.com/123456789/abc123def4' },
    { id: 'qa-video-file', videoUrl: 'https://cdn.example.org/video.webm?version=1', expectedUrl: 'https://cdn.example.org/video.webm?version=1' },
    { id: 'qa-video-link', videoUrl: 'https://example.org/video/123', expectedUrl: 'https://example.org/video/123' },
  ];
  for (const video of fixtureVideos) await writeFile(resolve(buildProject, `github-pages/content/photos/${video.id}.json`), json({ title: 'Vidéo fictive de vérification', kind: 'video', videoUrl: video.videoUrl, image: video.image, album: 'Album de vérification', date: '2026-11-27', description: 'Légende de vidéo fictive.', privateNotes: 'fixture-never-published' }));
  const legacyNewsPath = resolve(buildProject, 'github-pages/content/public-club.json');
  const legacyNews = JSON.parse(await readFile(legacyNewsPath, 'utf8'));
  legacyNews.news.push({ ...fixtureNews, id: 'qa-legacy-fixture', title: 'Publication antérieure conservée' });
  await writeFile(legacyNewsPath, json(legacyNews));
  const legacyPhotosPath = resolve(buildProject, 'github-pages/content/public-media.json');
  const legacyPhotos = JSON.parse(await readFile(legacyPhotosPath, 'utf8'));
  legacyPhotos.photos.push({ id: 'qa-legacy-fixture', title: 'Photo antérieure conservée', album: 'album  de vérification', published: true, secureUrl: 'https://res.cloudinary.com/example/image/upload/v1/hippocampes-du-robec/01234567-abcd.jpg', width: 1200, height: 800 });
  legacyPhotos.photos.push({ id: 'qa-legacy-video', kind: 'video', videoUrl: 'https://cdn.example.org/archive.mp4', title: 'Vidéo externe fictive antérieure', published: true });
  await writeFile(legacyPhotosPath, json(legacyPhotos));
  const teamPath = resolve(buildProject, 'github-pages/content/team.json');
  const teamFixture = { version: 1, members: [
    { name: 'Camille Exemple', roles: ['Présidence', 'Encadrement'] },
    { name: 'Alex Fictif', roles: ['Trésorerie'] },
  ] };
  await writeFile(teamPath, json(teamFixture));
  run(buildProject, 'scripts/build-github-pages.mjs');
  run(buildProject, 'scripts/check-github-pages.mjs');
  const published = resolve(buildProject, 'outputs/hippocampes-github-pages/www');
  const newsFeed = JSON.parse(await readFile(resolve(published, 'content/public-club.json'), 'utf8'));
  const photoFeed = JSON.parse(await readFile(resolve(published, 'content/public-media.json'), 'utf8'));
  const adminContent = JSON.parse(await readFile(resolve(published, 'content/admin-content.json'), 'utf8'));
  const teamFeed = JSON.parse(await readFile(resolve(published, 'content/public-team.json'), 'utf8'));
  assert.deepEqual(teamFeed, teamFixture, 'The public team contains exactly the ordered display names and role labels.');
  assert.deepEqual(adminContent.team, teamFixture, 'The admin public mirror cannot expose any additional member fields.');
  assert.ok(adminContent.fileShas['github-pages/content/team.json'], 'The public team source must have a conflict-protection SHA.');
  assert.equal(adminContent.albums.find(album => album.id === 'qa-empty-album').data.title, 'Album vide de vérification', 'An empty album must survive the admin fallback snapshot.');
  assert.ok(!photoFeed.photos.some(photo => photo.album === 'Album vide de vérification'), 'An empty album must not fabricate a public media card.');
  assert.equal(adminContent.photos.find(photo => photo.id === 'qa-cms-fixture').data.album, '  ALBUM   DE VÉRIFICATION  ', 'Building must not rewrite source media metadata.');
  const article = newsFeed.news.find(item => item.id === 'qa-cms-fixture');
  const photo = photoFeed.photos.find(item => item.id === 'qa-cms-fixture');
  assert.equal(article.body, fixtureNews.body);
  assert.equal(article.image, fixtureImage);
  assert.equal(photo.caption, 'Légende de vérification');
  assert.equal(photo.album, 'Album de vérification', 'Public gallery uses the catalogue spelling.');
  assert.equal(photo.secureUrl, fixtureImage);
  assert.equal(photo.width, 1);
  assert.equal(photo.height, 1);
  assert.equal(photo.bytes, png.length);
  assert.equal(photo.publicId, 'local/qa-cms-fixture');
  assert.equal(photo.published, true);
  assert.equal(photo.kind, 'photo'); assert.equal(photo.videoUrl, '');
  for (const video of fixtureVideos) {
    const publishedVideo = photoFeed.photos.find(item => item.id === video.id);
    assert.equal(publishedVideo.kind, 'video'); assert.equal(publishedVideo.videoUrl, video.expectedUrl);
    assert.equal(publishedVideo.secureUrl, video.image || '');
    assert.ok(!('privateNotes' in publishedVideo));
    if (!video.image) { assert.equal(publishedVideo.width, 0); assert.equal(publishedVideo.height, 0); assert.equal(publishedVideo.format, ''); }
  }
  const legacyVideo = photoFeed.photos.find(item => item.id === 'qa-legacy-video');
  assert.equal(legacyVideo.kind, 'video'); assert.equal(legacyVideo.videoUrl, 'https://cdn.example.org/archive.mp4');
  assert.ok(newsFeed.news.some(item => item.id === 'qa-legacy-fixture'));
  assert.equal(photoFeed.photos.find(item => item.id === 'qa-legacy-fixture').album, 'Album de vérification', 'Legacy media retains its identity and resolves to the same album.');
  assert.ok(!('privateNotes' in article) && !('privateNotes' in photo));
  assert.ok(existsSync(resolve(published, 'actualites/qa-cms-fixture/index.html')));
  assert.ok(existsSync(resolve(published, 'photos-videos/index.html')));
  assert.deepEqual(await readFile(resolve(published, '.' + fixtureImage)), png);

  await writeFile(teamPath, json({ ...teamFixture, members: [{ ...teamFixture.members[0], email: 'private-fixture@example.invalid' }] }));
  assert.match(run(buildProject, 'scripts/build-github-pages.mjs', false), /informations qui ne sont pas publiques/);
  assert.deepEqual(JSON.parse(await readFile(resolve(published, 'content/public-team.json'), 'utf8')), teamFixture, 'Rejected private fields cannot replace the last valid publication.');
  await writeFile(teamPath, json(teamFixture));

  const videoPath = resolve(buildProject, 'github-pages/content/photos/qa-video-link.json');
  for (const videoUrl of ['javascript:alert(1)', 'http://example.org/video.mp4', 'https://localhost/video.mp4']) {
    await writeFile(videoPath, json({ title: 'Vidéo invalide fictive', kind: 'video', videoUrl }));
    await assert.rejects(() => readCmsCollection(buildProject, 'photos'), /HTTPS/);
  }
  assert.match(run(buildProject, 'scripts/build-github-pages.mjs', false), /HTTPS/);
  await rm(videoPath);
  const localVideoPath = resolve(buildProject, 'public/media/archive/qa-video.mp4');
  await writeFile(localVideoPath, Buffer.from('fichier vidéo fictif'));
  assert.match(run(buildProject, 'scripts/build-github-pages.mjs', false), /vidéos doivent être hébergées ailleurs/);
  await rm(localVideoPath);

  await writeFile(newsPath, json({ ...fixtureNews, image: 'javascript:alert(1)' }));
  assert.match(run(buildProject, 'scripts/build-github-pages.mjs', false), /URL HTTPS/);
  await writeFile(newsPath, json({ ...fixtureNews, date: '2026-02-30' }));
  assert.match(run(buildProject, 'scripts/build-github-pages.mjs', false), /date de calendrier invalide/);
  console.log(JSON.stringify({ ok: true, checks: ['CMS images auto-published without Cloudinary', 'image type/size/path/symlink rejection', 'stable IDs from filenames', 'empty albums retained in admin without fabricated public media', 'canonical album names without changing source media', 'duplicate album names and unknown metadata rejected', 'public-only news/media feed projection', 'ordered public team and admin mirror without private fields', 'invalid team projection leaves the prior publication intact', 'YouTube/Vimeo/file/link videos with optional covers', 'legacy photos and external videos preserved', 'gallery route, canonical and sitemap', 'local video files and unsafe URLs rejected', 'impossible date rejection'], fixturesPersisted: false }));
} finally {
  await rm(temporary, { recursive: true, force: true });
}
