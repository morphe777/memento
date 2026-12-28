import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useSyncExternalStore } from 'react';
import { ApiError, get, patch } from './api.ts';
import type { Domain, Group, Me, Settings } from './types.ts';

export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const me = await get<Me & { authenticated: boolean }>('/auth/me');
      return me.authenticated ? me : null;
    },
    retry: false,
    staleTime: 10_000, // D-212: asked once at the opening, not by every part of the screen
  });
export const useDomains = () =>
  useQuery({ queryKey: ['domains'], queryFn: () => get<Domain[]>('/domains'), staleTime: 60_000 });
export const useGroups = () => useQuery({ queryKey: ['groups'], queryFn: () => get<Group[]>('/groups') });
export const useSettings = () =>
  useQuery({ queryKey: ['settings'], queryFn: () => get<Settings>('/settings'), staleTime: 60_000 });

/** Every mutation refreshes all cached views (single user, small data: simplest correct choice). */
export function useAction<TArgs, TRes>(
  fn: (args: TArgs) => Promise<TRes>,
  opts: { onSuccess?: (r: TRes) => void; toast?: string } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      qc.invalidateQueries();
      if (opts.toast) toast(opts.toast);
      opts.onSuccess?.(r);
      askFinish(r);
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Erreur', 'error'),
  });
}

// ---------- D-187: everything done → « Terminer le projet ? » / « Clore l'objectif ? » ----------
export type FinishAsk = { kind: 'project' | 'objective'; id: string; title: string };
let finishAsk: FinishAsk | null = null;
const finishListeners = new Set<() => void>();
/** Any action whose answer carries `finishProject` (last task checked) or `closeObjective` (last project done). */
export function askFinish(r: unknown) {
  const x = r as {
    finishProject?: Omit<FinishAsk, 'kind'> | null;
    closeObjective?: Omit<FinishAsk, 'kind'> | null;
  };
  const next = x?.finishProject
    ? { kind: 'project' as const, ...x.finishProject }
    : x?.closeObjective
      ? { kind: 'objective' as const, ...x.closeObjective }
      : null;
  if (next) setFinishAsk(next);
}
export function setFinishAsk(next: FinishAsk | null) {
  finishAsk = next;
  for (const l of finishListeners) l();
}
export const useFinishAsk = () =>
  useSyncExternalStore(
    (cb) => {
      finishListeners.add(cb);
      return () => finishListeners.delete(cb);
    },
    () => finishAsk,
  );

// ---------- Theme (NF-06): auto follows the system, light/dark force ----------
const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
const subscribeMedia = (cb: () => void) => {
  media?.addEventListener('change', cb);
  return () => media?.removeEventListener('change', cb);
};
export function useResolvedTheme(): 'light' | 'dark' {
  const settings = useSettings();
  const systemDark = useSyncExternalStore(subscribeMedia, () => !!media?.matches);
  const pref = settings.data?.theme ?? 'auto';
  return pref === 'auto' ? (systemDark ? 'dark' : 'light') : pref;
}
export function useSetTheme() {
  return useAction((theme: Settings['theme']) => patch('/settings', { theme }));
}

// ---------- Domain colours (G-08) ----------
export const INBOX = { name: 'Inbox', colorLight: '#7A7A75', colorDark: '#9A9A94' };
export function useDomainLookup() {
  const domains = useDomains();
  const theme = useResolvedTheme();
  const byId = new Map((domains.data ?? []).map((d) => [d.id, d]));
  const colorOf = (d: { colorLight: string; colorDark: string } | undefined | null) =>
    d
      ? theme === 'dark'
        ? d.colorDark
        : d.colorLight
      : theme === 'dark'
        ? INBOX.colorDark
        : INBOX.colorLight;
  return {
    domains: domains.data ?? [],
    get: (id: string | null | undefined) => (id ? byId.get(id) : undefined),
    name: (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '—') : 'Inbox'),
    color: (id: string | null | undefined) => colorOf(id ? byId.get(id) : null),
    colorOf,
  };
}

// ---------- Toasts ----------
/** D-230: what « Ouvrir » opens, when a creation leaves you where you were: a page, or a task over the page. */
type ToastTarget = { to: string } | { task: string };
type ToastMsg = { id: number; text: string; kind: 'info' | 'error'; open?: ToastTarget };
let toasts: ToastMsg[] = [];
const listeners = new Set<() => void>();
export function toast(text: string, kind: ToastMsg['kind'] = 'info', open?: ToastTarget) {
  const id = Date.now() + Math.random();
  toasts = [...toasts, { id, text, kind, open }];
  for (const l of listeners) l();
  // Time to reach the link.
  setTimeout(() => closeToast(id), kind === 'error' || open ? 6000 : 3000);
}
export function closeToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  for (const l of listeners) l();
}
/** D-230: « … créé. Ouvrir ». */
export const toastCreated = (text: string, open: ToastTarget) => toast(text, 'info', open);
export const useToasts = () =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => toasts,
  );

/** Narrow viewport (iPhone). */
const phoneMq = typeof window !== 'undefined' ? window.matchMedia('(max-width: 640px)') : null;
export const useIsPhone = () =>
  useSyncExternalStore(
    (cb) => {
      phoneMq?.addEventListener('change', cb);
      return () => phoneMq?.removeEventListener('change', cb);
    },
    () => !!phoneMq?.matches,
  );

const touchMq = typeof window !== 'undefined' ? window.matchMedia('(pointer: coarse)') : null;
/** Touch screen (iPhone, iPad): pages sit closer to the top. */
export const useIsTouch = () =>
  useSyncExternalStore(
    (cb) => {
      touchMq?.addEventListener('change', cb);
      return () => touchMq?.removeEventListener('change', cb);
    },
    () => !!touchMq?.matches,
  );

/**
 * After a delete from a panel (user request 01/11/2026): leave only when the current page is the deleted
 * entity's own page; opened from elsewhere (Planifier, Vue Plan…), the panel closes and you stay there.
 */
export function useLeaveDeleted() {
  const navigate = useNavigate();
  return (ownPage: string, to: string) => {
    if (window.location.pathname === ownPage) navigate({ to });
  };
}
