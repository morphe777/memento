// Shared by the test server (server.ts) and the specs (helpers.ts, playwright.config.ts).
export const E2E_PORT = Number(process.env.MEMENTO_E2E_PORT ?? 4530);
export const E2E_LOGIN = 'e2e';
export const E2E_PASSWORD = 'e2e-password-long-enough-123';
