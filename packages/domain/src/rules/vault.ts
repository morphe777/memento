// D-204 to D-206: the link between a project and its folder in the user's notes vault (Obsidian), and the kinds of
// links a resource accepts.
import { DomainError } from '../errors.ts';

/** Characters Obsidian (or the file systems under it) refuses in a name. */
const FORBIDDEN = /[:/\\?*"<>|]/;
const FORBIDDEN_LIST = ': / \\ ? * " < > |';

const validSegment = (s: string) => s.trim() !== '' && !s.startsWith('.') && !FORBIDDEN.test(s);

/** D-204: short name of a project, usable as a folder name. Empty = none. */
export function cleanShortName(value: string | null): string | null {
  const name = value?.trim() ?? '';
  if (!name) return null;
  if (!validSegment(name))
    throw new DomainError(
      'INVALID_SHORT_NAME',
      `Nom court impossible comme nom de dossier : pas de ${FORBIDDEN_LIST}, ni de point au début.`,
    );
  return name;
}

/** D-205: path of the project's main page, from the root of the vault (« Dossier/Page.md »). Empty = none. */
export function cleanVaultPath(value: string | null): string | null {
  const path = value?.trim() ?? '';
  if (!path) return null;
  if (!/\.md$/i.test(path) || !path.split('/').every(validSegment))
    throw new DomainError(
      'INVALID_VAULT_PATH',
      `Chemin du vault impossible : il part de la racine du vault, finit par .md et ses dossiers n'ont ni ${FORBIDDEN_LIST.replace('/ ', '')}, ni point au début.`,
    );
  return path;
}

/** D-205: the link that opens a page of the vault in Obsidian. */
export const obsidianUrl = (vault: string, path: string) =>
  `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(path.replace(/\.md$/i, ''))}`;

/**
 * D-206: schemes an operating system or a browser hands to an application. Never one that runs code in the page
 * (javascript, data…), nor `file`, which browsers refuse to open from a web page.
 */
const LINK_SCHEMES = new Set([
  ...['http', 'https', 'ftp', 'ftps', 'sftp', 'ssh', 'smb', 'afp', 'nfs', 'dav', 'davs', 'webdav', 'webdavs'],
  ...['mailto', 'tel', 'sms', 'facetime', 'geo', 'maps', 'webcal', 'rdp', 'vnc', 'magnet'],
  ...['obsidian', 'notion', 'evernote', 'bear', 'things', 'omnifocus', 'zotero', 'craftdocs', 'logseq'],
  ...['shortcuts', 'vscode', 'cursor', 'jetbrains', 'slack', 'msteams', 'zoommtg', 'discord', 'tg', 'signal'],
  ...['whatsapp', 'spotify', 'figma', 'steam', 'ms-word', 'ms-excel', 'ms-powerpoint', 'onenote'],
]);

/** D-206: can this address be opened by a click? */
export const isOpenableLink = (url: string) => {
  const scheme = /^([a-z][a-z0-9+.-]*):./i.exec(url)?.[1];
  return !!scheme && LINK_SCHEMES.has(scheme.toLowerCase());
};

export function assertLink(url: string) {
  if (!isOpenableLink(url))
    throw new DomainError(
      'UNKNOWN_LINK_SCHEME',
      'Lien non reconnu : il commence par un préfixe connu (https://, obsidian://, smb://, sftp://, mailto:…).',
    );
}
