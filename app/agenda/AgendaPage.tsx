'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ExternalLink, GraduationCap, LoaderCircle, LockKeyhole, LogOut, Mail, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { publicSiteSettings as settings, type PublicEvent } from '../../lib/public-site-content';
import { CalendarAccessError, exportMemberCalendar, fetchMemberCalendarEvents, type CalendarScope, type PrivateCalendarScope } from '../../lib/calendar-access';
import { mediaUrl } from '../../lib/site-delivery';
import { useMemberSession } from '../members/MemberSessionProvider';
import MemberAccessPanel from '../members/MemberAccessPanel';
import OutingRegistration from '../members/OutingRegistration';
import { PublicHeader } from '../site/PublicLayout';
import ClubCalendar from './ClubCalendar';
import '../site/site.css';
import './calendar.css';

const SCOPES = [
  { id: 'public', label: 'Public', description: 'Les rendez-vous ouverts à tous', icon: CalendarDays },
  { id: 'members', label: 'Membres', description: 'Les rendez-vous réservés au club', icon: Users },
  { id: 'cordir', label: 'CODIR', description: 'Les membres du comité autorisés', icon: ShieldCheck },
  { id: 'training', label: 'Entraînement', description: 'Les entraîneurs habilités du club', icon: GraduationCap },
] satisfies Array<{ id: CalendarScope; label: string; description: string; icon: typeof CalendarDays }>;
type PrivateCalendar = { scope: PrivateCalendarScope; events: PublicEvent[]; userId: string; revision: number };
type CalendarState = 'idle' | 'loading' | 'ready' | 'denied' | 'error';
type ExportSelection = { from?: string; to?: string; eventId?: string };
function initialScope(): CalendarScope {
  const value = new URLSearchParams(window.location.search).get('scope');
  return value === 'members' || value === 'cordir' || value === 'training' ? value : 'public';
}
function failureMessage(failure: unknown) {
  return failure instanceof CalendarAccessError ? failure.message : 'La connexion à l’agenda est momentanément indisponible. Réessayez dans un instant.';
}
function cancelledRequest() { return new DOMException('La demande a été annulée.', 'AbortError'); }

export default function AgendaPage() {
  const member = useMemberSession();
  const memberRef = useRef(member); memberRef.current = member;
  const [scope, setScope] = useState<CalendarScope>(initialScope);
  const scopeRef = useRef<CalendarScope>(scope);
  const [privateCalendar, setPrivateCalendar] = useState<PrivateCalendar | null>(null);
  const [calendarState, setCalendarState] = useState<CalendarState>('idle');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const pending = useRef<'calendar' | 'export' | null>(null);
  const refreshView = useRef<() => Promise<void>>(async () => {});
  const userId = member.session?.userId || '';
  const permitted = scope === 'public' || member.access?.[scope] === true;

  function cancelRequests() {
    generation.current++;
    controller.current?.abort(); controller.current = null; pending.current = null;
    setChecking(false);
  }
  function handleFailure(failure: unknown) {
    setPrivateCalendar(null);
    setCalendarState(failure instanceof CalendarAccessError && failure.status === 403 ? 'denied' : 'error');
    setError(failureMessage(failure));
  }
  function isCurrent(epoch: number, request: AbortController, requestedScope: PrivateCalendarScope, requestedUser: string, requestedRevision: number) {
    const current = memberRef.current;
    return epoch === generation.current && !request.signal.aborted && scopeRef.current === requestedScope && current.session?.userId === requestedUser && current.revision === requestedRevision && current.access?.[requestedScope] === true;
  }
  function limitRequest(request: AbortController, valid: () => boolean) {
    return window.setTimeout(() => {
      if (!valid()) return;
      request.abort(); controller.current = null; pending.current = null; setChecking(false);
      handleFailure(new CalendarAccessError('unavailable', 'La vérification de l’agenda prend trop de temps. Réessayez dans un instant.', 503));
    }, 25_000);
  }
  async function loadPrivateCalendar() {
    const current = memberRef.current, requestedScope = scopeRef.current;
    if (!current.configured || requestedScope === 'public' || !current.session || !current.access?.[requestedScope] || pending.current) return;
    const request = new AbortController(), epoch = generation.current;
    const requestedUser = current.session.userId, requestedRevision = current.revision;
    const valid = () => isCurrent(epoch, request, requestedScope, requestedUser, requestedRevision);
    controller.current = request; pending.current = 'calendar'; setChecking(true); setError('');
    const timeout = limitRequest(request, valid);
    try {
      const events = await current.run(async (session, signal) => {
        const abort = () => request.abort();
        if (signal.aborted) request.abort();
        signal.addEventListener('abort', abort, { once: true });
        try {
          if (request.signal.aborted) throw cancelledRequest();
          return await fetchMemberCalendarEvents(session, requestedScope, request.signal);
        } finally { signal.removeEventListener('abort', abort); }
      });
      if (!valid()) return;
      setPrivateCalendar({ scope: requestedScope, events, userId: requestedUser, revision: requestedRevision }); setCalendarState('ready');
    } catch (failure) { if (valid()) handleFailure(failure); }
    finally {
      window.clearTimeout(timeout);
      if (valid()) { controller.current = null; pending.current = null; setChecking(false); }
    }
  }
  refreshView.current = loadPrivateCalendar;

  useEffect(() => {
    cancelRequests(); setPrivateCalendar(null); setError('');
    if (scope === 'public' || !member.configured || !userId) { setCalendarState('idle'); return; }
    if (!permitted) { setCalendarState(member.access ? 'denied' : 'error'); return; }
    setCalendarState('loading'); void refreshView.current();
  }, [scope, member.configured, userId, member.revision, permitted]);

  useEffect(() => {
    if (!member.configured || scope === 'public' || !userId || !permitted) return;
    const refresh = () => { if (document.visibilityState === 'visible') void refreshView.current(); };
    const interval = window.setInterval(refresh, 120_000);
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [member.configured, scope, userId, permitted]);

  useEffect(() => () => { generation.current++; controller.current?.abort(); controller.current = null; pending.current = null; }, []);

  function chooseScope(next: CalendarScope) {
    if (next === scopeRef.current) return;
    cancelRequests(); scopeRef.current = next; setScope(next); setPrivateCalendar(null); setError('');
    setCalendarState(next !== 'public' && member.session ? 'loading' : 'idle');
    const url = new URL(window.location.href); url.searchParams.set('scope', next); url.searchParams.delete('event');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }
  function disconnect() {
    cancelRequests(); setPrivateCalendar(null); setCalendarState('idle'); setError('');
    void member.signOut();
  }
  async function exportPrivateCalendar(requestedScope: PrivateCalendarScope, selection: ExportSelection) {
    const current = memberRef.current;
    if (!current.configured || !current.session || requestedScope !== scopeRef.current || !current.access?.[requestedScope]) throw cancelledRequest();
    if (pending.current) throw new Error('Une vérification est en cours. Réessayez dans un instant.');
    const request = new AbortController(), epoch = generation.current;
    const requestedUser = current.session.userId, requestedRevision = current.revision;
    const valid = () => isCurrent(epoch, request, requestedScope, requestedUser, requestedRevision);
    controller.current = request; pending.current = 'export'; setChecking(true); setError('');
    const timeout = limitRequest(request, valid);
    try {
      const content = await current.run(async (session, signal) => {
        const abort = () => request.abort();
        if (signal.aborted) request.abort();
        signal.addEventListener('abort', abort, { once: true });
        try {
          if (request.signal.aborted) throw cancelledRequest();
          return await exportMemberCalendar(session, requestedScope, selection, request.signal);
        } finally { signal.removeEventListener('abort', abort); }
      });
      if (!valid()) throw cancelledRequest();
      return content;
    } catch (failure) { if (valid()) handleFailure(failure); throw failure; }
    finally { window.clearTimeout(timeout); if (valid()) { controller.current = null; pending.current = null; setChecking(false); } }
  }

  const scopedSettings = useMemo(() => privateCalendar && privateCalendar.scope === scope && privateCalendar.userId === userId && privateCalendar.revision === member.revision && permitted ? {
    ...settings,
    season: { ...settings.season, agendaNote: scope === 'members' ? 'Les rendez-vous et les sorties réservés aux membres du club.' : scope === 'cordir' ? 'Agenda réservé aux membres autorisés du CODIR.' : 'Agenda réservé aux entraîneurs dont le diplôme ouvre cet accès.' },
    events: privateCalendar.events,
  } : null, [privateCalendar, scope, userId, member.revision, permitted]);
  const selectedScope = SCOPES.find(item => item.id === scope)!;
  const scopeDescription = scope === 'members' ? 'Retrouvez les sorties et les rendez-vous réservés aux membres du club.' : scope === 'cordir' ? 'Cet agenda est réservé aux membres autorisés du CODIR.' : 'Cet agenda est réservé aux entraîneurs habilités selon les diplômes renseignés par le club.';
  const contactHref = `mailto:${settings.contact.email}?subject=${encodeURIComponent('Accès à l’agenda ' + selectedScope.label)}`;
  const participation = (event: PublicEvent) => <OutingRegistration key={`${scope}:${event.id}`} eventKey={`${scope === 'public' ? 'public' : 'private'}:${event.id}`} event={event} />;

  return <div className="site-page agenda-page">
    <a className="site-skip" href="#agenda-contenu">Aller au calendrier</a>
    <PublicHeader current="agenda" />
    <main className="agenda-container agenda-main" id="agenda-contenu">
      <section className="agenda-intro" aria-labelledby="agenda-title"><div><p className="agenda-eyebrow"><span /> NOS PROCHAINS RENDEZ-VOUS</p><h1 id="agenda-title">L’agenda du club<span>.</span></h1><p className="agenda-intro-copy">Les entraînements, les formations, les sorties.<br className="agenda-intro-break" /> Chaque rendez-vous, dans le bon agenda.</p></div><div className="agenda-intro-aside"><span className="agenda-season-pill"><CalendarDays size={17} /> Saison {settings.season.name}</span><a href={`mailto:${settings.contact.email}?subject=${encodeURIComponent('Une question sur le planning du club')}`}><Mail size={15} /> Une question sur le programme ?</a></div></section>
      <nav className="agenda-scope-selector" aria-label="Choisir un agenda">{SCOPES.map(item => <button key={item.id} type="button" className="agenda-scope-button" aria-pressed={scope === item.id} aria-controls="agenda-scope-content" onClick={() => chooseScope(item.id)}><item.icon size={22} aria-hidden="true" /><span><strong>{item.label}</strong><small>{item.description}</small></span>{item.id !== 'public' && <LockKeyhole className="agenda-scope-lock" size={15} aria-label="Accès réservé" />}</button>)}</nav>
      <p className="agenda-scope-explanation">Une connexion membre ouvre les rendez-vous du club. Les agendas CODIR et Entraînement dépendent de vos autorisations.</p>
      <div id="agenda-scope-content" className="agenda-scope-content">
        {scope === 'public' ? <ClubCalendar key="public" settings={settings} scope="public" renderEventParticipation={participation} /> : <>
          {member.session && <div className="agenda-member-session"><div><ShieldCheck size={18}/><span>Connecté avec <strong>{member.access?.displayName || member.session.email}</strong></span></div><div className="agenda-member-session-actions"><span className="agenda-access-status" role="status">{checking || member.busy ? <><LoaderCircle size={14} className="agenda-loading-icon"/> Vérification de l’accès…</> : permitted ? 'Accès vérifié' : 'Espace membre'}</span><button type="button" className="calendar-outline-button" disabled={checking || member.busy || !permitted} onClick={() => void refreshView.current()} aria-label="Actualiser l’agenda et vérifier les accès"><RefreshCw size={15}/>Actualiser</button><button type="button" className="calendar-outline-button" onClick={disconnect}><LogOut size={15}/>Déconnecter</button></div></div>}
          {!member.configured || !member.session ? <MemberAccessPanel key={scope} description={scopeDescription} unavailableTitle="Cet agenda est en cours d’activation." unavailableDescription="L’accès des membres doit être activé par le club avant l’ouverture de cet espace." /> : ((!permitted && Boolean(member.access)) || calendarState === 'denied') ? <section className="agenda-access-panel" aria-labelledby="agenda-access-title"><span className="agenda-access-icon"><LockKeyhole size={27}/></span><p className="agenda-access-eyebrow">ACCÈS RÉSERVÉ</p><h2 id="agenda-access-title">Votre compte n’a pas accès à cet agenda.</h2><p>{scope === 'members' ? 'Contactez le club pour faire vérifier l’accès associé à votre fiche membre.' : scope === 'cordir' ? 'Un administrateur du club doit vous autoriser à consulter l’agenda CODIR.' : 'L’accès Entraînement dépend des diplômes attribués à votre fiche membre et des habilitations définies par le club.'}</p><div className="agenda-access-actions"><a className="calendar-primary-button" href={contactHref}><Mail size={16}/>Contacter le club</a><button type="button" className="calendar-outline-button" onClick={() => chooseScope('public')}>Voir l’agenda public</button></div></section> : calendarState === 'error' || !member.access ? <section className="agenda-access-panel agenda-access-failure" role="alert" aria-labelledby="agenda-access-title"><span className="agenda-access-icon"><LockKeyhole size={27}/></span><h2 id="agenda-access-title">L’agenda n’a pas pu être vérifié.</h2><p>{error || member.error || 'Vos autorisations doivent être vérifiées à nouveau.'}</p><div className="agenda-access-actions"><button type="button" className="calendar-primary-button" disabled={checking || member.busy} onClick={() => member.access ? void refreshView.current() : void member.run(async () => undefined).catch(() => {})}><RefreshCw size={17}/>Réessayer</button><a className="calendar-outline-button" href={contactHref}>Contacter le club</a></div></section> : calendarState === 'ready' && scopedSettings ? <ClubCalendar key={scope} settings={scopedSettings} scope={scope} onPrivateExport={exportPrivateCalendar} exportDisabled={checking || member.busy} renderEventParticipation={participation} /> : <section className="agenda-access-panel agenda-access-loading" role="status" aria-live="polite"><LoaderCircle className="agenda-loading-icon" size={29}/><h2>Ouverture de l’agenda {selectedScope.label}…</h2><p>Vérification de vos accès et chargement des rendez-vous.</p></section>}
        </>}
      </div>
      <footer className="agenda-page-footer"><p>Les Hippocampes du Robec <span>·</span> {settings.contact.venueShort}</p>{scope === 'public' && settings.season.calendarImage && <a href={mediaUrl(settings.season.calendarImage)} target="_blank" rel="noopener noreferrer">Voir le planning d’origine <ExternalLink size={14} /><span className="calendar-sr-only"> (nouvel onglet)</span></a>}</footer>
    </main>
  </div>;
}
