// D-258: « Nouveautés », opened by a click on the version. The CHANGELOG of this very build, loaded on demand.
import { useState } from 'react';
import changelog from '../../../../CHANGELOG.md?raw';
import { MarkdownRender } from './markdown-render.tsx';

/** Versions shown first; the whole history is one click further. */
const LATEST = 5;

export function Changelog() {
  const [all, setAll] = useState(false);
  const versions = changelog.split(/^(?=## )/m).slice(1); // without the head of the file
  return (
    <div className="flex flex-col gap-3">
      <div className="md">
        <MarkdownRender text={(all ? versions : versions.slice(0, LATEST)).join('\n')} plain={false} />
      </div>
      {!all && versions.length > LATEST && (
        <button type="button" className="btn self-start" onClick={() => setAll(true)}>
          Voir tout l’historique ({versions.length} versions)
        </button>
      )}
    </div>
  );
}
