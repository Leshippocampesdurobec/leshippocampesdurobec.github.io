import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, LoaderCircle, RefreshCw, UserPlus, XCircle } from 'lucide-react';
import { CalendarAccessError, cancelSelf, fetchOwnParticipation, registerSelf } from '../../lib/calendar-access';
import type { OwnParticipationSummary } from '../../lib/club-participation';
import type { PublicEvent } from '../../lib/public-site-content';
import MemberAccessPanel from './MemberAccessPanel';
import { useMemberSession } from './MemberSessionProvider';
import './members.css';

type PendingMutation = { action: 'register'; eventKey: string; requestId: string; expectedTerms: { totalCents: number | null; depositCents: number | null } } | { action: 'cancel'; eventKey: string; registrationId: string; cycle: number; requestId: string };
function money(cents: number) { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(cents / 100); }
function isAbort(failure: unknown) { return failure instanceof DOMException && failure.name === 'AbortError'; }

export default function OutingRegistration({ eventKey, event, onChange }: { eventKey: string; event?: PublicEvent; onChange?: (summary: OwnParticipationSummary) => void }) {
  const { configured, session, access, run, revision, error: sessionError } = useMemberSession();
  const [summary, setSummary] = useState<OwnParticipationSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const generation = useRef(0);
  const workingRef = useRef(false);
  const needsRefresh = useRef(false);
  const awaitingReconfirmation = useRef(false);
  const pendingMutation = useRef<PendingMutation | null>(null);
  const currentIdentity = useRef('');
  const currentEvent = useRef(eventKey);
  const notify = useRef(onChange);
  currentIdentity.current = session?.userId || ''; currentEvent.current = eventKey; notify.current = onChange;

  const refresh = useCallback(async () => {
    if (!configured || !session) return;
    if (workingRef.current) { needsRefresh.current = true; return; }
    const request = ++generation.current; setLoading(true); setError(''); setNotice('');
    try {
      const value = await run((current, signal) => fetchOwnParticipation(current, eventKey, signal));
      if (request !== generation.current) return;
      setSummary(value); notify.current?.(value);
      if (awaitingReconfirmation.current) { setNotice('Votre situation a été actualisée. Vérifiez le tarif affiché avant de confirmer une nouvelle demande.'); awaitingReconfirmation.current = false; }
      const pending = pendingMutation.current;
      if (pending && ((pending.action === 'register' && value.ownRegistration?.status === 'registered') || (pending.action === 'cancel' && value.ownRegistration?.status === 'cancelled'))) {
        pendingMutation.current = null; setUncertain(false); setConfirmCancel(false);
      }
    } catch (failure) {
      if (request !== generation.current || isAbort(failure)) return;
      setSummary(null); setError(failure instanceof Error ? failure.message : 'Votre participation n’a pas pu être vérifiée.');
    } finally { if (request === generation.current) setLoading(false); }
  }, [configured, session?.userId, eventKey, run]);

  useEffect(() => {
    generation.current++; workingRef.current = false; needsRefresh.current = false; awaitingReconfirmation.current = false; pendingMutation.current = null;
    setSummary(null); setError(''); setNotice(''); setWorking(false); setLoading(false); setUncertain(false); setConfirmCancel(false);
    return () => { generation.current++; };
  }, [eventKey, session?.userId]);
  useEffect(() => {
    if (!session || !access?.members) { setSummary(null); return; }
    void refresh();
  }, [session?.userId, access?.members, revision, refresh]);

  async function mutate(action: 'register' | 'cancel', retry = false) {
    if (!session || !access?.members || workingRef.current || loading) return;
    let input = retry ? pendingMutation.current : null;
    if (!input) {
      if (action === 'register') {
        if (!summary?.canRegister || !summary.terms || summary.terms.totalCents === null || summary.terms.depositCents === null) return;
        input = { action, eventKey, requestId: crypto.randomUUID(), expectedTerms: { totalCents: summary.terms.totalCents, depositCents: summary.terms.depositCents } };
      } else {
        if (!summary?.canCancel || !summary.ownRegistration) return;
        input = { action, eventKey, registrationId: summary.ownRegistration.id, cycle: summary.ownRegistration.cycle, requestId: crypto.randomUUID() };
      }
    }
    if (input.eventKey !== eventKey) return;
    const requestInput = input;
    pendingMutation.current = input;
    const request = ++generation.current, userId = session.userId;
    const stillCurrent = () => request === generation.current && currentIdentity.current === userId && currentEvent.current === eventKey;
    workingRef.current = true; setWorking(true); setError(''); setNotice('');
    try {
      const value = await run((current, signal) => requestInput.action === 'register'
        ? registerSelf(current, { eventKey: requestInput.eventKey, requestId: requestInput.requestId, expectedTerms: requestInput.expectedTerms }, signal)
        : cancelSelf(current, { eventKey: requestInput.eventKey, registrationId: requestInput.registrationId, cycle: requestInput.cycle, requestId: requestInput.requestId }, signal));
      if (!stillCurrent()) return;
      setSummary(value); notify.current?.(value); pendingMutation.current = null; setUncertain(false); setConfirmCancel(false);
      setNotice(input.action === 'register' && value.ownRegistration?.status === 'registered' ? 'Votre inscription est enregistrée.' : input.action === 'cancel' && value.ownRegistration?.status === 'cancelled' ? 'Votre participation est annulée.' : 'Votre situation a été actualisée.');
    } catch (failure) {
      if (!stillCurrent() || isAbort(failure)) return;
      const conflict = failure instanceof CalendarAccessError && failure.status === 409;
      const ambiguous = !(failure instanceof CalendarAccessError) || !failure.status || failure.status >= 500;
      setUncertain(ambiguous);
      setError(conflict ? 'Votre situation ou le tarif a changé. Vérifiez les informations actualisées avant de confirmer à nouveau.' : ambiguous ? 'La réponse du serveur n’a pas pu être confirmée. Vérifiez votre situation ou réessayez la même demande.' : failure instanceof Error ? failure.message : 'La demande a été refusée.');
      if (!ambiguous) pendingMutation.current = null;
      if (conflict) { needsRefresh.current = true; awaitingReconfirmation.current = true; }
    } finally {
      if (stillCurrent()) {
        workingRef.current = false; setWorking(false);
        if (needsRefresh.current) { needsRefresh.current = false; void refresh(); }
      }
    }
  }

  if (!configured || !session) return <div className="outing-registration"><MemberAccessPanel compact title="Connectez-vous pour vous inscrire." description={event ? `Votre compte membre permet de gérer votre participation à « ${event.title} ».` : 'Votre compte membre permet de gérer votre participation à cet événement.'} unavailableTitle="Les inscriptions en ligne ne sont pas encore activées." unavailableDescription="Contactez le club pour participer à cet événement. Aucune inscription en ligne n’est enregistrée pour le moment."/></div>;
  if (!access?.members) return <section className="outing-registration"><h3>Votre participation</h3><p role="status">{sessionError || 'Vérification de vos accès…'}</p><button className="member-button" disabled={loading || working} onClick={() => void refresh()}><RefreshCw size={15}/>Vérifier mon accès</button></section>;
  const registration = summary?.ownRegistration;
  const prices = registration?.status === 'registered' ? registration : summary?.terms;
  return <section className="outing-registration" aria-label="Mon inscription à l’événement">
    <h3>Votre participation</h3>
    {loading && <p className="member-loading" role="status"><LoaderCircle className="member-spin" size={17}/>Vérification de votre inscription…</p>}
    {error && <div className="member-error" role="alert">{error}</div>}
    {notice && <div className="member-status-message" role="status">{notice}</div>}
    {summary && <>
      {registration && <span className={`member-badge${registration.status === 'cancelled' ? ' is-cancelled' : ''}`}>{registration.status === 'registered' ? <CheckCircle2 size={13}/> : <XCircle size={13}/>} {registration.status === 'registered' ? 'Vous êtes inscrit' : 'Participation annulée'}</span>}
      <p>{summary.reason}</p>
      {prices && <div className="member-financial-summary"><span>Tarif prévu<strong>{prices.totalCents === null ? 'À préciser par le club' : prices.totalCents === 0 ? 'Gratuit' : money(prices.totalCents)}</strong></span><span>Acompte prévu<strong>{prices.depositCents === null ? 'À préciser par le club' : prices.depositCents === 0 ? 'Sans acompte' : money(prices.depositCents)}</strong></span></div>}
      {registration?.status === 'registered' && registration.paidCents > 0 && <p>Versements enregistrés par le club : <strong>{money(registration.paidCents)}</strong>{registration.balanceCents !== null && <> · reste à régler : <strong>{money(registration.balanceCents)}</strong></>}.</p>}
    </>}
    {uncertain ? <div className="member-inline-actions"><button className="member-button" disabled={loading || working} onClick={() => void refresh()}><RefreshCw size={16}/>Vérifier ma situation</button><button className="member-button member-button-primary" disabled={loading || working || !pendingMutation.current} onClick={() => pendingMutation.current && void mutate(pendingMutation.current.action, true)}>{working ? <LoaderCircle className="member-spin" size={16}/> : <RefreshCw size={16}/>}Réessayer la même demande</button></div> : <div className="member-inline-actions">
      {summary?.canRegister && summary.terms && summary.terms.totalCents !== null && summary.terms.depositCents !== null && <button className="member-button member-button-primary" disabled={loading || working} onClick={() => void mutate('register')}>{working ? <LoaderCircle className="member-spin" size={17}/> : <UserPlus size={17}/>} {working ? 'Enregistrement…' : registration?.status === 'cancelled' ? 'Me réinscrire' : 'M’inscrire'}</button>}
      {summary?.canCancel && !confirmCancel && <button className="member-button" disabled={loading || working} onClick={() => setConfirmCancel(true)}><XCircle size={16}/>Annuler ma participation</button>}
      <button className="member-button" disabled={loading || working} onClick={() => void refresh()}><RefreshCw size={15}/>Actualiser</button>
    </div>}
    {confirmCancel && !uncertain && <div className="member-confirmation"><p>Confirmer l’annulation de votre participation{event ? ` à « ${event.title} »` : ''} ?{registration && registration.paidCents > 0 && ' Les versements enregistrés restent dans votre dossier ; contactez le club pour leur suivi.'}</p><div className="member-inline-actions"><button className="member-button" disabled={working} onClick={() => setConfirmCancel(false)}>Garder mon inscription</button><button className="member-button member-button-danger" disabled={working || loading} onClick={() => void mutate('cancel')}>{working ? <LoaderCircle className="member-spin" size={16}/> : <XCircle size={16}/>}Confirmer l’annulation</button></div></div>}
  </section>;
}
