import { createHash, createHmac, timingSafeEqual, randomUUID, scryptSync } from 'node:crypto';
import { parsePrequalText, parseAvailabilityDate, parseContract, unique, splitList } from './parser.mjs';
import { analyseProfile, clientDossier, matchProfiles } from './analysis.mjs';
import { aiProvider, aiModel, aiPrequal, aiMatch } from './ai.mjs';

export { parsePrequalText };

const KEY = 'profils.json';
const defaults = ['Technicien support', 'Développeur', 'Chef de projet', 'DevOPS', 'Testeur', 'DATA'];
export const STAGES = ['nouveau', 'qualifie', 'propose', 'process', 'place', 'indispo'];
const MAX_DATA = 8_000_000;
const MAX_BODY = 8_500_000;
const initial = () => ({ version: 3, categories: defaults.map((name, i) => ({ id: 'default-' + i, name })), profiles: [], users: [], log: [] });

const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const sha = v => createHash('sha256').update(String(v)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));
const validText = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const clip = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

const hashPassword = (password, salt) => 'scrypt$' + scryptSync(password, salt, 32).toString('hex');
const checkPassword = (password, user) => user.passwordHash.startsWith('scrypt$')
  ? same(hashPassword(password, user.salt), user.passwordHash)
  : same(createHash('sha256').update(user.salt + ':' + password).digest('hex'), user.passwordHash);
const setPassword = (user, password) => {
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) fail('Le mot de passe doit contenir au moins 8 caractères.');
  user.salt = randomUUID();
  user.passwordHash = hashPassword(password, user.salt);
};
const cleanEmail = value => {
  const email = clip(value, 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Renseigne une adresse email valide.');
  return email;
};
const publicUser = u => ({
  id: u.id, fullName: u.fullName, email: u.email, roleTitle: u.roleTitle || '', isAdmin: Boolean(u.isAdmin),
  status: u.status, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || ''
});

const safeUrl = value => {
  const v = clip(value, 500);
  return /^https?:\/\//i.test(v) ? v : '';
};
const TEXT_DETAILS = { situation: 500, searchReason: 1000, roleProfile: 500, mobility: 500, availabilityText: 300, availabilityDate: 10, currentSalary: 300, expectedSalary: 300, minSalary: 300, process: 1000, criteria: 1500, english: 200, driving: 100, pitch: 2000 };
const LIST_DETAILS = ['missions', 'tools', 'methods', 'certifications'];
function cleanDetails(input, previous = {}) {
  if (!input || typeof input !== 'object') return previous;
  const out = {};
  for (const [k, max] of Object.entries(TEXT_DETAILS)) out[k] = clip(input[k] ?? previous[k], max);
  for (const k of LIST_DETAILS) {
    const rows = Array.isArray(input[k]) ? input[k] : previous[k] || [];
    out[k] = rows.map(x => clip(x, 300)).filter(Boolean).slice(0, 40);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.availabilityDate)) out.availabilityDate = '';
  return out;
}

function buildProfile(input, id, previous = {}) {
  const pick = (k, max) => clip(input[k] ?? previous[k], max);
  return {
    id,
    name: clip(input.name, 300),
    recruiter: pick('recruiter', 300),
    availability: clip(input.availability, 300),
    skills: clip(input.skills, 5000),
    categoryId: input.categoryId || '',
    boondUrl: safeUrl(input.boondUrl ?? previous.boondUrl),
    role: pick('role', 300), location: pick('location', 200), experience: pick('experience', 200),
    salary: pick('salary', 300), contractType: pick('contractType', 100), perso: pick('perso', 300),
    notes: pick('notes', 6000),
    stage: STAGES.includes(input.stage) ? input.stage : previous.stage || 'nouveau',
    details: cleanDetails(input.details, previous.details)
  };
}

const normalizeData = raw => {
  const d = raw ? structuredClone(raw) : initial();
  if (!Array.isArray(d.categories)) d.categories = initial().categories;
  for (const k of ['profiles', 'users', 'log']) if (!Array.isArray(d[k])) d[k] = [];
  return d;
};

// Limiteur en mémoire : protège la connexion, les inscriptions et la facture IA.
function limiter() {
  const hits = new Map();
  return (key, max, windowMs, message) => {
    const now = Date.now();
    const recent = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (recent.length >= max) fail(message, 429);
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) hits.clear();
  };
}

export function createHandler(store, env) {
  const throttle = limiter();
  const sign = text => createHmac('sha256', env.APP_SECRET).update(text).digest('base64url');
  const sessionSignature = (expiry, userId, user) =>
    sign(`${expiry}.${userId}.${user ? user.passwordHash : sha(env.APP_PASSWORD).toString('hex')}`);

  const makeCookie = (userId, user) => {
    const expiry = String(Date.now() + 7 * 86400000);
    return `top_profiles_session=${expiry}.${userId}.${sessionSignature(expiry, userId, user)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800`;
  };

  const master = () => ({ id: 'master-admin', fullName: 'Administrateur', email: env.ADMIN_EMAIL || 'admin', isAdmin: true, status: 'approved' });

  // Changer de mot de passe ou retirer un accès invalide immédiatement la session.
  const readSession = (request, data) => {
    const cookie = (request.headers.get('cookie') || '').split(';').map(s => s.trim())
      .find(s => s.startsWith('top_profiles_session='))?.split('=')[1];
    const [expiry, userId, signature, extra] = (cookie || '').split('.');
    if (!signature || extra !== undefined || !/^\d+$/.test(expiry) || Number(expiry) <= Date.now() || Number(expiry) >= Date.now() + 8 * 86400000) return null;
    const user = userId === 'master-admin' ? null : data.users.find(u => u.id === userId && u.status === 'approved');
    if (userId !== 'master-admin' && !user) return null;
    if (!same(signature, sessionSignature(expiry, userId, user))) return null;
    return user ? publicUser(user) : master();
  };

  const save = async (data, current) => {
    if (data.profiles.length > 2000 || data.categories.length > 500 || JSON.stringify(data).length > MAX_DATA) {
      fail('Capacité maximale atteinte (2 000 profils / 500 catégories).');
    }
    const result = await store.setJSON(KEY, data, current ? { onlyIfMatch: current.etag } : { onlyIfNew: true });
    if (!result.modified) fail('Des données ont changé sur un autre PC. Actualise avant de recommencer. Rien n’a été écrasé.', 409);
  };
  const record = (data, who, action, target) => {
    data.log.unshift({ at: new Date().toISOString(), who: who.fullName, action, target: String(target || '').slice(0, 200) });
    data.log.length = Math.min(data.log.length, 300);
  };
  const today = () => new Date().toISOString().slice(0, 10);

  async function prequal(input, data, user) {
    const text = typeof input.text === 'string' ? input.text : '';
    let image = null;
    if (input.image) {
      const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(input.image);
      if (!m) fail('Image non prise en charge (PNG, JPG ou WebP).');
      image = { type: m[1], data: m[2] };
    }
    if (!image && !validText(text, 50000)) fail('Aucun texte de préqualification fourni.');
    if (image && !aiProvider(env)) fail('La lecture d’image par IA nécessite une clé IA.');

    const local = parsePrequalText(text);
    let result = local, usedAi = false, aiError = '', aiAlerts = [], aiQuestions = [];
    if (aiProvider(env) && input.useAi !== false) {
      try {
        throttle('ai:' + user.id, 60, 3600000, 'Limite d’analyses IA atteinte pour cette heure.');
        const ai = await aiPrequal(env, { text, image, categories: data.categories.map(c => c.name), today: today() });
        result = mergeAi(local, ai, text);
        aiAlerts = ai.alerts || [];
        aiQuestions = ai.questions || [];
        usedAi = true;
      } catch (error) {
        if (image) fail(error.message || 'Service IA indisponible.', 502);
        aiError = error.message?.startsWith('Service IA') || error.status ? error.message : 'Service IA indisponible.';
      }
    }
    const analysis = analyseProfile(result);
    if (usedAi) {
      analysis.alerts = [...analysis.alerts.filter(a => a.level === 'urgent'), ...aiAlerts.map(t => ({ level: 'warn', text: t }))].slice(0, 8);
      if (aiQuestions.length) analysis.questions = aiQuestions.slice(0, 8);
    }
    if (result.multiple) analysis.alerts.unshift({ level: 'urgent', text: 'Plusieurs fiches détectées : seule la première a été analysée.' });
    const category = data.categories.find(c => c.name.toLocaleLowerCase('fr') === (result.suggestedCategory || '').toLocaleLowerCase('fr'));
    return {
      ok: true, usedAi, aiError, analysis,
      extracted: { ...result, categoryId: category?.id || '', recruiter: result.recruiter || (user.id !== 'master-admin' ? user.fullName : '') }
    };
  }

  // L'IA complète l'analyse locale ; les valeurs vérifiables doivent figurer dans le texte d'origine.
  function mergeAi(local, ai, source) {
    const has = v => Array.isArray(v) ? v.length > 0 : Boolean(v);
    const d = { ...local.details };
    for (const k of Object.keys(d)) if (has(ai[k])) d[k] = ai[k];
    d.availabilityText = ai.availability || d.availabilityText;
    const compact = s => String(s).toLowerCase().replace(/\s/g, '');
    if (source) {
      for (const k of ['currentSalary', 'expectedSalary', 'minSalary']) {
        const numbers = String(d[k] || '').match(/\d+/g) || [];
        if (numbers.some(n => !compact(source).includes(n))) d[k] = local.details[k];
      }
    }
    const boondUrl = ai.boondUrl && (!source || source.includes(ai.boondUrl)) ? safeUrl(ai.boondUrl) : local.boondUrl;
    const experience = ai.experience || local.experience;
    const location = ai.location || local.location;
    const contractType = ai.contractType || local.contractType || parseContract(source);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.availabilityDate)) d.availabilityDate = parseAvailabilityDate(d.availabilityText);
    return {
      ...local,
      name: ai.name || local.name, role: ai.role || local.role, boondUrl, experience, location, contractType,
      perso: ai.perso || local.perso,
      skills: has(ai.skills) ? unique(ai.skills).join(', ') : local.skills,
      availability: [d.availabilityText, location, contractType].filter(Boolean).join(' · '),
      salary: [experience, d.minSalary ? 'Min ' + d.minSalary : d.expectedSalary ? 'Prét. ' + d.expectedSalary : '', d.currentSalary ? 'Actuel ' + d.currentSalary : ''].filter(Boolean).join(' · '),
      suggestedCategory: ai.category || local.suggestedCategory,
      details: d
    };
  }

  async function matching(input, data, user) {
    if (!validText(input.text, 20000)) fail('Colle la description du besoin client.');
    const local = matchProfiles(input.text, data.profiles, data.categories);
    if (!aiProvider(env) || input.useAi === false || !data.profiles.length) return { ok: true, usedAi: false, aiError: '', ...local };
    try {
      throttle('ai:' + user.id, 60, 3600000, 'Limite d’analyses IA atteinte pour cette heure.');
      // Présélection locale, complétée pour que l'IA puisse repérer des équivalences. Ni nom ni appréciation RH transmis.
      const ids = [...new Set([...local.results.map(r => r.id), ...[...data.profiles].reverse().map(p => p.id)])];
      const pool = ids.map(id => data.profiles.find(p => p.id === id)).filter(p => p.stage !== 'place' && p.stage !== 'indispo').slice(0, 60);
      const candidates = pool.map(p => ({
        id: p.id, role: p.role, skills: p.skills.slice(0, 700), experience: p.experience, location: p.location,
        mobility: p.details?.mobility || '', availability: p.details?.availabilityText || p.availability,
        contract: p.contractType, minimum: p.details?.minSalary || p.details?.expectedSalary || '', english: p.details?.english || '',
        missions: (p.details?.missions || []).slice(0, 8), certifications: (p.details?.certifications || []).map(c => c.split('·')[0])
      }));
      const ai = await aiMatch(env, { need: input.text, candidates, today: today() });
      const byId = new Map(local.results.map(r => [r.id, r]));
      const results = ai.results.filter(r => pool.some(p => p.id === r.id)).map(r => ({
        matched: byId.get(r.id)?.matched || [], gaps: byId.get(r.id)?.gaps || [],
        id: r.id, score: Math.max(0, Math.min(100, r.score)), reasons: r.reasons, warnings: r.warnings
      })).sort((a, b) => b.score - a.score).slice(0, 25);
      return { ok: true, usedAi: true, aiError: '', need: local.need, results };
    } catch (error) {
      return { ok: true, usedAi: false, aiError: error.status || error.message?.startsWith('Service IA') ? error.message : 'Service IA indisponible.', ...local };
    }
  }

  return async request => {
    if (!env.APP_PASSWORD || env.APP_PASSWORD.length < 12 || !env.APP_SECRET || env.APP_SECRET.length < 32) {
      return json({ error: 'Configuration manquante : renseigne APP_PASSWORD (12 caractères minimum) et APP_SECRET (32 minimum) dans Render, puis redéploie.' }, 503);
    }
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const ip = (request.headers.get('x-forwarded-for') || '').split(',').pop().trim() || 'local';

    try {
      let input = {};
      if (method !== 'GET') {
        if (request.headers.get('origin') !== url.origin) fail('Origine non autorisée.', 403);
        if (!(request.headers.get('content-type') || '').startsWith('application/json')) fail('Format JSON requis.', 415);
        if (Number(request.headers.get('content-length') || 0) > MAX_BODY) fail('Fichier trop volumineux.', 413);
        const text = await request.text();
        if (text.length > MAX_BODY) fail('Données trop volumineuses.', 413);
        try { input = JSON.parse(text); } catch { fail('JSON invalide.'); }
        if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Objet JSON requis.');
      }

      if (path === '/api/logout' && method === 'POST') {
        return json({ ok: true }, 200, { 'Set-Cookie': 'top_profiles_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0' });
      }

      const current = await store.getWithMetadata(KEY, { type: 'json', consistency: 'strong' });
      const data = normalizeData(current?.data);

      if (path === '/api/register' && method === 'POST') {
        throttle('reg:' + ip, 5, 3600000, 'Trop de demandes. Réessaie plus tard.');
        if (!validText(input.fullName, 120)) fail('Renseigne ton prénom et ton nom.');
        const email = cleanEmail(input.email);
        if (data.users.some(u => u.email === email)) fail('Un compte ou une demande existe déjà avec cet email.', 409);
        if (data.users.filter(u => u.status === 'pending').length >= 50) fail('Trop de demandes en attente. Contacte un administrateur.', 429);
        const user = { id: randomUUID(), fullName: input.fullName.trim(), email, roleTitle: clip(input.roleTitle, 120), isAdmin: false, status: 'pending', createdAt: new Date().toISOString() };
        setPassword(user, input.password);
        data.users.push(user);
        await save(data, current);
        return json({ ok: true, message: 'Demande envoyée. Un administrateur doit valider ton accès.' });
      }

      if (path === '/api/auth' && method === 'POST') {
        const email = clip(input.email, 160).toLowerCase();
        const password = typeof input.password === 'string' && input.password.length <= 1000 ? input.password : '';
        const key = `auth:${ip}:${email}`;
        throttle(key, 10, 900000, 'Trop de tentatives. Réessaie dans 15 minutes.');
        if (password && (!email || email === 'admin' || email === (env.ADMIN_EMAIL || '').toLowerCase()) && same(password, env.APP_PASSWORD)) {
          return json({ ok: true, user: master() }, 200, { 'Set-Cookie': makeCookie('master-admin') });
        }
        const user = data.users.find(u => u.email === email);
        if (!password || !user || !checkPassword(password, user)) return json({ error: 'Email ou mot de passe incorrect.' }, 401);
        if (user.status === 'pending') return json({ error: 'Ton compte est en attente de validation par un administrateur.' }, 403);
        if (user.status !== 'approved') return json({ error: 'Ton accès a été désactivé par un administrateur.' }, 403);
        // Migration transparente des anciens mots de passe vers scrypt.
        const before = user.passwordHash;
        if (!before.startsWith('scrypt$')) user.passwordHash = hashPassword(password, user.salt);
        user.lastLoginAt = new Date().toISOString();
        try { await save(data, current); } catch { user.passwordHash = before; }
        return json({ ok: true, user: publicUser(user) }, 200, { 'Set-Cookie': makeCookie(user.id, user) });
      }

      const me = readSession(request, data);
      if (!me) return json({ error: 'Connexion requise.' }, 401);
      const adminOnly = () => { if (!me.isAdmin) fail('Action réservée aux administrateurs.', 403); };

      if (path === '/api/profiles' && method === 'GET') {
        return json({
          categories: data.categories,
          profiles: data.profiles.map(p => ({ ...p, boondUrl: safeUrl(p.boondUrl), analysis: analyseProfile(p) })),
          currentUser: me,
          users: me.isAdmin ? data.users.map(publicUser) : [],
          log: me.isAdmin ? data.log.slice(0, 80) : [],
          ai: { provider: aiProvider(env), model: aiProvider(env) ? aiModel(env) : '' },
          storagePersistent: Boolean(env._STORAGE_PERSISTENT),
          storageLabel: env._STORAGE_LABEL || ''
        });
      }
      if (path === '/api/parse-prequal' && method === 'POST') return json(await prequal(input, data, me));
      if (path === '/api/match' && method === 'POST') return json(await matching(input, data, me));
      if (path === '/api/dossier' && method === 'POST') {
        const p = data.profiles.find(x => x.id === input.id);
        if (!p) fail('Profil introuvable.', 404);
        return json({ ok: true, dossier: clientDossier(p) });
      }

      const userMatch = path.match(/^\/api\/admin\/users\/([a-zA-Z0-9_-]{1,150})$/);
      const profileMatch = path.match(/^\/api\/profiles\/([a-zA-Z0-9_-]{1,150})$/);
      const categoryMatch = path.match(/^\/api\/categories\/([a-zA-Z0-9_-]{1,150})$/);
      let response = { ok: true };
      let cookie = '';

      if (path === '/api/password' && method === 'POST') {
        const user = data.users.find(u => u.id === me.id);
        if (!user) fail('Le mot de passe administrateur principal se change dans les variables Render (APP_PASSWORD).');
        throttle('pwd:' + me.id, 10, 900000, 'Trop de tentatives. Réessaie dans 15 minutes.');
        if (typeof input.current !== 'string' || !checkPassword(input.current, user)) fail('Mot de passe actuel incorrect.', 403);
        setPassword(user, input.password);
        record(data, me, 'a changé son mot de passe', '');
        cookie = makeCookie(user.id, user);
      } else if (path === '/api/admin/users' && method === 'POST') {
        adminOnly();
        if (!validText(input.fullName, 120)) fail('Renseigne le prénom et le nom.');
        const email = cleanEmail(input.email);
        if (data.users.some(u => u.email === email)) fail('Un compte existe déjà avec cet email.', 409);
        const user = { id: randomUUID(), fullName: input.fullName.trim(), email, roleTitle: clip(input.roleTitle, 120), isAdmin: input.isAdmin === true, status: 'approved', createdAt: new Date().toISOString() };
        setPassword(user, input.password);
        data.users.push(user);
        record(data, me, 'a créé l’accès de', user.fullName);
        response = { ok: true, user: publicUser(user) };
      } else if (userMatch && method === 'PATCH') {
        adminOnly();
        const target = data.users.find(u => u.id === userMatch[1]);
        if (!target) fail('Utilisateur introuvable.', 404);
        if (['approved', 'rejected', 'pending'].includes(input.status)) {
          target.status = input.status;
          record(data, me, input.status === 'approved' ? 'a validé l’accès de' : 'a désactivé l’accès de', target.fullName);
        }
        if (typeof input.isAdmin === 'boolean') {
          target.isAdmin = input.isAdmin;
          record(data, me, input.isAdmin ? 'a nommé administrateur' : 'a retiré le rôle admin à', target.fullName);
        }
        if (input.password !== undefined) {
          setPassword(target, input.password);
          record(data, me, 'a réinitialisé le mot de passe de', target.fullName);
          if (target.id === me.id) cookie = makeCookie(target.id, target);
        }
        response = { ok: true, user: publicUser(target) };
      } else if (userMatch && method === 'DELETE') {
        adminOnly();
        const target = data.users.find(u => u.id === userMatch[1]);
        data.users = data.users.filter(u => u.id !== userMatch[1]);
        if (target) record(data, me, 'a supprimé l’accès de', target.fullName);
      } else if (profileMatch && method === 'PUT') {
        if (!validText(input.name, 300) || !validText(input.availability, 300) || !validText(input.skills, 5000)) fail('Renseigne le nom, la disponibilité et les compétences.');
        const index = data.profiles.findIndex(p => p.id === profileMatch[1]);
        const previous = data.profiles[index];
        if (!Number.isInteger(input.revision) || (previous ? previous.revision !== input.revision : input.revision !== 0)) {
          fail('Profil modifié sur un autre PC. Actualise puis réessaie.', 409);
        }
        if (input.categoryId && !data.categories.some(c => c.id === input.categoryId)) fail('Catégorie supprimée : actualise la liste.');
        const now = new Date().toISOString();
        const profile = {
          ...buildProfile(input, profileMatch[1], previous),
          createdAt: previous?.createdAt || (previous ? '' : now), createdBy: previous?.createdBy || (previous ? '' : me.fullName),
          updatedAt: now, updatedBy: me.fullName, revision: input.revision + 1
        };
        if (previous) data.profiles[index] = profile; else data.profiles.push(profile);
        record(data, me, previous ? 'a modifié la fiche' : 'a ajouté la fiche', profile.name);
        response = { profile };
      } else if (profileMatch && method === 'DELETE') {
        const p = data.profiles.find(x => x.id === profileMatch[1]);
        if (!p || p.revision !== input.revision) fail('Profil modifié ailleurs. Actualise la liste.', 409);
        data.profiles = data.profiles.filter(x => x.id !== p.id);
        record(data, me, 'a supprimé la fiche', p.name);
      } else if (path === '/api/categories' && method === 'POST') {
        if (!validText(input.name, 80)) fail('Nom de catégorie invalide.');
        const name = input.name.trim();
        if (data.categories.some(c => c.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'))) fail('Cette catégorie existe déjà.', 409);
        const category = { id: randomUUID(), name };
        data.categories.push(category);
        response = { category };
      } else if (categoryMatch && method === 'DELETE') {
        data.categories = data.categories.filter(c => c.id !== categoryMatch[1]);
        data.profiles = data.profiles.map(p => p.categoryId === categoryMatch[1] ? { ...p, categoryId: '', revision: p.revision + 1 } : p);
      } else if (path === '/api/import' && method === 'POST') {
        const imported = input.backup;
        const rows = Array.isArray(imported) ? imported : imported?.profiles;
        const cats = Array.isArray(imported?.categories) ? imported.categories : [];
        if (!Array.isArray(rows) || rows.length > 2000 || cats.length > 500) fail('Sauvegarde invalide ou trop volumineuse.');
        const findCategory = name => {
          if (!validText(name, 80)) fail('Catégorie importée invalide.');
          let cat = data.categories.find(c => c.name.toLocaleLowerCase('fr') === name.trim().toLocaleLowerCase('fr'));
          if (!cat) data.categories.push(cat = { id: randomUUID(), name: name.trim() });
          return cat.id;
        };
        const mapping = new Map(cats.map(c => [c?.id, findCategory(c?.name)]));
        let added = 0;
        for (const p of rows) {
          if (!p || !validText(p.name, 300) || !validText(p.availability || 'À préciser', 300) || !validText(p.skills, 5000)) fail('La sauvegarde contient un profil invalide.');
          const id = typeof p.id === 'string' && /^[a-zA-Z0-9_-]{1,150}$/.test(p.id) ? p.id : randomUUID();
          if (data.profiles.some(x => x.id === id)) continue;
          let categoryId = mapping.get(p.categoryId) || '';
          if (!categoryId && p.category && p.category !== 'Sans catégorie') categoryId = findCategory(p.category);
          const now = new Date().toISOString();
          data.profiles.push({ ...buildProfile({ ...p, availability: p.availability || 'À préciser', categoryId }, id), createdAt: p.createdAt || now, createdBy: p.createdBy || me.fullName, updatedAt: now, updatedBy: me.fullName, revision: 1 });
          added++;
        }
        record(data, me, 'a importé des fiches', added);
        response = { ok: true, added };
      } else {
        return json({ error: 'Route introuvable.' }, 404);
      }

      await save(data, current);
      return json(response, 200, cookie ? { 'Set-Cookie': cookie } : {});
    } catch (error) {
      if (!error.status) console.error(error);
      return json({ error: error.status ? error.message : 'Sauvegarde indisponible. Réessaie : tes changements ne sont pas enregistrés.' }, error.status || 503);
    }
  };
}
