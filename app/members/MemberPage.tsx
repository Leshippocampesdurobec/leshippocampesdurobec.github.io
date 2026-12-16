import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, CheckCircle2, GraduationCap, LoaderCircle, LogOut, RefreshCw, Users } from 'lucide-react';
import { fetchMyParticipations } from '../../lib/calendar-access';
import type { OwnParticipationSummary } from '../../lib/club-participation';
import type { PublicEvent } from '../../lib/public-site-content';
import { siteUrl } from '../../lib/site-delivery';
import { PublicFooter, PublicHeader } from '../site/PublicLayout';
import MemberAccessPanel from './MemberAccessPanel';
import { useMemberSession } from './MemberSessionProvider';
import OutingRegistration from './OutingRegistration';
import './members.css';

type MyParticipation = { eventKey: string; event: PublicEvent | null; summary: OwnParticipationSummary };
function dateLabel(date: string) {
  if (!date) return 'Date à préciser';
  const parsed = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? 'Date à préciser' : new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).format(parsed);
}
function money(cents: number) { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(cents / 100); }

export default function MemberPage() {
  const { configured, session, access, busy, error: sessionError, signOut, run, revision } = useMemberSession();
  const [participations, setParticipations] = useState<MyParticipation[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (!configured || !session) return;
    const request = ++generation.current; setState('loading'); setError('');
    try {
      const values = await run((current, signal) => fetchMyParticipations(current, signal));
      if (request !== generation.current) return;
      setParticipations(values); setState('ready');
    } catch (failure) {
      if (request !== generation.current) return;
      setParticipations([]); setState('error'); setError(failure instanceof Error ? failure.message : 'Vos inscriptions n’ont pas pu être chargées.');
    }
  }, [configured, session?.userId, run]);

  useEffect(() => {
    generation.current++; setParticipations([]); setState('idle'); setError(''); setSelected('');
    if (session && access?.members) void refresh();
    return () => { generation.current++; };
  }, [session?.userId, access?.members, revision, refresh]);

  function updateParticipation(eventKey: string, summary: OwnParticipationSummary) {
    setParticipations(values => values.map(item => item.eventKey === eventKey ? { ...item, summary } : item));
  }
  const active = participations.filter(item => item.summary.ownRegistration?.status === 'registered');
  const cancelled = participations.filter(item => item.summary.ownRegistration?.status === 'cancelled');

  return <div className="site-page member-page">
    <a className="site-skip" href="#member-content">Aller à mon espace</a>
    <PublicHeader current="members"/>
    <main id="member-content" className="member-container member-main">
      <section className="member-intro"><div><p className="member-eyebrow">LES HIPPOCAMPES DU ROBEC</p><h1>Mon espace membre.</h1><p>{session ? access?.displayName ? `Bienvenue, ${access.displayName}. Retrouvez ici vos sorties et vos rendez-vous.` : 'Retrouvez ici vos sorties et vos rendez-vous.' : 'Un même compte pour les sorties du club, vos inscriptions et vos agendas.'}</p></div>{session && <div className="member-intro-actions"><button className="member-button" onClick={() => void signOut()}><LogOut size={17}/>Se déconnecter</button></div>}</section>
      {!session ? <MemberAccessPanel/> : !access?.members ? <section className="member-card" role={sessionError ? 'alert' : 'status'}><h2>{sessionError ? 'Vos accès n’ont pas pu être vérifiés.' : 'Vérification de votre compte…'}</h2><p>{sessionError || 'Les données personnelles seront affichées après confirmation de vos droits.'}</p><div className="member-inline-actions"><button className="member-button" disabled={busy} onClick={() => void refresh()}>{busy ? <LoaderCircle className="member-spin" size={17}/> : <RefreshCw size={17}/>}Réessayer</button></div></section> : <>
        <nav className="member-agendas" aria-label="Mes agendas"><a className="member-button" href={siteUrl('/agenda/')}><CalendarDays size={17}/>Agenda public</a><a className="member-button" href={siteUrl('/agenda/?scope=members')}><Users size={17}/>Agenda membres</a>{access.cordir && <a className="member-button" href={siteUrl('/agenda/?scope=cordir')}><Users size={17}/>Agenda CODIR</a>}{access.training && <a className="member-button" href={siteUrl('/agenda/?scope=training')}><GraduationCap size={17}/>Agenda Entraînement</a>}</nav>
        <div className="member-section-heading"><div><h2>Mes inscriptions</h2><p>Votre participation aux sorties du club, au même endroit.</p></div><button className="member-button" disabled={state === 'loading' || busy} onClick={() => void refresh()}>{state === 'loading' ? <LoaderCircle className="member-spin" size={16}/> : <RefreshCw size={16}/>}Actualiser</button></div>
        {state === 'error' ? <div className="member-error" role="alert">{error}</div> : state !== 'ready' ? <p className="member-loading" role="status"><LoaderCircle className="member-spin" size={20}/>Chargement de vos inscriptions…</p> : !participations.length ? <section className="member-card"><h2>Votre prochaine sortie commence ici.</h2><p>Vous n’avez pas encore d’inscription enregistrée. Retrouvez les prochaines sorties dans Nos activités ou dans l’agenda.</p><div className="member-inline-actions"><a className="member-button member-button-primary" href={siteUrl('/activites/#sorties')}>Découvrir les sorties</a></div></section> : <>
          <div className="member-list">{[...active, ...cancelled].map(item => {
            const registration = item.summary.ownRegistration!;
            return <article className="member-card" key={item.eventKey}><div className="member-registration-row"><div><span className={`member-badge${registration.status === 'cancelled' ? ' is-cancelled' : ''}`}>{registration.status === 'registered' && <CheckCircle2 size={12}/>} {registration.status === 'registered' ? 'Inscription enregistrée' : 'Participation annulée'}</span><h3>{item.event?.title || 'Événement indisponible'}</h3><div className="member-registration-meta"><span><CalendarDays size={15}/>{item.event?.date ? dateLabel(item.event.date) : 'Date non disponible'}</span>{item.event?.location && <span>{item.event.location}</span>}</div></div><button className="member-button" aria-expanded={selected === item.eventKey} onClick={() => setSelected(selected === item.eventKey ? '' : item.eventKey)}>{selected === item.eventKey ? 'Fermer le détail' : 'Gérer mon inscription'}</button></div>
              {(registration.totalCents !== null || registration.paidCents > 0) && <div className="member-financial-summary"><span>Montant prévu<strong>{registration.totalCents === null ? 'À préciser' : money(registration.totalCents)}</strong></span><span>Versements enregistrés<strong>{money(registration.paidCents)}</strong></span><span>{registration.status === 'cancelled' ? 'Solde enregistré' : 'Reste à régler'}<strong>{registration.balanceCents === null ? 'À préciser' : money(registration.balanceCents)}</strong></span></div>}
              {selected === item.eventKey && <OutingRegistration eventKey={item.eventKey} event={item.event || undefined} onChange={summary => updateParticipation(item.eventKey, summary)}/>}
            </article>;
          })}</div>
        </>}
      </>}
    </main>
    <PublicFooter/>
  </div>;
}
