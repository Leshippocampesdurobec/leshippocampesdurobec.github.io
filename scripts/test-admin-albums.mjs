import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ADMIN_REPOSITORY, ADMIN_PRIVATE_REPOSITORY, ADMIN_SETTINGS_PATH, GitHubAdminClient, adminAlbumKey, contentPath, getAdminAlbums, validateAdminAlbum, validateAdminPhoto } from '../lib/github-admin.ts';

// Stateful fake GitHub: exercise the real client through save and reload, using
// fictional album/media records. No credentials, browser or network are used.
const token = 'github_pat_' + 'albumtestonly'.repeat(6);
const repositoryPath = `/repos/${ADMIN_REPOSITORY}`;
const settings = JSON.parse(await readFile(new URL('../github-pages/content/site-settings.json', import.meta.url), 'utf8'));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1cAAAAASUVORK5CYII=', 'base64');
const imagePath = 'public/images/publications/album-fictif.png';
const albumPath = contentPath('albums', 'sortie-fictive');
const photoPath = contentPath('photos', 'photo-fictive');
const videoPath = contentPath('photos', 'video-fictive');
const photo = validateAdminPhoto({ title: 'Photo fictive', image: imagePath.slice(6), alt: 'Image de test', album: 'Sortie fictive', description: 'Légende conservée', date: '2026-01-01', order: 4 });
const video = validateAdminPhoto({ title: 'Vidéo fictive', kind: 'video', videoUrl: 'https://youtu.be/A1b2C3d4E5_', image: '', album: ' sortie   FICTIVE ', order: 5 });
const jsonChange = (path, data) => ({ path, content: JSON.stringify(data) });
const validationError = error => error?.code === 'validation';
const conflictError = error => error?.code === 'conflict';

function backend(records = {}, { privateAccess = true, raceOnPublish = false } = {}) {
  const calls = [], blobs = new Map(), trees = new Map(), commits = new Map();
  let serial = 1, head;
  const nextSha = () => (serial++).toString(16).padStart(40, '0');
  function blob(value) {
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value));
    const sha = createHash('sha1').update(bytes).digest('hex');
    blobs.set(sha, bytes); return sha;
  }
  function commitTree(files, parent) {
    const tree = nextSha(), sha = nextSha();
    trees.set(tree, new Map(files)); commits.set(sha, { tree, parents: parent ? [parent] : [] }); return sha;
  }
  const initial = new Map([[ADMIN_SETTINGS_PATH, blob(settings)], [imagePath, blob(png)]]);
  for (const path of [settings.season.calendarImage, ...settings.featuredNews.map(item => item.image)]) if (path.startsWith('/')) initial.set('public' + path, blob(png));
  for (const [path, data] of Object.entries(records)) initial.set(path, blob(data));
  head = commitTree(initial);
  const liveFiles = () => trees.get(commits.get(head).tree);
  const reply = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
  function externalWrite(path, data) {
    const files = new Map(liveFiles());
    if (data === null) files.delete(path); else files.set(path, blob(data));
    head = commitTree(files, head);
  }
  const fetcher = async (url, options) => {
    assert.equal(new URL(url).origin, 'https://api.github.com');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    const path = new URL(url).pathname, method = options.method;
    const body = options.body ? JSON.parse(options.body) : undefined;
    if (method !== 'GET') assert.equal(calls.at(-1)?.path, `/repos/${ADMIN_PRIVATE_REPOSITORY}`, 'Album writes retain the fresh check on both club repositories.');
    calls.push({ method, path, body });
    if (path === '/user') return reply({ login: ADMIN_REPOSITORY.split('/')[0] });
    if (path === repositoryPath) return reply({ full_name: ADMIN_REPOSITORY, private: false, visibility: 'public', has_pages: true, archived: false, disabled: false, permissions: { push: true } });
    if (path === `/repos/${ADMIN_PRIVATE_REPOSITORY}`) return reply({ full_name: ADMIN_PRIVATE_REPOSITORY, private: true, visibility: 'private', has_pages: false, archived: false, disabled: false, permissions: { push: privateAccess } });
    assert.ok(path.startsWith(repositoryPath + '/'), 'Public album operations must never read private member files.');
    const relative = path.slice(repositoryPath.length), id = relative.split('/').at(-1);
    if (method === 'GET' && relative === '/git/ref/heads/main') return reply({ object: { sha: head } });
    if (method === 'GET' && relative.startsWith('/git/commits/')) return reply({ tree: { sha: commits.get(id).tree } });
    if (method === 'GET' && relative.startsWith('/git/trees/')) return reply({ truncated: false, tree: [...trees.get(id)].map(([path, sha]) => ({ path, sha, type: 'blob', mode: '100644', size: blobs.get(sha).byteLength })) });
    if (method === 'GET' && relative.startsWith('/git/blobs/')) return reply({ encoding: 'base64', size: blobs.get(id).byteLength, content: blobs.get(id).toString('base64') });
    if (method === 'POST' && relative === '/git/trees') {
      assert.ok(trees.has(body.base_tree));
      const files = new Map(trees.get(body.base_tree));
      for (const entry of body.tree) {
        assert.equal(entry.mode, '100644'); assert.equal(entry.type, 'blob');
        if (entry.sha === null) files.delete(entry.path);
        else files.set(entry.path, entry.sha || blob(Buffer.from(entry.content)));
      }
      const sha = nextSha(); trees.set(sha, files); return reply({ sha }, 201);
    }
    if (method === 'POST' && relative === '/git/commits') {
      assert.ok(trees.has(body.tree));
      const sha = nextSha(); commits.set(sha, { tree: body.tree, parents: body.parents }); return reply({ sha }, 201);
    }
    if (method === 'PATCH' && relative === '/git/refs/heads/main') {
      assert.equal(body.force, false, 'An album update must never overwrite a racing update.');
      if (raceOnPublish) { raceOnPublish = false; externalWrite('README-race.txt', 'Unrelated concurrent update'); }
      if (commits.get(body.sha).parents[0] !== head) return reply({ message: 'Non-fast-forward' }, 422);
      head = body.sha; return reply({ object: { sha: head } });
    }
    throw new Error(`Unexpected mocked request: ${method} ${relative}`);
  };
  return {
    fetcher, calls, externalWrite, writes: () => calls.filter(call => call.method !== 'GET'),
    files: () => new Map(liveFiles()), head: () => head, tree: () => commits.get(head).tree,
    read: path => blobs.get(liveFiles().get(path)),
  };
}

assert.deepEqual(validateAdminAlbum({ title: '  Sortie à Conflans  ' }), { title: 'Sortie à Conflans' });
for (const value of [{ title: ' ' }, { title: 'x'.repeat(161) }, { title: 'Album', privateNotes: 'This field must not be published' }]) assert.throws(() => validateAdminAlbum(value), validationError);
assert.equal(adminAlbumKey('  Sortie   À CONFLANS '), adminAlbumKey('sortie à Conflans'));
assert.equal(contentPath('albums', 'album-fictif'), 'github-pages/content/albums/album-fictif.json');
for (const id of ['../settings', 'folder/album', '..']) assert.throws(() => contentPath('albums', id), validationError);

{
  const api = backend(), client = new GitHubAdminClient(token, api.fetcher), before = await client.load();
  assert.deepEqual(before.albums, []);
  assert.deepEqual(getAdminAlbums(before), []);
  await client.commit([jsonChange(albumPath, { title: '  Sortie fictive  ' })], 'Créer un album fictif vide', before);
  assert.equal(api.writes().filter(call => call.method === 'PATCH').length, 1);
  assert.equal(api.writes().filter(call => call.path.endsWith('/git/trees')).length, 1);
  assert.deepEqual(JSON.parse(api.read(albumPath)), { title: 'Sortie fictive' });
  client.destroy();
  const reconnected = new GitHubAdminClient(token, api.fetcher), after = await reconnected.load();
  assert.equal(after.albums.length, 1, 'An empty album must survive a new admin session.');
  const [album] = getAdminAlbums(after);
  assert.equal(album.title, 'Sortie fictive'); assert.equal(album.record.path, albumPath); assert.deepEqual(album.photos, []);
  assert.deepEqual(after.photos, [], 'Creating an album must not invent a gallery image.');
  assert.deepEqual(api.read(imagePath), png); reconnected.destroy();
}

{
  const unclassifiedPath = contentPath('photos', 'sans-album');
  const api = backend({ [photoPath]: photo, [videoPath]: video, [unclassifiedPath]: { ...photo, title: 'Sans album fictif', album: '' } });
  const client = new GitHubAdminClient(token, api.fetcher), snapshot = await client.load();
  const groups = getAdminAlbums(snapshot), linked = groups.find(group => adminAlbumKey(group.title) === adminAlbumKey(photo.album));
  assert.equal(groups.length, 2);
  assert.equal(linked.record, undefined); assert.equal(linked.photos.length, 2, 'Legacy spelling variants belong to one album.');
  assert.deepEqual(groups.find(group => group.title === '').photos.map(item => item.path), [unclassifiedPath], 'Unclassified legacy photos remain accessible.');
  assert.deepEqual(getAdminAlbums({ photos: snapshot.photos }), groups, 'Old snapshots without a catalogue remain usable.');
  await client.commit([jsonChange(albumPath, { title: 'SORTIE FICTIVE' })], 'Conserver un album hérité', snapshot);
  const after = await client.load(), adopted = getAdminAlbums(after).find(group => group.record?.path === albumPath);
  assert.equal(adopted.title, 'SORTIE FICTIVE', 'The explicit album title takes precedence.');
  assert.equal(adopted.photos.length, 2); assert.equal(getAdminAlbums(after).length, 2); client.destroy();
}

{
  const api = backend({ [albumPath]: { title: 'Sortie fictive' }, [photoPath]: photo, [videoPath]: video });
  const client = new GitHubAdminClient(token, api.fetcher), before = await client.load(), imageSha = before.fileShas[imagePath];
  const original = JSON.stringify(before), group = getAdminAlbums(before)[0], renamed = 'Nouvelle sortie fictive';
  const unrelatedPath = contentPath('photos', 'autre-album');
  api.externalWrite(unrelatedPath, { ...photo, album: 'Autre sortie', title: 'Autre photo fictive' });
  const liveHead = api.head(), liveTree = api.tree();
  await client.commit([jsonChange(albumPath, { title: renamed }), ...group.photos.map(record => jsonChange(record.path, { ...record.data, album: renamed }))], 'Renommer tout l’album fictif', before);
  const writes = api.writes(), tree = writes.find(call => call.path.endsWith('/git/trees')).body;
  assert.equal(tree.base_tree, liveTree); assert.equal(tree.tree.length, 3);
  assert.deepEqual(writes.find(call => call.path.endsWith('/git/commits')).body.parents, [liveHead]);
  assert.equal(writes.filter(call => call.method === 'PATCH').length, 1, 'Album and all media rename in one branch update.');
  const after = await client.load(), renamedGroup = getAdminAlbums(after).find(group => group.record?.path === albumPath);
  assert.equal(renamedGroup.title, renamed); assert.equal(renamedGroup.photos.length, 2);
  for (const old of group.photos) assert.deepEqual(after.photos.find(item => item.path === old.path).data, { ...old.data, album: renamed });
  assert.ok(after.photos.some(item => item.path === unrelatedPath), 'An unrelated publication must be preserved.');
  assert.equal(after.fileShas[imagePath], imageSha); assert.deepEqual(api.read(imagePath), png);
  assert.equal(JSON.stringify(before), original, 'Saving must not mutate the form snapshot.'); client.destroy();
}

{
  const api = backend({ [photoPath]: photo }), client = new GitHubAdminClient(token, api.fetcher), before = await client.load();
  await client.commit([jsonChange(albumPath, { title: photo.album }), { path: photoPath, content: null }], 'Retirer la dernière photo en conservant l’album', before);
  const after = await client.load();
  assert.equal(after.photos.length, 0); assert.equal(getAdminAlbums(after).length, 1); assert.equal(getAdminAlbums(after)[0].photos.length, 0);
  assert.deepEqual(api.read(imagePath), png, 'Removing a gallery record must retain the reusable image file.');
  await client.commit([{ path: albumPath, content: null }], 'Retirer un album vide', after);
  assert.deepEqual(getAdminAlbums(await client.load()), []); assert.deepEqual(api.read(imagePath), png); client.destroy();
}

{
  const api = backend({ [albumPath]: { title: 'Sortie fictive' }, [photoPath]: photo }), client = new GitHubAdminClient(token, api.fetcher), before = await client.load();
  const duplicate = contentPath('albums', 'doublon-fictif');
  await assert.rejects(() => client.commit([jsonChange(duplicate, { title: ' sortie   FICTIVE ' })], 'Refuser un doublon', before), validationError);
  await assert.rejects(() => client.commit([jsonChange(albumPath, { title: 'Autre nom' })], 'Refuser un renommage incomplet', before), validationError);
  await assert.rejects(() => client.commit([{ path: albumPath, content: null }], 'Refuser la suppression d’un album rempli', before), validationError);
  for (const path of ['github-pages/content/albums/../site-settings.json', 'github-pages/content/albums/nested/album.json', 'club/members.json']) await assert.rejects(() => client.commit([jsonChange(path, { title: 'Fictif' })], 'Refuser un chemin non public', before), validationError);
  assert.equal(api.writes().length, 0, 'Invalid album changes must fail before any publication object is created.'); client.destroy();
}

for (const catalogued of [true, false]) {
  const api = backend({ ...(catalogued ? { [albumPath]: { title: 'Sortie fictive' } } : {}), [photoPath]: photo });
  const client = new GitHubAdminClient(token, api.fetcher), before = await client.load();
  const extraPath = contentPath('photos', 'ajout-concurrent');
  api.externalWrite(extraPath, { ...photo, title: 'Ajout concurrent fictif' });
  const concurrentFiles = api.files();
  await assert.rejects(() => client.commit([jsonChange(albumPath, { title: 'Nouveau nom fictif' }), jsonChange(photoPath, { ...photo, album: 'Nouveau nom fictif' })], 'Renommer depuis une liste périmée', before), conflictError);
  assert.equal(api.writes().length, 0, 'A media added after opening the album must cause a conflict before writes.');
  assert.deepEqual(api.files(), concurrentFiles); client.destroy();
}

for (const catalogued of [true, false]) {
  for (const destinationAddedLater of [false, true]) {
    const destinationPath = contentPath('photos', 'destination-occupee');
    const destinationPhoto = { ...photo, title: 'Média de destination fictif', album: 'Autre sortie' };
    const api = backend({ ...(catalogued ? { [albumPath]: { title: photo.album } } : {}), [photoPath]: photo, ...(!destinationAddedLater ? { [destinationPath]: destinationPhoto } : {}) });
    const client = new GitHubAdminClient(token, api.fetcher), before = await client.load();
    if (destinationAddedLater) api.externalWrite(destinationPath, destinationPhoto);
    const savedFiles = api.files();
    await assert.rejects(() => client.commit([jsonChange(albumPath, { title: ' AUTRE   SORTIE ' }), jsonChange(photoPath, { ...photo, album: 'AUTRE SORTIE' })], 'Refuser une fusion involontaire d’albums', before), error => error?.code === 'validation' || error?.code === 'conflict');
    assert.equal(api.writes().length, 0, 'Renaming into a legacy album must not silently merge its existing media.');
    assert.deepEqual(api.files(), savedFiles); client.destroy();
  }
  const api = backend({ ...(catalogued ? { [albumPath]: { title: photo.album } } : {}), [photoPath]: photo, [videoPath]: video });
  const client = new GitHubAdminClient(token, api.fetcher), before = await client.load();
  await client.commit([jsonChange(albumPath, { title: 'SORTIE FICTIVE' }), ...before.photos.map(record => jsonChange(record.path, { ...record.data, album: 'SORTIE FICTIVE' }))], 'Corriger la casse et les espaces du même album', before);
  const groups = getAdminAlbums(await client.load());
  assert.equal(groups.length, 1); assert.equal(groups[0].title, 'SORTIE FICTIVE'); assert.equal(groups[0].photos.length, 2);
  client.destroy();
}

{
  const destinationPath = contentPath('photos', 'photo-autre-album');
  const destinationAlbumPath = contentPath('albums', 'autre-album');
  const api = backend({ [photoPath]: photo, [destinationPath]: { ...photo, title: 'Autre photo fictive', album: 'Autre sortie' } });
  const client = new GitHubAdminClient(token, api.fetcher), before = await client.load();
  await client.commit([jsonChange(albumPath, { title: photo.album }), jsonChange(destinationAlbumPath, { title: 'Autre sortie' }), jsonChange(photoPath, { ...photo, album: 'Autre sortie' })], 'Déplacer une photo en conservant ses deux albums', before);
  const groups = getAdminAlbums(await client.load());
  assert.equal(groups.length, 2);
  assert.equal(groups.find(group => group.title === photo.album).photos.length, 0, 'An explicit media move preserves the source album.');
  assert.equal(groups.find(group => group.title === 'Autre sortie').photos.length, 2, 'Adopting the destination catalogue must still permit an intentional media move.');
  assert.deepEqual(api.read(imagePath), png); client.destroy();
}

{
  const destinationPath = contentPath('photos', 'destination-photo-non-classee');
  const api = backend({ [photoPath]: { ...photo, album: '' }, [destinationPath]: { ...photo, title: 'Photo déjà classée', album: 'Autre sortie' } });
  const client = new GitHubAdminClient(token, api.fetcher), before = await client.load();
  await client.commit([jsonChange(albumPath, { title: 'Autre sortie' }), jsonChange(photoPath, { ...photo, album: 'Autre sortie' })], 'Classer une photo sans album', before);
  assert.deepEqual(getAdminAlbums(await client.load()).map(group => ({ title: group.title, paths: group.photos.map(record => record.path).sort() })), [{ title: 'Autre sortie', paths: [photoPath, destinationPath].sort() }], 'Assigning an unclassified photo adopts the destination album and retains its existing media.');
  client.destroy();
}

{
  const api = backend({ [albumPath]: { title: 'Sortie fictive' } }), client = new GitHubAdminClient(token, api.fetcher), before = await client.load();
  api.externalWrite(albumPath, { title: 'Album renommé ailleurs' });
  await assert.rejects(() => client.commit([jsonChange(photoPath, photo)], 'Ajouter une photo depuis un ancien formulaire', before), conflictError);
  assert.equal(api.writes().length, 0, 'A stale media form must not recreate the old name after an album rename.');
  assert.equal(api.files().has(photoPath), false); client.destroy();
}

{
  const api = backend({}, { privateAccess: false }), client = new GitHubAdminClient(token, api.fetcher);
  await assert.rejects(() => client.load(), error => error.code === 'permission'); assert.equal(api.writes().length, 0); client.destroy();
}
{
  const api = backend({}, { raceOnPublish: true }), client = new GitHubAdminClient(token, api.fetcher), before = await client.load();
  await assert.rejects(() => client.commit([jsonChange(albumPath, { title: 'Album fictif' })], 'Créer pendant une mise à jour concurrente', before), conflictError);
  assert.equal(api.files().has(albumPath), false, 'An unconfirmed album commit must not become live.');
  assert.ok(api.files().has('README-race.txt')); client.destroy();
}

console.log('Admin albums: persistent empty catalogue, legacy/unclassified compatibility, normalized duplicates, atomic rename, retained images, concurrent edits and permissions passed. Fictional data; no network or browser.');
