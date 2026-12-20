// D-100: the « why » in a few words (motive), keyword in **bold**, and the reminder line of Ma semaine.
import { type AiRequest, WithWand } from './ai-fill.tsx';
import { Field } from './ui.tsx';

/** Renders « Vieillir **debout** » with the keyword in bold; nothing else is interpreted. */
export function MotiveText({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <strong key={i} style={{ fontWeight: 700, color: 'var(--text)' }}>
            {p}
          </strong>
        ) : (
          p
        ),
      )}
    </>
  );
}

export const MOTIVE_HELP = (
  <>
    <span className="tip-p">
      <b>Le pourquoi, pas le quoi</b> : quelques mots lus en une fraction de seconde.
    </span>
    <span className="tip-p">Le mot qui déclenche, entre deux astérisques, s’affiche en gras :</span>
    <span className="tip-f">Vieillir **debout** → Vieillir debout</span>
    <span className="tip-p">Affiché dans la page Cap ; l’IA s’en sert pour écrire le cap de la semaine.</span>
  </>
);

/** D-100: the « why » field of the meta-objective, objective and project panels, with its preview. */
export function MotiveField({
  value,
  onChange,
  ai,
}: {
  value: string;
  onChange: (v: string) => void;
  /** D-105: the wand of the field. */
  ai?: AiRequest;
}) {
  return (
    <Field
      label="Pourquoi (Cap)"
      info={MOTIVE_HELP}
      hint={
        value.trim() ? (
          <span style={{ color: 'var(--text-muted)', fontSize: 14 }}>
            <MotiveText text={value} />
          </span>
        ) : (
          'ex. Vieillir **debout**'
        )
      }
    >
      {ai ? (
        <WithWand ai={ai} field="motive" value={value} onUse={onChange}>
          <input value={value} maxLength={120} onChange={(e) => onChange(e.target.value)} />
        </WithWand>
      ) : (
        <input value={value} maxLength={120} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}
