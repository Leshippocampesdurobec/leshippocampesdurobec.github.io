import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script, createContext } from 'node:vm';
import ts from 'typescript';
import * as privateClub from '../lib/github-private-club.ts';

// Exercise the real filtered list and copy handlers with fictional records.
// Hook/DOM boundaries are controlled; this is not a browser permission test.
const source = await readFile(new URL('../app/admin/PrivateClubPanel.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  fileName: 'PrivateClubPanel.tsx',
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
let current;
let networkCalls = 0;
const navigator = {};
const unavailable = () => { networkCalls++; throw new Error('No network or storage is allowed in this test.'); };
const react = {
  createContext: () => ({}),
  useContext: () => current.context,
  useState(initial) {
    const app = current, index = app.cursor++;
    app.slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
    return [app.slots[index].value, next => {
      assert.equal(app.unmounted, false, 'A late copy result must not update an unmounted panel.');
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
function jsx(type, props, key) { return { type, props: props || {}, key }; }
const exports = {};
new Script(compiled, { filename: 'private-member-emails-under-test.cjs' }).runInContext(createContext({
  exports, navigator, fetch: unavailable, localStorage: { setItem: unavailable }, sessionStorage: { setItem: unavailable },
  window: { addEventListener() {}, removeEventListener() {} },
  require(name) {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: Symbol('Fragment') };
    if (name === 'lucide-react') return new Proxy({}, { get: (_, property) => String(property) });
    if (name === '../../lib/github-private-club') return privateClub;
    if (name === '../../lib/calendar-access') return { isMemberCalendarConfigured: () => false };
    if (name.endsWith('.css')) return {};
    throw new Error(`Unexpected dependency: ${name}`);
  },
}));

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
  assert.equal(found.length, 1, 'Expected exactly one matching control.');
  return found[0];
}
function render(component, props, context) {
  const app = { cursor: 0, slots: [], effects: [], dirty: true, unmounted: false, props, context, tree: null, focus: 0, select: 0 };
  app.flush = () => {
    for (let count = 0; app.dirty; count++) {
      assert.ok(count < 15, 'Unexpected render loop.');
      current = app; app.cursor = 0; app.dirty = false; app.tree = component(app.props);
      for (const node of elements(app.tree)) if (node.type === 'textarea' && node.props.ref) node.props.ref.current = { focus() { app.focus++; }, select() { app.select++; } };
      while (app.effects.length) app.effects.shift()();
    }
    return app.tree;
  };
  app.update = next => { app.props = next; app.dirty = true; return app.flush(); };
  app.unmount = () => { for (const slot of app.slots) slot?.cleanup?.(); app.unmounted = true; };
  app.flush(); return app;
}
const settled = () => new Promise(resolve => setImmediate(resolve));
const id = value => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const diplomas = ['Apnée fictive', 'Bouteille fictive'].map((name, i) => privateClub.validatePrivateDiploma({ id: id(i + 100), name }));
const makeMember = (n, firstName, email, diplomaIds, extra = {}) => privateClub.validatePrivateMember({ id: id(n), firstName, lastName: 'Fictif', email, diplomaIds, status: 'active', ...extra });
const members = [
  makeMember(1, 'Aline', 'Shared@Example.invalid', [id(100)]),
  makeMember(2, 'Bruno', 'shared@example.invalid', [id(100)]),
  makeMember(3, 'Chloé', '', [id(100)]),
  makeMember(4, 'Denis', 'denis@example.invalid', [id(101)]),
  makeMember(5, 'Eva', 'eva@example.invalid', [id(100), id(101)], { status: 'pending' }),
  makeMember(6, 'Flo', 'flo@example.invalid', [id(100), id(101)], { archived: true }),
  makeMember(7, 'Gina', 'gina@example.invalid', []),
];
const context = { connected: true, busy: false, revision: 1, snapshot: { members, diplomas, documents: [] } };
const panel = render(exports.PrivateMembersPanel, { season: '2026–2027' }, context);
const copyProps = () => one(panel.tree, element => element.type === exports.FilteredMemberEmails).props;
const shownIds = () => Array.from(copyProps().members, member => member.id);
function change(predicate, target) { one(panel.tree, predicate).props.onChange({ target }); panel.flush(); }
function filterDiploma(name, checked) {
  const label = one(panel.tree, element => element.type === 'label' && text(element) === name);
  one(label, element => element.type === 'input').props.onChange({ target: { checked } }); panel.flush();
}

assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 7].map(id));
filterDiploma(diplomas[0].name, true);
assert.deepEqual(shownIds(), [1, 2, 3, 5].map(id));
const apneaCopy = copyProps();
one(panel.tree, element => element.props.label === 'Sélectionner Aline Fictif').props.onChange(); panel.flush();
assert.deepEqual(shownIds(), [1, 2, 3, 5].map(id), 'Row selection must not narrow the copied filter results.');
filterDiploma(diplomas[1].name, true);
assert.deepEqual(shownIds(), [1, 2, 3, 4, 5].map(id), 'Any diploma uses the union.');
change(element => element.props['aria-label'] === 'Correspondance des diplômes', { value: 'all' });
assert.deepEqual(shownIds(), [5].map(id), 'All diplomas uses the intersection.');
change(element => element.type === 'select' && !element.props['aria-label'], { value: 'active' });
assert.deepEqual(shownIds(), []);
change(element => element.type === 'select' && !element.props['aria-label'], { value: 'all' });
change(element => element.props['aria-label'] === 'Rechercher un adhérent', { value: 'personne absente' });
assert.deepEqual(shownIds(), []);
change(element => element.props['aria-label'] === 'Rechercher un adhérent', { value: '' });
const archived = one(panel.tree, element => element.type === 'label' && text(element) === 'Fiches archivées');
one(archived, element => element.type === 'input').props.onChange({ target: { checked: true } }); panel.flush();
assert.deepEqual(shownIds(), [6].map(id), 'Archived results must be copied only while that view is selected.');
context.busy = true; panel.dirty = true; panel.flush(); assert.equal(copyProps().disabled, true);
context.connected = false; panel.dirty = true; panel.flush();
assert.ok(![...elements(panel.tree)].some(element => element.type === exports.FilteredMemberEmails), 'No copy control outside the private session.');

const copies = [];
navigator.clipboard = { writeText(value) { assert.equal(this, navigator.clipboard); copies.push(value); return Promise.resolve(); } };
const copyButton = app => one(app.tree, element => element.type === 'button' && /Copier les e-mails|Copie en cours/.test(text(element)));
const output = 'Shared@Example.invalid; eva@example.invalid';
const copy = render(exports.FilteredMemberEmails, { ...apneaCopy, members: apneaCopy.members.map(member => ({ ...member, email: ` ${member.email} ` })) });
assert.equal(copyButton(copy).props.disabled, false);
assert.match(text(copy.tree), /2 adresses e-mail/);
assert.deepEqual(copies, [], 'Rendering must never copy automatically.');
copyButton(copy).props.onClick(); copy.flush();
assert.deepEqual(copies, [output], 'The clipboard call must occur in the click, with only distinct nonempty filtered addresses.');
assert.equal(copyButton(copy).props.disabled, true);
await settled(); copy.flush();
assert.match(text(one(copy.tree, element => element.props.role === 'status')), /2 adresses e-mail copiées/);

for (const clipboard of [undefined, { writeText: async () => { throw new Error('Private failure detail'); } }]) {
  navigator.clipboard = clipboard;
  const failed = render(exports.FilteredMemberEmails, apneaCopy);
  copyButton(failed).props.onClick(); await settled(); failed.flush();
  const textarea = one(failed.tree, element => element.type === 'textarea');
  assert.equal(textarea.props.value, output); assert.equal(textarea.props.readOnly, true);
  assert.ok(failed.focus > 0 && failed.select > 0, 'Manual fallback must focus and select the addresses.');
  assert.equal(text(one(failed.tree, element => element.props.role === 'status')), '');
  assert.match(text(one(failed.tree, element => element.props.role === 'alert')), /n’a pas abouti/);
  assert.ok(!text(failed.tree).includes('Private failure detail'));
  failed.update({ members: [{ email: 'next@example.invalid' }], disabled: false });
  assert.ok(![...elements(failed.tree)].some(element => element.type === 'textarea'), 'Changing results dismisses the old fallback.');
  failed.unmount();
}
for (const props of [{ members: [{ email: '  ' }], disabled: false }, { ...apneaCopy, disabled: true }]) {
  navigator.clipboard = { writeText: () => assert.fail('A disabled control must not copy.') };
  const disabled = render(exports.FilteredMemberEmails, props);
  assert.equal(copyButton(disabled).props.disabled, true); copyButton(disabled).props.onClick();
  disabled.unmount();
}
let finish;
navigator.clipboard = { writeText: () => new Promise(resolve => { finish = resolve; }) };
const pending = render(exports.FilteredMemberEmails, apneaCopy);
copyButton(pending).props.onClick(); pending.flush();
pending.update({ members: [{ email: 'next@example.invalid' }], disabled: false });
finish(); await settled(); pending.flush();
assert.equal(text(one(pending.tree, element => element.props.role === 'status')), '', 'A late result must not claim the new list was copied.');
copyButton(pending).props.onClick(); pending.flush(); pending.unmount(); finish(); await settled();
copy.unmount(); panel.unmount();
assert.equal(networkCalls, 0);
console.log('Filtered member emails: diploma/search/status/archive scope, selection independence, deduplication, clipboard success/fallback, disabled and stale-result paths passed. Fictional data; no network or persistent storage.');
