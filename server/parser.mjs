// Analyse déterministe des préqualifications (fonctionne sans clé IA).

export const stripAccents = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const oneLine = s => String(s || '').replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
const isEmpty = v => !v || /^[\s/\-—.]*$/.test(v) || /^(n\/?a|nc|neant|néant)$/i.test(v.trim());

// Libellés du modèle Guarani / Boond. `strict` : reconnu n'importe où (texte collé) ; `loose` : en début de ligne seulement.
const LABELS = [
  ['name', /Nom\s*(?:et\s*|[,&]\s*)?Pr[ée]nom\s*:?|Pr[ée]nom\s*(?:et\s*)?Nom\s*:/, /(?:Nom|Candidat(?:e)?)\s*:/],
  ['boondUrl', /Lien\s*Boond(?:\s*Manager)?\s*:/, /Boond\s*:/],
  ['role', /(?:Profil\s*\/\s*)?Poste\s*recherch[ée]\s*:|Profil\s*recherch[ée]\s*:/, /(?:Poste|Profil|M[ée]tier)\s*:/],
  ['situation', /Situation\s*actuelle\s*(?:\([^)]*\))?\s*:/, /Situation\s*:/],
  ['searchReason', /Pourquoi\s*en\s*recherche\s*(?:\([^)]*\))?\s*:/, /Motif(?:\s*de\s*recherche)?\s*:/],
  ['skills', /Comp[ée]tences\s*principales\s*(?:\([^)]*\))?\s*:/, /(?:Comp[ée]tences(?:\s*(?:cl[ée]s|techniques))?|Stack(?:\s*technique)?|Technos?|Technologies)\s*:/],
  ['experience', /Exp[ée]rience\s*totale\s*(?:\([^)]*\))?\s*:/, /(?:Exp[ée]rience|XP)\s*:/],
  ['location', /Localisation\s*actuelle\s*:/, /(?:Localisation|Ville|Lieu\s*de\s*r[ée]sidence|R[ée]sidence)\s*:/],
  ['mobility', /Mobilit[ée]\s*\([^)]*\)\s*:?/, /(?:Mobilit[ée]|T[ée]l[ée]travail)\s*:/],
  ['availability', /Disponibilit[ée]\s*\([^)]*\)\s*:?/, /(?:Disponibilit[ée]|Dispo|Pr[ée]avis)\s*:/],
  ['currentSalary', /Salaire\s*actuel\s*:/, /(?:R[ée]mun[ée]ration\s*actuelle|TJM\s*actuel|Package\s*actuel)\s*:/],
  ['salary', /Pr[ée]tentions\s*salariales(?:\s*\/\s*TJM)?\s*:/, /(?:Pr[ée]tentions|TJM|Salaire\s*souhait[ée])\s*:/],
  ['minSalary', /Pr[ée]tentions\s*minim(?:um|ales?)\s*(?:\([^)]*\))?\s*:?/, /(?:Salaire|TJM)\s*minimum\s*:/],
  ['contractType', /Freelance\s*ou\s*salari[ée]\s*:?\s*(?:\([^)]*\))?\s*:?/, /(?:Contrat|Type\s*de\s*contrat|Statut)\s*:/],
  ['process', /Process\s*en\s*cours\s*(?:\([^)]*\))?\s*:/, /Pistes(?:\s*en\s*cours)?\s*:/],
  ['podium', /Podium\s*(?:des\s*)?crit[èe]res(?:\s*\/\s*souhaits\s*de\s*mission)?\s*:?/, /(?:Souhaits|Crit[èe]res|Attentes)(?:\s*de\s*mission)?\s*:/],
  ['perso', /Perso\s*\([^)]*\)\s*:?/, /(?:Perso|Feeling|Soft\s*skills)\s*:/],
  ['english', /Anglais\s*\([^)]*\)\s*:?/, /(?:Anglais|Niveau\s*d'anglais|Langues?)\s*:/],
  ['driving', /Permis\s*\?\s*(?:V[ée]hicul[ée]\s*\??)?\s*:?|Permis\s*(?:\/|et)?\s*V[ée]hicul[ée]\s*\??\s*:?/, /Permis\s*:/],
  ['recruiter', /RH\s*r[ée]f[ée]rent\s*:/, /(?:RH|Recruteur|Recruteuse)\s*:/]
];

function findAnchors(text) {
  const found = [];
  for (const [key, strict, loose] of LABELS) {
    for (const [rx, atStart] of [[strict, false], [loose, true]]) {
      const source = atStart ? `(?<=^[ \\t\\-*•]*)(?:${rx.source})` : rx.source;
      for (const m of text.matchAll(new RegExp(source, 'gim'))) {
        found.push({ key, start: m.index, end: m.index + m[0].length, strict: !atStart });
      }
    }
  }
  found.sort((a, b) => a.start - b.start || Number(b.strict) - Number(a.strict) || b.end - a.end);
  const out = [];
  for (const a of found) if (!out.length || a.start >= out[out.length - 1].end) out.push(a);
  return out;
}

export function splitSections(text) {
  const anchors = findAnchors(text);
  const fields = {};
  const names = [];
  let secondBlock = false;
  anchors.forEach((a, i) => {
    const value = text.slice(a.end, anchors[i + 1]?.start ?? text.length)
      .replace(/^[\s:]+/, '').replace(/\n\s*Ou\s*$/i, '').trim();
    if (a.key === 'name' && !isEmpty(value)) {
      const n = oneLine(value.split('\n')[0]);
      if (names.length && stripAccents(n) !== stripAccents(names[0])) secondBlock = true;
      names.push(n);
    }
    // Une deuxième fiche collée à la suite ne doit pas se mélanger à la première.
    if (!secondBlock && !isEmpty(value) && !fields[a.key]) fields[a.key] = value;
  });
  return { fields, anchors: anchors.length, multiple: secondBlock };
}

/* ---------- Compétences ---------- */
const PROTECTED = ['AzureDevops', 'Azure DevOps', 'DevOps', 'DevSecOps', 'JavaScript', 'TypeScript', 'GitLab', 'GitHub', 'PowerBI', 'PowerShell', 'PostgreSQL', 'MongoDB', 'MySQL', 'SharePoint', 'ServiceNow', 'OpenShift', 'OpenStack', 'BoondManager', 'VMware', 'WordPress', 'PowerAutomate', 'PowerApps', 'QlikSense', 'BigQuery', 'ArgoCD', 'NodeJS', 'VueJS', 'ReactJS', 'NestJS', 'NextJS', 'SolidWorks', 'ProActive', 'SuccessFactors', 'NetSuite', 'iOS', 'macOS'];

// Retrouve les éléments quand les retours à la ligne ont disparu au copier-coller.
function unglue(text) {
  const kept = [];
  let out = String(text);
  for (const term of PROTECTED) {
    out = out.replace(new RegExp(term.replace(/ /g, '\\s?'), 'g'), m => `\u0001${kept.push(m) - 1}\u0001`);
  }
  out = out
    .replace(/(?<=[a-zàâçéèêëîïôûù)])(?=[A-ZÉÈÀÇ][a-zàâçéèêëîïôûù'])/g, '\n')
    .replace(/(?<=[a-zàâçéèêëîïôûù)])(?=[A-Z]{2,})/g, '\n')
    .replace(/(?<=[A-Z]{3})(?=[A-Z][a-zéè]{3})/g, '\n')
    .replace(/(?<=\d)(?=(?:[A-ZÉ][a-zéè]{2,}|[A-Z]{3,}))/g, '\n')
    .replace(/(?<=[a-zé)])(?=\u0001)/g, '\n')
    .replace(/(?<=\))(?=[A-Z\u0001])/g, '\n');
  return out.replace(/\u0001(\d+)\u0001/g, (_, i) => kept[Number(i)]);
}

export function splitList(value) {
  return String(value || '')
    .split(/\n|[;•·|]|,(?![^(]*\))/)
    .map(s => s.replace(/^\s*[-*–]\s*/, '').replace(/[.\s]+$/, '').trim())
    .filter(s => s && !isEmpty(s));
}

export function unique(list) {
  const seen = new Set();
  return list.filter(x => {
    const k = stripAccents(x).replace(/[^a-z0-9+#]/g, '');
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Référentiel utilisé pour repérer les technologies (préqual en texte libre et matching).
export const SKILL_DICTIONARY = {
  'Java': /\bjava\b(?!\s*script)/, 'JavaScript': /\bjavascript\b|\bjs\b/, 'TypeScript': /\btypescript\b/, 'Python': /\bpython\b/, 'PHP': /\bphp\b/, 'C#': /\bc#/, '.NET': /\.net\b|\bdotnet\b/, 'C++': /\bc\+\+/, 'Golang': /\bgolang\b/, 'Spring': /\bspring\b/, 'Angular': /\bangular\b/, 'React': /\breact(?:js)?\b/, 'Vue.js': /\bvue(?:\.?js)\b/, 'Node.js': /\bnode(?:\.?js)?\b/, 'Symfony': /\bsymfony\b/,
  'Docker': /\bdocker\b/, 'Kubernetes': /\bkubernetes\b|\bk8s\b/, 'Terraform': /\bterraform\b/, 'Ansible': /\bansible\b/, 'Jenkins': /\bjenkins\b/, 'GitLab CI': /\bgitlab\b/, 'CI/CD': /\bci\s*\/\s*cd\b/, 'AWS': /\baws\b/, 'Azure': /\bazure\b(?!\s*dev)/, 'GCP': /\bgcp\b|google cloud/, 'Linux': /\blinux\b/, 'Windows Server': /windows server/, 'Active Directory': /active directory/, 'VMware': /\bvmware\b/,
  'SQL': /\bsql\b/, 'PostgreSQL': /\bpostgres(?:ql)?\b/, 'Oracle': /\boracle\b/, 'MongoDB': /\bmongodb\b/, 'Power BI': /\bpower\s?bi\b/, 'Tableau Software': /\btableau software\b/, 'Snowflake': /\bsnowflake\b/, 'Databricks': /\bdatabricks\b/, 'Spark': /\bspark\b/, 'dbt': /\bdbt\b/, 'Talend': /\btalend\b/, 'Airflow': /\bairflow\b/,
  'Selenium': /\bselenium\b/, 'Cypress': /\bcypress\b/, 'Playwright': /\bplaywright\b/, 'ISTQB': /\bistqb\b/, 'Recette': /\brecette\b/,
  'ERP': /\berp\b/, 'Odoo': /\bodoo\b/, 'SAP': /\bsap\b/, 'SAP FICO': /\bsap\s*fico?\b/, 'Salesforce': /\bsalesforce\b/, 'ServiceNow': /\bservicenow\b/, 'CRM': /\bcrm\b/,
  'Jira': /\bjira\b/, 'Azure DevOps': /\bazure\s?devops\b/, 'O365': /\bo365\b|office\s?365|microsoft 365/, 'Make': /\bmake\b(?=\s*[,)]|\s*(?:\(|$))|make\.com|\(make/, 'n8n': /\bn8n\b/,
  'Agile': /\bagile\b/, 'Scrum': /\bscrum\b/, 'Kanban': /\bkanban\b/, 'SAFe': /\bsafe (?:agile|framework)\b|\bsafe\s*\d/, 'PMP': /\bpmp\b/, 'Prince2': /\bprince\s?2\b/, 'PSPO': /\bpspo\b/, 'PSM': /\bpsm\b/, 'ITIL': /\bitil\b/,
  'Gestion de projet': /gestion de projets?|chef(?:fe)? de projet|pilotage de projets?/, 'AMOA': /\bamoa\b|assistance a (?:la )?maitrise d'ouvrage/, 'Business Analysis': /business analy/, 'Spécifications fonctionnelles': /specifications? fonctionnelles?/, 'Conduite du changement': /conduite d[eu] changement/, 'Formation utilisateurs': /formation (?:des )?utilisateurs/, 'Pilotage budgétaire': /budgetaire|gestion de budget/, 'Product Management': /product (?:manager|management|owner)/, 'Support': /\bsupport\b|helpdesk/
};

export function detectSkills(text) {
  const t = stripAccents(text);
  return Object.entries(SKILL_DICTIONARY).filter(([, rx]) => rx.test(t)).map(([name]) => name);
}

function parseSkills(raw) {
  const out = { profile: '', missions: [], tools: [], methods: [], certifications: [], other: [] };
  if (!raw) return out;
  const rx = /(R[ôo]les?|Missions?|Outils?(?:\s*\/\s*Technos?)?|Environnement\s*technique|M[ée]thodologies?|M[ée]thodes?|Certifications?)\s*:/gi;
  const marks = [...raw.matchAll(rx)];
  const blocks = [['other', raw.slice(0, marks[0]?.index ?? raw.length)]];
  marks.forEach((m, i) => {
    const k = stripAccents(m[1]);
    const kind = k.startsWith('role') ? 'profile' : k.startsWith('mission') ? 'missions'
      : k.startsWith('method') ? 'methods' : k.startsWith('certif') ? 'certifications' : 'tools';
    blocks.push([kind, raw.slice(m.index + m[0].length, marks[i + 1]?.index ?? raw.length)]);
  });
  const addCert = line => {
    if (/^(credential|n°|num[ée]ro|valide|expire|id\b)/i.test(line) && out.certifications.length) {
      out.certifications[out.certifications.length - 1] += ' · ' + line;
    } else out.certifications.push(line);
  };
  for (const [kind, body] of blocks) {
    if (isEmpty(body.trim())) continue;
    if (kind === 'profile') { out.profile = oneLine(body); continue; }
    const lines = unglue(body).split('\n').map(s => s.replace(/^\s*[-*•–]\s*/, '').trim()).filter(s => !isEmpty(s));
    for (const line of lines) {
      if (kind === 'certifications' || /^certifi[ée]/i.test(line)) addCert(line);
      else if (kind === 'missions') out.missions.push(...(line.length > 90 ? splitList(line) : [line]));
      else out[kind].push(...splitList(line));
    }
  }
  for (const k of ['missions', 'tools', 'methods', 'certifications', 'other']) out[k] = unique(out[k]);
  return out;
}

/* ---------- Valeurs normalisées ---------- */
export function parseYears(value) {
  const m = stripAccents(value).match(/(\d{1,2}(?:[.,]\d)?)\s*\+?\s*(?:ans?|annees?|xp)\b/);
  return m ? Number(m[1].replace(',', '.')) : null;
}

// Retourne { amount, unit } avec unit 'annuel' (euros) ou 'tjm'.
export function parseMoney(value) {
  const t = stripAccents(value).replace(/(\d)[\s.](?=\d{3}\b)/g, '$1');
  let m = t.match(/(\d{2,3}(?:[.,]\d)?)\s*k/);
  if (m) return { amount: Math.round(Number(m[1].replace(',', '.')) * 1000), unit: 'annuel' };
  m = t.match(/\b(\d{5,6})\b/);
  if (m) return { amount: Number(m[1]), unit: 'annuel' };
  m = t.match(/\b(\d{3,4})\s*(?:€|e\b|euros?|\/\s*j)/) || (/tjm/.test(t) ? t.match(/\b(\d{3,4})\b/) : null);
  return m ? { amount: Number(m[1]), unit: 'tjm' } : null;
}

const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

// Estime une date de disponibilité (AAAA-MM-JJ) ; chaîne vide si inconnue.
export function parseAvailabilityDate(value, now = new Date()) {
  const t = stripAccents(value);
  if (!t) return '';
  const iso = d => d.toISOString().slice(0, 10);
  if (/asap|immediat|des maintenant|tout de suite|^disponible\b/.test(t)) return iso(now);
  const full = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  const named = t.match(new RegExp(`(?:(mi|debut|fin|courant|\\d{1,2}(?:er)?)[\\s-]*)?\\b(${MONTHS.join('|')})\\b(?:\\s*(20\\d{2}))?`));
  let day, month, year;
  if (named) {
    month = MONTHS.indexOf(named[2]);
    const q = named[1] || '';
    day = q === 'mi' || q === 'courant' ? 15 : q === 'fin' ? 28 : parseInt(q, 10) || 1;
    year = Number(named[3]) || 0;
  } else if (full) {
    day = Number(full[1]); month = Number(full[2]) - 1;
    year = full[3] ? Number(full[3].length === 2 ? '20' + full[3] : full[3]) : 0;
  } else {
    const notice = t.match(/(\d{1,2})\s*(mois|semaines?|jours?)/);
    if (!notice) return '';
    const days = Number(notice[1]) * (notice[2] === 'mois' ? 30 : notice[2].startsWith('semaine') ? 7 : 1);
    return iso(new Date(now.getTime() + days * 86400000));
  }
  if (month < 0 || month > 11 || day < 1 || day > 31) return '';
  if (!year) {
    year = now.getUTCFullYear();
    if (Date.UTC(year, month, day) < now.getTime() - 60 * 86400000) year++;
  }
  return iso(new Date(Date.UTC(year, month, day)));
}

export function parseContract(value) {
  const t = stripAccents(value).replace(/\([^)]*\)/g, ' ');
  const cdi = /\bcdi\b|salari/.test(t);
  const free = /free|indep|portage|\btjm\b/.test(t);
  if (cdi && free) return 'CDI ou Freelance';
  return cdi ? 'CDI' : free ? 'Freelance' : /\bcdd\b/.test(t) ? 'CDD' : '';
}

export function suggestCategory(role, skills) {
  const r = stripAccents(role);
  const all = stripAccents(skills);
  const rules = [
    ['Chef de projet', /chef(?:fe)? de projet|product (?:manager|owner)|\bpo\b|\bpmo?\b|scrum master|direction de projet|responsable (?:erp|projet|si)|\bamoa\b|business analyst|consultant fonctionnel/, /gestion de projet|\bpmp\b|pspo|psm|amoa|roadmap/],
    ['DevOPS', /devops|\bsre\b|devsecops|cloud engineer|ingenieur cloud|kubernetes/, /kubernetes|terraform|ansible|ci\/cd/],
    ['DATA', /\bdata\b|\bbi\b|\betl\b|decisionnel|data (?:analyst|scientist|engineer)/, /power ?bi|snowflake|\bdbt\b|airflow|databricks/],
    ['Testeur', /testeur|\bqa\b|recette|automaticien|test (?:lead|manager)/, /cypress|playwright|selenium|istqb/],
    ['Technicien support', /support|technicien|helpdesk|proximite|\bn[123]\b|admin(?:istrateur)? (?:sys|reseau)|reseau/, /helpdesk|active directory/],
    ['Développeur', /developpeu|\bdev\b|full.?stack|back.?end|front.?end|software engineer|\bjava\b|\.net|python|react|angular|\bphp\b/, /spring|symfony|react|angular/]
  ];
  let best = '', score = 0;
  for (const [name, inRole, inSkills] of rules) {
    const s = (inRole.test(r) ? 5 : 0) + (inSkills.test(all) ? 2 : 0);
    if (s > score) { best = name; score = s; }
  }
  return best;
}

export function parsePrequalText(rawText, now = new Date()) {
  const text = String(rawText || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim();
  const { fields, anchors, multiple } = splitSections(text);
  const f = k => oneLine(fields[k] || '');

  const url = (f('boondUrl') + ' ' + text).match(/https?:\/\/[^\s"'<>]*boondmanager\.com\/(?:[a-z]+\/\d+(?:\/(?:actions|overview|information|technical-data|documents))?|[^\s"'<>]+)/i);
  const sk = parseSkills(fields.skills);

  let name = f('name');
  if (!name && anchors < 3) {
    const first = text.split('\n')[0]?.trim() || '';
    if (/^[\p{Lu}][\p{L}'-]+(?:\s+[\p{Lu}][\p{L}'-]+){1,3}$/u.test(first)) name = first;
  }
  const role = f('role');
  const flatTools = unique([...sk.tools, ...sk.methods, ...sk.other]);
  const fromText = detectSkills(unglue(fields.skills || (anchors < 3 ? text : '')));
  const certShort = sk.certifications.map(c => c.split(/[,·]/)[0].trim());
  // Un terme déjà présent dans un élément plus précis ("ERP (Odoo)") n'est pas répété.
  const listed = stripAccents([...flatTools, ...certShort].join(' | ')).replace(/\s/g, '');
  const extra = fromText.filter(s => !listed.includes(stripAccents(s).replace(/\s/g, '')));
  const certExtra = certShort.filter(c => !stripAccents(flatTools.join(' ')).includes(stripAccents(c)));
  let skillList = unique([...flatTools, ...extra.filter(s => !certExtra.includes(s)), ...certExtra]);
  if (!skillList.length) skillList = sk.missions.slice(0, 10);

  const contractType = parseContract(f('contractType')) || (anchors < 3 ? parseContract(text) : '');
  const availability = f('availability');
  const details = {
    situation: f('situation'), searchReason: f('searchReason'), roleProfile: sk.profile,
    missions: sk.missions, tools: sk.tools, methods: sk.methods, certifications: sk.certifications,
    mobility: f('mobility'), availabilityText: availability,
    availabilityDate: parseAvailabilityDate(availability, now),
    currentSalary: f('currentSalary'), expectedSalary: f('salary'), minSalary: f('minSalary'),
    process: f('process'), criteria: f('podium'), english: f('english'), driving: f('driving'),
    pitch: ''
  };
  const experience = f('experience');
  const location = f('location');
  const salary = [
    experience,
    details.minSalary ? 'Min ' + details.minSalary : details.expectedSalary ? 'Prét. ' + details.expectedSalary : '',
    details.currentSalary ? 'Actuel ' + details.currentSalary : ''
  ].filter(Boolean).join(' · ');
  const notes = [
    ['Situation', details.situation], ['Motif', details.searchReason], ['Mobilité', details.mobility],
    ['Prét. souhaitées', details.minSalary && details.expectedSalary !== details.minSalary ? details.expectedSalary : ''],
    ['Process', details.process], ['Langues', details.english], ['Permis/Véhicule', details.driving],
    ['Critères', details.criteria], ['Profil', sk.profile], ['Missions', sk.missions.join(', ')]
  ].filter(([, v]) => v).map(([k, v]) => `${k} : ${v}`).join(' | ');

  return {
    name, role, location, experience, contractType,
    recruiter: f('recruiter'),
    availability: [availability, location, contractType].filter(Boolean).join(' · '),
    salary,
    skills: skillList.join(', '),
    boondUrl: url ? url[0].replace(/[),.;]+$/, '') : '',
    perso: f('perso'),
    notes,
    details,
    multiple,
    suggestedCategory: suggestCategory(role, (fields.skills || '') + ' ' + skillList.join(' '))
  };
}
