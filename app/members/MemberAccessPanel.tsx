import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, LoaderCircle, LockKeyhole, Mail } from 'lucide-react';
import { CalendarAccessError } from '../../lib/calendar-access';
import { requestMemberPasswordReset } from '../../lib/member-account-auth';
import { publicSiteSettings as settings } from '../../lib/public-site-content';
import { useMemberSession } from './MemberSessionProvider';
import './members.css';

export default function MemberAccessPanel({ title = 'Connectez-vous à votre espace membre.', description = 'Retrouvez vos inscriptions et les rendez-vous réservés à votre compte.', compact = false, unavailableTitle = 'L’espace membre est en cours d’activation.', unavailableDescription = 'La connexion par e-mail et les inscriptions en ligne seront disponibles lorsque le service du club sera activé.' }: {
  title?: string; description?: string; compact?: boolean; unavailableTitle?: string; unavailableDescription?: string;
}) {
  const { configured, session, busy, error, signIn } = useMemberSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'login' | 'reset' | 'sent'>('login');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState('');
  const resetRequest = useRef<AbortController | null>(null);
  const resetEpoch = useRef(0);
  const resetLock = useRef(false);
  const resetEmailInput = useRef<HTMLInputElement | null>(null);
  const id = useId();
  useEffect(() => {
    setPassword('');
    if (session) { setEmail(''); setMode('login'); setResetError(''); }
    resetEpoch.current++; resetRequest.current?.abort(); resetRequest.current = null; resetLock.current = false; setResetBusy(false);
    return () => { resetEpoch.current++; resetRequest.current?.abort(); resetRequest.current = null; resetLock.current = false; };
  }, [session?.userId]);
  useEffect(() => { if (mode === 'reset') resetEmailInput.current?.focus(); }, [mode]);
  function changeMode(next: 'login' | 'reset') {
    resetEpoch.current++; resetRequest.current?.abort(); resetRequest.current = null; resetLock.current = false;
    setPassword(''); setResetError(''); setResetBusy(false); setMode(next);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || resetLock.current || mode !== 'login' || !configured || !email.trim() || !password) return;
    const secret = password; setPassword('');
    if (await signIn(email, secret)) setEmail('');
  }
  async function requestReset(event: FormEvent) {
    event.preventDefault();
    if (busy || resetLock.current || mode !== 'reset' || !configured || !email.trim()) return;
    const currentEpoch = ++resetEpoch.current;
    const request = new AbortController(); resetRequest.current = request; resetLock.current = true;
    setResetBusy(true); setResetError('');
    try {
      await requestMemberPasswordReset(email, request.signal);
      if (currentEpoch !== resetEpoch.current || request.signal.aborted) return;
      setMode('sent');
    } catch (failure) {
      if (currentEpoch !== resetEpoch.current || request.signal.aborted) return;
      setResetError(failure instanceof CalendarAccessError ? failure.message : 'La demande n’a pas pu être confirmée. Réessayez dans un instant.');
    } finally {
      if (currentEpoch === resetEpoch.current) { resetRequest.current = null; resetLock.current = false; setResetBusy(false); }
    }
  }
  if (session) return null;
  const displayedTitle = !configured ? unavailableTitle : mode === 'login' ? title : mode === 'sent' ? 'Consultez votre messagerie.' : 'Retrouver votre accès.';
  const displayedDescription = !configured ? unavailableDescription : mode === 'login' ? description : 'Utilisez l’adresse e-mail de votre compte pour choisir un nouveau mot de passe.';
  return <section className={`member-access-panel${compact ? ' is-compact' : ''}`} aria-labelledby={`${id}-title`}>
    <div className="member-access-intro"><span className="member-access-icon"><LockKeyhole size={25}/></span><p className="member-eyebrow">ESPACE MEMBRE</p><h2 id={`${id}-title`}>{displayedTitle}</h2><p>{displayedDescription}</p><a className="member-contact-link" href={`mailto:${settings.contact.email}?subject=${encodeURIComponent('Accès à mon espace membre')}`}><Mail size={16}/>Contacter le club</a></div>
    {configured && mode === 'login' && <form className="member-sign-in-form" onSubmit={submit} aria-label="Connexion à l’espace membre">
      <label htmlFor={`${id}-email`}>Adresse e-mail<input id={`${id}-email`} name="email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} disabled={busy}/></label>
      <label htmlFor={`${id}-password`}>Mot de passe<input id={`${id}-password`} name="password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required maxLength={1024} disabled={busy}/></label>
      <button type="button" className="member-text-button member-forgot-password" disabled={busy} onClick={() => changeMode('reset')}>Mot de passe oublié ?</button>
      {error && <p className="member-error" role="alert">{error}</p>}
      <button type="submit" className="member-button member-button-primary" disabled={busy || !email.trim() || !password}>{busy ? <LoaderCircle size={17} className="member-spin"/> : <LockKeyhole size={17}/>} {busy ? 'Vérification du compte…' : 'Se connecter'}</button>
      <p className="member-form-note">Utilisez le compte activé par le club. Votre connexion reste dans cet onglet pendant la navigation sur le site.</p>
    </form>}
    {configured && mode !== 'login' && <form className="member-sign-in-form" onSubmit={requestReset} aria-label="Récupération du mot de passe">
      {mode === 'sent' ? <><p className="member-status-message" role="status">Si cette adresse possède un compte, vous recevrez un lien pour choisir un nouveau mot de passe.</p><p className="member-form-note">Vérifiez aussi vos courriers indésirables. Si vous n’avez pas encore de compte, contactez le club pour recevoir une invitation.</p></> : <>
        <label htmlFor={`${id}-reset-email`}>Adresse e-mail<input ref={resetEmailInput} id={`${id}-reset-email`} name="recovery-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} disabled={busy || resetBusy}/></label>
        {resetError && <p className="member-error" role="alert">{resetError}</p>}
        <button type="submit" className="member-button member-button-primary" disabled={busy || resetBusy || !email.trim()}>{resetBusy ? <LoaderCircle size={17} className="member-spin"/> : <Mail size={17}/>} {resetBusy ? 'Demande en cours…' : 'Recevoir un lien de récupération'}</button>
        <p className="member-form-note">L’accès est réservé aux adhérents invités par le club.</p>
      </>}
      <button type="button" className="member-text-button" onClick={() => changeMode('login')}><ArrowLeft size={16}/>Revenir à la connexion</button>
    </form>}
  </section>;
}
