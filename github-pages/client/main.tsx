import { createRoot } from 'react-dom/client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import ClubWebsite from '../../app/site/ClubWebsite';
import { ClubPage, ActivitiesPage } from '../../app/site/ClubPages';
import ArchiveHub from '../../app/archives/ArchiveHub';
import NewsPage from '../../app/actualites/NewsPage';
import AgendaPage from '../../app/agenda/AgendaPage';
import AdminPage from '../../app/admin/AdminPage';
import DocumentsPage from '../../app/documents/DocumentsPage';
import PhotosVideosPage from '../../app/site/PhotosVideosPage';
import MemberPage from '../../app/members/MemberPage';
import MemberAccountSetup from '../../app/members/MemberAccountSetup';
import { MemberSessionProvider } from '../../app/members/MemberSessionProvider';
import { parseMemberAuthReturn, type MemberAuthAction } from '../../lib/member-account-auth';
import { mediaUrl, siteUrl } from '../../lib/site-delivery';
import '../../app/globals.css';
import '../../app/ocean-background.css';
import '../../app/apnea-theme.css';

declare const __SITE_DELIVERY__: { basePath: string };
const basePath = __SITE_DELIVERY__.basePath;
const NAVIGATION_STATE = '__hippocampes_navigation';
type Position = { x: number; y: number };
type NavigationMeta = Position & { index: number };
type SiteLocation = { pathname: string; search: string; hash: string; href: string };
type ScrollIntent = { position?: Position; hash?: string; focus?: boolean };
function locationValue(): SiteLocation { return { pathname: window.location.pathname, search: window.location.search, hash: window.location.hash, href: window.location.href }; }
function position(): Position { return { x: window.scrollX, y: window.scrollY }; }
function stateObject(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function metadata(value: unknown): NavigationMeta | null {
  const candidate = stateObject(value)[NAVIGATION_STATE] as Partial<NavigationMeta> | undefined;
  return candidate && Number.isSafeInteger(candidate.index) && typeof candidate.x === 'number' && Number.isFinite(candidate.x) && typeof candidate.y === 'number' && Number.isFinite(candidate.y) ? candidate as NavigationMeta : null;
}
function sitePath(pathname: string) { return basePath === '/' ? pathname : pathname.startsWith(basePath) ? '/' + pathname.slice(basePath.length) : ''; }
function routeParts(pathname: string) { return sitePath(pathname).replace(/\/$/, '').split('/').filter(Boolean); }
function knownRoute(url: URL) {
  if (!sitePath(url.pathname)) return false;
  const parts = routeParts(url.pathname);
  return parts.length === 0 || parts.length === 1 && ['index.html', 'le-club', 'activites', 'agenda', 'documents', 'photos-videos', 'admin', 'membres'].includes(parts[0]) || ['archives', 'actualites'].includes(parts[0]) && parts.length <= 2;
}
function mayLeave(current: SiteLocation, target: SiteLocation) {
  if (current.pathname === target.pathname && current.search === target.search) return true;
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return !event.defaultPrevented || window.confirm('Quitter cette page sans conserver les modifications non enregistrées ?');
}

/** Internal navigation keeps the verified member session in memory across site pages. */
function useSiteNavigation() {
  const [location, setLocation] = useState(locationValue);
  const current = useRef(location);
  const scroll = useRef<ScrollIntent>({ hash: location.hash });
  const positions = useRef(new Map<number, Position>());
  useEffect(() => {
    const history = window.history;
    const originalPush = history.pushState;
    const originalReplace = history.replaceState;
    const originalScrollRestoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    let index = metadata(history.state)?.index ?? 0;
    let restoring = false;
    let internal = false;
    originalReplace.call(history, { ...stateObject(history.state), [NAVIGATION_STATE]: { index, ...position() } }, '', window.location.href);
    function remember() {
      const point = position(); positions.current.set(index, point);
      originalReplace.call(history, { ...stateObject(history.state), [NAVIGATION_STATE]: { index, ...point } }, '', window.location.href);
      current.current = locationValue();
    }
    function show(intent: ScrollIntent) { scroll.current = intent; current.current = locationValue(); setLocation(current.current); }
    const wrappedPush: History['pushState'] = function(data, unused, url) {
      const old = current.current; remember(); index++;
      const point = metadata(data) || position();
      originalPush.call(history, { ...stateObject(data), [NAVIGATION_STATE]: { ...point, index } }, unused, url);
      current.current = locationValue();
      // Archive filters use History directly. Preserve their local state and scroll.
      if (!internal && current.current.pathname !== old.pathname) show({ position: position(), focus: true });
    };
    const wrappedReplace: History['replaceState'] = function(data, unused, url) {
      const old = current.current;
      const point = metadata(data) || metadata(history.state) || { index, ...position() };
      originalReplace.call(history, { ...stateObject(data), [NAVIGATION_STATE]: { ...point, index } }, unused, url);
      current.current = locationValue();
      if (!internal && current.current.pathname !== old.pathname) show({ position: position(), focus: true });
    };
    history.pushState = wrappedPush; history.replaceState = wrappedReplace;
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || anchor.hasAttribute('download') || anchor.hasAttribute('data-native-navigation') || anchor.target && anchor.target !== '_self' || anchor.relList.contains('external')) return;
      let target: URL;
      try { target = new URL(anchor.href, window.location.href); } catch { return; }
      if (target.origin !== window.location.origin || !knownRoute(target)) return;
      const next = { pathname: target.pathname, search: target.search, hash: target.hash, href: target.href };
      event.preventDefault();
      const previous = locationValue();
      if (!mayLeave(previous, next)) return;
      const changedPage = previous.pathname !== next.pathname || previous.search !== next.search;
      if (next.href !== window.location.href) {
        internal = true;
        history.pushState({ [NAVIGATION_STATE]: { index: index + 1, x: 0, y: 0 } }, '', next.href);
        internal = false;
      }
      show({ hash: next.hash, position: { x: 0, y: 0 }, focus: changedPage });
    };
    const pop = (event: PopStateEvent) => {
      const next = locationValue(), nextMeta = metadata(event.state);
      if (restoring) { restoring = false; current.current = next; index = nextMeta?.index ?? index; return; }
      positions.current.set(index, position());
      if (!mayLeave(current.current, next)) {
        const difference = nextMeta ? index - nextMeta.index : 0;
        if (difference) { restoring = true; history.go(difference); }
        else originalPush.call(history, { [NAVIGATION_STATE]: { index, ...position() } }, '', current.current.href);
        return;
      }
      index = nextMeta?.index ?? index;
      const saved = positions.current.get(index) || nextMeta;
      show(saved ? { position: saved, focus: false } : { hash: next.hash, position: { x: 0, y: 0 }, focus: false });
    };
    const hash = () => {
      if (current.current.href === window.location.href) return;
      show({ hash: window.location.hash, focus: false });
    };
    document.addEventListener('click', click); window.addEventListener('popstate', pop); window.addEventListener('hashchange', hash);
    return () => {
      document.removeEventListener('click', click); window.removeEventListener('popstate', pop); window.removeEventListener('hashchange', hash);
      if (history.pushState === wrappedPush) history.pushState = originalPush;
      if (history.replaceState === wrappedReplace) history.replaceState = originalReplace;
      history.scrollRestoration = originalScrollRestoration;
    };
  }, []);
  useEffect(() => {
    const intent = scroll.current;
    const frame = window.requestAnimationFrame(() => {
      let target: HTMLElement | null = null;
      if (intent.hash) { try { target = document.getElementById(decodeURIComponent(intent.hash.slice(1))); } catch { /* Malformed fragments do not interrupt navigation. */ } }
      if (target) target.scrollIntoView({ block: 'start' });
      else window.scrollTo({ left: intent.position?.x || 0, top: intent.position?.y || 0, behavior: 'instant' });
      if (intent.focus) {
        const main = document.querySelector<HTMLElement>('main');
        if (main) { const hadTabIndex = main.hasAttribute('tabindex'); if (!hadTabIndex) main.setAttribute('tabindex', '-1'); main.focus({ preventScroll: true }); if (!hadTabIndex) main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true }); }
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location]);
  return location;
}

function RouteContent({ location }: { location: SiteLocation }) {
  const parts = routeParts(location.pathname);
  let id: string | undefined;
  try { id = parts[1] ? decodeURIComponent(parts[1]) : undefined; } catch { id = undefined; }
  const section = parts[0] || '';
  const home = Boolean(sitePath(location.pathname)) && (!parts.length || sitePath(location.pathname) === '/index.html');
  useEffect(() => {
    if (section === 'archives') return; // ArchiveHub owns the article title.
    const titles: Record<string, string> = { '': 'Plongée et apnée à Darnétal', 'index.html': 'Plongée et apnée à Darnétal', 'le-club': 'Le club', activites: 'Nos activités', actualites: 'Actualités', agenda: 'L’agenda du club', documents: 'Documents du club', 'photos-videos': 'Photos & vidéos', admin: 'Administration du club', membres: 'Mon espace membre' };
    document.title = (titles[section] || 'Page indisponible') + ' — Les Hippocampes du Robec';
  }, [section]);
  return home ? <ClubWebsite/> : section === 'le-club' && parts.length === 1 ? <ClubPage/> : section === 'activites' && parts.length === 1 ? <ActivitiesPage/> : section === 'archives' && parts.length <= 2 ? <ArchiveHub initialId={id}/> : section === 'actualites' && parts.length <= 2 ? <NewsPage initialId={id}/> : section === 'agenda' && parts.length === 1 ? <AgendaPage/> : section === 'documents' && parts.length === 1 ? <DocumentsPage/> : section === 'photos-videos' && parts.length === 1 ? <PhotosVideosPage/> : section === 'membres' && parts.length === 1 ? <MemberPage/> : section === 'admin' && parts.length === 1 ? <AdminPage/> : <main style={{ maxWidth: 700, margin: '12vh auto', padding: 32, borderRadius: 16, background: '#0b3039', color: '#eaf5f3', border: '1px solid #27515a' }}><h1>Cette page n’est pas disponible.</h1><p style={{ marginTop: 20 }}>Retrouvez les informations et les archives des Hippocampes du Robec depuis l’accueil.</p><a href={siteUrl('/')} style={{ display: 'inline-block', marginTop: 24, color: '#8be5d5', textDecoration: 'underline' }}>Retour au site du club</a></main>;
}
function SiteRoute() {
  const location = useSiteNavigation();
  return <RouteContent key={location.pathname + location.search} location={location}/>;
}

/** Read an Auth return once, before the site router can retain it in history. */
function consumeMemberAuthReturn() {
  const parsed = parseMemberAuthReturn(window.location.href);
  if (parsed.cleanUrl !== window.location.href) window.history.replaceState(null, '', parsed.cleanUrl);
  return parsed.action;
}
let initialMemberAuthAction: MemberAuthAction | null = null;

function SiteApp() {
  const sequence = useRef(0);
  const [accountSetup, setAccountSetup] = useState<{ action: MemberAuthAction; id: number } | null>(() => {
    const action = initialMemberAuthAction;
    initialMemberAuthAction = null;
    return action ? { action, id: 0 } : null;
  });
  useLayoutEffect(() => {
    const show = (action: MemberAuthAction) => setAccountSetup({ action, id: ++sequence.current });
    const receive = (event: Event) => {
      const action = consumeMemberAuthReturn();
      if (!action) {
        if (event.type === 'popstate') setAccountSetup(null);
        return;
      }
      // Capture runs before the ordinary router's hash/pop handlers.
      event.stopImmediatePropagation();
      show(action);
    };
    const followAuthLink = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || anchor.hasAttribute('download') || anchor.hasAttribute('data-native-navigation') || anchor.target && anchor.target !== '_self' || anchor.relList.contains('external')) return;
      let target: URL;
      try { target = new URL(anchor.href, window.location.href); } catch { return; }
      if (target.origin !== window.location.origin || !knownRoute(target)) return;
      const parsed = parseMemberAuthReturn(target.href);
      if (!parsed.action) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const clean = new URL(parsed.cleanUrl);
      if (!mayLeave(locationValue(), { pathname: clean.pathname, search: clean.search, hash: clean.hash, href: clean.href })) return;
      window.history.replaceState(null, '', clean.href);
      show(parsed.action);
    };
    window.addEventListener('hashchange', receive, true);
    window.addEventListener('popstate', receive, true);
    document.addEventListener('click', followAuthLink, true);
    return () => {
      window.removeEventListener('hashchange', receive, true);
      window.removeEventListener('popstate', receive, true);
      document.removeEventListener('click', followAuthLink, true);
    };
  }, []);
  const returnToLogin = () => {
    window.history.replaceState(null, '', siteUrl('/membres/'));
    setAccountSetup(null);
  };
  // Password setup has its own temporary Auth session, never club permissions.
  // Switching to this screen unmounts and clears any existing member provider.
  return accountSetup
    ? <MemberAccountSetup key={accountSetup.id} action={accountSetup.action} onReturn={returnToLogin}/>
    : <MemberSessionProvider><SiteRoute/></MemberSessionProvider>;
}

const element = document.getElementById('root');
if (!element) throw new Error('La zone d’affichage du site est absente.');
initialMemberAuthAction = consumeMemberAuthReturn();
document.body.classList.add('ocean-theme');
const oceanScene = `url(${JSON.stringify(mediaUrl('/images/apnee-immersion.webp'))})`;
document.documentElement.style.setProperty('--site-ocean-image', oceanScene);
document.documentElement.style.setProperty('--apnea-scene', oceanScene);
createRoot(element).render(<SiteApp/>);
