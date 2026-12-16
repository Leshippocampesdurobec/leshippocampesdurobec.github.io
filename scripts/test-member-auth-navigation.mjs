import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { Script, createContext } from 'node:vm';
import ts from 'typescript';

// Execute the actual browser bootstrap and its Auth handlers with controlled DOM
// and hook boundaries. No accounts, browser sessions, requests or real tokens are
// used. The existing member provider is a marker: these checks verify when the
// bootstrap includes or excludes it, not React's internal reconciliation.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/calendar-access.ts') && specifier === './club-participation') {
      return next('./club-participation.ts', context);
    }
    return next(specifier, context);
  },
});
const originalFetch = globalThis.fetch;
let networkCalls = 0;
globalThis.fetch = async () => { networkCalls++; throw new Error('Network is forbidden in this navigation test.'); };

try {
  const { parseMemberAuthReturn } = await import('../lib/member-account-auth.ts');
  const source = await readFile(new URL('../github-pages/client/main.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    fileName: 'main.tsx',
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const origin = 'https://leshippocampesdurobec.github.io';
  const membersUrl = `${origin}/membres/`;
  const syntheticHash = 'a'.repeat(64);
  const invitationUrl = `${membersUrl}#type=invite&token_hash=${syntheticHash}`;
  const recoveryUrl = `${membersUrl}#type=recovery&token_hash=${'b'.repeat(64)}`;

  class BrowserEvent {
    constructor(type, options = {}) { this.type = type; this.cancelable = !!options.cancelable; Object.assign(this, options); }
    defaultPrevented = false;
    immediateStopped = false;
    preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
    stopImmediatePropagation() { this.immediateStopped = true; }
  }
  class Anchor {
    constructor(href, attributes = {}) { this.href = href; this.attributes = attributes; this.target = attributes.target || ''; }
    closest(selector) { return selector === 'a[href]' ? this : null; }
    hasAttribute(name) { return Object.hasOwn(this.attributes, name); }
    relList = { contains: name => String(this.attributes.rel || '').split(/\s+/).includes(name) };
  }
  function eventSurface() {
    const listeners = new Map();
    return {
      addEventListener(type, handler, options) {
        const capture = typeof options === 'boolean' ? options : !!options?.capture;
        const entries = listeners.get(type) || [];
        if (!entries.some(entry => entry.handler === handler && entry.capture === capture)) entries.push({ handler, capture });
        listeners.set(type, entries);
      },
      removeEventListener(type, handler, options) {
        const capture = typeof options === 'boolean' ? options : !!options?.capture;
        listeners.set(type, (listeners.get(type) || []).filter(entry => entry.handler !== handler || entry.capture !== capture));
      },
      dispatchEvent(event) {
        const entries = [...(listeners.get(event.type) || [])].sort((a, b) => Number(b.capture) - Number(a.capture));
        for (const { handler } of entries) { handler(event); if (event.immediateStopped) break; }
        return !event.defaultPrevented;
      },
      listenerCount() { return [...listeners.values()].reduce((total, entries) => total + entries.length, 0); },
    };
  }

  function boot(url) {
    let location = new URL(url);
    let cursor = 0;
    let tree;
    let rootElement;
    let dirty = false;
    const slots = [];
    const effects = [];
    const historyWrites = [];
    const rootLocations = [];
    const provider = () => {};
    const setup = () => {};
    const history = {
      state: { prior: 'synthetic navigation state' }, scrollRestoration: 'auto',
      replaceState(data, unused, next) {
        if (next != null) location = new URL(String(next), location);
        this.state = data;
        historyWrites.push({ operation: 'replace', url: location.href, data });
      },
      pushState(data, unused, next) {
        if (next != null) location = new URL(String(next), location);
        this.state = data;
        historyWrites.push({ operation: 'push', url: location.href, data });
      },
    };
    const window = {
      ...eventSurface(), history, scrollX: 0, scrollY: 0,
      get location() { return location; },
      confirm: () => true,
    };
    const document = {
      ...eventSurface(),
      getElementById: id => id === 'root' ? {} : null,
      body: { classList: { add() {} } },
      documentElement: { style: { setProperty() {} } },
    };
    const hookRuntime = {
      useRef(initial) { const i = cursor++; if (!slots[i]) slots[i] = { current: initial }; return slots[i]; },
      useState(initial) {
        const i = cursor++;
        if (!slots[i]) slots[i] = { value: typeof initial === 'function' ? initial() : initial };
        return [slots[i].value, next => { slots[i].value = typeof next === 'function' ? next(slots[i].value) : next; dirty = true; }];
      },
      useLayoutEffect(callback, dependencies) {
        const i = cursor++;
        if (!slots[i] || !dependencies || dependencies.some((value, index) => !Object.is(value, slots[i].dependencies[index]))) {
          const previous = slots[i];
          slots[i] = { dependencies };
          effects.push(() => { previous?.cleanup?.(); slots[i].cleanup = callback(); });
        }
      },
    };
    hookRuntime.useEffect = hookRuntime.useLayoutEffect;
    function render() {
      cursor = 0; dirty = false;
      tree = rootElement.type(rootElement.props);
      while (effects.length) effects.shift()();
    }
    function flush() { for (let count = 0; dirty; count++) { assert.ok(count < 10, 'Unexpected render loop.'); render(); } return tree; }
    function jsx(type, props, key = null) { return { type, props: props || {}, key }; }
    const require = specifier => {
      if (specifier === 'react') return hookRuntime;
      if (specifier === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: Symbol('Fragment') };
      if (specifier === 'react-dom/client') return { createRoot() {
        rootLocations.push(location.href);
        return { render(element) { rootElement = element; render(); } };
      } };
      if (specifier === '../../lib/member-account-auth') return { parseMemberAuthReturn };
      if (specifier === '../../lib/site-delivery') return { mediaUrl: value => value, siteUrl: value => value };
      if (specifier.endsWith('.css')) return {};
      if (specifier.endsWith('/MemberSessionProvider')) return { MemberSessionProvider: provider };
      if (specifier.endsWith('/MemberAccountSetup')) return { __esModule: true, default: setup };
      if (specifier.endsWith('/ClubPages')) return { ClubPage: () => {}, ActivitiesPage: () => {} };
      if (specifier.startsWith('../../app/')) return { __esModule: true, default: () => {} };
      throw new Error(`Unexpected bootstrap dependency: ${specifier}`);
    };
    new Script(compiled, { filename: 'main.navigation-under-test.cjs' }).runInContext(createContext({
      require, exports: {}, window, document, URL, URLSearchParams, Event: BrowserEvent, Element: Anchor, __SITE_DELIVERY__: { basePath: '/' },
    }));
    return {
      window, document, history, historyWrites, rootLocations, provider, setup,
      get tree() { return tree; }, flush,
      browserMovesTo(next) { location = new URL(next, location); },
      click(href, attributes = {}, modifiers = {}) {
        const event = new BrowserEvent('click', { cancelable: true, button: 0, target: new Anchor(href, attributes), ...modifiers });
        document.dispatchEvent(event); flush(); return event;
      },
      unload() { for (const slot of slots) slot?.cleanup?.(); },
    };
  }

  function assertClean(app) {
    assert.doesNotMatch(app.window.location.href, /token_hash|access_token|refresh_token|(?:[?&#])code=/);
    for (const entry of app.historyWrites) {
      assert.doesNotMatch(JSON.stringify(entry), /token_hash|access_token|refresh_token|(?:[?&#])code=|a{64}|b{64}/, 'History must never receive the Auth payload.');
    }
  }
  function assertSetup(app, kind = 'token_hash') {
    assert.equal(app.tree.type, app.setup, 'Auth returns must bypass the member-session provider.');
    assert.equal(app.tree.props.action.kind, kind);
    assertClean(app);
  }

  const ordinaryUrl = `${origin}/agenda/?scope=public&month=2026-12#planning`;
  const ordinary = boot(ordinaryUrl);
  assert.equal(ordinary.tree.type, ordinary.provider);
  assert.deepEqual(ordinary.rootLocations, [ordinaryUrl]);
  assert.equal(ordinary.historyWrites.length, 0, 'Ordinary routes must be left intact.');

  // The initial URL is scrubbed before any React root (and therefore before the
  // router or member provider) can read it. Existing history.state is dropped.
  const initial = boot(invitationUrl);
  assertSetup(initial);
  assert.deepEqual(initial.rootLocations, [membersUrl]);
  assert.equal(initial.history.state, null);
  assert.equal(initial.tree.props.action.purpose, 'invite');
  initial.tree.props.onReturn(); initial.flush();
  assert.equal(initial.tree.type, initial.provider);
  assert.equal(initial.window.location.href, membersUrl);
  assertClean(initial);

  const sessionReturn = boot(`${membersUrl}#type=recovery&access_token=synthetic-header.synthetic-payload.synthetic-signature&refresh_token=synthetic-refresh-token&expires_in=3600&token_type=bearer`);
  assertSetup(sessionReturn, 'session');
  assert.deepEqual(sessionReturn.rootLocations, [membersUrl]);
  assert.equal(sessionReturn.history.state, null);
  sessionReturn.unload();

  for (const url of [
    `${membersUrl}?code=synthetic-unaccepted-pkce-code`,
    `${membersUrl}#type=invite&token_hash=${syntheticHash}&token_hash=${syntheticHash}`,
    `${origin}/admin/#type=invite&token_hash=${syntheticHash}`,
  ]) {
    const invalid = boot(url);
    assertSetup(invalid, 'invalid');
    assertClean(invalid);
    invalid.unload();
  }

  // Capture handlers consume late callbacks before the ordinary navigation
  // listeners could retain the old URL. Different callbacks remount setup.
  const late = boot(ordinaryUrl);
  let ordinaryListenerCalls = 0;
  for (const type of ['hashchange', 'popstate']) late.window.addEventListener(type, () => { ordinaryListenerCalls++; });
  late.browserMovesTo(invitationUrl);
  late.window.dispatchEvent(new BrowserEvent('hashchange')); late.flush();
  assertSetup(late);
  const firstKey = late.tree.key;
  late.browserMovesTo(recoveryUrl);
  late.window.dispatchEvent(new BrowserEvent('popstate', { state: { old: 'synthetic state' } })); late.flush();
  assertSetup(late);
  assert.equal(late.tree.props.action.purpose, 'recovery');
  assert.notEqual(late.tree.key, firstKey, 'A new callback must dispose of the previous temporary Auth screen.');
  assert.equal(ordinaryListenerCalls, 0);
  assert.equal(late.history.state, null);
  late.tree.props.onReturn(); late.flush();
  assert.equal(late.tree.type, late.provider);

  // Going back to an ordinary same-document route must also dispose of setup.
  // Its provider/router were unmounted, so the outer gate owns this transition.
  const back = boot(ordinaryUrl);
  back.browserMovesTo(invitationUrl);
  back.window.dispatchEvent(new BrowserEvent('hashchange')); back.flush();
  assertSetup(back);
  const setupKey = back.tree.key;
  back.browserMovesTo(`${membersUrl}#member-account-content`);
  back.window.dispatchEvent(new BrowserEvent('hashchange')); back.flush();
  assert.equal(back.tree.type, back.setup, 'An ordinary anchor inside the form must preserve account setup.');
  assert.equal(back.tree.key, setupKey);
  back.browserMovesTo(ordinaryUrl);
  back.window.dispatchEvent(new BrowserEvent('popstate')); back.flush();
  assert.equal(back.tree.type, back.provider, 'Back navigation must close the temporary account setup.');
  assert.equal(back.window.location.href, ordinaryUrl);

  const clicked = boot(ordinaryUrl);
  let ordinaryClicks = 0;
  clicked.document.addEventListener('click', () => { ordinaryClicks++; });
  const authClick = clicked.click(invitationUrl);
  assert.ok(authClick.defaultPrevented);
  assert.ok(authClick.immediateStopped);
  assert.equal(ordinaryClicks, 0);
  assertSetup(clicked);
  assert.ok(clicked.historyWrites.every(entry => entry.operation === 'replace'));

  // A cancelled departure from an edited page does not erase its state or
  // introduce the pending link into browser history.
  const edited = boot(`${origin}/admin/`);
  let confirmations = 0;
  edited.window.addEventListener('beforeunload', event => event.preventDefault());
  edited.window.confirm = () => { confirmations++; return false; };
  const cancelled = edited.click(invitationUrl);
  assert.ok(cancelled.defaultPrevented);
  assert.equal(confirmations, 1);
  assert.equal(edited.tree.type, edited.provider);
  assert.equal(edited.window.location.href, `${origin}/admin/`);
  assert.equal(edited.historyWrites.length, 0);

  // Native new-tab/external navigation and ordinary site links retain their
  // existing behavior; the Auth handler cannot redirect to another origin.
  for (const [url, attributes, modifiers] of [
    [invitationUrl, { target: '_blank' }, {}],
    [invitationUrl, {}, { ctrlKey: true }],
    ['https://example.invalid/membres/#type=invite&token_hash=fictional', {}, {}],
    [`${origin}/le-club/`, {}, {}],
  ]) {
    const app = boot(ordinaryUrl);
    const event = app.click(url, attributes, modifiers);
    assert.equal(event.defaultPrevented, false);
    assert.equal(app.tree.type, app.provider);
    assert.equal(app.historyWrites.length, 0);
    app.unload();
  }

  for (const app of [ordinary, initial, late, back, clicked, edited]) app.unload();
  assert.equal(ordinary.window.listenerCount(), 0);
  assert.equal(ordinary.document.listenerCount(), 0);
  assert.equal(networkCalls, 0);
  console.log('Member Auth navigation: initial and late URL cleanup, separate setup gate, safe history, fresh return to login and listener cleanup passed. Synthetic offline checks only.');
} finally {
  globalThis.fetch = originalFetch;
  hooks.deregister();
}
