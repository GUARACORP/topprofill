import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createHandler } from '../server/core.mjs';
import { parsePrequalText } from '../server/parser.mjs';
import { analyseProfile, clientDossier, matchProfiles } from '../server/analysis.mjs';
import { frederic, fredericColle } from './fixtures.mjs';

const NOW = new Date('2026-12-23T10:00:00Z');

for (const [label, sample] of [['modèle', frederic], ['collé sans retours à la ligne', fredericColle]]) {
  test(`préqual Frédéric (${label})`, () => {
    const p = parsePrequalText(sample, NOW);
    assert.equal(p.name, 'Frédéric DUCHER');
    assert.equal(p.role, 'Chef de Projet PMP · Responsable ERP');
    assert.equal(p.boondUrl, 'https://ui.boondmanager.com/candidates/175108/actions');
    assert.equal(p.location, "Val d'Arc");
    assert.equal(p.contractType, 'CDI');
    assert.equal(p.suggestedCategory, 'Chef de projet');
    assert.equal(p.details.minSalary, '52k négociable');
    assert.equal(p.details.currentSalary, '');
    assert.equal(p.details.availabilityDate, '2027-01-15');
    assert.equal(p.details.english, 'B2');
    assert.equal(p.details.missions.length, 9);
    assert.equal(p.details.certifications.length, 3);
    assert.deepEqual(p.details.tools, ['ERP (Odoo)', 'SAP Fico (peu)', 'AzureDevops', 'Jira', 'O365']);
    const a = analyseProfile(p, NOW);
    assert.ok(a.alerts.some(x => x.level === 'urgent'));
    assert.ok(a.missing.includes('Salaire actuel'));
  });
}

test('dossier client sans donnée nominative ni salariale', () => {
  const dossier = JSON.stringify(clientDossier(parsePrequalText(frederic, NOW)));
  for (const secret of ['DUCHER', 'Frédéric', '52k', 'femme', 'boondmanager', 'bonne perso', '4509439', 'entretien']) assert.ok(!dossier.includes(secret), secret);
});

test('matching : le bon profil passe devant', () => {
  const f = { ...parsePrequalText(frederic, NOW), id: 'a' };
  const dev = { id: 'b', name: 'X', role: 'Développeur Java', skills: 'Java, Spring, Docker', availability: 'ASAP', details: {} };
  const { results } = matchProfiles('Chef de projet ERP Odoo à Bordeaux, 5 ans, budget 55k', [dev, f], [], NOW);
  assert.equal(results[0].id, 'a');
  assert.ok(results[0].score > 70, String(results[0].score));
  assert.ok(results[0].matched.includes('Odoo'));
});

function memoryStore(seed) {
  let raw = seed ? JSON.stringify(seed) : null;
  const tag = () => createHash('sha256').update(raw).digest('hex');
  return {
    read: () => JSON.parse(raw),
    getWithMetadata: async () => raw ? { data: JSON.parse(raw), etag: tag() } : null,
    setJSON: async (_k, data) => { raw = JSON.stringify(data); return { modified: true }; }
  };
}
const env = { APP_PASSWORD: 'mot-de-passe-admin', APP_SECRET: 'x'.repeat(40) };
function client(handler) {
  let cookie = '';
  return async (method, path, body, origin = 'http://test') => {
    const res = await handler(new Request('http://test/api/' + path, {
      method, headers: { cookie, ...(method === 'GET' ? {} : { origin, 'content-type': 'application/json' }) },
      body: method === 'GET' ? undefined : JSON.stringify(body || {})
    }));
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}

test('accès par personne : demande, validation, mot de passe, désactivation', async () => {
  const store = memoryStore();
  const handler = createHandler(store, env);
  const admin = client(handler), julie = client(handler);
  assert.equal((await julie('GET', 'profiles')).status, 401);
  assert.equal((await julie('POST', 'register', { fullName: 'Julie B', email: 'julie@g.fr', password: 'motdepasse1' })).status, 200);
  assert.equal((await julie('POST', 'auth', { email: 'julie@g.fr', password: 'motdepasse1' })).status, 403);
  assert.equal((await admin('POST', 'auth', { password: env.APP_PASSWORD })).status, 200);
  const id = store.read().users[0].id;
  assert.match(store.read().users[0].passwordHash, /^scrypt\$/);
  await admin('PATCH', 'admin/users/' + id, { status: 'approved' });
  assert.equal((await julie('POST', 'auth', { email: 'julie@g.fr', password: 'motdepasse1' })).status, 200);
  assert.equal((await julie('GET', 'profiles')).data.users.length, 0);
  assert.equal((await julie('PATCH', 'admin/users/' + id, { isAdmin: true })).status, 403);
  assert.equal((await julie('POST', 'password', { current: 'faux', password: 'nouveau-mdp' })).status, 403);
  assert.equal((await julie('POST', 'password', { current: 'motdepasse1', password: 'nouveau-mdp' })).status, 200);
  assert.equal((await julie('GET', 'profiles')).status, 200);
  await admin('PATCH', 'admin/users/' + id, { password: 'reinitialise1' });
  assert.equal((await julie('GET', 'profiles')).status, 401, 'la réinitialisation ferme la session');
  await julie('POST', 'auth', { email: 'julie@g.fr', password: 'reinitialise1' });
  await admin('PATCH', 'admin/users/' + id, { status: 'rejected' });
  assert.equal((await julie('GET', 'profiles')).status, 401);
});

test('ancien compte (SHA-256) et ancienne fiche conservés', async () => {
  const salt = 's';
  const store = memoryStore({
    version: 2, categories: [],
    users: [{ id: 'u1', fullName: 'Ancien', email: 'a@g.fr', salt, passwordHash: createHash('sha256').update(salt + ':ancienmdp1').digest('hex'), status: 'approved' }],
    profiles: [{ id: 'p1', name: 'Vieux', availability: 'ASAP', skills: 'Java', categoryId: '', boondUrl: 'javascript:alert(1)', revision: 3 }]
  });
  const c = client(createHandler(store, env));
  assert.equal((await c('POST', 'auth', { email: 'a@g.fr', password: 'ancienmdp1' })).status, 200);
  assert.match(store.read().users[0].passwordHash, /^scrypt\$/);
  const list = (await c('GET', 'profiles')).data.profiles;
  assert.equal(list[0].boondUrl, '');
  assert.equal((await c('PUT', 'profiles/p1', { ...list[0], stage: 'qualifie' })).status, 200);
  assert.equal(store.read().profiles[0].revision, 4);
  assert.equal((await c('PUT', 'profiles/p1', { ...list[0] })).status, 409);
});

test('protections : origine et force brute', async () => {
  const c = client(createHandler(memoryStore(), env));
  assert.equal((await c('POST', 'auth', { password: 'x' }, 'http://pirate')).status, 403);
  let status;
  for (let i = 0; i < 11; i++) status = (await c('POST', 'auth', { email: 'a@g.fr', password: 'faux' })).status;
  assert.equal(status, 429);
});

test('IA : requête conforme, montants inventés rejetés, repli si panne', async () => {
  const real = globalThis.fetch;
  const c = client(createHandler(memoryStore(), { ...env, ANTHROPIC_API_KEY: 'cle' }));
  await c('POST', 'auth', { password: env.APP_PASSWORD });
  try {
    let sent;
    globalThis.fetch = async (_url, options) => {
      sent = JSON.parse(options.body);
      const fields = Object.fromEntries(Object.entries(sent.output_config.format.schema.properties).map(([k, v]) => [k, v.type === 'array' ? [] : '']));
      Object.assign(fields, { minSalary: '99k', pitch: 'Présentation IA', skills: ['Odoo', 'PMP'], questions: ['Question IA ?'] });
      return Response.json({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(fields) }] });
    };
    const ok = (await c('POST', 'parse-prequal', { text: frederic })).data;
    assert.equal(sent.model, 'claude-opus-5-6');
    assert.ok(!('temperature' in sent));
    assert.ok(ok.usedAi);
    assert.equal(ok.extracted.details.minSalary, '52k négociable');
    assert.equal(ok.extracted.skills, 'Odoo, PMP');
    assert.equal(ok.extracted.name, 'Frédéric DUCHER');
    assert.deepEqual(ok.analysis.questions, ['Question IA ?']);
    globalThis.fetch = async () => new Response('non', { status: 401 });
    const down = (await c('POST', 'parse-prequal', { text: frederic })).data;
    assert.equal(down.usedAi, false);
    assert.match(down.aiError, /clé API refusée/);
    assert.equal(down.extracted.name, 'Frédéric DUCHER');
  } finally { globalThis.fetch = real; }
});
