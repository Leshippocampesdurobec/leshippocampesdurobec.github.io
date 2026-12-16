import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script, createContext } from 'node:vm';
import ts from 'typescript';
import * as privateClub from '../lib/github-private-club.ts';
import * as githubAdmin from '../lib/github-admin.ts';
import * as teamPublication from '../lib/club-team-publication.ts';
import { emptyClubParticipation } from '../lib/club-participation.ts';

// Test the real provider and retry control. Only React hooks and GitHub clients
// are controlled boundaries; projection and publication coordination stay real.
// All records and credentials below are synthetic. No network or browser is used.
const moduleNames = ['ClubRolesPanel', 'TeamPublicationStatus', 'PrivateClubPanel'];
const compiledModules = new Map(await Promise.all(moduleNames.map(async name => {
  const source = await readFile(new URL('../app/admin/' + name + '.tsx', import.meta.url), 'utf8');
  return [name, ts.transpileModule(source, {
    fileName: name + '.tsx',
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText];
})));

const clone = value => JSON.parse(JSON.stringify(value));
const sha = value => value.toString(16).padStart(40, '0');
const id = value => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const memberPath = privateClub.PRIVATE_CLUB_MEMBERS_PATH;
const rolesPath = privateClub.PRIVATE_CLUB_ROLES_PATH;
let current;
let scenario;
let networkCalls = 0;
const unavailable = () => { networkCalls++; throw new Error('Network and persistent storage are forbidden in the provider test.'); };

function deferred() {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
}
function gate() { return { entered: deferred(), release: deferred() }; }
async function bounded(promise, message) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), 2000); })]); }
  finally { clearTimeout(timer); }
}
const settled = () => new Promise(resolve => setImmediate(resolve));

function snapshot({ revision = 1, memberVersion = 1, roleVersion = 1, firstName = 'Aline', roleName = 'Présidence fictive' } = {}) {
  const role = privateClub.validatePrivateRole({ id: id(100), name: roleName, order: 0 });
  const member = privateClub.validatePrivateMember({
    id: id(1), firstName, lastName: 'Fictive', email: 'private-member@example.invalid',
    phone: '00 00 00 00 00', notes: 'Private synthetic note, never public.', roleIds: [role.id],
  });
  return {
    headSha: sha(revision), treeSha: sha(1000 + revision), members: [member], roles: [role],
    documents: [], diplomas: [], calendarEvents: [], participation: emptyClubParticipation(),
    fileShas: { [memberPath]: sha(2000 + memberVersion), [rolesPath]: sha(3000 + roleVersion) },
  };
}

class ControlledPrivateClient {
  constructor(token) {
    assert.equal(token, 'synthetic-provider-test-token');
    this.backend = scenario; this.destroyed = false;
    this.backend.clients.push(this);
  }
  async connect() { return { login: 'synthetic-club-administrator' }; }
  async load() {
    assert.equal(this.destroyed, false, 'A destroyed private client must not start another read.');
    this.backend.loads++;
    const result = clone(this.backend.snapshot);
    const pause = this.backend.nextLoadGate; this.backend.nextLoadGate = null;
    if (pause) { pause.entered.resolve(); await pause.release.promise; }
    // A response already in flight can arrive after logout. The provider must
    // discard it even if the request boundary returns successfully.
    return result;
  }
  async assertTeamSourceCurrent(source) {
    assert.equal(this.destroyed, false, 'No source check may start after logout.');
    this.backend.guards++;
    if ([memberPath, rolesPath].some(path => source.fileShas[path] !== this.backend.snapshot.fileShas[path])) {
      throw new privateClub.PrivateClubError('conflict', 'Synthetic source changed.');
    }
  }
  async replace(next) {
    assert.equal(this.destroyed, false, 'A destroyed private client must not mutate a register.');
    this.backend.privateWrites++;
    this.backend.snapshot = clone(next);
    return { sha: next.headSha, url: 'https://example.invalid/private-commit' };
  }
  destroy() { this.destroyed = true; }
}

function makeScenario(initial) {
  const backend = {
    snapshot: clone(initial), team: teamPublication.projectPublicTeam(initial), clients: [],
    loads: 0, guards: 0, privateWrites: 0, publicationCalls: [], publicWrites: [],
    nextLoadGate: null, nextPublishGate: null, publicationError: null,
  };
  backend.publisher = {
    async publishTeam(team, guard) {
      backend.publicationCalls.push(clone(team));
      await guard();
      const pause = backend.nextPublishGate; backend.nextPublishGate = null;
      if (pause) { pause.entered.resolve(); await pause.release.promise; }
      await guard();
      if (backend.publicationError) throw backend.publicationError;
      const changed = !teamPublication.samePublicTeam(team, backend.team);
      if (changed) { backend.team = clone(team); backend.publicWrites.push(clone(team)); }
      return { changed, team: clone(team), sha: sha(9000 + backend.publicWrites.length), url: 'https://example.invalid/public-commit' };
    },
  };
  return backend;
}

const react = {
  createContext: () => ({ Provider: Symbol('PrivateClubContext.Provider') }),
  useContext: () => current.context,
  useState(initial) {
    const app = current, index = app.cursor++;
    app.slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
    return [app.slots[index].value, next => {
      assert.equal(app.unmounted, false, 'A late provider result must not update an unmounted tree.');
      app.stateWrites++;
      const value = typeof next === 'function' ? next(app.slots[index].value) : next;
      if (!Object.is(value, app.slots[index].value)) { app.slots[index].value = value; app.dirty = true; }
    }];
  },
  useRef(initial) { return current.slots[current.cursor++] ??= { current: initial }; },
  useMemo(callback, dependencies) {
    const app = current, index = app.cursor++, previous = app.slots[index];
    if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) app.slots[index] = { value: callback(), dependencies };
    return app.slots[index].value;
  },
  useEffect(callback, dependencies) {
    const app = current, index = app.cursor++, previous = app.slots[index];
    if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
      app.slots[index] = { dependencies };
      app.effects.push(() => { previous?.cleanup?.(); app.slots[index].cleanup = callback(); });
    }
  },
};
const jsx = (type, props, key) => ({ type, props: props || {}, key });
const moduleExports = new Map(moduleNames.map(name => [name, {}]));
const sandbox = createContext({
  Error, fetch: unavailable, localStorage: { setItem: unavailable }, sessionStorage: { setItem: unavailable },
  window: { addEventListener() {}, removeEventListener() {} },
  require(name) {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: Symbol('Fragment') };
    if (name === 'lucide-react') return new Proxy({}, { get: (_, property) => String(property) });
    if (name === '../../lib/github-private-club') return { ...privateClub, GitHubPrivateClubClient: ControlledPrivateClient };
    if (name === '../../lib/github-admin') return githubAdmin;
    if (name === '../../lib/calendar-access') return { isMemberCalendarConfigured: () => false };
    if (name === '../../lib/club-team-publication') return teamPublication;
    if (name === '../../lib/site-delivery') return { siteUrl: path => path };
    if (name.startsWith('./') && moduleExports.has(name.slice(2))) return moduleExports.get(name.slice(2));
    if (name.endsWith('.css')) return {};
    throw new Error(`Unexpected dependency: ${name}`);
  },
});
for (const name of moduleNames) {
  new Script('(function (exports) {\n' + compiledModules.get(name) + '\n})', { filename: name + '-provider-test.cjs' }).runInContext(sandbox)(moduleExports.get(name));
}

function render(component, props = {}, context = null) {
  const app = { cursor: 0, slots: [], effects: [], dirty: true, unmounted: false, stateWrites: 0, props, context, tree: null };
  app.flush = () => {
    for (let count = 0; app.dirty; count++) {
      assert.ok(count < 15, 'Unexpected provider render loop.');
      current = app; app.cursor = 0; app.dirty = false; app.tree = component(app.props);
      while (app.effects.length) app.effects.shift()();
    }
    return app.tree;
  };
  app.value = () => app.flush().props.value;
  app.updateContext = next => { app.context = next; app.dirty = true; return app.flush(); };
  app.unmount = () => { for (const slot of app.slots) slot?.cleanup?.(); app.unmounted = true; };
  app.flush(); return app;
}
function* elements(value) {
  if (Array.isArray(value)) { for (const child of value) yield* elements(child); }
  else if (value && typeof value === 'object' && 'type' in value) { yield value; yield* elements(value.props.children); }
}
function text(value) {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(text).join('');
  return value && typeof value === 'object' ? text(value.props?.children) : '';
}
function one(tree, predicate) {
  const found = [...elements(tree)].filter(predicate);
  assert.equal(found.length, 1, 'Expected exactly one publication control.');
  return found[0];
}
async function connected(initial) {
  scenario = makeScenario(initial);
  const backend = scenario;
  const app = render(moduleExports.get('PrivateClubPanel').PrivateClubProvider, { children: 'synthetic child' });
  await app.value().connect('synthetic-provider-test-token');
  app.value().bindTeamPublisher(backend.publisher, clone(backend.team));
  assert.equal(app.value().connected, true);
  assert.equal(app.value().teamPublication.state, 'published');
  return { app, backend };
}

const originalFetch = globalThis.fetch;
globalThis.fetch = unavailable;
try {
  // A loaded public cache must not prevent a publication after either source
  // register changes, even when the new projection equals that older cache.
  for (const source of ['roles', 'members']) {
    const x = snapshot();
    const y = snapshot({ revision: 2, ...(source === 'roles' ? { roleVersion: 2, roleName: 'Secrétariat fictif' } : { memberVersion: 2, firstName: 'Brune' }) });
    const restoredX = snapshot({ revision: 3, ...(source === 'roles' ? { roleVersion: 3 } : { memberVersion: 3 }) });
    const { app, backend } = await connected(x);
    backend.snapshot = clone(y); backend.team = teamPublication.projectPublicTeam(y); // Administrator B.
    assert.equal(await app.value().reload(), true);
    assert.equal(app.value().snapshot.headSha, y.headSha);
    assert.equal(app.value().teamPublication.state, 'pending');
    assert.equal(backend.publicationCalls.length, 0, 'Reloading private data does not silently publish it.');
    assert.equal(await app.value().run(client => client.replace(restoredX), 'Fiche fictive enregistrée.'), true);
    assert.equal(backend.publicationCalls.length, 1, `${source} changed: the publisher must be called despite an equal cached projection.`);
    assert.deepEqual(backend.team, teamPublication.projectPublicTeam(x));
    assert.equal(backend.publicWrites.length, 1);
    assert.equal(app.value().snapshot.headSha, restoredX.headSha);
    assert.equal(app.value().teamPublication.state, 'published');
    assert.equal(app.value().busy, false);
    app.unmount();
  }

  // A public-network failure must preserve the confirmed private save. Clicking
  // the real retry button must reload the latest registers, not the failed draft.
  {
    const x = snapshot(), y = snapshot({ revision: 2, roleVersion: 2, roleName: 'Secrétariat fictif' });
    const z = snapshot({ revision: 3, roleVersion: 3, roleName: 'Matériel fictif' });
    const { app, backend } = await connected(x);
    backend.publicationError = new githubAdmin.GitHubAdminError('network', 'Incident réseau fictif.');
    assert.equal(await app.value().run(client => client.replace(y), 'Fiche fictive enregistrée.'), true, 'A confirmed private save stays successful when public publication is temporarily unavailable.');
    assert.equal(backend.privateWrites, 1);
    assert.equal(app.value().snapshot.headSha, y.headSha);
    assert.equal(app.value().connected, true);
    assert.equal(app.value().teamPublication.state, 'error');
    assert.match(app.value().teamPublication.message, /fiches sont enregistrées/);
    assert.deepEqual(backend.team, teamPublication.projectPublicTeam(x));
    assert.equal(app.value().busy, false);
    const banner = render(moduleExports.get('TeamPublicationStatus').default, {}, app.value());
    const retry = one(banner.tree, element => element.type === 'button' && text(element) === 'Réessayer la publication');
    assert.equal(retry.props.disabled, false);
    backend.snapshot = clone(z); backend.publicationError = null;
    const previousLoads = backend.loads;
    retry.props.onClick();
    await settled();
    assert.equal(backend.loads, previousLoads + 1, 'Retry must read the latest private registers.');
    assert.deepEqual(backend.team, teamPublication.projectPublicTeam(z));
    assert.equal(app.value().snapshot.headSha, z.headSha);
    assert.equal(app.value().teamPublication.state, 'published');
    assert.equal(app.value().busy, false);
    banner.updateContext(app.value());
    assert.equal([...elements(banner.tree)].some(element => element.type === 'button'), false, 'A completed publication no longer offers the error retry action.');
    banner.unmount(); app.unmount();
  }

  // Public repository access revocation invalidates the combined administration
  // session, rather than leaving private records visible in a partial session.
  for (const code of ['permission', 'authentication', 'not-found']) {
    const { app, backend } = await connected(snapshot());
    const next = snapshot({ revision: 2, roleVersion: 2, roleName: 'Rôle modifié fictif' });
    backend.publicationError = new githubAdmin.GitHubAdminError(code, 'Accès public fictif refusé : ' + code);
    assert.equal(await app.value().run(client => client.replace(next), 'Fiche fictive enregistrée.'), false);
    const after = app.value();
    assert.equal(after.connected, false); assert.equal(after.snapshot, null); assert.equal(after.identity, '');
    assert.equal(after.busy, false); assert.equal(after.teamPublication.state, 'idle');
    assert.match(after.error, /Accès public fictif refusé/);
    assert.equal(backend.clients[0].destroyed, true);
    assert.equal(backend.privateWrites, 1, 'The already confirmed private save must not be rolled back or lost.');
    assert.equal(backend.publicWrites.length, 0);
    assert.equal(await after.publishTeam(), false, 'Revoked credentials cannot start another publication.');
    app.unmount();
  }

  // A late private read must not repopulate the context or start a public write
  // after logout. The other case pauses publication before its final guard.
  for (const phase of ['private-read', 'public-write']) {
    const { app, backend } = await connected(snapshot());
    backend.snapshot = snapshot({ revision: 2, roleVersion: 2, roleName: 'Après connexion fictive' });
    const pause = gate();
    if (phase === 'private-read') backend.nextLoadGate = pause;
    else backend.nextPublishGate = pause;
    const pending = app.value().publishTeam();
    await bounded(pause.entered.promise, 'Expected the synthetic ' + phase + ' pause.');
    assert.equal(app.value().busy, true);
    app.value().disconnect();
    const afterLogout = clone({ connected: app.value().connected, snapshot: app.value().snapshot, identity: app.value().identity, busy: app.value().busy, teamPublication: app.value().teamPublication });
    const writesAfterLogout = app.stateWrites;
    pause.release.resolve();
    assert.equal(await bounded(pending, 'Publication did not stop after logout.'), false);
    assert.equal(app.stateWrites, writesAfterLogout, 'Late results must not write provider state after logout.');
    assert.deepEqual(clone({ connected: app.value().connected, snapshot: app.value().snapshot, identity: app.value().identity, busy: app.value().busy, teamPublication: app.value().teamPublication }), afterLogout);
    assert.equal(app.value().connected, false); assert.equal(app.value().snapshot, null); assert.equal(app.value().busy, false);
    assert.equal(backend.clients[0].destroyed, true);
    assert.equal(backend.privateWrites, 0); assert.equal(backend.publicWrites.length, 0, 'Logout before the final guard must prevent publication.');
    assert.equal(backend.publicationCalls.length, phase === 'private-read' ? 0 : 1);
    app.unmount();
  }
  assert.equal(networkCalls, 0);
  console.log('Team publication provider: stale public cache after private reload, role/member source changes, private-save/public-network failure, real retry with fresh registers, public permission revocation and logout during reads/publication passed. Fictional data; no network, browser or persistent storage.');
} finally {
  globalThis.fetch = originalFetch;
}
