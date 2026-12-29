// D-171: the envies (the reserve of experience tasks) filled from a shared page or place (CE-30 to CE-32), and the
// page reader (EXA-08, SSRF guard). Fictional data only: the « Théâtre des Tilleuls » of Valbourg, « Chez Lucette ».
import { createServer } from 'node:http';
import { type AddressInfo, BlockList } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addExperienceIdea,
  createTask,
  getExperiencesPage,
  getPlanningPage,
  getTask,
  ideaFromPlace,
  ideaFromUrl,
  isPrivateAddress,
  listInbox,
  parseHtml,
  parseMapsUrl,
  proposeWeek,
  readUrl,
  savePlace,
  setUrlLookup,
  setWeekItems,
} from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';
import { html, LUCETTE, osmRoutes, resetNetwork, souvenirCtx, stubNetwork } from './souvenirs-helpers.ts';

afterEach(resetNetwork);

const EVENT_PAGE = `<!doctype html><html><head>
<title>Le Petit Prince | Théâtre des Tilleuls</title>
<meta property="og:title" content="Le Petit Prince &amp; ses amis">
<meta property="og:image" content="/img/affiche.jpg">
<meta property="og:site_name" content="Théâtre des Tilleuls">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
 {"@type":"Organization","name":"Théâtre des Tilleuls"},
 {"@type":"TheaterEvent","name":"Le Petit Prince","startDate":"2026-12-12T20:30:00+01:00","endDate":"2026-12-14T17:00:00+01:00",
  "image":["https://theatre.example.org/img/affiche.jpg"],
  "location":{"@type":"Place","name":"Théâtre des Tilleuls","address":{"@type":"PostalAddress","streetAddress":"2 rue des Tilleuls","postalCode":"99000","addressLocality":"Valbourg"},
   "geo":{"@type":"GeoCoordinates","latitude":46.51,"longitude":3.02}},
  "offers":[{"@type":"Offer","price":"12","priceCurrency":"EUR"},{"@type":"Offer","price":8,"priceCurrency":"EUR"}]}
]}</script></head><body>…</body></html>`;

describe('page reader (EXA-08)', () => {
  it('CE-30: an event page gives its title, dates, place, price and image (JSON-LD before Open Graph)', () => {
    const p = parseHtml(
      'https://theatre.example.org/petit-prince',
      'https://theatre.example.org/petit-prince',
      EVENT_PAGE,
    );
    expect(p).toMatchObject({
      kind: 'event',
      readable: true,
      title: 'Le Petit Prince',
      startDate: '2026-12-12',
      endDate: '2026-12-14',
      price: '12 € · 8 €',
      imageUrl: 'https://theatre.example.org/img/affiche.jpg',
      place: { name: 'Théâtre des Tilleuls', lat: 46.51, lng: 3.02, city: 'Valbourg' },
    });
  });
  it('Open Graph alone (a plain page), entities decoded, relative image made absolute', () => {
    const p = parseHtml(
      'https://blog.example.org/a',
      'https://blog.example.org/a',
      `<meta content="Balade &#233;t&eacute;" property="og:title"><meta property="og:image" content="/i.png">`,
    );
    expect(p).toMatchObject({
      kind: 'page',
      title: 'Balade été',
      imageUrl: 'https://blog.example.org/i.png',
    });
  });
  it('a page full of unclosed tags is read in a moment (it does not block the server)', () => {
    const start = performance.now();
    for (const tag of ['<meta ', '<script ', '<script type="application/ld+json">', '<title>'])
      parseHtml('https://a.example.org/', 'https://a.example.org/', tag.repeat(60_000));
    expect(performance.now() - start).toBeLessThan(1500);
  });
  it('Google Maps and Apple Plans links give a name and coordinates', () => {
    expect(
      parseMapsUrl(
        'https://www.google.com/maps/place/Chez+Lucette/@46.5001,3.0001,17z/data=!3d46.50008!4d3.00012',
      ),
    ).toMatchObject({ name: 'Chez Lucette', lat: 46.50008, lng: 3.00012 });
    expect(parseMapsUrl('https://maps.apple.com/?ll=46.5,3.0&q=Chez%20Lucette')).toMatchObject({
      name: 'Chez Lucette',
      lat: 46.5,
      lng: 3,
    });
    expect(parseMapsUrl('https://example.org/maps')).toBeNull();
  });
  it('SSRF: never the homelab network (private address, localhost, .lan), never another scheme', async () => {
    for (const ip of [
      '10.0.0.1',
      '192.168.1.10',
      '127.0.0.1',
      '169.254.1.1',
      '172.20.0.1',
      '::1',
      'fd00::1',
      '::ffff:192.168.0.1',
      '::ffff:c0a8:1', // the same, as a URL writes it
      '0:0:0:0:0:0:0:1',
      '::7f00:1',
      'fe90::1',
      'fec0::1',
      '64:ff9b::7f00:1',
      '2002:7f00:1::',
      '192.0.0.1',
    ])
      expect([ip, isPrivateAddress(ip)]).toEqual([ip, true]);
    for (const ip of ['93.184.216.34', '2606:4700::6810:84e5'])
      expect([ip, isPrivateAddress(ip)]).toEqual([ip, false]);
    const calls = stubNetwork(() => html(EVENT_PAGE));
    for (const url of [
      'http://intranet.example.org/',
      'http://localhost:4500/api/v1/export',
      'http://nas.lan/',
      'http://192.168.1.1/',
    ])
      expect(await readUrl(url)).toMatchObject({ readable: false, error: 'URL_UNREADABLE' });
    expect(calls).toEqual([]);
  });
  it('SSRF: a redirect towards the local network is refused too', async () => {
    const calls = stubNetwork((url) =>
      url.startsWith('https://short.example.org')
        ? new Response(null, { status: 302, headers: { location: 'http://intranet.example.org/admin' } })
        : html(EVENT_PAGE),
    );
    expect(await readUrl('https://short.example.org/x')).toMatchObject({
      readable: false,
      error: 'URL_UNREADABLE',
    });
    expect(calls).toEqual(['https://short.example.org/x']);
  });
});

describe('SSRF: the connection goes to the address that was checked (D-164)', () => {
  it('the name is not looked up again: a server of this machine is never reached', async () => {
    let hits = 0;
    const server = createServer((_req, res) => {
      hits++;
      res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Local</title>');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const { port } = server.address() as AddressInfo;
    // The check gets a documentation address (never routed); the system resolves this name to this machine.
    setUrlLookup(async () => [{ address: '2001:db8::1' }]);
    try {
      expect(await readUrl(`http://localhost.localdomain:${port}/`)).toMatchObject({
        readable: false,
        error: 'URL_UNREADABLE',
      });
      expect(hits).toBe(0);
    } finally {
      setUrlLookup(null);
      server.close();
    }
  }, 15_000);
});

describe('SSRF: the real request (no fake network)', () => {
  it('reads the page at the checked address, follows a redirect, stops at 3 MB', async () => {
    const hosts: string[] = [];
    const server = createServer((req, res) => {
      hosts.push(String(req.headers.host));
      if (req.url === '/short') return void res.writeHead(302, { location: '/page' }).end();
      if (req.url === '/gzip' || req.url === '/bomb') {
        res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' });
        const page = req.url === '/gzip' ? '<title>Bal du lac</title>' : Buffer.alloc(8 * 1024 * 1024, ' ');
        return void res.end(gzipSync(page));
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(req.url === '/big' ? Buffer.alloc(3 * 1024 * 1024 + 1, 'x') : '<title>Bal du parc</title>');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const base = `http://page.example.org:${(server.address() as AddressInfo).port}`;
    // Only here: this machine plays the public server.
    const check = vi.spyOn(BlockList.prototype, 'check').mockReturnValue(false);
    setUrlLookup(async () => [{ address: '127.0.0.1' }]);
    try {
      expect(await readUrl(`${base}/short`)).toMatchObject({
        title: 'Bal du parc',
        finalUrl: `${base}/page`,
        error: null,
      });
      expect(await readUrl(`${base}/big`)).toMatchObject({ readable: false, error: 'URL_UNREADABLE' });
      expect(await readUrl(`${base}/gzip`)).toMatchObject({ title: 'Bal du lac', error: null });
      expect(await readUrl(`${base}/bomb`)).toMatchObject({ readable: false, error: 'URL_UNREADABLE' });
      expect(new Set(hosts)).toEqual(new Set([base.slice('http://'.length)]));
    } finally {
      check.mockRestore();
      setUrlLookup(null);
      server.close();
    }
  });
});

describe('envies from a share (D-171)', () => {
  it('CE-30: a shared event page becomes an envie in Famille: title, then text, link, dates, price, place', async () => {
    const ctx = souvenirCtx();
    stubNetwork((url) => (url.startsWith('https://theatre.example.org') ? html(EVENT_PAGE) : undefined));
    const { task, warnings } = await ideaFromUrl(ctx, 'https://theatre.example.org/petit-prince');
    expect(warnings).toEqual([]);
    const t = getTask(ctx, task.id);
    expect(t).toMatchObject({
      title: 'Le Petit Prince',
      isExperience: true,
      projectId: null,
      dueDate: null,
      durationMin: null,
      domainId: lookups(ctx).domain('Famille').id,
    });
    expect(t.description).toContain('https://theatre.example.org/petit-prince');
    expect(t.description).toContain('Dates : 12 décembre 2026 → 14 décembre 2026');
    expect(t.description).toContain('Prix : 12 € · 8 €');
    expect(t.description).toContain('Lieu : Théâtre des Tilleuls');
    expect(getExperiencesPage(ctx).reserve.map((r) => r.title)).toEqual(['Le Petit Prince']);
  });
  it('CE-31: an unreadable page still gives an envie (the link, a title to confirm)', async () => {
    const ctx = souvenirCtx();
    stubNetwork(() => new Response('login required', { status: 403 }));
    const { task, warnings } = await ideaFromUrl(ctx, 'https://www.social.example.com/p/abc');
    expect(warnings).toEqual(['URL_UNREADABLE']);
    expect(getTask(ctx, task.id)).toMatchObject({
      title: 'social.example.com (à confirmer)',
      description: 'https://www.social.example.com/p/abc',
    });
  });
  it('CE-31: a malformed page, redirect or address never loses the envie', async () => {
    const ctx = souvenirCtx();
    const page = (body: string) => stubNetwork(() => html(body));
    page('<title>Fête &#x110000; du parc</title>');
    expect((await ideaFromUrl(ctx, 'https://a.example.org/')).task.title).toBe('Fête &#x110000; du parc');
    page('<script type="application/ld+json">{"@type":"Event","name":"Bal","location":[]}</script>');
    expect((await ideaFromUrl(ctx, 'https://a.example.org/')).task.title).toBe('Bal');
    stubNetwork(() => new Response(null, { status: 302, headers: { location: 'http://[bad' } }));
    expect((await ideaFromUrl(ctx, 'https://a.example.org/')).warnings).toEqual(['URL_UNREADABLE']);
    page('<title>Carte</title>');
    const maps = await ideaFromUrl(ctx, 'https://www.google.com/maps/place/%E0%A4%A');
    expect(maps.task.title).toBe('Carte');
  });
  it('CE-32: a place shared from Plans: its name and a map link; without a name, the named place there', async () => {
    const ctx = souvenirCtx();
    const calls = stubNetwork(osmRoutes);
    const named = await ideaFromPlace(ctx, { lat: 46.50008, lng: 3.00012, name: 'Chez Lucette' });
    expect(getTask(ctx, named.task.id).title).toBe('Chez Lucette');
    expect(getTask(ctx, named.task.id).description).toContain(
      'openstreetmap.org/?mlat=46.50008&mlon=3.00012',
    );
    expect(calls).toEqual([]);
    const found = await ideaFromPlace(ctx, LUCETTE);
    expect(getTask(ctx, found.task.id)).toMatchObject({ title: 'Chez Lucette', isExperience: true });
  });
});

describe('envie with a place (user request 21/11/2026, D-174)', () => {
  it('an envie created by hand can name a remembered place: it goes in its description with a map link', () => {
    const ctx = souvenirCtx();
    const place = savePlace(ctx, {
      name: 'Chez Lucette',
      category: 'restaurant',
      lat: 46.5,
      lng: 3,
      address: '3 place du Marché',
      city: 'Valbourg',
      provider: 'manual',
    });
    const t = addExperienceIdea(ctx, {
      title: 'Dîner en terrasse',
      description: 'Réserver avant',
      durationMin: 120,
      domainId: null,
      placeId: place.id,
    });
    expect(getTask(ctx, t.id).description).toBe(
      'Réserver avant\nLieu : Chez Lucette, 3 place du Marché, Valbourg\nhttps://www.openstreetmap.org/?mlat=46.5&mlon=3#map=18/46.5/3',
    );
  });
  it('an unknown place is refused', () => {
    const ctx = souvenirCtx();
    expect(() =>
      addExperienceIdea(ctx, {
        title: 'X',
        durationMin: null,
        domainId: null,
        placeId: '00000000-0000-4000-8000-000000000000',
      }),
    ).toThrow();
  });
});

describe('envies apart from the Inbox and the engine (user request 21/11/2026, D-178)', () => {
  it('an envie is neither in the Inbox nor proposed, even under the month target; it is at the end of Planifier', () => {
    const ctx = makeCtx('2026-10-26T08:00:00.000Z'); // Monday W44, no experience done this month
    const colis = createTask(ctx, { title: 'Colis', durationMin: 30 });
    const envie = addExperienceIdea(ctx, { title: 'Planétarium', durationMin: 120, domainId: null });
    expect(listInbox(ctx).open.map((t) => t.title)).toEqual(['Colis']);
    proposeWeek(ctx, '2026-W44');
    const page = getPlanningPage(ctx, '2026-W44');
    expect(page.items.map((i) => i.taskId)).not.toContain(envie.id);
    expect(page.groups.map((g) => g.key)).toEqual(['inbox', 'month', 'consider', 'envies']);
    const inbox = page.groups[0]!.cards.flatMap((c) => c.tasks.map((t) => t.title));
    expect(inbox).toEqual(['Colis']);
    const envies = page.groups[3]!;
    expect(envies.cards[0]!.tasks.map((t) => [t.title, t.selection, t.why])).toEqual([
      ['Planétarium', null, ''],
    ]);
    // Planned by hand: kept, outside the budget (RB-09).
    setWeekItems(ctx, '2026-W44', [
      { taskId: colis.id, kind: 'week' },
      { taskId: envie.id, kind: 'week' },
    ]);
    const after = getPlanningPage(ctx, '2026-W44');
    expect(after.groups[3]!.cards[0]!.tasks[0]!.selection).toBe('week');
    expect(after.budget.plannedMin).toBe(30);
  });
});
