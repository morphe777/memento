// D-212: parts of the app loaded when first shown.
import { type ComponentType, lazy } from 'react';

const KEY = 'memento:reloaded-at';

/**
 * Like React.lazy. After an update, a page still open asks for a file of the older version that is gone: it is
 * reloaded on the new version, once (a second failure within a minute is shown: the network is down).
 */
export const lazyPart = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) =>
  lazy(() =>
    load().catch((e) => {
      const last = Number(sessionStorage.getItem(KEY) ?? 0);
      if (!navigator.onLine || Date.now() - last < 60_000) throw e;
      sessionStorage.setItem(KEY, String(Date.now()));
      window.location.reload();
      return new Promise<never>(() => {});
    }),
  );
