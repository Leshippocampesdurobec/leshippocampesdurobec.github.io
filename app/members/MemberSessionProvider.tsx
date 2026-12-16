import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarAccessError, fetchMemberCalendarAccess, isMemberCalendarConfigured, refreshMemberCalendarSession, signInMemberCalendar, signOutMemberCalendar, type CalendarSession } from '../../lib/calendar-access';

export interface MemberAccess { members: boolean; cordir: boolean; training: boolean; displayName: string }
interface MemberSessionContextValue {
  configured: boolean;
  session: CalendarSession | null;
  access: MemberAccess | null;
  busy: boolean;
  error: string;
  signIn: (email: string, password: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  run: <T>(operation: (session: CalendarSession, signal: AbortSignal) => Promise<T>) => Promise<T>;
  revision: number;
}
const MemberSessionContext = createContext<MemberSessionContextValue | null>(null);
function cancelled() { return new DOMException('La session membre a été fermée.', 'AbortError'); }
function message(error: unknown) { return error instanceof CalendarAccessError ? error.message : 'Le service membre est momentanément indisponible. Réessayez dans un instant.'; }
function checkedAccess(raw: unknown): MemberAccess {
  const value = raw as Partial<MemberAccess> | null;
  if (!value || typeof value.members !== 'boolean' || typeof value.cordir !== 'boolean' || typeof value.training !== 'boolean' || typeof value.displayName !== 'string' || value.displayName.length > 300) throw new CalendarAccessError('unavailable', 'Les droits du compte membre n’ont pas pu être vérifiés.', 503);
  return { members: value.members, cordir: value.cordir, training: value.training, displayName: value.displayName };
}

/** One in-memory session for the public site. No tokens or registrations are persisted in the browser. */
export function MemberSessionProvider({ children }: { children: ReactNode }) {
  const configured = isMemberCalendarConfigured();
  const [session, setSession] = useState<CalendarSession | null>(null);
  const [access, setAccess] = useState<MemberAccess | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const sessionRef = useRef<CalendarSession | null>(null);
  const accessRef = useRef<MemberAccess | null>(null);
  const epoch = useRef(0);
  const pending = useRef(new Set<AbortController>());
  const loginPending = useRef(false);
  const lastVerifiedAt = useRef(0);
  const refreshed = useRef<{ epoch: number; promise: Promise<CalendarSession> } | null>(null);
  const verified = useRef<{ epoch: number; promise: Promise<MemberAccess> } | null>(null);

  const clearSession = useCallback((reason = '') => {
    const previous = sessionRef.current;
    epoch.current++;
    pending.current.forEach(request => request.abort()); pending.current.clear();
    refreshed.current = null; verified.current = null; loginPending.current = false; lastVerifiedAt.current = 0;
    sessionRef.current = null; accessRef.current = null;
    setSession(null); setAccess(null); setBusy(false); setError(reason); setRevision(value => value + 1);
    return previous;
  }, []);

  const signOut = useCallback(async () => {
    const previous = clearSession();
    if (previous) { try { await signOutMemberCalendar(previous); } catch { /* The in-memory session and private views are already cleared. */ } }
  }, [clearSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!configured) { setError('La connexion à l’espace membre n’est pas encore activée.'); return false; }
    if (loginPending.current || sessionRef.current || !email.trim() || !password) return false;
    const currentEpoch = ++epoch.current;
    const request = new AbortController(); pending.current.add(request); loginPending.current = true; setBusy(true); setError('');
    let candidate: CalendarSession | null = null;
    const valid = () => currentEpoch === epoch.current && !request.signal.aborted;
    try {
      candidate = await signInMemberCalendar(email.trim(), password, request.signal);
      if (!valid()) throw cancelled();
      const permissions = checkedAccess(await fetchMemberCalendarAccess(candidate, request.signal));
      if (!valid()) throw cancelled();
      if (!permissions.members) throw new CalendarAccessError('forbidden', 'Ce compte n’est pas activé comme membre du club. Contactez un administrateur.', 403);
      sessionRef.current = candidate; accessRef.current = permissions;
      lastVerifiedAt.current = Date.now();
      setSession(candidate); setAccess(permissions); setRevision(value => value + 1);
      return true;
    } catch (failure) {
      if (candidate) void signOutMemberCalendar(candidate).catch(() => {});
      if (valid()) setError(message(failure));
      return false;
    } finally {
      pending.current.delete(request);
      if (currentEpoch === epoch.current) { loginPending.current = false; setBusy(pending.current.size > 0); }
    }
  }, [configured]);

  const run = useCallback(async <T,>(operation: (session: CalendarSession, signal: AbortSignal) => Promise<T>): Promise<T> => {
    if (!configured) throw new CalendarAccessError('unconfigured', 'Le service membre n’est pas encore activé.');
    if (!sessionRef.current || loginPending.current) throw new CalendarAccessError('authentication', 'Connectez-vous avec votre compte membre.', 401);
    const currentEpoch = epoch.current;
    const request = new AbortController(); pending.current.add(request); setBusy(true); setError('');
    const valid = () => currentEpoch === epoch.current && !request.signal.aborted;
    let permissionsChecked = false;
    try {
      let current = sessionRef.current;
      if (current.expiresAt <= Date.now() + 60_000) {
        if (!refreshed.current || refreshed.current.epoch !== currentEpoch) {
          const promise = refreshMemberCalendarSession(current, request.signal).then(next => {
            if (!valid() || next.userId !== sessionRef.current?.userId) throw cancelled();
            sessionRef.current = next; setSession(next); return next;
          });
          refreshed.current = { epoch: currentEpoch, promise };
          void promise.finally(() => { if (refreshed.current?.promise === promise) refreshed.current = null; }).catch(() => {});
        }
        current = await refreshed.current.promise;
      }
      if (!valid()) throw cancelled();
      if (!verified.current || verified.current.epoch !== currentEpoch) {
        const promise = fetchMemberCalendarAccess(current, request.signal).then(checkedAccess);
        verified.current = { epoch: currentEpoch, promise };
        void promise.finally(() => { if (verified.current?.promise === promise) verified.current = null; }).catch(() => {});
      }
      const permissions = await verified.current.promise;
      if (!valid()) throw cancelled();
      if (!permissions.members) throw new CalendarAccessError('forbidden', 'L’accès de ce compte membre a été fermé. Contactez le club.', 403);
      lastVerifiedAt.current = Date.now();
      if (JSON.stringify(permissions) !== JSON.stringify(accessRef.current)) {
        accessRef.current = permissions; setAccess(permissions); setRevision(value => value + 1);
      }
      permissionsChecked = true;
      const result = await operation(current, request.signal);
      if (!valid()) throw cancelled();
      return result;
    } catch (failure) {
      if (valid()) {
        if (failure instanceof CalendarAccessError && (failure.status === 401 || failure.status === 403)) {
          const previous = clearSession(message(failure));
          if (previous) void signOutMemberCalendar(previous).catch(() => {});
        } else if (!(failure instanceof DOMException && failure.name === 'AbortError')) {
          if (!permissionsChecked && accessRef.current) { accessRef.current = null; setAccess(null); setRevision(value => value + 1); }
          setError(message(failure));
        }
      }
      throw failure;
    } finally {
      pending.current.delete(request);
      if (currentEpoch === epoch.current) setBusy(pending.current.size > 0);
    }
  }, [configured, clearSession]);

  useEffect(() => {
    if (!session?.userId) return;
    const refresh = () => { if (document.visibilityState === 'visible' && !pending.current.size) void run(async () => undefined).catch(() => {}); };
    const interval = window.setInterval(() => { if (Date.now() - lastVerifiedAt.current >= 120_000) refresh(); }, 120_000);
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [session?.userId, run]);

  useEffect(() => () => {
    epoch.current++; pending.current.forEach(request => request.abort()); pending.current.clear();
    sessionRef.current = null; accessRef.current = null; refreshed.current = null; verified.current = null;
  }, []);

  return <MemberSessionContext.Provider value={{ configured, session, access, busy, error, signIn, signOut, run, revision }}>{children}</MemberSessionContext.Provider>;
}

export function useMemberSession() {
  const context = useContext(MemberSessionContext);
  if (!context) throw new Error('L’espace membre doit être utilisé dans MemberSessionProvider.');
  return context;
}
