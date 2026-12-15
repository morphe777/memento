// D-212: Leaflet is loaded when a map is shown, not with the app.
import { type ComponentProps, Suspense } from 'react';
import { lazyPart } from '../lib/lazy.ts';

const Leaflet = lazyPart(() => import('./souvenir-map.tsx').then((m) => ({ default: m.SouvenirLeaflet })));

export function SouvenirLeaflet(props: ComponentProps<typeof Leaflet>) {
  return (
    <Suspense
      fallback={<div className={props.className ?? 'souvenir-map'} style={{ height: props.height }} />}
    >
      <Leaflet {...props} />
    </Suspense>
  );
}
