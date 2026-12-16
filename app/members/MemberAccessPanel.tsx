import { useEffect, useId, useState, type FormEvent } from 'react';
import { LoaderCircle, LockKeyhole, Mail } from 'lucide-react';
import { publicSiteSettings as settings } from '../../lib/public-site-content';
import { useMemberSession } from './MemberSessionProvider';
import './members.css';

export default function MemberAccessPanel({ title = 'Connectez-vous à votre espace membre.', description = 'Retrouvez vos inscriptions et les rendez-vous réservés à votre compte.', compact = false, unavailableTitle = 'L’espace membre est en cours d’activation.', unavailableDescription = 'La connexion par e-mail et les inscriptions en ligne seront disponibles lorsque le service du club sera activé.' }: {
  title?: string; description?: string; compact?: boolean; unavailableTitle?: string; unavailableDescription?: string;
}) {
  const { configured, session, busy, error, signIn } = useMemberSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const id = useId();
  useEffect(() => { setPassword(''); if (session) setEmail(''); }, [session?.userId]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !configured || !email.trim() || !password) return;
    const secret = password; setPassword('');
    if (await signIn(email, secret)) setEmail('');
  }
  if (session) return null;
  return <section className={`member-access-panel${compact ? ' is-compact' : ''}`} aria-labelledby={`${id}-title`}>
    <div className="member-access-intro"><span className="member-access-icon"><LockKeyhole size={25}/></span><p className="member-eyebrow">ESPACE MEMBRE</p><h2 id={`${id}-title`}>{configured ? title : unavailableTitle}</h2><p>{configured ? description : unavailableDescription}</p><a className="member-contact-link" href={`mailto:${settings.contact.email}?subject=${encodeURIComponent('Accès à mon espace membre')}`}><Mail size={16}/>Contacter le club</a></div>
    {configured && <form className="member-sign-in-form" onSubmit={submit} aria-label="Connexion à l’espace membre">
      <label htmlFor={`${id}-email`}>Adresse e-mail<input id={`${id}-email`} name="email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} disabled={busy}/></label>
      <label htmlFor={`${id}-password`}>Mot de passe<input id={`${id}-password`} name="password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required maxLength={1024} disabled={busy}/></label>
      {error && <p className="member-error" role="alert">{error}</p>}
      <button type="submit" className="member-button member-button-primary" disabled={busy || !email.trim() || !password}>{busy ? <LoaderCircle size={17} className="member-spin"/> : <LockKeyhole size={17}/>} {busy ? 'Vérification du compte…' : 'Se connecter'}</button>
      <p className="member-form-note">Utilisez le compte activé par le club. Votre connexion reste dans cet onglet pendant la navigation sur le site.</p>
    </form>}
  </section>;
}
