// Refusals in plain French (texts only: codes and statuses do not change).
import { z } from 'zod';

// The reasons given by the schemas themselves (« trop long », « nombre attendu »…).
z.config(z.locales.fr());

// Entities named in the code; the others already carry a French name.
const ENTITY: Record<string, string> = {
  audit_log: 'Ligne du journal',
  domain: 'Domaine',
  group: 'Groupe',
  meta_objective: 'Méta-objectif',
  notification: 'Notification',
  objective: 'Objectif',
  project: 'Projet',
  push_subscription: 'Appareil',
  report: 'Rapport',
  resource: 'Ressource',
  task: 'Tâche',
  token: 'Jeton',
  vacation: 'Période de vacances',
};
export const notFoundMessage = (entity: string) => `${ENTITY[entity] ?? entity} introuvable`;

const FIELD: Record<string, string> = {
  budgetMin: 'budget',
  category: 'catégorie',
  deadline: 'deadline',
  description: 'description',
  domainId: 'domaine',
  dueDate: 'date de fin',
  durationMin: 'durée',
  actualMin: 'temps réel',
  groupId: 'groupe',
  groupIds: 'groupes',
  importance: 'importance',
  label: 'libellé',
  motive: 'pourquoi',
  name: 'nom',
  objectiveId: 'objectif',
  phrase: 'phrase',
  primaryDomainId: 'domaine principal',
  projectId: 'projet',
  quarter: 'trimestre',
  recurrence: 'récurrence',
  shortName: 'nom court',
  startDate: 'date de début',
  status: 'statut',
  successCriterion: 'critère de succès',
  title: 'titre',
  url: 'lien',
};
/** « Requête invalide : titre (Trop grand : …) »: the first field refused and why. */
export function invalidMessage(path: (string | number | symbol)[], reason: string | undefined) {
  const field = path.map((p) => FIELD[String(p)] ?? String(p)).join(' › ');
  return `Requête invalide${field ? ` : ${field}` : ''}${reason ? ` (${reason})` : ''}`;
}
