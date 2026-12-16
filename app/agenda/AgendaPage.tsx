'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CalendarDays, ExternalLink, GraduationCap, LoaderCircle, LockKeyhole, LogOut, Mail, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { publicSiteSettings as settings, type PublicEvent } from '../../lib/public-site-content';
import { CalendarAccessError, exportMemberCalendar, fetchMemberCalendarAccess, fetchMemberCalendarEvents, isMemberCalendarConfigured, refreshMemberCalendarSession, signInMemberCalendar, signOutMemberCalendar, type CalendarAccess, type CalendarScope, type CalendarSession, type PrivateCalendarScope } from '../../lib/calendar-access';
import { mediaUrl } from '../../lib/site-delivery';
import { PublicHeader } from '../site/PublicLayout';
import ClubCalendar from './ClubCalendar';
import '../site/site.css';
import './calendar.css';

const SCOPES = [
  { id: 'public', label: 'Public', description: 'Les rendez-vous ouverts à tous', icon: CalendarDays },
  { id: 'cordir', label: 'Cordir', description: 'Les membres du comité autorisés', icon: Users },
  { id: 'training', label: 'Entraînement', description: 'Les entraîneurs habilités du club', icon: GraduationCap },
] satisfies Array<{ id: CalendarScope; label: string; description: string; icon: typeof CalendarDays }>;
type PrivateCalendar = { scope: PrivateCalendarScope; events: PublicEvent[] };
type CalendarState = 'idle' | 'loading' | 'ready' | 'denied' | 'error';
type ExportSelection = { from?: string; to?: string; eventId?: string };

function failureMessage(failure: unknown) {
  return failure instanceof CalendarAccessError ? failure.message : 'La connexion à l’agenda est momentanément indisponible. Réessayez dans un instant.';
}
function cancelledRequest() { return new DOMException('La demande a été annulée.', 'AbortError'); }

export default function AgendaPage() {
  const configured = isMemberCalendarConfigured();
  const [scope, setScope] = useState<CalendarScope>('public');
  const scopeRef = useRef<CalendarScope>('public');
  const [session, setSession] = useState<CalendarSession | null>(null);
  const sessionRef = useRef<CalendarSession | null>(null);
  const [access, setAccess] = useState<CalendarAccess | null>(null);
  const [privateCalendar, setPrivateCalendar] = useState<PrivateCalendar | null>(null);
  const [calendarState, setCalendarState] = useState<CalendarState>('idle');
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [checking, setChecking] = useState(false);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const pending = useRef<'login' | 'calendar' | 'export' | null>(null);
  const refreshView = useRef<() => Promise<void>>(async () => {});

  function cancelRequests() {
    generation.current++;
    controller.current?.abort(); controller.current = null; pending.current = null;
    setConnecting(false); setChecking(false);
  }
  function clearPrivateCalendar() { setPrivateCalendar(null); setAccess(null); }
  function closeSession(message = '') {
    const previous = sessionRef.current;
    cancelRequests(); sessionRef.current = null; setSession(null);
    clearPrivateCalendar(); setCalendarState('idle'); setEmail(''); setPassword(''); setError(message);
    if (previous) void signOutMemberCalendar(previous).catch(() => { /* The local session is already gone. */ });
  }
  function handleFailure(failure: unknown) {
    const message = failureMessage(failure);
    if (failure instanceof CalendarAccessError && (failure.status === 401 || failure.status === 403)) {
      closeSession(message);
      return;
    }
    clearPrivateCalendar(); setCalendarState('error'); setError(message);
  }
  function isCurrent(epoch: number, request: AbortController, requestedScope: CalendarScope) {
    return epoch === generation.current && !request.signal.aborted && scopeRef.current === requestedScope;
  }
  function limitRequest(request: AbortController, valid: () => boolean) {
    return window.setTimeout(() => {
      if (!valid()) return;
      request.abort(); controller.current = null; pending.current = null;
      setConnecting(false); setChecking(false);
      handleFailure(new CalendarAccessError('unavailable', 'La vérification de l’agenda prend trop de temps. Réessayez dans un instant.', 503));
    }, 25_000);
  }
  async function freshSession(current: CalendarSession, request: AbortController, valid: () => boolean) {
    if (current.expiresAt > Date.now() + 60_000) return current;
    const refreshed = await refreshMemberCalendarSession(current, request.signal);
    if (!valid()) throw cancelledRequest();
    sessionRef.current = refreshed; setSession(refreshed);
    return refreshed;
  }

  async function loadPrivateCalendar() {
    const requestedScope = scopeRef.current, currentSession = sessionRef.current;
    if (!configured || requestedScope === 'public' || !currentSession || pending.current) return;
    const request = new AbortController(), epoch = generation.current;
    const valid = () => isCurrent(epoch, request, requestedScope);
    controller.current = request; pending.current = 'calendar'; setChecking(true); setError('');
    const timeout = limitRequest(request, valid);
    if (privateCalendar?.scope !== requestedScope) setCalendarState('loading');
    try {
      const current = await freshSession(currentSession, request, valid);
      const permissions = await fetchMemberCalendarAccess(current, request.signal);
      if (!valid()) return;
      setAccess(permissions);
      if (!permissions[requestedScope]) {
        setPrivateCalendar(null); setCalendarState('denied'); return;
      }
      const events = await fetchMemberCalendarEvents(current, requestedScope, request.signal);
      if (!valid()) return;
      setPrivateCalendar({ scope: requestedScope, events }); setCalendarState('ready');
    } catch (failure) { if (valid()) handleFailure(failure); }
    finally {
      window.clearTimeout(timeout);
      if (valid()) { controller.current = null; pending.current = null; setChecking(false); }
    }
  }
  refreshView.current = loadPrivateCalendar;

  useEffect(() => {
    if (!configured || scope === 'public' || !session?.userId) return;
    const refresh = () => { if (document.visibilityState === 'visible') void refreshView.current(); };
    void refreshView.current();
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [configured, scope, session?.userId]);

  useEffect(() => () => {
    generation.current++; controller.current?.abort(); controller.current = null;
    pending.current = null; sessionRef.current = null;
  }, []);

  function chooseScope(next: CalendarScope) {
    if (next === scopeRef.current) return;
    cancelRequests(); scopeRef.current = next; setScope(next);
    clearPrivateCalendar(); setError(''); setEmail(''); setPassword('');
    setCalendarState(next !== 'public' && sessionRef.current ? 'loading' : 'idle');
  }
  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!configured || scopeRef.current === 'public' || pending.current || !email.trim() || !password) return;
    const address = email.trim(), secret = password, requestedScope = scopeRef.current;
    cancelRequests(); clearPrivateCalendar(); setError(''); setPassword(''); setConnecting(true);
    const request = new AbortController(), epoch = generation.current;
    const valid = () => isCurrent(epoch, request, requestedScope);
    controller.current = request; pending.current = 'login';
    const timeout = limitRequest(request, valid);
    try {
      const next = await signInMemberCalendar(address, secret, request.signal);
      if (!valid()) { void signOutMemberCalendar(next).catch(() => {}); return; }
      sessionRef.current = next; setSession(next); setEmail(''); setCalendarState('loading');
    } catch (failure) { if (valid()) handleFailure(failure); }
    finally { window.clearTimeout(timeout); if (valid()) { controller.current = null; pending.current = null; setConnecting(false); } }
  }
  async function exportPrivateCalendar(requestedScope: PrivateCalendarScope, selection: ExportSelection) {
    const currentSession = sessionRef.current;
    if (!currentSession || requestedScope !== scopeRef.current || !configured) throw cancelledRequest();
    if (pending.current) throw new Error('Une vérification est en cours. Réessayez dans un instant.');
    const request = new AbortController(), epoch = generation.current;
    const valid = () => isCurrent(epoch, request, requestedScope);
    controller.current = request; pending.current = 'export'; setChecking(true); setError('');
    const timeout = limitRequest(request, valid);
    let denied = false;
    try {
      const current = await freshSession(currentSession, request, valid);
      const permissions = await fetchMemberCalendarAccess(current, request.signal);
      if (!valid()) throw cancelledRequest();
      setAccess(permissions);
      if (!permissions[requestedScope]) {
        denied = true; setPrivateCalendar(null); setCalendarState('denied');
        throw new Error('Votre compte n’est plus autorisé à consulter cet agenda.');
      }
      const content = await exportMemberCalendar(current, requestedScope, selection, request.signal);
      if (!valid()) throw cancelledRequest();
      return content;
    } catch (failure) {
      if (valid() && !denied) handleFailure(failure);
      throw failure;
    } finally { window.clearTimeout(timeout); if (valid()) { controller.current = null; pending.current = null; setChecking(false); } }
  }

  const scopedSettings = useMemo(() => privateCalendar && privateCalendar.scope === scope ? {
    ...settings,
    season: { ...settings.season, agendaNote: scope === 'cordir' ? 'Agenda réservé aux membres autorisés du Cordir.' : 'Agenda réservé aux entraîneurs dont le diplôme ouvre cet accès.' },
    events: privateCalendar.events,
  } : null, [privateCalendar, scope]);
  const selectedScope = SCOPES.find(item => item.id === scope)!;
  const contactHref = `mailto:${settings.contact.email}?subject=${encodeURIComponent('Accès à l’agenda ' + selectedScope.label)}`;

  return <div className="site-page agenda-page">
    <a className="site-skip" href="#agenda-contenu">Aller au calendrier</a>
    <PublicHeader current="agenda" />
    <main className="agenda-container agenda-main" id="agenda-contenu">
      <section className="agenda-intro" aria-labelledby="agenda-title">
        <div>
          <p className="agenda-eyebrow"><span /> NOS PROCHAINS RENDEZ-VOUS</p>
          <h1 id="agenda-title">L’agenda du club<span>.</span></h1>
          <p className="agenda-intro-copy">Les entraînements, les formations, les sorties.<br className="agenda-intro-break" /> Chaque rendez-vous, dans le bon agenda.</p>
        </div>
        <div className="agenda-intro-aside">
          <span className="agenda-season-pill"><CalendarDays size={17} /> Saison {settings.season.name}</span>
          <a href={`mailto:${settings.contact.email}?subject=${encodeURIComponent('Une question sur le planning du club')}`}><Mail size={15} /> Une question sur le programme ?</a>
        </div>
      </section>

      <nav className="agenda-scope-selector" aria-label="Choisir un agenda">
        {SCOPES.map(item => <button key={item.id} type="button" className="agenda-scope-button" aria-pressed={scope === item.id} aria-controls="agenda-scope-content" onClick={() => chooseScope(item.id)}>
          <item.icon size={22} aria-hidden="true" /><span><strong>{item.label}</strong><small>{item.description}</small></span>
          {item.id !== 'public' && <LockKeyhole className="agenda-scope-lock" size={15} aria-label="Accès réservé" />}
        </button>)}
      </nav>

      <div id="agenda-scope-content" className="agenda-scope-content">
        {scope === 'public' ? <ClubCalendar key="public" settings={settings} scope="public" /> : <>
          {session && <div className="agenda-member-session"><div><ShieldCheck size={18}/><span>Connecté avec <strong>{session.email}</strong></span></div><div className="agenda-member-session-actions">
            <span className="agenda-access-status" role="status">{checking ? <><LoaderCircle size={14} className="agenda-loading-icon"/> Vérification de l’accès…</> : access?.[scope] ? 'Accès vérifié' : 'Espace membre'}</span>
            <button type="button" className="calendar-outline-button" disabled={checking} onClick={() => void refreshView.current()} aria-label="Actualiser l’agenda et vérifier les accès"><RefreshCw size={15}/>Actualiser</button>
            <button type="button" className="calendar-outline-button" onClick={() => closeSession()}><LogOut size={15}/>Déconnecter</button>
          </div></div>}

          {!configured ? <section className="agenda-access-panel" aria-labelledby="agenda-access-title">
            <span className="agenda-access-icon"><LockKeyhole size={27}/></span><p className="agenda-access-eyebrow">AGENDA {selectedScope.label.toLocaleUpperCase('fr-FR')}</p>
            <h2 id="agenda-access-title">Cet agenda est en cours d’activation.</h2>
            <p>L’accès des membres doit être activé par le club avant l’ouverture de cet espace.</p>
            <div className="agenda-access-actions"><button type="button" className="calendar-primary-button" onClick={() => chooseScope('public')}>Voir l’agenda public</button><a className="calendar-outline-button" href={contactHref}><Mail size={16}/>Contacter le club</a></div>
          </section> : !session ? <section className="agenda-access-panel agenda-sign-in-panel" aria-labelledby="agenda-access-title">
            <div className="agenda-sign-in-intro"><span className="agenda-access-icon"><LockKeyhole size={27}/></span><p className="agenda-access-eyebrow">AGENDA {selectedScope.label.toLocaleUpperCase('fr-FR')}</p><h2 id="agenda-access-title">Connectez-vous à votre espace membre.</h2><p>{scope === 'cordir' ? 'Cet agenda est réservé aux membres autorisés du Cordir.' : 'Cet agenda est réservé aux entraîneurs habilités selon les diplômes renseignés par le club.'}</p><a className="agenda-access-contact" href={contactHref}><Mail size={16}/>Besoin d’un accès ? Contactez le club.</a></div>
            <form className="agenda-sign-in-form" onSubmit={connect} aria-label="Connexion aux agendas privés">
              <label htmlFor="agenda-member-email">Adresse email<input id="agenda-member-email" name="email" type="email" autoComplete="email" required maxLength={254} value={email} disabled={connecting} onChange={event => setEmail(event.target.value)} /></label>
              <label htmlFor="agenda-member-password">Mot de passe<input id="agenda-member-password" name="password" type="password" autoComplete="current-password" required maxLength={1024} value={password} disabled={connecting} onChange={event => setPassword(event.target.value)} /></label>
              {error && <p className="agenda-access-error" role="alert">{error}</p>}
              <button type="submit" className="calendar-primary-button" disabled={connecting || !email.trim() || !password}>{connecting ? <LoaderCircle size={18} className="agenda-loading-icon"/> : <LockKeyhole size={17}/>} {connecting ? 'Connexion…' : 'Se connecter'}</button>
              <p className="agenda-sign-in-note">Utilisez le compte membre activé par le club.</p>
            </form>
          </section> : calendarState === 'denied' ? <section className="agenda-access-panel" aria-labelledby="agenda-access-title">
            <span className="agenda-access-icon"><LockKeyhole size={27}/></span><p className="agenda-access-eyebrow">ACCÈS RÉSERVÉ</p><h2 id="agenda-access-title">Votre compte n’a pas accès à cet agenda.</h2>
            <p>{scope === 'cordir' ? 'Un administrateur du club doit vous autoriser à consulter l’agenda Cordir.' : 'L’accès Entraînement dépend des diplômes attribués à votre fiche membre et des habilitations définies par le club.'}</p>
            <div className="agenda-access-actions"><a className="calendar-primary-button" href={contactHref}><Mail size={16}/>Contacter le club</a><button type="button" className="calendar-outline-button" onClick={() => chooseScope('public')}>Voir l’agenda public</button></div>
          </section> : calendarState === 'error' ? <section className="agenda-access-panel agenda-access-failure" role="alert" aria-labelledby="agenda-access-title">
            <span className="agenda-access-icon"><LockKeyhole size={27}/></span><h2 id="agenda-access-title">L’agenda n’a pas pu être vérifié.</h2><p>{error}</p>
            <div className="agenda-access-actions"><button type="button" className="calendar-primary-button" disabled={checking} onClick={() => void refreshView.current()}><RefreshCw size={17}/>Réessayer</button><a className="calendar-outline-button" href={contactHref}>Contacter le club</a></div>
          </section> : calendarState === 'ready' && scopedSettings ? <ClubCalendar key={scope} settings={scopedSettings} scope={scope} onPrivateExport={exportPrivateCalendar} exportDisabled={checking} /> : <section className="agenda-access-panel agenda-access-loading" role="status" aria-live="polite"><LoaderCircle className="agenda-loading-icon" size={29}/><h2>Ouverture de l’agenda {selectedScope.label}…</h2><p>Vérification de vos accès et chargement des rendez-vous.</p></section>}
        </>}
      </div>

      <footer className="agenda-page-footer">
        <p>Les Hippocampes du Robec <span>·</span> {settings.contact.venueShort}</p>
        {scope === 'public' && settings.season.calendarImage && <a href={mediaUrl(settings.season.calendarImage)} target="_blank" rel="noopener noreferrer">Voir le planning d’origine <ExternalLink size={14} /><span className="calendar-sr-only"> (nouvel onglet)</span></a>}
      </footer>
    </main>
  </div>;
}
