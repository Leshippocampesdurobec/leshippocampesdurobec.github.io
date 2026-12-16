'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, CalendarDays, Clock3, LoaderCircle, LockKeyhole, MapPin, RefreshCw, Users } from 'lucide-react';
import { CalendarAccessError, fetchMemberCalendarEvents } from '../../lib/calendar-access';
import { publicSiteSettings as settings, type PublicEvent } from '../../lib/public-site-content';
import { siteUrl } from '../../lib/site-delivery';
import { useMemberSession } from '../members/MemberSessionProvider';
import MemberAccessPanel from '../members/MemberAccessPanel';
import OutingRegistration from '../members/OutingRegistration';
import './outings.css';

type OutingScope = 'public' | 'members';
type PrivateOutings = { userId: string; revision: number; events: PublicEvent[] };
const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
function todayInParis() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  return `${parts.find(part => part.type === 'year')?.value}-${parts.find(part => part.type === 'month')?.value}-${parts.find(part => part.type === 'day')?.value}`;
}
function upcomingOutings(events: PublicEvent[], today: string) {
  return events.filter(event => event.calendarCategory === 'sortie' && Boolean(event.date) && (event.endDate || event.date) >= today)
    .sort((left, right) => left.date.localeCompare(right.date) || left.startTime.localeCompare(right.startTime) || left.title.localeCompare(right.title, 'fr'));
}
function agendaLink(event: PublicEvent, scope: OutingScope) {
  const query = new URLSearchParams({ scope, event: event.id, month: event.date.slice(0, 7) });
  return siteUrl('/agenda/') + '?' + query.toString();
}
function eventDate(event: PublicEvent) {
  const first = DATE_FORMAT.format(new Date(event.date + 'T12:00:00Z'));
  return event.endDate && event.endDate !== event.date ? `Du ${first} au ${DATE_FORMAT.format(new Date(event.endDate + 'T12:00:00Z'))}` : first;
}

function OutingCard({ event, scope }: { event: PublicEvent; scope: OutingScope }) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const eventKey = `${scope === 'public' ? 'public' : 'private'}:${event.id}`;
  return <article className="outing-card">
    <div className="outing-card-heading"><span className="outing-audience">{scope === 'members' ? <LockKeyhole size={13} aria-hidden="true" /> : <CalendarDays size={13} aria-hidden="true" />}Agenda {scope === 'members' ? 'membres' : 'public'}</span><span className={`outing-status${event.status === 'tentative' ? ' is-tentative' : ''}`}>{event.status === 'tentative' ? 'À confirmer' : event.status === 'confirmed' ? 'Confirmée' : 'Au programme'}</span></div>
    <h4>{event.title}</h4>
    <div className="outing-facts"><span><CalendarDays size={17} aria-hidden="true" />{eventDate(event)}</span>{event.startTime && <span><Clock3 size={17} aria-hidden="true" />{event.startTime.replace(':', ' h ')}{event.endTime ? ' – ' + event.endTime.replace(':', ' h ') : ''}</span>}{event.location && <span><MapPin size={17} aria-hidden="true" />{event.location}</span>}</div>
    {event.description && <p className="outing-description">{event.description}</p>}
    <div className="outing-actions"><a href={agendaLink(event, scope)}>Voir dans l’agenda <ArrowRight size={16} aria-hidden="true" /></a><button type="button" aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(value => !value)}>{expanded ? 'Fermer' : 'Inscription et participation'}</button></div>
    {expanded && <div id={panelId} className="outing-registration-slot"><OutingRegistration eventKey={eventKey} event={event} /></div>}
  </article>;
}

export default function OutingsSection() {
  const member = useMemberSession();
  const memberRef = useRef(member); memberRef.current = member;
  const [today, setToday] = useState(todayInParis);
  const [privateOutings, setPrivateOutings] = useState<PrivateOutings | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const generation = useRef(0);
  const requestRef = useRef<AbortController | null>(null);
  const refreshView = useRef<() => Promise<void>>(async () => {});
  const userId = member.session?.userId || '';
  const allowed = member.access?.members === true;
  const publicOutings = useMemo(() => upcomingOutings(settings.events, today), [today]);
  const privateEvents = useMemo(() => allowed && privateOutings?.userId === userId && privateOutings.revision === member.revision ? upcomingOutings(privateOutings.events, today) : [], [allowed, privateOutings, userId, member.revision, today]);

  async function loadPrivateOutings() {
    const current = memberRef.current;
    if (!current.configured || !current.session || !current.access?.members || requestRef.current) return;
    const request = new AbortController(), epoch = generation.current;
    const requestedUser = current.session.userId, requestedRevision = current.revision;
    const valid = () => epoch === generation.current && !request.signal.aborted && memberRef.current.session?.userId === requestedUser && memberRef.current.revision === requestedRevision && memberRef.current.access?.members === true;
    requestRef.current = request; setChecking(true); setError('');
    const timeout = window.setTimeout(() => {
      if (!valid()) return;
      request.abort(); requestRef.current = null; setPrivateOutings(null); setState('error'); setChecking(false);
      setError('Le chargement des sorties prend trop de temps. Réessayez dans un instant.');
    }, 25_000);
    try {
      const events = await current.run(async (session, signal) => {
        const abort = () => request.abort();
        if (signal.aborted) request.abort();
        signal.addEventListener('abort', abort, { once: true });
        try {
          if (request.signal.aborted) throw new DOMException('La demande a été annulée.', 'AbortError');
          return await fetchMemberCalendarEvents(session, 'members', request.signal);
        } finally { signal.removeEventListener('abort', abort); }
      });
      if (!valid()) return;
      setPrivateOutings({ userId: requestedUser, revision: requestedRevision, events }); setState('ready');
    } catch (failure) {
      if (valid()) { setPrivateOutings(null); setState('error'); setError(failure instanceof CalendarAccessError ? failure.message : 'Les sorties du club n’ont pas pu être vérifiées. Réessayez dans un instant.'); }
    } finally { window.clearTimeout(timeout); if (valid()) { requestRef.current = null; setChecking(false); } }
  }
  refreshView.current = loadPrivateOutings;

  useEffect(() => {
    generation.current++; requestRef.current?.abort(); requestRef.current = null;
    setPrivateOutings(null); setChecking(false); setError('');
    if (!member.configured || !userId || !allowed) { setState('idle'); return; }
    setState('loading'); void refreshView.current();
  }, [member.configured, userId, member.revision, allowed]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      setToday(todayInParis());
      void refreshView.current();
    };
    const interval = window.setInterval(refresh, 120_000);
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  useEffect(() => () => { generation.current++; requestRef.current?.abort(); requestRef.current = null; }, []);

  return <div className="outings-section" id="prochaines-sorties">
    <div className="outings-section-heading"><div><p className="cp-kicker">LES PROCHAINS RENDEZ-VOUS</p><h3>On part ensemble ?</h3></div><a className="cp-text-link" href={siteUrl('/agenda/')}>Tout l’agenda <ArrowRight size={17} aria-hidden="true" /></a></div>
    <p className="outings-introduction">Les sorties en cours et à venir, avec leurs informations et leur espace d’inscription. Votre compte membre vous permet de retrouver et de suivre vos participations.</p>
    <section className="outings-group" aria-labelledby="public-outings-title"><div className="outings-group-heading"><h3 id="public-outings-title"><CalendarDays size={20} aria-hidden="true" />Les sorties annoncées au public</h3><span>{publicOutings.length} sortie{publicOutings.length > 1 ? 's' : ''}</span></div>{publicOutings.length ? <div className="outings-grid">{publicOutings.map(event => <OutingCard key={'public:' + event.id} event={event} scope="public" />)}</div> : <p className="outings-state">Aucune sortie publique datée n’est annoncée pour le moment.</p>}</section>
    <section className="outings-group outings-member-group" aria-labelledby="member-outings-title"><div className="outings-group-heading"><h3 id="member-outings-title"><Users size={20} aria-hidden="true" />Les sorties réservées au club</h3>{member.session && allowed && <button type="button" className="outings-refresh" disabled={checking || member.busy} onClick={() => void refreshView.current()}><RefreshCw size={15} aria-hidden="true" />Actualiser</button>}</div>
      {!member.configured || !member.session ? <MemberAccessPanel compact title="Retrouvez les sorties de votre club." description="Connectez-vous avec votre adresse e-mail pour consulter les sorties réservées aux membres et gérer vos inscriptions." unavailableTitle="Les inscriptions en ligne sont en cours d’activation." unavailableDescription="Le club prépare l’accès par e-mail aux sorties réservées aux membres. Vous pouvez déjà consulter les rendez-vous publics ci-dessus." /> : !member.access || state === 'error' ? <div className="outings-state outings-error" role="alert"><p>{error || member.error || 'Vos autorisations doivent être vérifiées avant de consulter les sorties.'}</p><button type="button" disabled={checking || member.busy} onClick={() => member.access ? void refreshView.current() : void member.run(async () => undefined).catch(() => {})}><RefreshCw size={15} aria-hidden="true" />Réessayer</button></div> : !allowed ? <div className="outings-state"><LockKeyhole size={23} aria-hidden="true" /><p>Votre compte n’a pas accès aux sorties réservées au club. Contactez un administrateur pour faire vérifier votre accès membre.</p></div> : state === 'ready' && privateOutings?.userId === userId && privateOutings.revision === member.revision ? privateEvents.length ? <div className="outings-grid">{privateEvents.map(event => <OutingCard key={'private:' + event.id} event={event} scope="members" />)}</div> : <p className="outings-state">Aucune nouvelle sortie réservée aux membres n’est annoncée pour le moment.</p> : <p className="outings-state" role="status"><LoaderCircle size={23} className="outings-spin" aria-hidden="true" />Vérification de vos accès et chargement des sorties…</p>}
    </section>
  </div>;
}
