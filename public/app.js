'use strict';
const STAGES = { nouveau: 'Nouveau', qualifie: 'Qualifié', propose: 'Proposé client', process: 'En process', place: 'Placé', indispo: 'Indisponible' };
const state = { profiles: [], categories: [], users: [], log: [], me: null, ai: {}, storage: true,
  f: { q: '', cat: '', stage: '', rh: '', contract: '', quick: '', sort: 'recent', view: 'cards' },
  draft: null, match: { text: '', result: null } };

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = v => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const skillsOf = p => String(p.skills || '').split(/[,;](?![^(]*\))/).map(s => s.trim()).filter(Boolean);
const initials = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const frDate = v => v ? new Date(v).toLocaleDateString('fr-FR') : '';
const catName = id => state.categories.find(c => c.id === id)?.name || 'Non classé';
const byId = id => state.profiles.find(p => p.id === id);
const urgent = p => p.analysis.alerts.some(a => a.level === 'urgent') && !['place', 'indispo'].includes(p.stage);
const soon = p => p.details?.availabilityDate && !['place', 'indispo'].includes(p.stage) && (Date.parse(p.details.availabilityDate) - Date.now()) / 86400000 <= 30;
const badge = s => `<span class="badge s-${esc(s || 'nouveau')}">${esc(STAGES[s] || STAGES.nouveau)}</span>`;
const options = (entries, selected) => entries.map(([v, l]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(l)}</option>`).join('');

function toast(message, isError) {
  const el = $('#toast');
  el.textContent = message;
  el.className = 'toast' + (isError ? ' err' : '');
  clearTimeout(el.timer);
  el.timer = setTimeout(() => el.classList.add('hidden'), 4000);
}

async function api(path, method = 'GET', body) {
  const res = await fetch('/api/' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== 'auth' && path !== 'profiles') showAuth();
    throw new Error(data.error || 'Erreur ' + res.status);
  }
  return data;
}

async function load() {
  const d = await api('profiles');
  Object.assign(state, { profiles: d.profiles, categories: d.categories, users: d.users, log: d.log, me: d.currentUser, ai: d.ai, storage: d.storagePersistent, storageLabel: d.storageLabel });
}
async function refresh() { await load(); render(); }

function showAuth() {
  state.me = null; state.draft = null; state.match = { text: '', result: null }; state.profiles = [];
  $('#view').innerHTML = '';
  $('#app').classList.add('hidden');
  $('#auth').classList.remove('hidden');
}
async function start() {
  try { await load(); } catch { return showAuth(); }
  $('#auth').classList.add('hidden');
  $('#app').classList.remove('hidden');
  render();
}

/* ---------- Vues ---------- */
function head(title, sub, actions = '') {
  return `<div class="head"><div><h1>${title}</h1><p class="muted">${sub}</p></div><div class="row no-print">${actions}</div></div>`;
}
const line = (p, right) => `<a class="item" href="#/candidat/${esc(p.id)}"><div><strong>${esc(p.name)}</strong><small>${esc(p.role || catName(p.categoryId))}</small></div>${right}</a>`;

function dashboard() {
  const all = state.profiles;
  const now = Date.now();
  const monthAgo = now - 30 * 86400000;
  const addedMonth = all.filter(p => Date.parse(p.createdAt || 0) >= monthAgo).length;
  const active = all.filter(p => !['place', 'indispo'].includes(p.stage || 'nouveau'));
  const avail = active.filter(p => !p.details?.availabilityDate || (Date.parse(p.details.availabilityDate) - now) / 86400000 <= 30).length;
  const placed = all.filter(p => p.stage === 'place').length;
  const todo = all
    .filter(p => p.analysis.completeness < 75)
    .sort((a, b) => a.analysis.completeness - b.analysis.completeness);
  const firstName = esc((state.me.fullName || '').split(' ')[0] || 'Bonjour');

  const kpi = (label, val, left, right, pos) =>
    `<a class="card kpi" href="#/vivier"><span>${label}</span><b>${val}</b><div class="kpi-meta"><span class="${pos ? 'pos' : ''}">${left}</span><span>${right}</span></div></a>`;

  const recentRows = [...all].reverse().slice(0, 4).map(p => {
    const sk = skillsOf(p);
    const city = p.location || (p.availability || '').split('·')[1]?.trim() || '';
    return `<a class="recent-row" href="#/candidat/${esc(p.id)}">
      <div class="recent-left">
        <span class="avatar">${esc(initials(p.name))}</span>
        <div>
          <strong>${esc(p.name)}</strong>
          <small>${esc(p.role || catName(p.categoryId))}</small>
          <div class="recent-meta-line">
            ${sk.slice(0, 3).map(s => `<span class="tag">${esc(s)}</span>`).join('')}
            ${city ? `<span>· ${esc(city)}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="recent-right">
        ${badge(p.stage)}
        <span class="recent-date">${esc(frDate(p.updatedAt || p.createdAt) || 'Aujourd’hui')}</span>
        ${p.recruiter ? `<span class="recent-rh">RH : ${esc(p.recruiter)}</span>` : ''}
      </div>
    </a>`;
  }).join('') || '<p class="muted">Commencez par une préqualification.</p>';

  const todoRows = todo.slice(0, 4).map(p => {
    const pct = Number(p.analysis.completeness) || 0;
    const cls = pct < 45 ? 'lo' : 'hi';
    return `<a class="todo-row" href="#/modifier/${esc(p.id)}">
      <div class="todo-who">
        <span class="avatar">${esc(initials(p.name))}</span>
        <div><strong>${esc(p.name)}</strong><small>${esc(p.role || catName(p.categoryId))}</small></div>
      </div>
      <div class="todo-meter">
        <div class="todo-pct ${cls}">${pct}%</div>
        <div class="todo-bar ${cls}"><i style="width:${pct}%"></i></div>
      </div>
    </a>`;
  }).join('') || '<p class="muted">Toutes les fiches dépassent 75 % de complétude.</p>';

  return `<div class="head">
      <div><h1>Bonjour ${firstName}</h1><p class="muted">Vue d’ensemble du vivier et gestion des fiches candidats · Guarani Top Profils</p></div>
      <div class="row no-print"><a class="btn" href="#/matching">Matcher un besoin</a><a class="btn primary" href="#/nouveau">+ Préqualification</a></div>
    </div>`
    + (state.storage ? '' : '<div class="alert err">Stockage temporaire : les fiches seront perdues au redémarrage. Renseignez DATABASE_URL dans Render.</div>')
    + `<div class="kpis">
      ${kpi('Candidats au vivier', all.length, 'fiches enregistrées', addedMonth ? `+${addedMonth} ce mois` : 'à jour', Boolean(addedMonth))}
      ${kpi('Actifs en cours', active.length, 'hors placés / indispos', `${avail} disponibles`, false)}
      ${kpi('Missions concrétisées', placed, 'profils placés', placed ? 'suivi actif' : 'aucun placement', Boolean(placed))}
      ${kpi('Fiches à compléter', todo.length, 'moins de 75 % remplies', 'priorité de saisie', false)}
    </div>`
    + `<div class="dash-grid">
      <section class="card">
        <div class="card-head">
          <div><h2>Derniers ajouts</h2><small>Fiches récemment créées ou mises à jour</small></div>
          <a class="link-more" href="#/vivier">Voir tout →</a>
        </div>
        <div class="recent-list">${recentRows}</div>
      </section>
      <div class="stack">
        <section class="card">
          <div class="card-head">
            <div><h2>Fiches à compléter</h2><small>Priorité de saisie</small></div>
            <a class="link-more" href="#/vivier">Gérer →</a>
          </div>
          <div class="todo-list">${todoRows}</div>
          <a class="quick-drop" href="#/nouveau">
            <span aria-hidden="true">📄</span>
            <div><strong>Analyse rapide</strong><small>Coller un texte de préqualification ou importer un CV</small></div>
          </a>
        </section>
      </div>
    </div>`;
}
function filtered() {
  const f = state.f;
  const terms = norm(f.q).split(/\s+/).filter(Boolean);
  const list = state.profiles.filter(p => {
    if (f.cat && (f.cat === 'none' ? p.categoryId : p.categoryId !== f.cat)) return false;
    if (f.stage && (p.stage || 'nouveau') !== f.stage) return false;
    if (f.rh && p.recruiter !== f.rh) return false;
    if (f.contract && !norm(p.contractType || p.availability).includes(norm(f.contract))) return false;
    const blob = norm([p.name, p.role, p.skills, p.availability, p.salary, p.recruiter, p.perso, p.notes, p.location, p.details?.mobility].join(' '));
    if (f.quick) {
      const qMap = {
        bordeaux: /bordeaux|gironde/,
        remote: /full\s*remote|teletravail|100\s*%\s*remote/,
        odoo: /odoo|erp/,
        java: /java|spring/,
        react: /react|node/,
        devops: /devops|kubernetes|docker|terraform/,
        pm: /chef de projet|product owner|scrum|pmp/
      };
      if (qMap[f.quick] && !qMap[f.quick].test(blob)) return false;
    }
    return terms.every(t => blob.includes(t));
  });
  if (f.sort === 'name') return list.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  if (f.sort === 'dispo') return list.sort((a, b) => (a.details?.availabilityDate || '9999').localeCompare(b.details?.availabilityDate || '9999'));
  return list.reverse();
}

function results() {
  const list = filtered();
  if (!list.length) return '<div class="card empty">Aucun profil ne correspond.</div>';
  if (state.f.view === 'table') {
    return `<div class="card table"><table><thead><tr><th>Candidat</th><th>Poste</th><th>Suivi</th><th>Disponibilité</th><th>Exp. / Rém.</th><th>RH</th></tr></thead><tbody>${list.map(p => `<tr><td><a href="#/candidat/${esc(p.id)}"><strong>${esc(p.name)}</strong></a></td><td>${esc(p.role || '—')}</td><td>${badge(p.stage)}</td><td>${esc(p.availability)}</td><td>${esc(p.salary || p.experience || '—')}</td><td>${esc(p.recruiter || '—')}</td></tr>`).join('')}</tbody></table></div>`;
  }
  return `<div class="grid">${list.map(p => {
    const skills = skillsOf(p);
    return `<a class="card person" href="#/candidat/${esc(p.id)}">
      <div class="who"><span class="avatar">${esc(initials(p.name))}</span><div><h3>${esc(p.name)}</h3><small>${esc(p.role || catName(p.categoryId))}</small></div></div>
      <div class="row">${badge(p.stage)}${urgent(p) ? '<span class="badge urgent">Urgent</span>' : ''}<span class="badge">${esc(catName(p.categoryId))}</span></div>
      <div class="muted">${esc(p.availability)}${p.salary ? '<br>' + esc(p.salary) : ''}</div>
      <div class="tags">${skills.slice(0, 6).map(s => `<span class="tag">${esc(s)}</span>`).join('')}${skills.length > 6 ? `<span class="tag">+${skills.length - 6}</span>` : ''}</div>
      <div class="foot"><span>${esc(p.recruiter || 'Sans RH référent')}</span><span>Fiche ${p.analysis.completeness} %</span></div></a>`;
  }).join('')}</div>`;
}

function vivier() {
  const f = state.f;
  const rhs = [...new Set(state.profiles.map(p => p.recruiter).filter(Boolean))].sort();
  const cats = [['', 'Tous'], ...state.categories.map(c => [c.id, c.name]), ['none', 'Non classé']];
  const count = id => state.profiles.filter(p => !id || (id === 'none' ? !p.categoryId : p.categoryId === id)).length;
  return head('Vivier', `${state.profiles.length} candidats`, '<button class="btn" data-action="csv">Export CSV</button><a class="btn primary" href="#/nouveau">+ Préqualification</a>')
    + `<div class="filters-box">
      <div class="filters-title">Filtres rapides</div>
      <div class="filters">
        <input type="search" data-filter="q" value="${esc(f.q)}" placeholder="Rechercher : Odoo Bordeaux PMP…" aria-label="Rechercher" />
        <select data-filter="stage" aria-label="Suivi">${options([['', 'Tous les suivis'], ...Object.entries(STAGES)], f.stage)}</select>
        <select data-filter="contract" aria-label="Contrat">${options([['', 'Tous contrats'], ['CDI', 'CDI'], ['Freelance', 'Freelance']], f.contract)}</select>
        <select data-filter="rh" aria-label="RH">${options([['', 'Tous les RH'], ...rhs.map(r => [r, r])], f.rh)}</select>
        <select data-filter="sort" aria-label="Tri">${options([['recent', 'Plus récents'], ['dispo', 'Par disponibilité'], ['name', 'Nom (A → Z)']], f.sort)}</select>
      </div>
      <div class="quick-filters">${[
        ['', 'Tous'], ['bordeaux', 'Bordeaux'], ['remote', 'Full Remote'], ['odoo', 'ERP / Odoo'],
        ['java', 'Java / Spring'], ['react', 'React / Node'], ['devops', 'DevOps'], ['pm', 'Gestion de projet']
      ].map(([k, lbl]) => `<button type="button" class="chip ${f.quick === k ? 'active' : ''}" data-action="quick" data-val="${k}">${lbl}</button>`).join('')}</div>
    </div>
    <div class="chips">${cats.filter(([id]) => id !== 'none' || count('none')).map(([id, n]) => `<button class="chip ${f.cat === id ? 'active' : ''}" data-action="cat" data-id="${esc(id)}">${esc(n)} · ${count(id)}</button>`).join('')}<button class="chip" data-action="toggle-view">${f.view === 'cards' ? 'Vue tableau' : 'Vue cartes'}</button></div>
    <div id="results">${results()}</div>`;
}

const fact = (label, value) => value ? `<div class="fact"><span>${label}</span><div>${esc(value)}</div></div>` : '';
const bullets = list => `<ul class="clean">${list.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;

function analysisPanel(a) {
  return `<section class="card"><h3>Analyse de la fiche</h3>
    <div class="row"><strong>${a.completeness} %</strong><span class="muted">des informations renseignées</span></div>
    <div class="meter"><i style="width:${Number(a.completeness)}%"></i></div>
    ${a.alerts.map(x => `<div class="alert ${x.level === 'urgent' ? 'urgent' : ''}">${esc(x.text)}</div>`).join('')}
    ${a.strengths?.length ? `<h3>Atouts</h3><div class="tags">${a.strengths.map(s => `<span class="tag ok">${esc(s)}</span>`).join('')}</div>` : ''}
    ${a.questions.length ? `<h3 style="margin-top:14px">Questions à poser</h3>${bullets(a.questions)}<p><button class="btn sm no-print" data-action="copy-questions">Copier les questions</button></p>` : ''}
    ${a.missing.length ? `<p class="muted">Manquant : ${esc(a.missing.join(', '))}</p>` : ''}
  </section>`;
}

function detail(id) {
  const p = byId(id);
  if (!p) return head('Fiche introuvable', 'Elle a peut-être été supprimée.', '<a class="btn" href="#/vivier">Retour au vivier</a>');
  const d = p.details || {};
  state.questions = p.analysis.questions;
  const skills = skillsOf(p);
  return head(esc(p.name), `${esc(p.role || 'Poste non précisé')} · ${esc(catName(p.categoryId))}`,
    `<select data-stage="${esc(p.id)}" aria-label="Suivi" style="width:auto">${options(Object.entries(STAGES), p.stage || 'nouveau')}</select>
     <a class="btn" href="#/dossier/${esc(p.id)}">Dossier client</a>
     ${p.boondUrl ? `<a class="btn" href="${esc(p.boondUrl)}" target="_blank" rel="noopener noreferrer">Boond ↗</a>` : ''}
     <a class="btn primary" href="#/modifier/${esc(p.id)}">Modifier</a>`)
    + `<div class="two"><div class="stack">
      <section class="card"><div class="facts">${fact('Disponibilité', d.availabilityText || p.availability)}${fact('Localisation', p.location)}${fact('Mobilité', d.mobility)}${fact('Contrat', p.contractType)}${fact('Expérience', p.experience)}${fact('Anglais', d.english)}${fact('Salaire actuel', d.currentSalary)}${fact('Prétentions', d.expectedSalary || p.salary)}${fact('Minimum', d.minSalary)}${fact('Permis / véhicule', d.driving)}${fact('RH référent', p.recruiter)}${fact('Perso', p.perso)}</div></section>
      <section class="card"><h3>Compétences</h3><div class="tags">${skills.map(s => `<span class="tag">${esc(s)}</span>`).join('')}</div>
        ${d.missions?.length ? `<h3 style="margin-top:16px">Missions</h3>${bullets(d.missions)}` : ''}
        ${d.certifications?.length ? `<h3 style="margin-top:16px">Certifications</h3>${bullets(d.certifications)}` : ''}</section>
      <section class="card"><h3>Contexte</h3><div class="facts">${fact('Situation actuelle', d.situation)}${fact('Motif de recherche', d.searchReason)}${fact('Process en cours', d.process)}${fact('Critères de mission', d.criteria)}${fact('Profil', d.roleProfile)}</div>
        ${!d.situation && p.notes ? `<div class="fact"><span>Synthèse</span><div>${esc(p.notes.replace(/\s*\|\s*/g, '\n'))}</div></div>` : ''}</section>
    </div><div class="stack">${analysisPanel(p.analysis)}
      <section class="card"><p class="muted">${p.createdBy ? `Créée par ${esc(p.createdBy)} le ${frDate(p.createdAt)}<br>` : ''}${p.updatedAt ? `Modifiée le ${frDate(p.updatedAt)}${p.updatedBy ? ' par ' + esc(p.updatedBy) : ''}` : ''}</p>
      <button class="btn danger sm" data-action="delete" data-id="${esc(p.id)}">Supprimer la fiche</button></section>
    </div></div>`;
}

/* ---------- Préqualification ---------- */
const FIELDS = [
  ['Identité', [['name', 'Nom et prénom *'], ['categoryId', 'Catégorie', 'category'], ['role', 'Poste recherché'], ['boondUrl', 'Lien BoondManager', 'url'], ['recruiter', 'RH référent'], ['stage', 'Suivi', 'stage']]],
  ['Compétences', [['skills', 'Compétences, outils, certifications * (séparés par des virgules)', 'area'], ['d.missions', 'Missions (une par ligne)', 'lines'], ['d.certifications', 'Certifications (une par ligne)', 'lines'], ['experience', 'Expérience totale'], ['d.english', 'Anglais']]],
  ['Disponibilité et mobilité', [['availability', 'Dispo · Ville · Contrat *'], ['d.availabilityText', 'Disponibilité détaillée'], ['d.availabilityDate', 'Date de disponibilité estimée', 'date'], ['location', 'Localisation'], ['d.mobility', 'Mobilité'], ['contractType', 'Contrat'], ['d.driving', 'Permis / véhicule']]],
  ['Rémunération et contexte', [['d.currentSalary', 'Salaire / TJM actuel'], ['d.expectedSalary', 'Prétentions'], ['d.minSalary', 'Minimum'], ['salary', 'Résumé affiché (expérience · rémunération)'], ['d.situation', 'Situation actuelle', 'area'], ['d.searchReason', 'Motif de recherche', 'area'], ['d.process', 'Process en cours', 'area'], ['d.criteria', 'Critères de mission', 'area'], ['perso', 'Perso / feeling'], ['notes', 'Notes internes', 'area'], ['d.pitch', 'Présentation client (sans nom ni salaire)', 'area']]]
];
const read = (o, key) => key.startsWith('d.') ? o.details?.[key.slice(2)] : o[key];

function control([key, label, type], v) {
  const value = read(v, key);
  const wide = type === 'area' || type === 'lines';
  let input;
  if (type === 'category') input = `<select name="${key}">${options([['', '— Aucune —'], ...state.categories.map(c => [c.id, c.name])], value || '')}</select>`;
  else if (type === 'stage') input = `<select name="${key}">${options(Object.entries(STAGES), value || 'nouveau')}</select>`;
  else if (wide) input = `<textarea name="${key}" rows="${type === 'lines' ? 4 : 2}">${esc(Array.isArray(value) ? value.join('\n') : value)}</textarea>`;
  else input = `<input name="${key}" type="${type || 'text'}" value="${esc(value)}" />`;
  return `<label${wide ? ' style="grid-column:1/-1"' : ''}>${label}${input}</label>`;
}

const blank = () => ({ id: '', revision: 0, stage: 'nouveau', details: {}, recruiter: state.me.id === 'master-admin' ? '' : state.me.fullName });

function editor(id) {
  const existing = id && byId(id);
  if (!state.draft || state.draft.key !== (id || 'new')) {
    state.draft = { key: id || 'new', raw: '', values: existing ? structuredClone(existing) : blank(), analysis: existing?.analysis || null, info: null };
  }
  const { values: v, raw, analysis, info } = state.draft;
  state.questions = analysis?.questions || [];
  return head(existing ? 'Modifier · ' + esc(existing.name) : 'Nouvelle préqualification', 'Collez le texte, vérifiez, enregistrez.')
    + `<div class="two"><form id="profileForm" class="card" autocomplete="off">
        <div id="formAlert" class="alert err hidden" role="alert"></div>
        ${FIELDS.map(([title, fields]) => `<fieldset><legend>${title}</legend><div class="g2">${fields.map(f => control(f, v)).join('')}</div></fieldset>`).join('')}
        <div class="row" style="justify-content:flex-end"><a class="btn" href="${existing ? '#/candidat/' + esc(id) : '#/vivier'}">Annuler</a><button class="btn primary">Enregistrer la fiche</button></div>
      </form>
      <div class="stack">
        <section class="card"><h3>${state.ai.provider ? 'Analyse par IA' : 'Analyse automatique'}</h3>
          <p class="muted">${state.ai.provider ? 'Modèle : ' + esc(state.ai.model) : 'Sans clé IA : lecture du modèle Guarani / Boond.'}</p>
          <textarea id="raw" rows="11" placeholder="Collez la préqualification (Boond, Teams, notes d’appel)…" aria-label="Texte de préqualification">${esc(raw)}</textarea>
          <p class="row"><button type="button" class="btn primary" data-action="analyse">Analyser et remplir</button><label class="btn" style="margin:0">Depuis une image<input id="image" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" /></label></p>
          ${info ? `<div class="alert ${info.level}">${esc(info.text)}</div>` : ''}
        </section>
        ${analysis ? analysisPanel(analysis) : ''}
      </div></div>`;
}

function formValues() {
  const out = structuredClone(state.draft.values);
  out.details = out.details || {};
  for (const el of $$('#profileForm [name]')) {
    const value = el.name.startsWith('d.') && ['d.missions', 'd.certifications'].includes(el.name) ? el.value.split('\n').map(s => s.trim()).filter(Boolean) : el.value.trim();
    if (el.name.startsWith('d.')) out.details[el.name.slice(2)] = value; else out[el.name] = value;
  }
  return out;
}
function keepDraft() {
  if (state.draft && $('#profileForm')) { state.draft.values = formValues(); state.draft.raw = $('#raw').value; }
}

async function analyse(image) {
  keepDraft();
  const draft = state.draft;
  if (!image && !draft.raw.trim()) return toast('Collez d’abord un texte.', true);
  const button = $('[data-action=analyse]');
  button.disabled = true; button.textContent = 'Analyse en cours…';
  try {
    const res = await api('parse-prequal', 'POST', { text: image ? '' : draft.raw, image });
    if (state.draft !== draft) return;
    const ex = res.extracted, v = draft.values;
    for (const [k, value] of Object.entries(ex)) {
      if (['details', 'multiple', 'suggestedCategory'].includes(k)) continue;
      if (value && !(k === 'recruiter' && v.recruiter)) v[k] = value;
    }
    for (const [k, value] of Object.entries(ex.details)) if (value?.length) v.details[k] = value;
    draft.analysis = res.analysis;
    draft.info = res.aiError ? { level: 'err', text: res.aiError + ' Analyse locale utilisée à la place.' }
      : { level: 'ok', text: (res.usedAi ? 'Fiche remplie par l’IA.' : 'Fiche remplie.') + ' Vérifiez avant d’enregistrer.' };
    const normName = s => norm(s).replace(/[^a-z0-9]/g, '');
    const twin = state.profiles.find(p => p.id !== v.id && (
      (v.boondUrl && p.boondUrl && p.boondUrl.toLowerCase() === v.boondUrl.toLowerCase()) ||
      (v.name && normName(p.name) === normName(v.name)) ||
      (v.name && norm(p.name).split(/\s+/).filter(Boolean).length >= 2 &&
        norm(p.name).split(/\s+/).every(tok => norm(v.name).includes(tok)) &&
        norm(p.role || '').split(/\s+/)[0] && norm(v.role || '').includes(norm(p.role || '').split(/\s+/)[0]))
    ));
    if (twin) draft.info = { level: 'urgent', text: `Doublon potentiel détecté : « ${twin.name} » (${twin.role || catName(twin.categoryId)}) existe déjà dans le vivier.` };
    render();
  } catch (err) {
    toast(err.message, true);
    button.disabled = false; button.textContent = 'Analyser et remplir';
  }
}

async function fileToImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9);
}
async function readImage(file) {
  try {
    if (state.ai.provider) return await analyse(await fileToImage(file));
    toast('Lecture de l’image…');
    if (!window.Tesseract) await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'; s.onload = ok; s.onerror = () => ko(new Error('Lecture d’image indisponible.')); document.head.append(s); });
    const { data } = await window.Tesseract.recognize(file, 'fra');
    $('#raw').value = data.text.trim();
    await analyse();
  } catch (err) { toast(err.message || 'Image illisible.', true); }
}

/* ---------- Matching, dossier, accès, réglages ---------- */
function matchingView() {
  const m = state.match;
  const r = m.result;
  return head('Matching besoin client', 'Collez la fiche de mission : le vivier est classé par adéquation.')
    + `<section class="card"><textarea id="need" rows="7" placeholder="Ex. Chef de projet ERP Odoo à Bordeaux, 5 ans minimum, démarrage janvier, budget 55k, anglais B2…" aria-label="Besoin client">${esc(m.text)}</textarea>
      <p class="row"><button class="btn primary" data-action="match">Trouver les meilleurs profils</button><span class="muted">${state.ai.provider ? 'Classement par IA (' + esc(state.ai.model) + ')' : 'Classement par compétences, expérience, zone et budget'}</span></p></section>`
    + (!r ? '' : `<div class="stack" style="margin-top:14px">
      ${r.aiError ? `<div class="alert err">${esc(r.aiError)} Classement local affiché.</div>` : ''}
      ${r.need.skills.length ? `<div class="tags"><strong>Compétences détectées :</strong> ${r.need.skills.map(s => `<span class="tag">${esc(s)}</span>`).join('')}</div>` : ''}
      ${r.results.filter(x => byId(x.id)).map(x => { const p = byId(x.id); return `<a class="card person" href="#/candidat/${esc(p.id)}">
        <div class="row" style="justify-content:space-between"><div class="who"><span class="score" style="--v:${Number(x.score)}">${Number(x.score)}</span><div><h3>${esc(p.name)}</h3><small>${esc(p.role)}</small></div></div>${badge(p.stage)}</div>
        <div class="muted">${esc(p.availability)}</div>
        ${x.reasons.length ? bullets(x.reasons) : ''}
        <div class="tags">${x.matched.map(s => `<span class="tag ok">${esc(s)}</span>`).join('')}${x.gaps.map(s => `<span class="tag no">manque ${esc(s)}</span>`).join('')}</div>
        ${x.warnings.length ? `<div class="alert" style="margin:0">${esc(x.warnings.join(' · '))}</div>` : ''}</a>`; }).join('') || '<div class="card empty">Aucun profil suffisamment proche.</div>'}
    </div>`);
}

async function runMatch() {
  state.match.text = $('#need').value;
  const button = $('[data-action=match]');
  button.disabled = true; button.textContent = 'Recherche…';
  try {
    state.match.result = await api('match', 'POST', { text: state.match.text });
    render();
  } catch (err) { toast(err.message, true); button.disabled = false; button.textContent = 'Trouver les meilleurs profils'; }
}

async function dossierView(id) {
  const { dossier: d } = await api('dossier', 'POST', { id });
  state.dossier = d;
  const section = (title, list) => list.length ? `<h3>${title}</h3>${bullets(list)}` : '';
  return head('Dossier client', 'Sans nom, salaire ni appréciation interne. Relisez avant envoi.', `<a class="btn" href="#/candidat/${esc(id)}">Retour</a><button class="btn" data-action="copy-dossier">Copier le texte</button><button class="btn primary" data-action="print">Imprimer / PDF</button>`)
    + `<article class="card sheet"><header><div class="muted">Guarani · ${esc(d.reference)}</div><h1>${esc(d.title)}</h1></header>
      <h3>Présentation</h3><p>${esc(d.pitch)}</p>
      ${section('Missions', d.missions)}
      <h3>Compétences</h3><div class="tags">${d.skills.map(s => `<span class="tag">${esc(s)}</span>`).join('')}</div>
      ${section('Certifications', d.certifications)}
      <h3>En bref</h3><div class="facts">${fact('Expérience', d.experience)}${fact('Anglais', d.english)}${fact('Disponibilité', d.availability)}</div></article>`;
}
function dossierText() {
  const d = state.dossier;
  return [`${d.reference} — ${d.title}`, '', d.pitch, d.missions.length ? '\nMissions :\n- ' + d.missions.join('\n- ') : '', '\nCompétences : ' + d.skills.join(', '),
    d.certifications.length ? 'Certifications : ' + d.certifications.join(' ; ') : '', d.experience && 'Expérience : ' + d.experience, d.english && 'Anglais : ' + d.english, d.availability && 'Disponibilité : ' + d.availability].filter(x => x !== '' && x !== undefined && x !== false).join('\n');
}

function accessView() {
  if (!state.me.isAdmin) return head('Accès', 'Réservé aux administrateurs.');
  const label = { approved: 'Actif', pending: 'En attente', rejected: 'Désactivé' };
  const users = [...state.users].sort((a, b) => (b.status === 'pending') - (a.status === 'pending') || a.fullName.localeCompare(b.fullName, 'fr'));
  const btn = (action, u, text, cls = '') => `<button class="btn sm ${cls}" data-action="${action}" data-id="${esc(u.id)}">${text}</button>`;
  return head('Accès par personne', 'Chaque membre a son compte. Validez, désactivez ou réinitialisez.')
    + `<div class="two"><section class="card"><h3>Comptes (${users.length})</h3>${users.map(u => `<div class="item" style="flex-wrap:wrap"><div><strong>${esc(u.fullName)}</strong> ${u.isAdmin ? '<span class="badge s-process">Admin</span>' : ''} <span class="badge ${u.status === 'approved' ? 's-qualifie' : 's-indispo'}">${label[u.status]}</span><small>${esc(u.email)}${u.roleTitle ? ' · ' + esc(u.roleTitle) : ''}${u.lastLoginAt ? ' · vu le ' + frDate(u.lastLoginAt) : ''}</small></div>
      <div class="row">${u.status !== 'approved' ? btn('approve', u, 'Valider', 'primary') : btn('disable', u, 'Désactiver') + btn('admin', u, u.isAdmin ? 'Retirer admin' : 'Rendre admin')}${btn('reset', u, 'Mot de passe')}${btn('remove-user', u, 'Supprimer', 'danger')}</div></div>`).join('') || '<p class="muted">Aucun compte. Créez le premier à droite.</p>'}</section>
    <div class="stack"><section class="card"><h3>Créer un accès</h3><form id="userForm">
        <label>Prénom et nom<input name="fullName" type="text" required /></label><label>Email<input name="email" type="email" required /></label><label>Fonction<input name="roleTitle" type="text" /></label>
        <label>Mot de passe provisoire<input name="password" type="text" required minlength="8" autocomplete="off" /></label><button class="btn primary block">Créer le compte</button></form></section>
      <section class="card"><h3>Journal d’activité</h3>${state.log.slice(0, 30).map(l => `<div class="item"><div>${esc(l.who)} ${esc(l.action)} <strong>${esc(l.target)}</strong><small>${new Date(l.at).toLocaleString('fr-FR')}</small></div></div>`).join('') || '<p class="muted">Rien pour l’instant.</p>'}</section></div></div>`;
}

function settingsView() {
  return head('Réglages', 'Compte, catégories, sauvegardes.')
    + `<div class="cols">
    <section class="card"><h3>Mon mot de passe</h3>${state.me.id === 'master-admin' ? '<p class="muted">Administrateur principal : modifiez APP_PASSWORD dans Render.</p>' : '<form id="passwordForm"><label>Actuel<input name="current" type="password" required autocomplete="current-password" /></label><label>Nouveau (8 caractères minimum)<input name="password" type="password" required minlength="8" autocomplete="new-password" /></label><button class="btn primary">Changer</button></form>'}</section>
    <section class="card"><h3>Catégories</h3><form id="categoryForm" class="row" style="flex-wrap:nowrap"><input name="name" type="text" required maxlength="80" placeholder="Nouvelle catégorie" aria-label="Nouvelle catégorie" /><button class="btn primary">Ajouter</button></form>${state.categories.map(c => `<div class="item"><span>${esc(c.name)}</span><button class="btn danger sm" data-action="remove-category" data-id="${esc(c.id)}">Supprimer</button></div>`).join('')}</section>
    <section class="card"><h3>Sauvegardes</h3><p class="muted">Stockage : ${esc(state.storageLabel)}</p><div class="row"><button class="btn" data-action="json">Exporter (JSON)</button><button class="btn" data-action="csv">Exporter (CSV)</button><label class="btn" style="margin:0">Importer un JSON<input id="import" type="file" accept=".json,application/json" class="hidden" /></label></div></section>
    <section class="card"><h3>Intelligence artificielle</h3>${state.ai.provider ? `<div class="alert ok">Active : ${esc(state.ai.model)}</div><p class="muted">Les textes de préqualification analysés sont envoyés au fournisseur de l’IA.</p>` : '<div class="alert">Inactive. Ajoutez ANTHROPIC_API_KEY dans les variables Render, puis redéployez.</div><p class="muted">L’analyse automatique et le matching restent disponibles sans clé.</p>'}</section></div>`;
}

/* ---------- Routage ---------- */
let renderId = 0;
async function render() {
  if (!state.me) return;
  const [, page = '', id = ''] = location.hash.split('/');
  if (!['nouveau', 'modifier'].includes(page)) state.draft = null;
  const pending = state.users.filter(u => u.status === 'pending').length;
  const nav = [['', 'Tableau de bord'], ['vivier', 'Vivier'], ['matching', 'Matching'], ...(state.me.isAdmin ? [['acces', 'Accès']] : []), ['reglages', 'Réglages']];
  const current = ['candidat', 'dossier', 'modifier', 'nouveau'].includes(page) ? 'vivier' : page;
  $('#nav').innerHTML = nav.map(([p, l]) => `<a href="#/${p}" class="${p === current ? 'active' : ''}">${l}${p === 'acces' && pending ? `<span class="n">${pending}</span>` : ''}</a>`).join('');
  $('#meName').textContent = state.me.fullName;
  $('#meRole').textContent = state.me.isAdmin ? 'Administrateur' : 'Membre';
  $('#meInitials').textContent = initials(state.me.fullName) || 'GU';
  const alertsCount = state.profiles.filter(p => p.analysis.completeness < 75).length + pending;
  const nb = $('#notifBadge');
  nb.textContent = String(alertsCount);
  nb.classList.toggle('hidden', alertsCount === 0);
  const gs = $('#globalSearch');
  if (gs && gs.value !== state.f.q) gs.value = state.f.q;
  const views = { '': dashboard, vivier, candidat: () => detail(id), nouveau: () => editor(''), modifier: () => editor(id), matching: matchingView, dossier: () => dossierView(id), acces: accessView, reglages: settingsView };
  const mine = ++renderId;
  try {
    const html = await (views[page] || dashboard)();
    if (mine === renderId) $('#view').innerHTML = html;
  } catch (err) { toast(err.message, true); }
}

function download(name, content, type) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([content], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function exportCsv() {
  // L’apostrophe empêche Excel d’exécuter une cellule commençant par = + - @.
  const cell = v => '"' + String(v || '').replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""') + '"';
  const rows = [['Nom', 'Poste', 'Catégorie', 'Suivi', 'Dispo/Lieu', 'Exp/Rém', 'Compétences', 'Perso', 'RH', 'Boond'],
    ...filtered().map(p => [p.name, p.role, catName(p.categoryId), STAGES[p.stage] || STAGES.nouveau, p.availability, p.salary || p.experience, p.skills, p.perso, p.recruiter, p.boondUrl])];
  download('guarani-top-profils.csv', '\uFEFF' + rows.map(r => r.map(cell).join(';')).join('\n'), 'text/csv;charset=utf-8');
}
const copy = async text => {
  try { await navigator.clipboard.writeText(text); toast('Copié.'); } catch { toast('Copie impossible sur ce navigateur.', true); }
};

function ask(title, body, confirmLabel, danger) {
  const dialog = $('#dialog');
  dialog.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${body}<div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" value="no" formnovalidate>Annuler</button><button class="btn ${danger ? 'danger' : 'primary'}" value="yes">${confirmLabel}</button></div></form>`;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(done => dialog.addEventListener('close', () => done(dialog.returnValue === 'yes' ? new FormData($('form', dialog)) : null), { once: true }));
}

const patchUser = async (id, body, message) => { await api('admin/users/' + id, 'PATCH', body); toast(message); await refresh(); };

const actions = {
  logout: async () => { await api('logout', 'POST', {}).catch(() => {}); location.hash = '#/'; showAuth(); },
  cat: el => { state.f.cat = el.dataset.id; render(); },
  quick: el => { state.f.quick = el.dataset.val; render(); },
  'toggle-view': () => { state.f.view = state.f.view === 'cards' ? 'table' : 'cards'; render(); },
  analyse: () => analyse(),
  match: runMatch,
  csv: exportCsv,
  json: () => download('guarani-top-profils.json', JSON.stringify({ version: 4, categories: state.categories, profiles: state.profiles.map(({ analysis, ...p }) => p) }, null, 2), 'application/json'),
  print: () => window.print(),
  'copy-dossier': () => copy(dossierText()),
  'copy-questions': () => copy(state.questions.map(q => '- ' + q).join('\n')),
  delete: async el => {
    const p = byId(el.dataset.id);
    if (!await ask('Supprimer la fiche ?', `<p>${esc(p.name)} sera définitivement retiré du vivier.</p>`, 'Supprimer', true)) return;
    await api('profiles/' + p.id, 'DELETE', { revision: p.revision });
    toast('Fiche supprimée.'); location.hash = '#/vivier'; await refresh();
  },
  approve: el => patchUser(el.dataset.id, { status: 'approved' }, 'Accès validé.'),
  disable: el => patchUser(el.dataset.id, { status: 'rejected' }, 'Accès désactivé.'),
  admin: el => patchUser(el.dataset.id, { isAdmin: !state.users.find(u => u.id === el.dataset.id).isAdmin }, 'Rôle mis à jour.'),
  reset: async el => {
    const data = await ask('Nouveau mot de passe', '<label>Mot de passe provisoire<input name="password" type="text" required minlength="8" autocomplete="off" /></label>', 'Enregistrer');
    if (data) await patchUser(el.dataset.id, { password: data.get('password') }, 'Mot de passe réinitialisé.');
  },
  'remove-user': async el => {
    if (!await ask('Supprimer ce compte ?', '<p>La personne perdra immédiatement son accès.</p>', 'Supprimer', true)) return;
    await api('admin/users/' + el.dataset.id, 'DELETE', {}); await refresh();
  },
  'remove-category': async el => {
    if (!await ask('Supprimer la catégorie ?', '<p>Les fiches concernées passeront en « Non classé ».</p>', 'Supprimer', true)) return;
    await api('categories/' + el.dataset.id, 'DELETE', {}); await refresh();
  }
};

document.addEventListener('click', async e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    $$('[data-tab]').forEach(t => t.classList.toggle('active', t === tab));
    $('#loginForm').classList.toggle('hidden', tab.dataset.tab !== 'login');
    $('#registerForm').classList.toggle('hidden', tab.dataset.tab !== 'register');
    $('#authAlert').classList.add('hidden');
    return;
  }
  const el = e.target.closest('[data-action]');
  if (!el) return;
  try { await actions[el.dataset.action](el); } catch (err) { toast(err.message, true); }
});

document.addEventListener('submit', async e => {
  const form = e.target;
  if (form.method === 'dialog') return;
  e.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  const button = $('button:not([type=button])', form);
  const report = err => {
    const box = form.id === 'loginForm' || form.id === 'registerForm' ? $('#authAlert') : $('#formAlert');
    if (!box) return toast(err.message, true);
    box.textContent = err.message; box.className = 'alert err';
    box.scrollIntoView({ block: 'nearest' });
  };
  if (button) button.disabled = true;
  try {
    if (form.id === 'loginForm') { await api('auth', 'POST', values); form.reset(); $('#authAlert').classList.add('hidden'); await start(); }
    else if (form.id === 'registerForm') { const res = await api('register', 'POST', values); form.reset(); $('#authAlert').textContent = res.message; $('#authAlert').className = 'alert ok'; }
    else if (form.id === 'userForm') { await api('admin/users', 'POST', values); toast('Compte créé.'); await refresh(); }
    else if (form.id === 'passwordForm') { await api('password', 'POST', values); form.reset(); toast('Mot de passe changé.'); }
    else if (form.id === 'categoryForm') { await api('categories', 'POST', values); toast('Catégorie ajoutée.'); await refresh(); }
    else if (form.id === 'profileForm') {
      const p = formValues();
      if (!p.name || !p.availability || !p.skills) throw new Error('Nom, disponibilité et compétences sont requis.');
      const id = p.id || 'p-' + crypto.randomUUID();
      delete p.analysis;
      await api('profiles/' + id, 'PUT', p);
      state.draft = null; await load(); toast('Fiche enregistrée.'); location.hash = '#/candidat/' + id;
    }
  } catch (err) { report(err); }
  finally { if (button) button.disabled = false; }
});

document.addEventListener('input', e => {
  if (e.target.id === 'globalSearch') {
    state.f.q = e.target.value;
    if (location.hash.split('/')[1] !== 'vivier') location.hash = '#/vivier';
    else if ($('#results')) $('#results').innerHTML = results();
    return;
  }
  const key = e.target.dataset.filter;
  if (key) { state.f[key] = e.target.value; $('#results').innerHTML = results(); }
});
document.addEventListener('change', async e => {
  const el = e.target;
  try {
    if (el.id === 'image' && el.files[0]) { const file = el.files[0]; el.value = ''; await readImage(file); }
    else if (el.id === 'import' && el.files[0]) {
      const res = await api('import', 'POST', { backup: JSON.parse(await el.files[0].text()) });
      toast(res.added + ' fiche(s) importée(s).'); await refresh();
    } else if (el.dataset.stage) {
      const { analysis, ...p } = byId(el.dataset.stage);
      await api('profiles/' + p.id, 'PUT', { ...p, stage: el.value });
      toast('Suivi mis à jour.'); await refresh();
    }
  } catch (err) { toast(err.message, true); }
});
document.addEventListener('paste', e => { if (e.target.id === 'raw') setTimeout(() => analyse(), 60); });
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

for (const img of $$('.logo img')) {
  const hide = () => img.parentElement.classList.add('noimg');
  img.addEventListener('error', hide);
  img.addEventListener('load', () => { if (img.naturalWidth <= 1) hide(); });
  if (img.complete && img.naturalWidth <= 1) hide();
}
start();
