// TST-07: what Telegram answers when it refuses (faked network, no real call).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectTelegramChat, patchSettings, sendDailyRecap, setTelegramToken } from '../src/index.ts';
import { makeCtx } from './helpers.ts';

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const refused = (status: number, description: string) => answer(status, { ok: false, description });

afterEach(() => vi.unstubAllGlobals());

const setup = (...answers: Response[]) => {
  const ctx = makeCtx('2026-10-28T18:31:00.000Z');
  setTelegramToken(ctx, '123456:ABC-def');
  patchSettings(ctx, { 'notify.telegram_chat_id': '42' });
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return answers.shift()!;
  });
  return { ctx, sent };
};
const llm = async () => ({ text: '{"message":"<b>Bilan</b> du jour"}', model: 'fake' });

describe('D-77 Telegram refuses the recap', () => {
  it('its HTML: sent again as plain text', async () => {
    const { ctx, sent } = setup(
      refused(400, "Bad Request: can't parse entities: unclosed tag"),
      answer(200, { ok: true, result: {} }),
    );
    expect((await sendDailyRecap(ctx, { env: {}, llm })).sent).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ parse_mode: 'HTML', text: '<b>Bilan</b> du jour' });
    expect(sent[1]).toMatchObject({ chat_id: '42', text: 'Bilan du jour' });
    expect(sent[1]).not.toHaveProperty('parse_mode');
  });
  it.each([
    [401, 'Unauthorized'],
    [200, 'chat not found'], // ok: false is a refusal, whatever the HTTP status
  ])('anything else (%d %s): an error, no second try', async (status, description) => {
    const { ctx, sent } = setup(refused(status, description));
    await expect(sendDailyRecap(ctx, { env: {}, llm })).rejects.toThrow(`Telegram a refusé : ${description}`);
    expect(sent).toHaveLength(1);
  });
});

describe('« Trouver mon chat »', () => {
  it('takes the last message, and says what to do when there is none', async () => {
    const chat = (id: number, first_name: string) => ({ message: { chat: { id, first_name } } });
    const { ctx } = setup(
      answer(200, { ok: true, result: [chat(1, 'Ancien'), chat(2, 'Alex'), {}] }),
      answer(200, { ok: true, result: [] }),
    );
    expect(await detectTelegramChat(ctx, {})).toEqual({ chatId: '2', name: 'Alex' });
    await expect(detectTelegramChat(ctx, {})).rejects.toThrow('/start');
  });
});
