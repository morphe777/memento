// The Anthropic provider (faked network, no real call).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkAi, DEFAULT_SETTINGS, makeLlm, type Settings } from '../src/index.ts';

const settings = { ...DEFAULT_SETTINGS, 'ai.provider': 'anthropic', 'ai.model': 'claude-test' } as Settings;
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const message = (stop_reason: string, text = '{"ok":true}') =>
  reply(200, {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-test',
    content: [{ type: 'text', text }],
    stop_reason,
    usage: { input_tokens: 10, output_tokens: 5 },
  });
const ask = (answer: Response) => {
  const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) => answer);
  vi.stubGlobal('fetch', fetch);
  const out = makeLlm(settings, {}, 'sk-test', () => {})({
    task: 'test',
    system: 'S',
    user: 'U',
    schema: {},
  });
  return { out, fetch };
};

afterEach(() => vi.unstubAllGlobals());

describe('Anthropic provider', () => {
  it('sends the model, the prompts and the schema, returns the text', async () => {
    const { out, fetch } = ask(message('end_turn'));
    expect(await out).toMatchObject({ text: '{"ok":true}', model: 'claude-test' });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toMatchObject({
      model: 'claude-test',
      system: 'S',
      messages: [{ role: 'user', content: 'U' }],
      output_config: { format: { type: 'json_schema' } },
    });
  });
  it.each([
    ['refusal', 'le modèle a refusé la demande'],
    ['max_tokens', 'réponse tronquée'],
  ])('an answer stopped by %s is never used', async (reason, text) => {
    await expect(ask(message(reason)).out).rejects.toThrow(text);
  });
  it.each([
    [401, 'clé Anthropic refusée'],
    [404, 'modèle inconnu chez Anthropic'],
  ])('HTTP %d: a readable error', async (status, text) => {
    const error = reply(status, { type: 'error', error: { type: 'x', message: 'x' } });
    await expect(ask(error).out).rejects.toThrow(text);
  });
  it('lists its models to check the key', async () => {
    const data = [
      { type: 'model', id: 'claude-test', display_name: 'Claude Test', created_at: '2026-01-01' },
    ];
    vi.stubGlobal('fetch', async () => reply(200, { data, has_more: false, first_id: null, last_id: null }));
    const r = await checkAi({ provider: 'anthropic', key: 'sk-test' }, {});
    expect(r.models).toEqual([{ id: 'claude-test', label: 'Claude Test', hint: 'claude-test' }]);
  });
});
