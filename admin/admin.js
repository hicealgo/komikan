/**
 * admin.js — private dashboard + replay for the anonymous game log.
 * Sign in with the admin Google account (see docs/FIREBASE.md). The page itself is public,
 * but the data is not: Firestore rules only let ADMIN_EMAIL read it.
 */
import { FIREBASE_CONFIG, ADMIN_EMAIL, FIREBASE_SDK } from '../js/firebase-config.js';
import { BoardView } from '../js/ui.js';
import { createInitialState, applyAction, dogsRemaining } from '../js/gameState.js';

const $ = (s) => document.querySelector(s);
const msg = (t) => { $('#msg').textContent = t || ''; };

if (!FIREBASE_CONFIG) {
  msg('Firebase no está configurado: completa js/firebase-config.js (ver docs/FIREBASE.md).');
  $('#btn-signin').hidden = true;
} else {
  start();
}

async function start() {
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import(`${FIREBASE_SDK}/firebase-app.js`),
    import(`${FIREBASE_SDK}/firebase-auth.js`),
    import(`${FIREBASE_SDK}/firebase-firestore.js`),
  ]);
  const app = initializeApp(FIREBASE_CONFIG);
  const a = auth.getAuth(app);
  const db = fs.getFirestore(app);

  $('#btn-signin').onclick = () => auth.signInWithPopup(a, new auth.GoogleAuthProvider()).catch((e) => msg(e.message));
  $('#btn-signout').onclick = () => auth.signOut(a);

  auth.onAuthStateChanged(a, async (user) => {
    $('#btn-signin').hidden = !!user; $('#btn-signout').hidden = !user;
    $('#who').textContent = user?.email ?? '';
    $('#dash').hidden = true;
    if (!user) return;
    if (user.email !== ADMIN_EMAIL) { msg(`${user.email} no es la cuenta administradora.`); return; }
    msg('Cargando…');
    try {
      const q = fs.query(fs.collection(db, 'games'), fs.orderBy('createdAt', 'desc'), fs.limit(500));
      const snap = await fs.getDocs(q);
      games = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      msg('');
      $('#dash').hidden = false;
      populateTzFilter();
      renderAll();
    } catch (e) { msg(`No se pudo leer: ${e.code || e.message}`); }
  });
}

// ------------------------------------------------------------------ stats
let games = [];
let sortCol = 'when';
let sortDir = -1; // -1 = desc, 1 = asc
const fmtDur = (ms) => { const s = Math.round((ms || 0) / 1000); return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`; };
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '–');
const tsOf = (g) => (g.createdAt?.toMillis ? g.createdAt.toMillis() : (g.startedAt || 0));
const shortTz = (g) => {
  if (!g.tz && !g.locale) return '–';
  const place = g.tz ? g.tz.split('/').pop().replace(/_/g, ' ') : '';
  return place && g.locale ? `${place} (${g.locale})` : (place || g.locale);
};

function populateTzFilter() {
  const counts = new Map();
  for (const g of games) {
    const key = g.tz || '(sin zona)';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const sel = $('#f-tz');
  sel.innerHTML = '<option value="">todos</option>' + sorted.map(([tz, n]) => `<option value="${tz}">${tz} (${n})</option>`).join('');
}

function filteredGames() {
  const fm = $('#f-mode').value;
  const fr = $('#f-res').value;
  const minPlies = Number($('#f-min').value || 0);
  const ftz = $('#f-tz').value;
  return games.filter((g) =>
    (!fm || g.mode === fm) &&
    (!fr || (fr === 'none' ? !g.finished : g.winner === fr)) &&
    ((g.plies || 0) >= minPlies) &&
    (!ftz || (g.tz || '(sin zona)') === ftz)
  );
}

function renderAll() {
  const rows = filteredGames();
  renderCards(rows);
  renderTable(rows);
}

function renderCards(rows = filteredGames()) {
  const fin = rows.filter((g) => g.finished);
  const devices = new Map(); for (const g of rows) devices.set(g.device, (devices.get(g.device) || 0) + 1);
  const returning = [...devices.values()].filter((n) => n > 1).length;
  const avg = (arr, f) => (arr.length ? arr.reduce((s, g) => s + f(g), 0) / arr.length : 0);
  const ai = fin.filter((g) => g.mode === 'ai');
  const humanWon = ai.filter((g) => g.winner === g.humanSide).length;
  const tzCounts = new Map();
  for (const g of rows) if (g.tz) tzCounts.set(g.tz, (tzCounts.get(g.tz) || 0) + 1);
  const topTz = [...tzCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2)
    .map(([z, n]) => `${z.split('/').pop().replace(/_/g, ' ')} (${n})`).join(', ') || 'sin datos aún';
  const cards = [
    [`${rows.length} / ${games.length}`, 'partidas (filtradas / total)'],
    [`${fin.length} (${pct(fin.length, rows.length)})`, 'terminadas'],
    [devices.size, `dispositivos · ${returning} volvieron`],
    [fmtDur(avg(fin, (g) => g.durationMs)), 'duración media (terminadas)'],
    [Math.round(avg(fin, (g) => g.plies)), 'jugadas medias'],
    [`${pct(fin.filter((g) => g.winner === 'puma').length, fin.length)} / ${pct(fin.filter((g) => g.winner === 'dog').length, fin.length)}`, 'gana pangui / trewa'],
    [pct(humanWon, ai.length), 'humanos ganan vs IA'],
    [topTz, 'principales orígenes (zona)'],
  ];
  $('#cards').innerHTML = cards.map(([b, s]) => `<div class="card"><b>${b}</b><span>${s}</span></div>`).join('');
}

const COLUMNS = [
  { key: 'when', label: 'Cuándo', val: (g) => tsOf(g) },
  { key: 'mode', label: 'Modo', val: (g) => (g.mode === 'ai' ? `ai-${g.difficulty}-${g.humanSide}` : 'human') },
  { key: 'plies', label: 'Jug.', val: (g) => g.plies || 0 },
  { key: 'captured', label: 'Com.', val: (g) => g.captured || 0 },
  { key: 'durationMs', label: 'Dur.', val: (g) => g.durationMs || 0 },
  { key: 'result', label: 'Resultado', val: (g) => (g.finished ? `${g.winner}-${g.reason}` : 'zzz') },
  { key: 'tz', label: 'Origen', val: (g) => g.tz || g.locale || 'zzz' },
  { key: 'lang', label: 'Idioma', val: (g) => g.lang || '' },
  { key: 'viewport', label: 'Pant.', val: (g) => g.viewport || '' },
  { key: 'device', label: 'Disp.', val: (g) => g.device || '' },
];

function renderTable(rows = filteredGames()) {
  const col = COLUMNS.find((c) => c.key === sortCol) || COLUMNS[0];
  const sorted = [...rows].sort((a, b) => {
    const va = col.val(a), vb = col.val(b);
    if (va < vb) return -1 * sortDir;
    if (va > vb) return 1 * sortDir;
    return tsOf(b) - tsOf(a);
  });
  const when = (g) => (g.createdAt?.toDate ? g.createdAt.toDate() : new Date(g.startedAt)).toLocaleString();
  const ths = COLUMNS.map((c) => {
    const arrow = c.key === sortCol ? (sortDir === 1 ? ' ▲' : ' ▼') : '';
    return `<th class="sortable${c.key === sortCol ? ' is-sorted' : ''}" data-sort="${c.key}">${c.label}${arrow}</th>`;
  }).join('');
  $('#tbl').innerHTML = `<thead><tr>${ths}</tr></thead><tbody>${sorted.map((g) => `
    <tr data-id="${g.id}">
      <td>${when(g)}</td>
      <td>${g.mode === 'ai' ? `IA ${g.difficulty} (${g.humanSide})` : '2 jug.'}</td>
      <td>${g.plies}</td>
      <td>${g.captured ?? 0}</td>
      <td>${fmtDur(g.durationMs)}</td>
      <td>${g.finished ? `${g.winner === 'puma' ? 'pangui' : 'trewa'} · ${g.reason}` : 'abandonada'}</td>
      <td title="${g.tz || ''}${g.locale ? ` · ${g.locale}` : ''}">${shortTz(g)}</td>
      <td>${g.lang || '–'}</td>
      <td>${g.viewport || '–'}</td>
      <td>${(g.device || '').slice(0, 6)}</td>
    </tr>`).join('')}</tbody>`;
  for (const th of $('#tbl').querySelectorAll('th.sortable')) {
    th.onclick = () => {
      if (sortCol === th.dataset.sort) sortDir *= -1;
      else { sortCol = th.dataset.sort; sortDir = ['when', 'plies', 'captured', 'durationMs'].includes(sortCol) ? -1 : 1; }
      renderTable();
    };
  }
  for (const tr of $('#tbl').querySelectorAll('tbody tr')) tr.onclick = () => openReplay(tr.dataset.id, tr);
}
$('#f-mode').onchange = renderAll;
$('#f-res').onchange = renderAll;
$('#f-min').onchange = renderAll;
$('#f-tz').onchange = renderAll;

// ----------------------------------------------------------------- replay
const view = new BoardView($('#board'), () => {});
let rp = null; // { game, states: GameState[], idx, timer }

function openReplay(id, tr) {
  document.querySelectorAll('tbody tr.sel').forEach((r) => r.classList.remove('sel')); tr?.classList.add('sel');
  stop();
  const game = games.find((g) => g.id === id);
  const states = [createInitialState()];
  for (const m of game.moves) {
    const action = m.k === 'm' ? { type: 'move', from: m.f, to: m.to } : m.k === 'j' ? { type: 'jump', from: m.f, over: m.o, to: m.to } : { type: 'endTurn' };
    states.push(applyAction(states.at(-1), action));
  }
  rp = { game, states, idx: 0, timer: null };
  $('#rp-slider').max = game.moves.length; $('#rp-slider').value = 0;
  $('#rp-info').textContent = `${game.mode === 'ai' ? `vs IA ${game.difficulty}, humano = ${game.humanSide}` : 'dos jugadores'} · ${game.lang} · ${shortTz(game)} · ${game.viewport} · pistas ${game.hints ? 'sí' : 'no'} · ${game.finished ? `${game.winner} gana (${game.reason})` : 'abandonada'}`;
  show(0);
}
function show(i) {
  if (!rp) return;
  rp.idx = Math.max(0, Math.min(i, rp.game.moves.length));
  const s = rp.states[rp.idx], m = rp.game.moves[rp.idx - 1];
  view.render(s, { selected: m ? m.to : null });
  $('#rp-slider').value = rp.idx;
  $('#rp-hud').textContent = `jugada ${rp.idx}/${rp.game.moves.length}` + (m ? ` · t=${(m.t / 1000).toFixed(1)}s · ${m.s === 'p' ? 'pangui' : 'trewa'}${m.ai ? ' (IA)' : ''} · ${m.k === 'j' ? 'salto' : m.k === 'e' ? 'fin de salto' : 'paso'}` : '') + ` · comidos ${s.capturedDogs} · quedan ${dogsRemaining(s)}`;
}
function stop() { if (rp?.timer) { clearTimeout(rp.timer); rp.timer = null; } $('#rp-play').textContent = '▶'; }
function tick() {
  if (!rp || rp.idx >= rp.game.moves.length) { stop(); return; }
  const speed = Number($('#rp-speed').value);
  const cur = rp.game.moves[rp.idx];
  const prevT = rp.idx ? rp.game.moves[rp.idx - 1].t : 0;
  const wait = speed === 0 ? 1000 : Math.min(3000, Math.max(120, (cur.t - prevT) / speed));
  rp.timer = setTimeout(() => { show(rp.idx + 1); tick(); }, wait);
}
$('#rp-play').onclick = () => { if (!rp) return; if (rp.timer) stop(); else { if (rp.idx >= rp.game.moves.length) show(0); $('#rp-play').textContent = '⏸'; tick(); } };
$('#rp-prev').onclick = () => { stop(); show((rp?.idx ?? 0) - 1); };
$('#rp-next').onclick = () => { stop(); show((rp?.idx ?? 0) + 1); };
$('#rp-slider').oninput = (e) => { stop(); show(Number(e.target.value)); };
