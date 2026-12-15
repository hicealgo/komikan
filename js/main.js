/**
 * main.js — the app shell: menu, HUD, turn loop, and the glue between
 * gameState.js (rules), ai.js (opponent), ui.js (rendering) and
 * tutorial.js (onboarding). No game rules live here — this file only
 * decides *when* to call them and *how* to reflect the result on screen.
 */

import { createInitialState, getLegalActions, applyAction, dogsRemaining, pieceAt } from './gameState.js';
import { chooseAiAction, positionKey } from './ai.js';
import { BoardView } from './ui.js';
import { Tutorial } from './tutorial.js';
import { GameLogger, telemetryAvailable } from './telemetry.js';
import { t, setLang, getLang, detectLang, onLangChange } from './i18n.js';

const SETTINGS_KEY = 'komikan-settings-v1';
const defaultSettings = { hints: true, difficulty: 'medium', theme: 'light', lang: null, share: true };

function loadSettings() {
  try {
    return { ...defaultSettings, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { ...defaultSettings };
  }
}
function saveSettings(s) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* private mode etc. */ }
}

const settings = loadSettings();

const els = {
  menu: document.getElementById('screen-menu'),
  game: document.getElementById('screen-game'),
  aiOptions: document.getElementById('ai-options'),
  btnVsHuman: document.getElementById('btn-vs-human'),
  btnVsAi: document.getElementById('btn-vs-ai'),
  btnStartAi: document.getElementById('btn-start-ai'),
  btnTutorial: document.getElementById('btn-tutorial'),
  selectDifficulty: document.getElementById('select-difficulty'),
  langArn: document.getElementById('lang-arn'),
  langEs: document.getElementById('lang-es'),
  langEn: document.getElementById('lang-en'),
  btnTheme: document.getElementById('btn-theme'),
  toggleHints: document.getElementById('toggle-hints'),
  toggleShare: document.getElementById('toggle-share'),
  board: document.getElementById('board'),
  hudTurn: document.getElementById('hud-turn'),
  hudCaptured: document.getElementById('hud-captured'),
  hudRemaining: document.getElementById('hud-remaining'),
  btnEndTurn: document.getElementById('btn-end-turn'),
  btnRestart: document.getElementById('btn-restart'),
  btnMenu: document.getElementById('btn-menu'),
  banner: document.getElementById('banner-winner'),
  bannerText: document.getElementById('banner-text'),
  btnPlayAgain: document.getElementById('btn-play-again'),
  btnBackToMenu: document.getElementById('btn-back-to-menu'),
  tutorialOverlay: document.getElementById('tutorial-overlay'),
};

els.toggleHints.checked = settings.hints;
// The sharing switch only exists when anonymous logging is configured (js/firebase-config.js).
els.toggleShare.checked = settings.share;
els.toggleShare.closest('.switch').hidden = !telemetryAvailable;
els.toggleShare.addEventListener('change', () => { settings.share = els.toggleShare.checked; saveSettings(settings); });

let activeLogger = null; // logger of the match on screen, closed when it ends or is left
let activeState = null;
els.selectDifficulty.value = settings.difficulty;

let game = null; // the live controller for the current match, see startGame()

function showScreen(name) {
  document.body.classList.toggle('in-game', name === 'game');
  els.menu.hidden = name !== 'menu';
  els.game.hidden = name !== 'game';
}

// ---- Menu wiring ----

els.btnVsAi.addEventListener('click', () => {
  els.aiOptions.hidden = !els.aiOptions.hidden;
});
// ---- Language and theme (menu) ----
// Crisp pixel-art sun & moon icons (16×16 grid) for the light/dark toggle.
const ICON_SUN = `<svg class="theme-icon" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" shape-rendering="crispEdges">
  <rect x="7" y="1" width="2" height="2"/><rect x="7" y="13" width="2" height="2"/>
  <rect x="1" y="7" width="2" height="2"/><rect x="13" y="7" width="2" height="2"/>
  <rect x="3" y="3" width="2" height="2"/><rect x="11" y="3" width="2" height="2"/>
  <rect x="3" y="11" width="2" height="2"/><rect x="11" y="11" width="2" height="2"/>
  <rect x="5" y="5" width="6" height="6"/>
</svg>`;
const ICON_MOON = `<svg class="theme-icon" viewBox="0 0 8 8" width="18" height="18" aria-hidden="true" shape-rendering="crispEdges">
  <rect x="2" y="0" width="4" height="1"/>
  <rect x="1" y="1" width="1" height="1"/><rect x="4" y="1" width="3" height="1"/>
  <rect x="0" y="2" width="1" height="4"/><rect x="4" y="2" width="4" height="4"/>
  <rect x="1" y="6" width="1" height="1"/><rect x="4" y="6" width="3" height="1"/>
  <rect x="2" y="7" width="4" height="1"/>
</svg>`;

function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
  // The button shows the icon of the *other* mode (sun in dark, moon in light).
  const isDark = settings.theme === 'dark';
  const label = t(isDark ? 'menu.themeToLight' : 'menu.themeToDark');
  els.btnTheme.innerHTML = isDark ? ICON_SUN : ICON_MOON;
  els.btnTheme.setAttribute('aria-label', label);
  els.btnTheme.setAttribute('title', label);
}
const langButtons = [
  [els.langEs, 'es'],
  [els.langArn, 'arn'],
  [els.langEn, 'en'],
];
function applyLangButtons() {
  for (const [btn, code] of langButtons) {
    const active = getLang() === code;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  applyTheme();
}
for (const [btn, code] of langButtons) {
  btn.addEventListener('click', () => { settings.lang = code; saveSettings(settings); setLang(code); });
}
els.btnTheme.addEventListener('click', () => {
  settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  saveSettings(settings);
  applyTheme();
});
onLangChange(() => { applyLangButtons(); game?.rerender(); });
setLang(detectLang(settings.lang));
applyLangButtons();

els.toggleHints.addEventListener('change', () => {
  settings.hints = els.toggleHints.checked;
  saveSettings(settings);
  if (game) game.setHints(settings.hints);
});
els.selectDifficulty.addEventListener('change', () => {
  settings.difficulty = els.selectDifficulty.value;
  saveSettings(settings);
});

els.btnVsHuman.addEventListener('click', () => startGame({ mode: 'human' }));
els.btnStartAi.addEventListener('click', () => {
  const humanSide = document.querySelector('input[name="humanSide"]:checked').value;
  startGame({ mode: 'ai', humanSide, difficulty: settings.difficulty });
});
els.btnMenu.addEventListener('click', () => { activeLogger?.abandon(activeState); showScreen('menu'); });
els.btnBackToMenu.addEventListener('click', () => { els.banner.hidden = true; showScreen('menu'); });
els.btnRestart.addEventListener('click', () => game && startGame(game.config));
els.btnPlayAgain.addEventListener('click', () => { els.banner.hidden = true; game && startGame(game.config); });

const tutorial = new Tutorial(els.tutorialOverlay, {
  onStartPractice: (side) => {
    tutorial.close();
    startGame({ mode: 'ai', humanSide: side, difficulty: 'easy', forceHints: true });
  },
});
els.btnTutorial.addEventListener('click', () => tutorial.open());

// ---- Game controller ----

const WIN_MESSAGES = {
  eaten: (state) => t('win.eaten', { n: state.capturedDogs }),
  trapped: () => t('win.trapped'),
  dogs_stuck: () => t('win.dogsStuck'),
};

function startGame(config) {
  activeLogger?.abandon(activeState); // restarting counts as leaving the previous match
  showScreen('game');
  els.banner.hidden = true;

  const state0 = createInitialState();
  const isHumanTurn = (turn) => config.mode === 'human' || turn === config.humanSide;
  let hintsOn = config.forceHints || settings.hints;

  let state = state0;
  const history = [positionKey(state0)]; // positions seen so far: lets the AI avoid shuffling back and forth
  const logger = new GameLogger(settings.share);
  logger.start({ mode: config.mode, humanSide: config.humanSide ?? null, difficulty: config.difficulty ?? null, hints: hintsOn, lang: getLang(), theme: settings.theme });
  activeLogger = logger;
  activeState = state0;
  let selected = null;
  let aiThinking = false;

  const view = new BoardView(els.board, onNodeClick);

  function currentActions() {
    return getLegalActions(state);
  }

  function autoSelectPuma() {
    if (state.turn !== 'puma') return;
    const pumaId = state.chain ? state.chain.pumaId : [...state.pieces.entries()].find(([, k]) => k === 'puma')?.[0];
    selected = pumaId ?? null;
  }

  function render() {
    const actions = currentActions();
    const targetsFrom = (id) => actions.filter((a) => a.from === id);
    const moveTargets = selected ? targetsFrom(selected).filter((a) => a.type === 'move').map((a) => a.to) : [];
    const jumpTargets = selected ? targetsFrom(selected).filter((a) => a.type === 'jump').map((a) => a.to) : [];

    view.render(state, {
      // The selected piece always lights up, even with hints off: hints only
      // control whether the legal destinations are shown, not whether you
      // can see which piece you picked up.
      selected,
      legalMoves: hintsOn ? moveTargets : [],
      legalJumps: hintsOn ? jumpTargets : [],
    });

    els.hudCaptured.textContent = String(state.capturedDogs);
    els.hudRemaining.textContent = String(dogsRemaining(state));
    els.btnEndTurn.hidden = !state.chain;

    if (state.winner) {
      els.hudTurn.textContent = t('hud.over');
    } else if (aiThinking) {
      els.hudTurn.textContent = t(state.turn === 'puma' ? 'hud.aiPuma' : 'hud.aiDog');
    } else {
      const who = t(state.turn === 'puma' ? 'hud.puma' : 'hud.dog');
      // On the trewa's turn, before any dog is picked, nudge: "(pick one)".
      const picking = state.turn === 'dog' && isHumanTurn('dog') && !selected;
      const control = t(picking ? 'hud.pick' : isHumanTurn(state.turn) ? 'hud.you' : 'hud.ai');
      els.hudTurn.textContent = t('hud.turn', { who, control });
    }
    paintTurn();
  }

  function paintTurn() {
    // Turn text takes the colour of the side to move (same as their pieces).
    els.hudTurn.classList.toggle('hud-turn--puma', !state.winner && state.turn === 'puma');
    els.hudTurn.classList.toggle('hud-turn--dog', !state.winner && state.turn === 'dog');
    els.board.classList.toggle('is-picking-dog',
      !state.winner && !aiThinking && state.turn === 'dog' && isHumanTurn('dog') && !selected);
  }

  function maybeShowWinner() {
    if (!state.winner) return false;
    logger.end(state);
    els.banner.hidden = false;
    els.bannerText.textContent = WIN_MESSAGES[state.winReason]?.(state) ?? t('win.over');
    return true;
  }

  function afterStateChange() {
    activeState = state;
    history.push(positionKey(state));
    autoSelectPuma();
    if (state.turn === 'dog') selected = null;
    render();
    if (maybeShowWinner()) return;
    if (!isHumanTurn(state.turn)) scheduleAiMove();
  }

  function scheduleAiMove() {
    aiThinking = true;
    render();
    setTimeout(() => {
      const action = chooseAiAction(state, config.difficulty ?? 'medium', history);
      aiThinking = false;
      if (action) { logger.move(action, state.turn, true); state = applyAction(state, action); }
      afterStateChange();
    }, 260 + Math.random() * 260); // a small delay reads as "thinking" rather than instant/robotic
  }

  function performAction(action) {
    logger.move(action, state.turn, false);
    state = applyAction(state, action);
    afterStateChange();
  }

  function onNodeClick(nodeId) {
    if (state.winner || aiThinking || !isHumanTurn(state.turn)) return;
    const actions = currentActions();

    if (state.turn === 'dog' && !selected) {
      if (pieceAt(state, nodeId) === 'dog') selected = nodeId;
      render();
      return;
    }
    if (!selected) return;

    const match = actions.find((a) => (a.type === 'move' || a.type === 'jump') && a.from === selected && a.to === nodeId);
    if (match) {
      if (match.type === 'jump') view.pulse(match.over, 'is-captured');
      performAction(match);
      return;
    }
    if (state.turn === 'dog' && pieceAt(state, nodeId) === 'dog') {
      selected = nodeId;
      render();
    }
  }

  els.btnEndTurn.onclick = () => {
    if (state.chain && isHumanTurn('puma')) performAction({ type: 'endTurn' });
  };

  game = {
    config,
    setHints(v) { hintsOn = v; render(); },
    rerender() {
      render();
      if (!els.banner.hidden) maybeShowWinner();
    },
  };

  autoSelectPuma();
  render();
  if (!isHumanTurn(state.turn)) scheduleAiMove();
}

showScreen('menu');
