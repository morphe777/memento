// The souvenir pieces of Ma semaine, apart from the Souvenirs page so that the first screen does not load it (D-212).
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { ApiError, get } from '../lib/api.ts';
import { toast } from '../lib/hooks.ts';
import { captureSouvenir, fmtSpan, type OnThisDay } from '../lib/souvenirs.ts';
import { Cover } from './souvenir-ui.tsx';

/** EX-10 « + Souvenir »: the photo picker of the phone, several at once; the check screen opens at once. */
export function useCaptureSouvenir() {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = () => {
    if (!input.current) {
      const el = document.createElement('input');
      el.type = 'file';
      el.accept = 'image/*';
      el.multiple = true;
      el.onchange = async () => {
        const files = [...(el.files ?? [])];
        el.value = '';
        if (!files.length) return;
        setBusy(true);
        try {
          const res = await captureSouvenir(files);
          navigate({ to: '/souvenirs/$id/verifier', params: { id: res.id } });
        } catch (e) {
          toast(e instanceof ApiError ? e.message : 'Capture impossible', 'error');
        } finally {
          setBusy(false);
        }
      };
      input.current = el;
    }
    input.current.click();
  };
  return { pick, busy };
}

export function CaptureSouvenirButton({ className = 'btn btn-primary' }: { className?: string }) {
  const { pick, busy } = useCaptureSouvenir();
  return (
    <button type="button" className={className} onClick={pick} disabled={busy}>
      {busy ? 'Préparation des photos…' : '+ Souvenir'}
    </button>
  );
}

// ---------- « Il y a un an » (EX-52), on Ma semaine ----------
export function OnThisDayCard() {
  const q = useQuery({
    queryKey: ['on-this-day'],
    queryFn: () => get<{ souvenir: OnThisDay | null }>('/souvenirs/on-this-day'),
    staleTime: 60 * 60_000,
  });
  const s = q.data?.souvenir;
  if (!s) return null;
  const when = s.sameDay
    ? s.yearsAgo === 1
      ? 'Il y a un an jour pour jour'
      : `Il y a ${s.yearsAgo} ans jour pour jour`
    : s.yearsAgo === 1
      ? 'Il y a un an, cette semaine'
      : `Il y a ${s.yearsAgo} ans, cette semaine`;
  return (
    <Link
      to="/souvenirs/$id"
      params={{ id: s.id }}
      className="card flex items-stretch overflow-hidden no-underline"
      style={{ padding: 0, color: 'inherit' }}
    >
      <div style={{ width: 112, flex: 'none' }}>
        <Cover photoId={s.coverPhotoId} size="thumb" height="100%" alt={s.title} />
      </div>
      <div className="flex flex-col gap-0.5 px-4 py-3 min-w-0">
        <span className="label-caps">{when}</span>
        <span className="text-[15px] font-semibold truncate">{s.title}</span>
        <span className="text-[12px] truncate" style={{ color: 'var(--text-faint)' }}>
          {fmtSpan(s.startDate, s.endDate, false)}
          {s.place ? ` · ${s.place.name}` : ''}
          {s.persons.length ? ` · avec ${s.persons.map((p) => p.name).join(', ')}` : ''}
        </span>
        {s.phrase && (
          <span className="text-[13px] italic truncate" style={{ color: 'var(--text-muted)' }}>
            « {s.phrase} »
          </span>
        )}
      </div>
    </Link>
  );
}
