/** Public connection settings only. Secrets are never accepted in the Pages source. */
export function validateMemberCalendarConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(key => !['enabled', 'supabaseUrl', 'publishableKey'].includes(key))) throw new Error('Configuration de connexion aux agendas invalide.');
  if (typeof raw.enabled !== 'boolean' || typeof raw.supabaseUrl !== 'string' || typeof raw.publishableKey !== 'string') throw new Error('Configuration de connexion aux agendas incomplète.');
  const supabaseUrl = raw.supabaseUrl.replace(/\/$/, '');
  if (supabaseUrl && !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(supabaseUrl)) throw new Error('Utilisez l’adresse HTTPS du projet Supabase du club.');
  const publishableKey = raw.publishableKey;
  let publicKey = /^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(publishableKey);
  if (publishableKey.startsWith('eyJ')) {
    try { const parts = publishableKey.split('.'); publicKey = parts.length === 3 && JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'anon'; } catch { publicKey = false; }
  }
  if ((publishableKey && !publicKey) || (raw.enabled && (!supabaseUrl || !publicKey))) throw new Error('Seule une clé publique est autorisée dans le site. Les clés secrètes doivent rester sur le service.');
  return { enabled: raw.enabled, supabaseUrl, publishableKey };
}
