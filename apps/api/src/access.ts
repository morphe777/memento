// H-03 (D-123): the one list of the routes an API token (AI, MCP, scripts) may call. Every other route is for the
// signed-in user only: 403 USER_ONLY. `read`: a read token may call it too (it writes nothing); `write`: read_write
// tokens only (403 READ_ONLY_TOKEN). The API refuses to start if a listed route does not exist.
// Closed to tokens by D-123: GET /settings, POST /changes/mark-reviewed, POST /reports/generate, writes on domains
// and groups; by D-136: POST /notifications/read-all, POST /plan/migrate-dependencies; and, as before, accounts,
// tokens, AI settings and helpers, notifications setup, import, export, purge; by D-168: the configuration of the
// people and the remembered places, the photo files and the map tiles.
// `capture` (D-168): the routes of a capture token (iPhone Shortcut), which reaches nothing else; read_write tokens
// may call them too, read tokens may not.
export type TokenAccess = 'read' | 'write' | 'capture';
export const TOKEN_ROUTES: Readonly<Record<string, TokenAccess>> = {
  'POST /api/v1/auth/logout': 'write',
  'GET /api/v1/auth/me': 'read',
  'GET /api/v1/calendar': 'read',
  'POST /api/v1/captures': 'capture', // EXA-01
  'POST /api/v1/captures/test': 'capture', // 03 §4 step 0: what arrived, nothing written
  'GET /api/v1/cap': 'read',
  'GET /api/v1/changes': 'read',
  'GET /api/v1/daily-recap': 'read',
  'GET /api/v1/domains': 'read',
  'GET /api/v1/experiences': 'read',
  'POST /api/v1/experiences': 'write',
  'POST /api/v1/experiences/lived': 'write', // D-153
  'GET /api/v1/groups': 'read',
  'GET /api/v1/guide': 'read',
  'GET /api/v1/ideas': 'read',
  'GET /api/v1/inbox': 'read',
  'GET /api/v1/living': 'read', // EX-60
  'GET /api/v1/map/souvenirs': 'read', // EX-51
  'GET /api/v1/meta-objectives': 'read',
  'POST /api/v1/meta-objectives': 'write',
  'DELETE /api/v1/meta-objectives/:id': 'write',
  'GET /api/v1/meta-objectives/:id': 'read',
  'PATCH /api/v1/meta-objectives/:id': 'write',
  'POST /api/v1/meta-objectives/reorder': 'write',
  'GET /api/v1/month-plans/:month': 'read',
  'GET /api/v1/notifications': 'read',
  'GET /api/v1/notifications/:id': 'read',
  'GET /api/v1/objectives': 'read',
  'GET /api/v1/persons': 'read', // EX-30
  'PATCH /api/v1/photos/:id': 'write',
  'DELETE /api/v1/photos/:id': 'write',
  'GET /api/v1/places': 'read', // EX-13
  'POST /api/v1/places': 'write',
  'GET /api/v1/places/nearby': 'read',
  'GET /api/v1/places/search': 'read',
  'POST /api/v1/objectives': 'write',
  'DELETE /api/v1/objectives/:id': 'write',
  'GET /api/v1/objectives/:id': 'read',
  'PATCH /api/v1/objectives/:id': 'write',
  'POST /api/v1/objectives/:id/duplicate': 'write',
  'GET /api/v1/objectives/:id/path': 'read',
  'POST /api/v1/objectives/:id/place': 'write',
  'POST /api/v1/objectives/:id/quarter': 'write',
  'GET /api/v1/objectives/map': 'read',
  'GET /api/v1/plan-graph': 'read',
  'GET /api/v1/plan-graph/reserve': 'read',
  'POST /api/v1/plan/apply': 'write',
  'POST /api/v1/plan/preview': 'read',
  'GET /api/v1/projects': 'read',
  'POST /api/v1/projects': 'write',
  'POST /api/v1/projects/batch': 'write',
  'DELETE /api/v1/projects/:id': 'write',
  'GET /api/v1/projects/:id': 'read',
  'PATCH /api/v1/projects/:id': 'write',
  'POST /api/v1/projects/:id/complete': 'write',
  'POST /api/v1/projects/:id/dependencies': 'write',
  'PUT /api/v1/projects/:id/dependencies': 'write',
  'DELETE /api/v1/projects/:id/dependencies/:dependsOnId': 'write',
  'POST /api/v1/projects/:id/duplicate': 'write',
  'PUT /api/v1/projects/:id/groups': 'write',
  'POST /api/v1/projects/:id/month': 'write',
  'POST /api/v1/projects/:id/extend': 'write',
  'POST /api/v1/projects/:id/promote': 'write',
  'POST /api/v1/projects/:id/replan': 'write',
  'POST /api/v1/projects/reorder': 'write',
  'GET /api/v1/quarter-plans/:quarter': 'read',
  'GET /api/v1/reports': 'read',
  'GET /api/v1/reports/:id': 'read',
  'GET /api/v1/reports/by-period/:kind/:periodKey': 'read',
  'POST /api/v1/resources': 'write',
  'DELETE /api/v1/resources/:id': 'write',
  'GET /api/v1/search': 'read',
  'GET /api/v1/souvenirs': 'read', // EX-50
  'GET /api/v1/souvenirs/on-this-day': 'read', // EX-52
  'GET /api/v1/souvenirs/:id': 'read',
  'PATCH /api/v1/souvenirs/:id': 'write',
  'DELETE /api/v1/souvenirs/:id': 'write',
  'POST /api/v1/souvenirs/:id/attach': 'write', // EX-14
  'POST /api/v1/souvenirs/:id/cover': 'write',
  'POST /api/v1/souvenirs/:id/merge': 'write',
  'POST /api/v1/souvenirs/:id/photos': 'capture', // the photos after the capture, in the background
  'POST /api/v1/souvenirs/:id/save': 'write',
  'GET /api/v1/souvenirs/:id/suggestions': 'read',
  'GET /api/v1/tasks': 'read',
  'POST /api/v1/tasks': 'write',
  'DELETE /api/v1/tasks/:id': 'write',
  'GET /api/v1/tasks/:id': 'read',
  'PATCH /api/v1/tasks/:id': 'write',
  'POST /api/v1/tasks/:id/complete': 'write',
  'PUT /api/v1/tasks/:id/current-week': 'write',
  'PUT /api/v1/tasks/:id/today': 'write', // D-220
  'POST /api/v1/tasks/:id/next-week': 'write', // D-251
  'POST /api/v1/tasks/:id/dependencies': 'write',
  'DELETE /api/v1/tasks/:id/dependencies/:dependsOnId': 'write',
  'POST /api/v1/tasks/:id/duplicate': 'write',
  'POST /api/v1/tasks/:id/keep': 'write', // D-182
  'POST /api/v1/tasks/:id/move': 'write',
  'POST /api/v1/tasks/:id/uncomplete': 'write',
  'POST /api/v1/tasks/batch': 'write',
  'GET /api/v1/tasks/board': 'read',
  'POST /api/v1/tasks/done': 'write',
  'POST /api/v1/tasks/lines': 'write', // D-228
  'POST /api/v1/tasks/parse': 'read',
  'POST /api/v1/tasks/reorder': 'write',
  'GET /api/v1/templates': 'read',
  'GET /api/v1/vacations': 'read',
  'POST /api/v1/vacations': 'write',
  'DELETE /api/v1/vacations/:from': 'write',
  'GET /api/v1/week-plans/:isoWeek': 'read',
  'PATCH /api/v1/week-plans/:isoWeek': 'write',
  'PUT /api/v1/week-plans/:isoWeek/items': 'write',
  'POST /api/v1/week-plans/:isoWeek/propose': 'write',
  'POST /api/v1/week-plans/:isoWeek/validate': 'write',
  'GET /api/v1/week-plans/:isoWeek/focus': 'read', // D-175
  'PUT /api/v1/week-plans/:isoWeek/focus': 'write', // D-175 (the ↻ calls the AI: interface only)
  'PUT /api/v1/week-plans/:isoWeek/focus/pins': 'write', // D-213
  'GET /api/v1/month-plans/:month/focus': 'read', // D-213
  'PUT /api/v1/month-plans/:month/focus': 'write', // D-213 (the ↻ calls the AI: interface only)
  'PUT /api/v1/month-plans/:month/focus/pins': 'write', // D-213
  'GET /api/v1/focus-counts': 'read', // D-213
  'PUT /api/v1/focus-counts': 'write', // D-213
  'GET /api/v1/weeks/:isoWeek/execution': 'read',
};

/** The access a token has to `METHOD /path` (route pattern), or undefined: signed-in user only. */
export const tokenAccess = (method: string, route: string) =>
  TOKEN_ROUTES[`${method === 'HEAD' ? 'GET' : method} ${route}`];
