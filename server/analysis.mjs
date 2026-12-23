// Alertes, questions à poser, dossier client anonymisé et matching besoin / vivier.
import { stripAccents, parseMoney, parseYears, parseAvailabilityDate, detectSkills, splitList, unique, suggestCategory, parseContract } from './parser.mjs';

const frDate = iso => iso ? iso.split('-').reverse().join('/') : '';

export function analyseProfile(p, now = new Date()) {
  const d = p.details || {};
  const alerts = [], questions = [], strengths = [];
  const alert = (level, text) => alerts.push({ level, text });
  const process = stripAccents(d.process);
  const mobility = stripAccents([d.mobility, d.searchReason].join(' '));

  if (/entretien|final|propale|proposition|offre|positionne|piste/.test(process) && !/aucun|pas de|rien de/.test(process)) {
    alert(/deuxieme|2 ?e|final|propale|proposition|offre/.test(process) ? 'urgent' : 'warn', 'Process en cours chez d’autres : ' + d.process);
    questions.push('Où en sont ses autres process et sous quel délai doit-il répondre ?');
  }
  if (/demenag/.test(mobility)) {
    alert('warn', 'Projet de déménagement : confirmer la date et la ville cible.');
    questions.push('Le déménagement est-il confirmé ? À quelle date sera-t-il sur place ?');
  }
  const min = parseMoney(d.minSalary), cur = parseMoney(d.currentSalary), exp = parseMoney(d.expectedSalary);
  if (min && exp && min.unit === exp.unit && min.amount > exp.amount) alert('urgent', 'Incohérence : le minimum est supérieur aux prétentions.');
  if (min && cur && min.unit === cur.unit && min.amount < cur.amount * 0.85) alert('warn', 'Minimum demandé nettement inférieur au salaire actuel : à confirmer.');
  if (d.availabilityDate) {
    const days = Math.round((Date.parse(d.availabilityDate) - now.getTime()) / 86400000);
    if (days <= 30) strengths.push(days <= 0 ? 'Disponible immédiatement' : `Disponible vers le ${frDate(d.availabilityDate)}`);
  }
  for (const c of d.certifications || []) {
    const until = stripAccents(c).match(/(?:jusqu'?(?:en|au)?|expire\D*)\s*(20\d{2})/);
    if (until && Number(until[1]) < now.getUTCFullYear()) alert('warn', 'Certification possiblement expirée : ' + c);
  }
  if ((d.certifications || []).length) strengths.push('Certifié : ' + d.certifications.map(c => c.split(/[,·]/)[0].trim()).join(', '));
  if (/top|tres bonne|excellent/.test(stripAccents(p.perso))) strengths.push('Très bon feeling RH');
  if (/b2|c1|c2|courant|professionnel|bilingue/.test(stripAccents(d.english))) strengths.push('Anglais ' + d.english);
  const years = parseYears(p.experience || '');
  if (years) strengths.push(`${years} ans d’expérience`);

  const checks = [
    ['Nom', p.name], ['Lien Boond', p.boondUrl], ['Poste recherché', p.role], ['Situation actuelle', d.situation, 'Est-il en poste ? Chez quel client ?'],
    ['Motif de recherche', d.searchReason, 'Pourquoi cherche-t-il, et depuis quand ?'], ['Compétences', p.skills], ['Expérience totale', p.experience, 'Combien d’années d’expérience au total ?'],
    ['Localisation', p.location, 'Où habite-t-il ?'], ['Mobilité', d.mobility, 'Quelle mobilité et quel rythme de télétravail ?'], ['Disponibilité', d.availabilityText, 'Quelle disponibilité ? Préavis négociable ?'],
    ['Salaire actuel', d.currentSalary, 'Quel est son salaire (ou TJM) actuel ou dernier ?'], ['Prétentions', d.expectedSalary, 'Quelles sont ses prétentions ?'],
    ['Minimum', d.minSalary, 'En dessous de quelle rémunération ne pas l’appeler ?'], ['Contrat', p.contractType, 'CDI ou freelance ?'],
    ['Process en cours', d.process, 'A-t-il des process en cours ? Via quelle ESN ?'], ['Critères de mission', d.criteria, 'Quel est son top 3 de critères pour une mission ?'],
    ['Perso', p.perso], ['Anglais', d.english, 'Quel niveau d’anglais ?'], ['Permis / véhicule', d.driving, 'Permis et véhicule ?']
  ];
  const missing = checks.filter(([, v]) => !v).map(([k]) => k);
  for (const [, v, q] of checks) if (!v && q) questions.push(q);
  if (p.skills && !/\d+\s*(?:ans?|xp)/i.test([p.skills, ...(d.tools || [])].join(' '))) questions.push('Combien d’années sur chacune des technos principales ?');

  return {
    completeness: Math.round(100 * (checks.length - missing.length) / checks.length),
    missing, alerts, strengths, questions: unique(questions).slice(0, 10)
  };
}

const initials = name => String(name || '').split(/[\s-]+/).filter(Boolean).map(w => w[0].toUpperCase() + '.').join('');

// Aucune donnée nominative, salariale ou personnelle : ce texte peut partir chez un client.
export function clientDossier(p) {
  const d = p.details || {};
  // "peu" est une note interne : reformulée pour le client.
  const soft = t => String(t).replace(/\((?:un )?peu\)/gi, '(notions)');
  const skills = splitList(p.skills).map(soft);
  const certs = (d.certifications || []).map(c => c.split('·')[0].replace(/credential.*$/i, '').trim()).filter(Boolean);
  const years = parseYears(p.experience || '');
  const pitch = d.pitch || [
    `${p.role || 'Consultant IT'}${years ? ` avec ${years} ans d’expérience` : ''}.`,
    d.missions?.length ? `Interventions principales : ${d.missions.slice(0, 4).join(', ')}.` : '',
    skills.length ? `Environnement maîtrisé : ${skills.slice(0, 6).join(', ')}.` : ''
  ].filter(Boolean).join(' ');
  return {
    reference: 'Candidat ' + initials(p.name),
    title: p.role || 'Consultant IT',
    pitch: soft(pitch),
    experience: years ? `${years} ans` : p.experience || '',
    missions: d.missions || [], skills, certifications: certs,
    english: d.english || '',
    availability: d.availabilityText ? d.availabilityText.replace(/\b(le temps de|car|suite)\b.*$/i, '').trim() : ''
  };
}

/* ---------- Matching ---------- */
const STOP = new Set('avec pour dans nous vous recherche recherchons mission client profil poste consultant ingenieur senior junior confirme experience annees competences bonne connaissance equipe projet projets besoin souhaite plus leur cette entre ainsi chef'.split(' '));
const words = s => unique(stripAccents(s).split(/[^a-z0-9+#.]+/).map(w => w.replace(/\.+$/, '')).filter(w => w.length > 3 && !STOP.has(w)));

export function parseNeed(text) {
  const t = stripAccents(text);
  const budget = parseMoney((t.match(/(?:tjm|budget|salaire|package|remuneration)[^\n]{0,40}/) || [''])[0]) || null;
  return {
    skills: detectSkills(text),
    years: parseYears(text),
    budget,
    contract: parseContract(text),
    category: suggestCategory(text.split('\n')[0], text),
    words: words(text).slice(0, 60),
    english: /anglais (?:courant|professionnel|obligatoire|requis|b2|c1)|english/.test(t)
  };
}

export function matchProfiles(text, profiles, categories = [], now = new Date()) {
  const need = parseNeed(text);
  const needText = stripAccents(text);
  const catName = new Map(categories.map(c => [c.id, c.name]));
  const results = profiles.filter(p => p.stage !== 'indispo' && p.stage !== 'place').map(p => {
    const d = p.details || {};
    const blob = [p.role, p.skills, p.notes, ...(d.missions || []), ...(d.tools || []), ...(d.certifications || [])].join(' ');
    const has = new Set(detectSkills(blob));
    const matched = need.skills.filter(s => has.has(s));
    const gaps = need.skills.filter(s => !has.has(s));
    const reasons = [], warnings = [];
    const parts = [];
    if (need.skills.length) parts.push([matched.length / need.skills.length, 55]);
    const roleWords = words(p.role || '');
    const hit = roleWords.filter(w => need.words.includes(w)).length;
    const sameCat = need.category && catName.get(p.categoryId) === need.category;
    parts.push([sameCat ? 1 : roleWords.length ? Math.min(1, hit / Math.min(2, roleWords.length)) : 0, 20]);
    const all = words(blob);
    parts.push([Math.min(1, need.words.filter(w => all.includes(w)).length / Math.max(4, need.words.length * 0.4)), 10]);

    const places = words([p.location, d.mobility].join(' '));
    const placeHit = places.find(w => needText.includes(w));
    if (placeHit) { reasons.push('Zone compatible'); parts.push([1, 10]); }

    const years = parseYears(p.experience || '');
    if (need.years && years) {
      parts.push([Math.min(1, years / need.years), 10]);
      if (years < need.years) warnings.push(`${years} ans d’expérience pour ${need.years} demandés`);
    }
    const floor = parseMoney(d.minSalary) || parseMoney(d.expectedSalary) || parseMoney(p.salary);
    if (need.budget && floor && floor.unit === need.budget.unit) {
      const ok = floor.amount <= need.budget.amount;
      parts.push([ok ? 1 : 0, 10]);
      if (ok) reasons.push('Dans le budget'); else warnings.push('Au-dessus du budget');
    }
    if (need.contract && p.contractType && !p.contractType.includes(need.contract)) warnings.push('Contrat différent : ' + p.contractType);
    const date = d.availabilityDate || parseAvailabilityDate(p.availability, now);
    if (date && Date.parse(date) - now.getTime() <= 45 * 86400000) reasons.push('Disponible sous 45 jours');

    const total = parts.reduce((s, [, w]) => s + w, 0);
    const score = Math.round(100 * parts.reduce((s, [v, w]) => s + v * w, 0) / total);
    if (matched.length) reasons.unshift(`${matched.length}/${need.skills.length} compétences demandées`);
    return { id: p.id, score, matched, gaps, reasons, warnings };
  });
  return { need, results: results.filter(r => r.score >= 15).sort((a, b) => b.score - a.score).slice(0, 25) };
}
