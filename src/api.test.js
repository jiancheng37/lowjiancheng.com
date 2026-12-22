/** @jest-environment node */
/* the API routes (../api), against a store kept in memory */
const db = new Map();
const hashes = new Map();
let network = async () => ({ ok: false });
const commands = {
  GET: (k) => db.get(k) ?? null,
  MGET: (...ks) => ks.map((k) => db.get(k) ?? null),
  SET: (k, v) => (db.set(k, v), 'OK'),
  INCR: (k) => (db.set(k, (db.get(k) || 0) + 1), db.get(k)),
  DEL: (k) => (db.delete(k), 1),
  HLEN: (k) => hashes.get(k)?.size ?? 0,
  HGET: (k, f) => hashes.get(k)?.get(f) ?? null,
  HSET: (k, f, v) => (hashes.has(k) || hashes.set(k, new Map()), hashes.get(k).set(f, v), 1),
};

const admin = require('../api/admin');
const content = require('../api/content');
const visit = require('../api/visit');

const ask = (route, req) =>
  new Promise((resolve) => {
    let status = 200;
    const res = {
      setHeader: () => undefined,
      status: (s) => ((status = s), res),
      json: (body) => resolve({ status, body }),
      end: () => resolve({ status }),
    };
    route({ headers: {}, query: {}, ...req }, res);
  });
const post = (route, body, headers = {}) => ask(route, { method: 'POST', headers, body });

beforeEach(() => {
  db.clear();
  hashes.clear();
  Object.assign(process.env, { KV_REST_API_URL: 'http://store', KV_REST_API_TOKEN: 'x', ADMIN_PASSWORD: 'pw' });
  global.fetch = async (url, init) => {
    if (url !== 'http://store') return network(url);
    const [name, ...args] = JSON.parse(init.body);
    return { ok: true, json: async () => ({ result: (commands[name] ?? (() => 1))(...args) }) };
  };
});

const WRITTEN = { date: 'nov 2026', title: 'out', body: 'published words' };
const SOON = { date: 'dec 2026', title: 'announced', body: 'half-written words', soon: true };
const HIDDEN = { date: 'dec 2026', title: 'secret', body: 'private words', hidden: true };

describe('drafts', () => {
  let signedIn;
  beforeEach(async () => {
    const { body } = await post(admin, { action: 'login', password: 'pw' });
    signedIn = { authorization: `Bearer ${body.token}` };
    await post(admin, { action: 'save', kind: 'thoughts', items: [HIDDEN, SOON, WRITTEN] }, signedIn);
  });

  test('never reach the public', async () => {
    const { body } = await ask(content, { method: 'GET' });
    expect(body.thoughts).toEqual([{ ...SOON, body: '' }, WRITTEN]);
  });

  test('are all there for the signed-in admin page', async () => {
    const { body } = await post(admin, { action: 'content' }, signedIn);
    expect(body.thoughts).toEqual([HIDDEN, SOON, WRITTEN]);
  });

  test('need signing in for', async () => {
    expect((await post(admin, { action: 'content' })).status).toBe(401);
  });
});

test('a visitor who leaves while their network is still being looked up is kept, both halves', async () => {
  let found;
  network = () => new Promise((r) => (found = () => r({ ok: true, json: async () => ({ org: 'AS1 Some ISP' }) })));
  const headers = { 'user-agent': 'Mozilla/5.0 Chrome/1', 'x-forwarded-for': '203.0.113.9' };
  const opening = post(visit, { id: 'abcdefgh1', kind: 'start' }, headers);
  await new Promise((r) => setTimeout(r, 50));
  await post(visit, { id: 'abcdefgh1', kind: 'leave', secs: 1, did: ['work'] }, headers);
  found();
  await opening;
  const [day] = [...hashes.values()];
  expect(JSON.parse(day.get('abcdefgh1'))).toMatchObject({ secs: 1, did: ['work'], network: 'Some ISP' });
});
