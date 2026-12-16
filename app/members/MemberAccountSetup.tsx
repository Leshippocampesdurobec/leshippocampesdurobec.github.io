import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, LoaderCircle, LockKeyhole, Mail } from 'lucide-react';
import { CalendarAccessError, isMemberCalendarConfigured, signOutMemberCalendar, type CalendarSession } from '../../lib/calendar-access';
import { setMemberAccountPassword, verifyMemberAuthReturn, type MemberAuthAction } from '../../lib/member-account-auth';
import { publicSiteSettings as settings } from '../../lib/public-site-content';
import { mediaUrl, siteUrl } from '../../lib/site-delivery';
import { PublicFooter } from '../site/PublicLayout';
import './members.css';

type Step = 'ready' | 'verifying' | 'password' | 'saving' | 'complete' | 'unusable';
function safeError(failure: unknown, fallback: string) {
  return failure instanceof CalendarAccessError ? failure.message : fallback;
}
function revoke(session: CalendarSession) {
  return signOutMemberCalendar(session).catch(() => { /* The temporary session is still discarded locally. */ });
}

/** Account setup never opens the member workspace or calls its permission API. */
export default function MemberAccountSetup({ action, onReturn }: { action: MemberAuthAction; onReturn: () => void }) {
  const configured = isMemberCalendarConfigured();
  const [step, setStep] = useState<Step>('ready');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const temporarySession = useRef<CalendarSession | null>(null);
  const pending = useRef<AbortController | null>(null);
  const epoch = useRef(0);
  const locked = useRef(false);
  const passwordInput = useRef<HTMLInputElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const id = useId();
  const invalid = action.kind === 'invalid' || step === 'unusable';
  const invitation = action.kind !== 'invalid' && action.purpose === 'invite';
  const busy = step === 'verifying' || step === 'saving';
  const passwordLength = [...password].length;
  const confirmationLength = [...confirmation].length;

  useEffect(() => {
    setStep('ready'); setPassword(''); setConfirmation(''); setEmail(''); setError('');
    return () => {
      epoch.current++; pending.current?.abort(); pending.current = null; locked.current = false;
      const previous = temporarySession.current; temporarySession.current = null;
      if (previous) void revoke(previous);
    };
  }, [action]);
  useEffect(() => {
    if (step === 'password') passwordInput.current?.focus();
    else if (step === 'complete' || step === 'unusable') heading.current?.focus({ preventScroll: true });
  }, [step]);

  function leave() {
    epoch.current++; pending.current?.abort(); pending.current = null; locked.current = false;
    const previous = temporarySession.current; temporarySession.current = null;
    setPassword(''); setConfirmation(''); setEmail(''); setError('');
    if (previous) void revoke(previous);
    onReturn();
  }

  async function verify() {
    if (!configured || action.kind === 'invalid' || locked.current || step !== 'ready') return;
    const currentEpoch = ++epoch.current;
    const request = new AbortController(); pending.current = request; locked.current = true;
    const current = () => currentEpoch === epoch.current && !request.signal.aborted;
    setStep('verifying'); setError('');
    try {
      const candidate = await verifyMemberAuthReturn(action, request.signal);
      if (!current()) { void revoke(candidate); return; }
      temporarySession.current = candidate; setEmail(candidate.email); setStep('password');
    } catch (failure) {
      if (!current()) return;
      setError(safeError(failure, 'Le lien n’a pas pu être vérifié. Réessayez dans un instant.'));
      setStep(failure instanceof CalendarAccessError && ['validation', 'authentication'].includes(failure.code) ? 'unusable' : 'ready');
    } finally {
      if (currentEpoch === epoch.current) { pending.current = null; locked.current = false; }
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    if (!configured || locked.current || step !== 'password' || !temporarySession.current) return;
    if (passwordLength < 12 || passwordLength > 1024) { setError('Choisissez un mot de passe de 12 à 1 024 caractères.'); return; }
    if (password !== confirmation) { setError('Les deux mots de passe doivent être identiques.'); return; }
    const currentEpoch = ++epoch.current;
    const request = new AbortController(); pending.current = request; locked.current = true;
    const current = () => currentEpoch === epoch.current && !request.signal.aborted;
    const session = temporarySession.current;
    const nextPassword = password;
    setPassword(''); setConfirmation(''); setError(''); setStep('saving');
    try {
      await setMemberAccountPassword(session, nextPassword, request.signal);
      if (!current()) return;
      // The confirmed password change is followed by logout; account setup must
      // never silently turn a recovery link into an open club session.
      await revoke(session);
      if (temporarySession.current === session) temporarySession.current = null;
      if (!current()) return;
      setEmail(''); setStep('complete');
    } catch (failure) {
      if (!current()) return;
      setError(safeError(failure, 'La modification n’a pas pu être confirmée. Réessayez ou demandez un nouveau lien de récupération.'));
      if (failure instanceof CalendarAccessError && failure.code === 'authentication') {
        temporarySession.current = null; void revoke(session); setEmail(''); setStep('unusable');
      } else setStep('password');
    } finally {
      if (currentEpoch === epoch.current) { pending.current = null; locked.current = false; }
    }
  }

  const title = !configured ? 'L’espace membre est en cours d’activation.' : step === 'complete' ? 'Votre mot de passe est enregistré.' : invalid ? 'Ce lien ne permet pas de continuer.' : step === 'password' || step === 'saving' ? 'Choisissez votre mot de passe.' : invitation ? 'Bienvenue dans votre espace membre.' : 'Retrouvez l’accès à votre compte.';
  const description = !configured ? 'La connexion des adhérents n’est pas encore disponible. Le club pourra vous transmettre un nouveau lien après son activation.' : step === 'complete' ? 'Vous pouvez maintenant vous connecter avec votre adresse e-mail et votre nouveau mot de passe.' : invalid ? 'Le lien est invalide, a expiré ou a déjà été utilisé. Demandez un nouveau lien depuis « Mot de passe oublié », ou contactez le club pour une invitation.' : step === 'password' || step === 'saving' ? 'Utilisez au moins 12 caractères. Une phrase personnelle, longue et facile à retenir convient bien.' : invitation ? 'Continuez pour vérifier votre invitation et définir le mot de passe de votre compte.' : 'Continuez pour vérifier votre lien et choisir un nouveau mot de passe.';

  return <div className="site-page member-page member-account-page">
    <a className="site-skip" href="#member-account-content">Aller à mon compte</a>
    <header className="member-account-header"><div className="member-container"><a className="member-account-brand" href={siteUrl('/')} aria-label="Les Hippocampes du Robec, accueil"><img src={mediaUrl('/images/logo-club.jpg')} alt="" width="56" height="56"/><span>Les Hippocampes<small>DU ROBEC</small></span></a><button type="button" className="member-text-button" onClick={leave}><ArrowLeft size={16}/>Retour à la connexion</button></div></header>
    <main id="member-account-content" className="member-container member-account-main">
      <section className="member-account-card" aria-labelledby={`${id}-title`} aria-busy={busy}>
        <span className={'member-access-icon' + (step === 'complete' ? ' is-complete' : '')}>{step === 'complete' ? <CheckCircle2 size={26}/> : <KeyRound size={26}/>}</span>
        <p className="member-eyebrow">COMPTE ADHÉRENT</p>
        <h1 ref={heading} id={`${id}-title`} tabIndex={-1}>{title}</h1>
        <p className="member-account-description">{description}</p>
        {error && configured && <p className="member-error" role="alert">{error}</p>}
        {configured && !invalid && (step === 'ready' || step === 'verifying') && <div className="member-account-actions"><button type="button" className="member-button member-button-primary" disabled={busy} onClick={() => void verify()}>{busy ? <LoaderCircle size={18} className="member-spin"/> : <LockKeyhole size={18}/>} {busy ? 'Vérification du lien…' : 'Continuer'}</button></div>}
        {configured && (step === 'password' || step === 'saving') && <form className="member-sign-in-form member-password-form" onSubmit={savePassword} aria-label="Choisir le mot de passe du compte">
          {email && <p className="member-account-email"><Mail size={17}/><span>{email}</span></p>}
          <label htmlFor={`${id}-password`}>Nouveau mot de passe<input ref={passwordInput} id={`${id}-password`} name="new-password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={password} onChange={event => setPassword(event.target.value)} disabled={busy} aria-describedby={`${id}-password-help`}/></label>
          <label htmlFor={`${id}-confirmation`}>Confirmer le mot de passe<input id={`${id}-confirmation`} name="confirm-password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={busy}/></label>
          <p id={`${id}-password-help`} className="member-form-note">Votre mot de passe reste personnel. Le club ne vous demandera pas de le lui communiquer.</p>
          <button type="submit" className="member-button member-button-primary" disabled={busy || passwordLength < 12 || confirmationLength < 12}>{busy ? <LoaderCircle size={18} className="member-spin"/> : <KeyRound size={18}/>} {busy ? 'Enregistrement du mot de passe…' : 'Enregistrer mon mot de passe'}</button>
        </form>}
        {step === 'complete' && <p className="member-status-message" role="status">Le changement est confirmé. Connectez-vous pour retrouver les accès autorisés par le club.</p>}
        {(!configured || invalid || step === 'complete') && <div className="member-account-actions"><button type="button" className="member-button member-button-primary" onClick={leave}><ArrowLeft size={17}/>{step === 'complete' ? 'Aller à la connexion' : 'Revenir à la connexion'}</button>{step !== 'complete' && <a className="member-contact-link" href={`mailto:${settings.contact.email}?subject=${encodeURIComponent('Accès à mon espace membre')}`}><Mail size={16}/>Contacter le club</a>}</div>}
      </section>
    </main>
    <PublicFooter/>
  </div>;
}
