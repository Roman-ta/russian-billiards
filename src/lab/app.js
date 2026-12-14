// Экран игры и лаборатория физики: меню, партия (в 3D, без WebGL — сверху в 2D), лаборатория сверху, панель параметров.
// Код пока на JavaScript, физика, правила, бот и 3D — из TypeScript.
import * as Ph from '../physics/index.ts';
import * as Game from '../game/index.ts';
import * as Bot from '../bot/index.ts';
import BotWorker from '../bot/worker.ts?worker&inline';
import * as View3D from '../view3d/index.ts';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import './lab.css';

{
const $ = (id) => document.getElementById(id);
const KEY = 'pyramid-lab-params-v3';
const AIM_LEN = 0.25;
const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
const fmt = (x, n) => x.toFixed(n).replace('.', ',').replace('-', '−');
const MAXOFF = 0.5;

const GROUPS = [
  { title: 'Сукно', items: [
    { k: 'muSlide', label: 'Трение скольжения на тихом ходу', min: 0.04, max: 0.3, step: 0.005, d: 3, hint: 'Как быстро сукно «съедает» накат и оттяжку: меньше — вращение живёт дольше, а клапштос держится дольше' },
    { k: 'muSlideK', label: 'Рост трения при сильном вращении', min: 0, max: 0.05, step: 0.001, d: 3, hint: 'На сколько трение скольжения растёт на каждый м/с проскальзывания' },
    { k: 'muRoll', label: 'Сопротивление качению', min: 0.003, max: 0.03, step: 0.0005, d: 4, hint: 'Больше — шар катится короче (медленное сукно)' },
    { k: 'muSpin', label: 'Затухание винта', min: 0.002, max: 0.05, step: 0.001, d: 3, hint: 'Как быстро гаснет боковое вращение' } ] },
  { title: 'Удар', items: [
    { k: 'maxBallSpeed', label: 'Скорость шара на 100 %', min: 5, max: 14, step: 0.1, d: 1, unit: 'м/с', hint: 'Сила задаёт скорость шара, поэтому винт её не съедает' },
    { k: 'spinEff', label: 'Передача вращения', min: 0.5, max: 1.2, step: 0.01, d: 2, unit: '×', hint: '1 — идеальная передача для точки удара' },
    { k: 'spinFade', label: 'Насыщение вращения на силе', min: 2, max: 15, step: 0.1, d: 1, unit: 'м/с', hint: 'Выше этой скорости шара вращение от кия растёт с силой всё медленнее: больше значение — сильнее оттяжка и накат на силе' },
    { k: 'squirt', label: 'Снос битка от винта', min: 0, max: 3, step: 0.05, d: 2, unit: '°', hint: 'Отклонение битка в сторону, противоположную винту, при крайнем винте' },
    { k: 'cueElev', label: 'Обычный подъём кия', min: 0, max: 10, step: 0.5, d: 1, unit: '°', hint: 'Из-за подъёма боковой винт слегка закручивает шар обратно и гасит снос' },
    { k: 'cueElevMax', label: 'Предельный подъём кия', min: 10, max: 45, step: 1, d: 0, unit: '°', hint: 'Если провести кий к точке удара можно только круче — эта часть шара недоступна. Когда даже верх так не достать, бьём «с горы» по верхней половине' },
    { k: 'miscues', label: 'Киксы', toggle: true, hint: 'Кикс бывает у самого края круга (16–17 мм) на силе и когда кий поднят над шарами или бортом' } ] },
  { title: 'Шары', items: [
    { k: 'eBall', label: 'Упругость шар–шар', min: 0.8, max: 0.99, step: 0.005, d: 3 },
    { k: 'ballFriction', label: 'Отбросы при резке', min: 0, max: 2.5, step: 0.05, d: 2, unit: '×', hint: '1 — чистые шары; больше — сильнее отбрасывает прицельный при резке' },
    { k: 'ballGrip', label: 'Сцепление шаров при винте', min: 0, max: 0.08, step: 0.002, d: 3, hint: 'Насколько винт битка тянет за собой прицельный и меняет угол битка после удара' },
    { k: 'ballMass', label: 'Масса шара', min: 0.2, max: 0.32, step: 0.001, d: 0, unit: 'г', scale: 1000 },
    { k: 'ballDiameter', label: 'Диаметр шара', min: 0.0571, max: 0.072, step: 0.0005, d: 1, unit: 'мм', scale: 1000 } ] },
  { title: 'Борта', items: [
    { k: 'eCushion', label: 'Упругость борта', min: 0.5, max: 0.95, step: 0.005, d: 3 },
    { k: 'muCushion', label: 'Трение о резину', min: 0, max: 0.5, step: 0.01, d: 2, hint: 'Сколько винт и накат меняют угол отскока' },
    { k: 'cushionHeight', label: 'Высота носика резины', min: 0.55, max: 0.72, step: 0.005, d: 3, unit: '× D', hint: 'В долях диаметра шара' } ] },
  { title: 'Лузы', items: [
    { k: 'cornerMouth', label: 'Створ угловой', min: 0.068, max: 0.09, step: 0.0005, d: 1, unit: 'мм', scale: 1000, hint: 'Самое узкое место между губками' },
    { k: 'sideMouth', label: 'Створ средней', min: 0.07, max: 0.1, step: 0.0005, d: 1, unit: 'мм', scale: 1000 },
    { k: 'cornerJawRadius', label: 'Закругление губок угловых', min: 0, max: 0.03, step: 0.0005, d: 1, unit: 'мм', scale: 1000 },
    { k: 'sideJawRadius', label: 'Закругление губок средних', min: 0, max: 0.03, step: 0.0005, d: 1, unit: 'мм', scale: 1000 },
    { k: 'cornerJawAngle', label: 'Раскрытие губок угловых', min: -15, max: 45, step: 1, d: 0, unit: '°', hint: 'Плюс — за створом луза расширяется, минус — сужается' },
    { k: 'sideJawAngle', label: 'Раскрытие губок средних', min: -15, max: 45, step: 1, d: 0, unit: '°' },
    { k: 'cornerShelf', label: 'Край провала угловых', min: -0.02, max: 0.03, step: 0.0005, d: 1, unit: 'мм', scale: 1000, hint: 'Где кончается плита: минус — перед створом, плюс — за ним' },
    { k: 'sideShelf', label: 'Край провала средних', min: -0.02, max: 0.03, step: 0.0005, d: 1, unit: 'мм', scale: 1000 },
    { k: 'fallTime', label: 'Время провала', min: 0.01, max: 0.15, step: 0.005, d: 0, unit: 'мс', scale: 1000, hint: 'Сколько шар висит над провалом, прежде чем упасть. Больше — луза чаще выплёвывает быстрые шары' },
    { k: 'muJaw', label: 'Трение губок', min: 0, max: 0.8, step: 0.01, d: 2 } ] },
  { title: 'Прицел', items: [
    { k: 'aimLen', label: 'Длина линий после соударения', min: 0.1, max: 0.6, step: 0.01, d: 0, unit: 'см', scale: 100, hint: 'Сколько пути прицельного и битка показывают линии. Короче — играть труднее; в игре это будет уровень сложности' } ] },
  { title: 'Стол', items: [
    { k: 'tableLength', label: 'Длина поля', min: 2.5, max: 3.7, step: 0.005, d: 0, unit: 'мм', scale: 1000 },
    { k: 'tableWidth', label: 'Ширина поля', min: 1.25, max: 1.85, step: 0.0025, d: 0, unit: 'мм', scale: 1000 } ] }
];

function loadParams() {
  const d = Ph.defaultParams();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') for (const k in d) if (typeof s[k] === 'number' && isFinite(s[k])) d[k] = s[k];
    if (s && typeof s.miscues === 'boolean') d.miscues = s.miscues;
    if (s && typeof s.aimLen === 'number' && isFinite(s.aimLen)) d.aimLen = s.aimLen;
  } catch (e) { /* хранилище недоступно */ }
  if (typeof d.miscues !== 'boolean') d.miscues = true;
  if (typeof d.aimLen !== 'number') d.aimLen = AIM_LEN;
  return d;
}
function saveParams() { try { localStorage.setItem(KEY, JSON.stringify(S.params)); } catch (e) { /* ignore */ } }

const S = {
  params: loadParams(), sim: null, sel: 0, aim: 0, power: 0.45, spin: [0, 0],
  place: false, slow: false, trails: false, aids: 'phys', sound: true,
  moving: false, ff: false, acc: 0, pre: null, last: null, info: null,
  trail: [], trailT: 0, dirty: true, seed: 20261130, potted: [], pots: [], drag: null, hint: true, note: '',
  zone: null, zoneKey: '', pred: null, predKey: '', paramVer: 0, scratch: null,
  // view — стол партии в 3D или сверху; cam — вид в 3D: весь стол или из-за кия
  view: '3d', cam: 'table', hold: 0, stroke: null
};
S.sim = new Ph.Sim(S.params);
S.scratch = new Ph.Sim(S.params);
// партия: match — ход партии (null — режим лаборатории), rec — запись идущего удара для судейства
const G = { match: null, rec: null, opts: null, dragCue: false, hintPlay: false, hintBreak: false,
  // bot — { level } в партии против бота; бот всегда второй игрок
  bot: null, botBusy: false, botAiming: false, botLine: '', botSeed: 1, saved: null };
const BOT = 1;
/** Сейчас бьёт бот (разбой или обычный удар) */
const botTurn = () => !!(G.match && G.bot && (G.match.phase === 'break' || G.match.phase === 'play') && G.match.current === BOT);
/** Может ли человек бить: в лаборатории всегда, в партии — в свою очередь */
const canShoot = () => !G.match || ((G.match.phase === 'break' || G.match.phase === 'play') && !botTurn());
/** Прицел виден, когда бьёт человек и когда целится бот */
const showAim = () => canShoot() || G.botAiming;
// В партии точка удара ограничена второй линией круга — 10 мм от центра шара, так кикс не получится.
// Круг в партии показывает 12 мм от центра, чтобы разрешённая часть была крупной.
const GAME_SPIN = Game.GAME_SPIN_MAX, GAME_VIEW = 12 / 34;
const spinMax = () => (G.match ? GAME_SPIN : MAXOFF);
const spinView = () => (G.match ? GAME_VIEW : MAXOFF);

// ---------- звук (синтез; настоящие звуки запишем в клубе) ----------
const Snd = {
  ctx: null, noise: null,
  init() {
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const n = Math.floor(this.ctx.sampleRate * 0.6);
        const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        this.noise = buf;
      } catch (e) { this.ctx = null; }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },
  ok() { return this.ctx && S.sound && this.ctx.state === 'running'; },
  env(node, t0, peak, decay) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
    node.connect(g); g.connect(this.ctx.destination);
  },
  tone(f, t0, peak, decay, type, f2) {
    const o = this.ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + decay);
    this.env(o, t0, peak, decay); o.start(t0); o.stop(t0 + decay + 0.03);
  },
  hiss(t0, peak, decay, ft, f, q) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const bq = this.ctx.createBiquadFilter(); bq.type = ft; bq.frequency.value = f; bq.Q.value = q || 1;
    s.connect(bq); this.env(bq, t0, peak, decay); s.start(t0, Math.random() * 0.4); s.stop(t0 + decay + 0.03);
  },
  ball(v) { if (!this.ok()) return; const t = this.ctx.currentTime, a = Math.min(1, Math.pow(v / 3, 0.7)) * 0.55;
    this.tone(1650 + 300 * Math.random(), t, a, 0.04, 'sine', 1400); this.tone(3700, t, a * 0.3, 0.012, 'triangle'); this.hiss(t, a * 0.5, 0.014, 'bandpass', 4200, 1.2); },
  cushion(v, jaw) { if (!this.ok()) return; const t = this.ctx.currentTime, a = Math.min(1, v / 3) * 0.5;
    this.hiss(t, a, 0.07, 'lowpass', jaw ? 900 : 450, 0.7); this.tone(jaw ? 220 : 140, t, a * 0.6, 0.06, 'sine', 90); },
  pocket(v) { if (!this.ok()) return; const t = this.ctx.currentTime, a = Math.min(1, 0.3 + v / 3) * 0.5;
    this.tone(110, t, a, 0.15, 'sine', 70); this.hiss(t, a * 0.6, 0.12, 'lowpass', 350, 0.8); this.tone(900, t + 0.05, a * 0.12, 0.03); this.tone(760, t + 0.11, a * 0.08, 0.03); },
  cue(v) { if (!this.ok()) return; const t = this.ctx.currentTime, a = Math.min(1, 0.25 + v / 5) * 0.5;
    this.hiss(t, a, 0.02, 'bandpass', 1400, 1.5); this.tone(820, t, a * 0.5, 0.03, 'sine', 600); },
  miscue() { if (!this.ok()) return; const t = this.ctx.currentTime;
    this.tone(260, t, 0.35, 0.05, 'triangle', 140); this.hiss(t + 0.01, 0.25, 0.09, 'highpass', 2500, 0.7); }
};

// ---------- позиции ----------
const PRESETS = [
  ['rack', 'Пирамида на разбой'], ['straight', 'Прямой в угол'], ['cut', 'Резка 30° в угол'],
  ['rail', 'Бортовой вдоль борта'], ['railcue', 'Биток у борта'], ['over', 'Шар позади битка: с горы'],
  ['svoyak', 'Свояк в середину'], ['two', 'Два шара'],
  ['single', 'Один биток: борта'], ['restore', 'Вернуть забитые шары']
];

function setup(name) {
  const sim = S.sim, P = sim.P, T = sim.T, L = T.L, W = T.W, R = sim.R, Dc = T.Dc;
  if (name === 'restore') { restoreBalls(); return; }
  S.moving = false;
  sim.clear();
  S.seed = (S.seed * 16807) % 2147483647;
  const rnd = Ph.mulberry32(S.seed);
  const add = (num, x, y) => sim.addBall(num, x, y, Ph.randomOrientation(rnd));
  const d = [Math.SQRT1_2, Math.SQRT1_2], K = [L / 2, W / 2];
  const dirTo = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  let aim = 0, power = 0.45, spin = [0, 0];
  if (name === 'rack') {
    const c = add(0, -L / 4, 0);
    Ph.rackPositions(P, S.seed).forEach(r => sim.addBall(r.num, r.x, r.y, r.q));
    aim = dirTo(c.p, sim.balls[1].p); power = 0.8; spin = [0, 0.08];
  } else if (name === 'straight') {
    const O = [K[0] - d[0] * 0.6, K[1] - d[1] * 0.6], C = [O[0] - d[0] * 0.9, O[1] - d[1] * 0.9];
    add(0, C[0], C[1]); add(7, O[0], O[1]); aim = dirTo(C, O); power = 0.35;
  } else if (name === 'cut') {
    const O = [K[0] - d[0] * 0.7, K[1] - d[1] * 0.7], G = [O[0] - d[0] * 2 * R, O[1] - d[1] * 2 * R];
    const a = 75 * Math.PI / 180, C = [G[0] - Math.cos(a) * 0.9, G[1] - Math.sin(a) * 0.9];
    add(0, C[0], C[1]); add(12, O[0], O[1]); aim = dirTo(C, G); power = 0.35;
  } else if (name === 'rail') {
    const y = -W / 2 + Dc + 0.0002, O = [L / 2 - 0.7, y], C = [O[0] - 0.414, y + 0.0475];
    add(0, C[0], C[1]); add(5, O[0], O[1]); aim = dirTo(C, [O[0] - 2 * R, O[1]]); power = 0.3; spin = [0, 0.15];
  } else if (name === 'railcue') {
    const C = [0.35, -W / 2 + Dc + 0.0002], u = unit(-C[0], W / 2 - C[1]), O = [C[0] + u[0] * 0.7, C[1] + u[1] * 0.7];
    add(0, C[0], C[1]); add(11, O[0], O[1]); aim = dirTo(C, O); power = 0.4; spin = [0, -0.35];
  } else if (name === 'over') {
    const C = [-0.4, 0.1], u = unit(L / 2 - C[0], W / 2 - C[1]);
    add(0, C[0], C[1]); add(4, C[0] - u[0] * (2 * R + 0.0003), C[1] - u[1] * (2 * R + 0.0003));
    add(11, C[0] + u[0] * 0.7, C[1] + u[1] * 0.7); aim = Math.atan2(u[1], u[0]); power = 0.35; spin = [0, -0.2];
  } else if (name === 'svoyak') {
    const Sp = [0, W / 2 - 0.01], G = [0.18, W / 2 - 0.44];
    const t = unit(Sp[0] - G[0], Sp[1] - G[1]), n = [t[1], -t[0]];
    const O = [G[0] + n[0] * 2 * R, G[1] + n[1] * 2 * R], phi = 50 * Math.PI / 180;
    const a = unit(Math.cos(phi) * n[0] + Math.sin(phi) * t[0], Math.cos(phi) * n[1] + Math.sin(phi) * t[1]);
    add(0, G[0] - a[0] * 0.8, G[1] - a[1] * 0.8); add(9, O[0], O[1]);
    aim = Math.atan2(a[1], a[0]); power = 0.38; spin = [0, -0.12];
  } else if (name === 'two') {
    const c = add(0, -L / 4, 0); add(1, 0, 0); aim = dirTo(c.p, [0, 0]); power = 0.4;
  } else {
    add(0, -0.4, -0.25); aim = 55 * Math.PI / 180; power = 0.4;
  }
  S.sel = 0; S.aim = aim; S.power = power; S.spin = spin;
  S.pre = null; S.last = null; S.info = null; S.trail = []; S.potted = []; S.pots = []; S.note = '';
  if (name === 'railcue' || name === 'over') {
    refreshZone();
    const b = Math.max(0.05, S.spin[1] + 0.02);
    solveAim(name === 'railcue' ? 1 : 2, name === 'railcue' ? 4 : 0, [[S.power, b], [S.power + 0.05, b + 0.05]]);
    S.spin = clampSpin(S.spin[0], S.spin[1]);
  }
  if (name === 'rail') {
    S.note = 'Прицельный прижат к борту и идёт вдоль него. В пирамиде такой шар в угол не падает: дальняя губка выбивает его на любой силе и с любым винтом.';
  } else if (name === 'railcue') {
    S.note = 'Биток прижат к борту: низ шара закрыт бортом (заштриховано на круге), оттяжки нет — только центр и накат. Отодвиньте биток в «Расставить», и оттяжка вернётся.';
  } else if (name === 'over') {
    S.note = 'Шар вплотную позади битка: кий проводят над ним, бьём «с горы» — доступна только верхняя часть шара, риск кикса выше.';
  } else if (name === 'cut') {
    const r = solveAim(1, 0, [[0.35, 0], [0.3, 0.1], [0.45, 0]]);
    S.note = r ? 'Прицел подобран прогоном физики: прицельный отбрасывает на ' + fmt(r.throwDeg, 1) + '°, поэтому целимся на ' + fmt(Math.abs(r.shiftMm), 1) + ' мм тоньше геометрии.'
      : 'При этих настройках физики подобрать прицел не удалось — попробуйте сами.';
  } else if (name === 'svoyak') {
    const r = solveAim(0, 4, [[0.5, -0.2], [0.5, -0.12], [0.55, -0.3], [0.45, -0.25], [0.6, -0.2]]);
    S.note = r ? 'Свояк в середину: сила ' + Math.round(S.power * 100) + ' %, оттяжка ' + Math.round(-S.spin[1] * 34) + ' мм, чтобы биток пришёл к шару без вращения. Прицел подобран прогоном физики.'
      : 'При этих настройках физики подобрать свояк не удалось — попробуйте сами.';
  }
  resize(); updateUI();
}

// Подбор прицела перебором: прогоняем удар с разными углами и берём середину окна, где шар падает в нужную лузу
function trialRun(trial, snap, aim, targetId) {
  trial.restore(snap);
  const el = trial.cueElevation(S.sel, aim, S.spin[0], S.spin[1]).elevDeg;
  trial.strike(S.sel, aim, S.power, S.spin[0], S.spin[1], { elev: el });
  const end = trial.time + 8;
  while (trial.isMoving() && trial.time < end && trial.balls[targetId].on) trial.advance(Ph.DT);
  return trial.balls[targetId];
}
// Для прицельного шара начинаем от геометрии (призрак шара на линии в створ лузы), для свояка — от прицела позиции.
// Окно ищем с шагом 0,02°: на дистанции 1–2 м створ пирамиды — это доли градуса.
function solveAim(targetId, pocket, combos) {
  const snap = S.sim.snapshot(), trial = new Ph.Sim(S.params), deg = Math.PI / 180, R = S.sim.R;
  const cb0 = S.sim.balls[S.sel], ob0 = S.sim.balls[targetId], pk = S.sim.T.pockets[pocket];
  let base = S.aim, span = 1.5, step = 0.06;
  if (targetId !== S.sel) {
    const T = [pk.K[0] + pk.d[0] * (pk.fall + 0.03), pk.K[1] + pk.d[1] * (pk.fall + 0.03)];
    const t = unit(T[0] - ob0.p[0], T[1] - ob0.p[1]), G = [ob0.p[0] - t[0] * 2 * R, ob0.p[1] - t[1] * 2 * R];
    base = Math.atan2(G[1] - cb0.p[1], G[0] - cb0.p[0]); span = 0.8; step = 0.02;
  }
  const hit = (off) => { const b = trialRun(trial, snap, base + off * deg, targetId); return !b.on && b.pocket === pocket; };
  for (const [power, b] of combos) {
    S.power = power; S.spin = [0, b];
    const n = Math.round(span / step);
    let runs = [], cur = null;
    for (let k = -n; k <= n; k++) {
      if (hit(k * step)) { if (cur) cur[1] = k; else cur = [k, k]; }
      else if (cur) { runs.push(cur); cur = null; }
    }
    if (cur) runs.push(cur);
    if (!runs.length) continue;
    runs.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]));
    let lo = runs[0][0] * step, hi = runs[0][1] * step;
    if (step > 0.03) {
      while (lo - runs[0][0] * step > -step && hit(lo - 0.01)) lo -= 0.01;
      while (hi - runs[0][1] * step < step && hit(hi + 0.01)) hi += 0.01;
    }
    const best = (lo + hi) / 2;
    S.aim = base + best * deg;
    // отброс прицельного: угол между его скоростью и линией центров в момент удара
    trial.restore(snap);
    trial.strike(S.sel, S.aim, S.power, S.spin[0], S.spin[1], { elev: trial.cueElevation(S.sel, S.aim, S.spin[0], S.spin[1]).elevDeg });
    let throwDeg = 0, first = null;
    const end = trial.time + 5;
    while (trial.time < end && !first) {
      trial.advance(Ph.DT);
      const e = trial.events.find(x => x.type === 'ball' && (x.i === S.sel || x.j === S.sel));
      if (e) first = e.i === S.sel ? e.j : e.i;
    }
    if (first !== null) {
      const cb = trial.balls[S.sel], ob = trial.balls[first], nn = unit(ob.p[0] - cb.p[0], ob.p[1] - cb.p[1]);
      throwDeg = Math.abs(Math.atan2(nn[0] * ob.v[1] - nn[1] * ob.v[0], nn[0] * ob.v[0] + nn[1] * ob.v[1])) / deg;
    }
    const dist = Math.hypot(ob0.p[0] - cb0.p[0], ob0.p[1] - cb0.p[1]);
    return { corrDeg: best, throwDeg, shiftMm: dist * best * deg * 1000 };
  }
  return null;
}

function freeSpot(x0, y0, skip) {
  const sim = S.sim, R = sim.R, T = sim.T;
  for (let ring = 0; ring < 40; ring++) {
    const n = Math.max(1, ring * 6);
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2, x = x0 + Math.cos(a) * ring * 2.2 * R, y = y0 + Math.sin(a) * ring * 2.2 * R;
      if (Math.abs(x) > T.L / 2 - T.Dc - 0.002 || Math.abs(y) > T.W / 2 - T.Dc - 0.002) continue;
      if (sim.balls.every(o => !o.on || o === skip || Math.hypot(o.p[0] - x, o.p[1] - y) > 2 * R + 0.0005)) return [x, y];
    }
  }
  return [x0, y0];
}

function restoreBalls() {
  if (S.moving) return;
  for (const b of S.sim.balls) {
    if (b.on) continue;
    b.on = true; b.pocket = -1; b.holeT = -1;
    b.p = freeSpot(S.sim.T.L / 4, 0, b);
  }
  S.pots = []; S.pre = null; S.dirty = true; updateUI();
}

function clampBalls() {
  const T = S.sim.T, m = T.Dc + 0.0005;
  for (const b of S.sim.balls) {
    if (!b.on) continue;
    b.p[0] = Math.max(-T.L / 2 + m, Math.min(T.L / 2 - m, b.p[0]));
    b.p[1] = Math.max(-T.W / 2 + m, Math.min(T.W / 2 - m, b.p[1]));
  }
}

// ---------- доступная часть шара и прогон удара ----------
function posKey() { return S.sim.balls.map(b => b.on ? b.p[0].toFixed(4) + ',' + b.p[1].toFixed(4) : '-').join(';'); }
function aimKey() { return S.sel + '|' + S.aim.toFixed(5) + '|' + posKey() + '|' + S.paramVer; }
// Пересчитать зону, если сменились прицел, шары или настройки; точку удара прижать к доступной части
function refreshZone() {
  const b = S.sim.balls[S.sel];
  if (!b || !b.on || S.moving) return false;
  const key = aimKey();
  let changed = false;
  if (key !== S.zoneKey) { S.zoneKey = key; S.zone = S.sim.reachZone(S.sel, S.aim, MAXOFF); changed = true; }
  const c = clampSpin(S.spin[0], S.spin[1]);
  if (Math.abs(c[0] - S.spin[0]) > 1e-9 || Math.abs(c[1] - S.spin[1]) > 1e-9) { S.spin = c; changed = true; }
  return changed;
}
// точка удара: одно правило для человека и бота (src/game/spin.ts)
function zoneBmin(z, a) { return Game.zoneBmin(z, a); }
function clampSpin(a, b) { return Game.clampSpin(S.zone, a, b, spinMax()); }
// Невидимый прогон удара для линий прицела (без кикса)
function prediction() {
  const b = S.sim.balls[S.sel];
  if (S.aids !== 'phys' || !b || !b.on || S.moving) return null;
  const key = S.zoneKey + '|' + S.power.toFixed(4) + '|' + S.spin[0].toFixed(4) + ',' + S.spin[1].toFixed(4) + '|' + S.params.aimLen;
  if (key !== S.predKey) {
    S.predKey = key;
    const e = S.sim.cueElevation(S.sel, S.aim, S.spin[0], S.spin[1]);
    S.pred = Ph.predictShot(S.sim, S.scratch, S.sel, S.aim, S.power, S.spin[0], S.spin[1], e.elevDeg, 5, S.params.aimLen + 0.05);
  }
  return S.pred;
}

// ---------- вид ----------
const cv = $('table'), ctx = cv.getContext('2d');
const layer = document.createElement('canvas'), lctx = layer.getContext('2d');
let V = { s: 100, cx: 0, cy: 0, portrait: false, dpr: 1 };

function resize() {
  const r = cv.getBoundingClientRect();
  if (r.width < 10 || r.height < 10) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  layer.width = cv.width; layer.height = cv.height;
  const T = S.sim.T, M = T.cushionDepth + T.railWidth, ww = T.L + 2 * M, wh = T.W + 2 * M;
  const portrait = r.height > r.width * 1.05, pad = 6, foot = 0;
  const s = portrait ? Math.min((r.width - 2 * pad) / wh, (r.height - 2 * pad - foot) / ww)
                     : Math.min((r.width - 2 * pad) / ww, (r.height - 2 * pad - foot) / wh);
  V = { s, cx: r.width / 2, cy: (r.height - foot) / 2, portrait, dpr };
  drawLayer();
  sync3d();
  S.dirty = true;
}

// ---------- 3D ----------
// Партия рисуется в 3D, лаборатория — сверху. Нет WebGL — партия остаётся сверху, как раньше.
const cv3 = $('table3d');
let v3 = null, v3failed = false, v3ver = -1;
const use3d = () => !!(G.match && S.view === '3d' && v3);
function sync3d() {
  if (v3 && v3ver !== S.paramVer) { v3.dispose(); v3 = null; }
  if (!v3 && !v3failed && S.view === '3d' && G.match) {
    try { v3 = new View3D.Table3D(cv3, S.sim); v3.setMode(S.cam); v3ver = S.paramVer; }
    catch (e) { v3failed = true; v3 = null; toast('3D на этом устройстве недоступно — стол сверху', 3200); }
  }
  const on = use3d();
  $('app').classList.toggle('v3d', on);
  if (on) {
    const r = cv.getBoundingClientRect();
    if (r.width > 10 && r.height > 10) v3.resize(r.width, r.height, Math.min(window.devicePixelRatio || 1, 2));
  }
  $('bCam').textContent = S.cam === 'cue' ? 'Вид: из-за кия' : 'Вид: стол';
  $('bCam').setAttribute('aria-pressed', String(S.cam === 'cue'));
}
/** Точка стола под пальцем: в 3D — луч из камеры на стол */
const worldXY = (X, Y) => (use3d() ? (v3.worldAt(X, Y) || [1e3, 1e3]) : toWorld(X, Y));
function worldTf(g) {
  const d = V.dpr, s = V.s;
  if (V.portrait) g.setTransform(0, -s * d, -s * d, 0, V.cx * d, V.cy * d);
  else g.setTransform(s * d, 0, 0, -s * d, V.cx * d, V.cy * d);
}
const toScreen = (x, y) => V.portrait ? [V.cx - V.s * y, V.cy - V.s * x] : [V.cx + V.s * x, V.cy - V.s * y];
const toWorld = (X, Y) => V.portrait ? [(V.cy - Y) / V.s, (V.cx - X) / V.s] : [(X - V.cx) / V.s, (V.cy - Y) / V.s];
const vecScreen = (x, y) => V.portrait ? [-y, -x] : [x, -y];

function rrect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
function arcPts(j) {
  if (j.r <= 0) return [j.A.slice(), j.B.slice()];
  const a0 = Math.atan2(j.A[1] - j.C[1], j.A[0] - j.C[0]), a1 = Math.atan2(j.B[1] - j.C[1], j.B[0] - j.C[0]);
  let da = a1 - a0;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  const pts = [];
  for (let i = 0; i <= 12; i++) { const a = a0 + da * i / 12; pts.push([j.C[0] + j.r * Math.cos(a), j.C[1] + j.r * Math.sin(a)]); }
  return pts;
}
function corridor(pk) {
  const [j0, j1] = pk.jaws, p = new Path2D();
  const a = arcPts(j0);
  p.moveTo(a[0][0], a[0][1]);
  for (const q of a) p.lineTo(q[0], q[1]);
  p.lineTo(j0.E[0], j0.E[1]); p.lineTo(j1.E[0], j1.E[1]);
  for (const q of arcPts(j1).reverse()) p.lineTo(q[0], q[1]);
  p.closePath();
  return p;
}

function piecePath(pc, cd) {
  const out = (j) => {
    const fn = j.f[0] * pc.n[0] + j.f[1] * pc.n[1];
    const t = (-cd - ((j.B[0] - j.A[0]) * pc.n[0] + (j.B[1] - j.A[1]) * pc.n[1])) / (Math.abs(fn) < 1e-3 ? -1e-3 : fn);
    return [j.B[0] + j.f[0] * t, j.B[1] + j.f[1] * t];
  };
  const inner = arcPts(pc.j1).reverse().concat(arcPts(pc.j2));
  const p = new Path2D();
  inner.forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]));
  const F2 = out(pc.j2), F1 = out(pc.j1);
  p.lineTo(F2[0], F2[1]); p.lineTo(F1[0], F1[1]); p.closePath();
  return { path: p, inner, F1, F2 };
}

// Сукно: мелкий шум в пикселях экрана — ворс одинаково мелкий на любом масштабе
let clothNoise = null;
function noiseTile() {
  if (clothNoise) return clothNoise;
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n), rnd = Ph.mulberry32(20261207);
  for (let i = 0; i < n * n; i++) {
    const v = rnd(), k = i * 4, a = Math.abs(v - 0.5) * 2;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v > 0.5 ? 255 : 0;
    img.data[k + 3] = Math.round(a * a * 30);
  }
  g.putImageData(img, 0, 0);
  return (clothNoise = c);
}
// шум поверх уже заданной обрезки
function clothGrain(g) {
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = g.createPattern(noiseTile(), 'repeat'); g.fillRect(0, 0, layer.width, layer.height);
  g.restore();
}
// Брус: волокна вдоль борта и лак. a0 — край у резины, a1 — наружный край; s0..s1 — вдоль бруса
function woodRail(g, poly, horiz, a0, a1, s0, s1, rnd) {
  const px = 1 / V.s;
  g.save(); g.clip(poly);
  for (let i = 0; i < 44; i++) {
    const c0 = a0 + (a1 - a0) * (i + rnd()) / 44;
    const amp = 0.0012 + rnd() * 0.0035, f1 = 1.5 + rnd() * 5, f2 = 8 + rnd() * 18, p1 = rnd() * 6.283, p2 = rnd() * 6.283;
    g.beginPath();
    for (let q = s0, k = 0; q <= s1 + 0.02; q += 0.02, k++) {
      const c = c0 + amp * Math.sin(q * f1 + p1) + amp * 0.35 * Math.sin(q * f2 + p2);
      if (k) g.lineTo(horiz ? q : c, horiz ? c : q); else g.moveTo(horiz ? q : c, horiz ? c : q);
    }
    const dark = rnd() < 0.72;
    g.strokeStyle = dark ? 'rgba(28,11,4,' + (0.12 + rnd() * 0.22).toFixed(3) + ')' : 'rgba(255,214,168,' + (0.035 + rnd() * 0.06).toFixed(3) + ')';
    g.lineWidth = (0.5 + rnd() * 1.7) * px; g.stroke();
  }
  // лак: светлая полоса от ламп посередине бруса, темнее у резины и у наружного края
  const lg = horiz ? g.createLinearGradient(0, a0, 0, a1) : g.createLinearGradient(a0, 0, a1, 0);
  lg.addColorStop(0, 'rgba(0,0,0,.5)'); lg.addColorStop(0.1, 'rgba(0,0,0,.12)'); lg.addColorStop(0.45, 'rgba(255,226,186,.12)');
  lg.addColorStop(0.62, 'rgba(255,226,186,.03)'); lg.addColorStop(0.9, 'rgba(0,0,0,.08)'); lg.addColorStop(1, 'rgba(0,0,0,.4)');
  g.fillStyle = lg;
  if (horiz) g.fillRect(s0, Math.min(a0, a1), s1 - s0, Math.abs(a1 - a0)); else g.fillRect(Math.min(a0, a1), s0, Math.abs(a1 - a0), s1 - s0);
  g.restore();
}

function drawLayer() {
  const g = lctx, T = S.sim.T, P = S.sim.P, L = T.L, W = T.W, cd = T.cushionDepth, rw = T.railWidth, px = 1 / V.s;
  const rnd = Ph.mulberry32(77);
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, layer.width, layer.height);
  worldTf(g);
  const ox = L / 2 + cd + rw, oy = W / 2 + cd + rw, ix = L / 2 + cd, iy = W / 2 + cd;
  // тень стола на полу
  g.save(); g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 28 * V.dpr; g.shadowOffsetY = 6 * V.dpr;
  rrect(g, -ox, -oy, 2 * ox, 2 * oy, 0.07); g.fillStyle = '#3a1f10'; g.fill(); g.restore();
  // брус: орех, волокна вдоль бортов, на углах косые стыки
  const base = g.createLinearGradient(-ox, -oy, ox, oy);
  base.addColorStop(0, '#4f2914'); base.addColorStop(0.5, '#5e321a'); base.addColorStop(1, '#4a2612');
  rrect(g, -ox, -oy, 2 * ox, 2 * oy, 0.07); g.fillStyle = base; g.fill();
  g.save(); rrect(g, -ox, -oy, 2 * ox, 2 * oy, 0.07); g.clip();
  const quad = (pts) => { const q = new Path2D(); pts.forEach((v, i) => i ? q.lineTo(v[0], v[1]) : q.moveTo(v[0], v[1])); q.closePath(); return q; };
  woodRail(g, quad([[-ox, oy], [ox, oy], [ix, iy], [-ix, iy]]), true, iy, oy, -ox, ox, rnd);
  woodRail(g, quad([[-ox, -oy], [ox, -oy], [ix, -iy], [-ix, -iy]]), true, -iy, -oy, -ox, ox, rnd);
  woodRail(g, quad([[-ox, -oy], [-ox, oy], [-ix, iy], [-ix, -iy]]), false, -ix, -ox, -oy, oy, rnd);
  woodRail(g, quad([[ox, -oy], [ox, oy], [ix, iy], [ix, -iy]]), false, ix, ox, -oy, oy, rnd);
  g.strokeStyle = 'rgba(20,8,3,.55)'; g.lineWidth = 1.2 * px;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) { g.beginPath(); g.moveTo(sx * ix, sy * iy); g.lineTo(sx * ox, sy * oy); g.stroke(); }
  g.restore();
  // фаска по наружному краю
  rrect(g, -ox, -oy, 2 * ox, 2 * oy, 0.07); g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 1.5 * px; g.stroke();
  rrect(g, -ox + 0.006, -oy + 0.006, 2 * (ox - 0.006), 2 * (oy - 0.006), 0.064); g.strokeStyle = 'rgba(255,222,184,.16)'; g.lineWidth = px; g.stroke();
  // под резиной
  g.fillStyle = '#1a0f08'; g.fillRect(-ix - 0.004, -iy - 0.004, 2 * ix + 0.008, 2 * iy + 0.008);
  const holes = T.pockets.map(pk => {
    const rho = (pk.kind === 'corner' ? P.cornerMouth : P.sideMouth) / 2 + 0.007;
    return { pk, ro: rho + 0.012, c: [pk.K[0] + pk.d[0] * (pk.fall + rho), pk.K[1] + pk.d[1] * (pk.fall + rho)] };
  });
  // кожаный обод лузы с тонкой латунной кромкой
  for (const h of holes) {
    const r1 = h.ro + 0.022, lg = g.createRadialGradient(h.c[0], h.c[1], h.ro, h.c[0], h.c[1], r1);
    lg.addColorStop(0, '#0f0704'); lg.addColorStop(0.45, '#3d2416'); lg.addColorStop(0.72, '#2a170c'); lg.addColorStop(1, '#140a05');
    g.beginPath(); g.arc(h.c[0], h.c[1], r1, 0, 2 * Math.PI); g.fillStyle = lg; g.fill();
    g.strokeStyle = 'rgba(222,190,128,.5)'; g.lineWidth = 1.3 * px; g.stroke();
  }
  // сукно: под лампами светлее, у бортов полумрак и тень от резины, ворс мелким шумом
  const cg = g.createRadialGradient(0, 0, 0.05, 0, 0, L * 0.62);
  cg.addColorStop(0, '#11865b'); cg.addColorStop(0.6, '#0e7550'); cg.addColorStop(1, '#0a5d3e');
  g.fillStyle = cg; g.fillRect(-L / 2, -W / 2, L, W);
  g.save(); g.beginPath(); g.rect(-L / 2, -W / 2, L, W); g.clip();
  for (const lx of [-L / 3, 0, L / 3]) {
    const lamp = g.createRadialGradient(lx, 0, 0, lx, 0, 0.8);
    lamp.addColorStop(0, 'rgba(255,248,215,.1)'); lamp.addColorStop(1, 'rgba(255,248,215,0)');
    g.fillStyle = lamp; g.fillRect(lx - 0.8, -W / 2, 1.6, W);
  }
  const shade = (d, a) => {
    for (const [x0, y0, x1, y1, r] of [
      [0, W / 2, 0, W / 2 - d, [-L / 2, W / 2 - d, L, d]], [0, -W / 2, 0, -W / 2 + d, [-L / 2, -W / 2, L, d]],
      [L / 2, 0, L / 2 - d, 0, [L / 2 - d, -W / 2, d, W]], [-L / 2, 0, -L / 2 + d, 0, [-L / 2, -W / 2, d, W]]]) {
      const e = g.createLinearGradient(x0, y0, x1, y1);
      e.addColorStop(0, 'rgba(0,0,0,' + a + ')'); e.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = e; g.fillRect(r[0], r[1], r[2], r[3]);
    }
  };
  shade(0.24, 0.16); shade(0.03, 0.26);
  clothGrain(g);
  g.restore();
  for (const h of holes) {
    g.save();
    g.translate(h.pk.K[0], h.pk.K[1]); g.rotate(Math.atan2(h.pk.d[1], h.pk.d[0]));
    g.beginPath(); g.rect(h.pk.fall - 0.3, -0.3, 0.3, 0.6); g.clip();
    g.setTransform(1, 0, 0, 1, 0, 0); worldTf(g);
    g.fillStyle = '#0c6a47'; g.fill(corridor(h.pk));
    g.restore();
  }
  for (const h of holes) {
    g.save();
    g.translate(h.pk.K[0], h.pk.K[1]); g.rotate(Math.atan2(h.pk.d[1], h.pk.d[0]));
    g.beginPath(); g.rect(h.pk.fall, -0.3, 0.6, 0.6); g.clip();
    g.setTransform(1, 0, 0, 1, 0, 0); worldTf(g);
    const hg = g.createRadialGradient(h.c[0], h.c[1], 0, h.c[0], h.c[1], h.ro);
    hg.addColorStop(0, '#000'); hg.addColorStop(0.75, '#070403'); hg.addColorStop(1, '#24150b');
    g.fillStyle = hg; g.beginPath(); g.arc(h.c[0], h.c[1], h.ro, 0, 2 * Math.PI); g.fill();
    // сетка в лузе
    g.beginPath(); g.arc(h.c[0], h.c[1], h.ro * 0.9, 0, 2 * Math.PI); g.clip();
    g.beginPath();
    for (let t = -2 * h.ro; t <= 2 * h.ro; t += 0.011) {
      g.moveTo(h.c[0] + t - h.ro, h.c[1] - h.ro); g.lineTo(h.c[0] + t + h.ro, h.c[1] + h.ro);
      g.moveTo(h.c[0] + t + h.ro, h.c[1] - h.ro); g.lineTo(h.c[0] + t - h.ro, h.c[1] + h.ro);
    }
    g.strokeStyle = 'rgba(235,225,205,.07)'; g.lineWidth = px; g.stroke();
    g.restore();
  }
  // резина под сукном: светлый носик, к брусу темнее
  for (const pc of T.pieces) {
    const pp = piecePath(pc, cd);
    const ng = g.createLinearGradient(pc.j1.A[0], pc.j1.A[1], pc.j1.A[0] - pc.n[0] * cd, pc.j1.A[1] - pc.n[1] * cd);
    ng.addColorStop(0, '#12895a'); ng.addColorStop(0.35, '#0d7049'); ng.addColorStop(1, '#08503a');
    g.fillStyle = ng; g.fill(pp.path);
    g.save(); g.clip(pp.path); clothGrain(g); g.restore();
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 1.4 * px; g.stroke(pp.path);
    g.beginPath(); pp.inner.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]));
    g.strokeStyle = 'rgba(205,255,228,.32)'; g.lineWidth = 1.5 * px; g.stroke();
  }
  // линия дома; точек на сукне нет — так решил чемпион
  g.strokeStyle = 'rgba(255,255,255,.13)'; g.lineWidth = px;
  g.beginPath(); g.moveTo(-L / 4, -W / 2); g.lineTo(-L / 4, W / 2); g.stroke();
  // марки — перламутровые ромбы на брусе
  const sl = Math.max(0.012, 4.5 * px), sw = sl * 0.55;
  const sight = (x, y, horiz) => {
    const u = horiz ? [sl, 0] : [0, sl], v = horiz ? [0, sw] : [sw, 0];
    g.beginPath(); g.moveTo(x - u[0], y - u[1]); g.lineTo(x + v[0], y + v[1]); g.lineTo(x + u[0], y + u[1]); g.lineTo(x - v[0], y - v[1]); g.closePath();
    const pg = g.createLinearGradient(x - u[0] - v[0], y - u[1] - v[1], x + u[0] + v[0], y + u[1] + v[1]);
    pg.addColorStop(0, '#fbf7ee'); pg.addColorStop(0.5, '#d8d1c4'); pg.addColorStop(1, '#f3eee4');
    g.fillStyle = pg; g.fill(); g.strokeStyle = 'rgba(40,20,8,.6)'; g.lineWidth = px; g.stroke();
  };
  const yr = W / 2 + cd + rw * 0.5, xr = L / 2 + cd + rw * 0.5;
  for (const k of [-3, -2, -1, 1, 2, 3]) for (const sy of [-1, 1]) sight(k * L / 8, sy * yr, true);
  for (const k of [-1, 0, 1]) for (const sx of [-1, 1]) sight(sx * xr, k * W / 4, false);
}

// ---------- прицел ----------
function castRay(b, ang) {
  const sim = S.sim, R = sim.R, Dc = sim.T.Dc, ux = Math.cos(ang), uy = Math.sin(ang);
  let best = 4, hit = null;
  for (const o of sim.balls) {
    if (!o.on || o === b) continue;
    const dx = o.p[0] - b.p[0], dy = o.p[1] - b.p[1], pr = dx * ux + dy * uy;
    if (pr <= 0) continue;
    const pp = dx * dx + dy * dy - pr * pr;
    if (pp >= 4 * R * R) continue;
    const t = pr - Math.sqrt(4 * R * R - pp);
    if (t < best) { best = Math.max(0, t); hit = { type: 'ball', o }; }
  }
  for (const s of sim.T.segs) {
    const vn = ux * s.n[0] + uy * s.n[1];
    if (vn >= -1e-9) continue;
    const dist = (b.p[0] - s.a[0]) * s.n[0] + (b.p[1] - s.a[1]) * s.n[1] - Dc;
    if (dist < -0.001) continue;
    const t = Math.max(0, dist) / -vn;
    if (t >= best) continue;
    const lam = (b.p[0] + ux * t - s.a[0]) * s.d[0] + (b.p[1] + uy * t - s.a[1]) * s.d[1];
    if (lam < 0 || lam > s.len) continue;
    best = t; hit = { type: 'cushion', n: s.n };
  }
  for (const c of sim.T.arcs) {
    const rr = c.r + Dc, dx = b.p[0] - c.c[0], dy = b.p[1] - c.c[1], dv = dx * ux + dy * uy;
    if (dv >= 0) continue;
    const dd = dx * dx + dy * dy - rr * rr;
    if (dd < 0) continue;
    const disc = dv * dv - dd;
    if (disc < 0) continue;
    const t = -dv - Math.sqrt(disc);
    if (t < best) { best = t; hit = { type: 'cushion', n: unit(b.p[0] + ux * t - c.c[0], b.p[1] + uy * t - c.c[1]) }; }
  }
  return { t: best, hit, g: [b.p[0] + ux * best, b.p[1] + uy * best], u: [ux, uy] };
}

// Прицел: сплошные белые линии на тёмной подложке (видны на любом сукне): до «призрака» — места,
// где биток коснётся прицельного, дальше короткие пути прицельного и своего (битка с учётом винта).
function strokeAim(path, color, width, dash) {
  const px = 1 / V.s;
  ctx.setLineDash(dash ? dash.map(d => d * px) : []);
  ctx.strokeStyle = 'rgba(0,0,0,.42)'; ctx.lineWidth = (width + 2.4) * px; ctx.stroke(path);
  ctx.strokeStyle = color; ctx.lineWidth = width * px; ctx.stroke(path);
  ctx.setLineDash([]);
}
function ghostBall(g) {
  const R = S.sim.R, px = 1 / V.s;
  ctx.beginPath(); ctx.arc(g[0], g[1], R, 0, 2 * Math.PI);
  ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 3.6 * px; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.6 * px; ctx.stroke();
}
// ломаная pts от индекса from до to, не длиннее len
function polyPath(pts, from, to, len) {
  const p = new Path2D(); p.moveTo(pts[from][0], pts[from][1]);
  let left = len;
  for (let k = from + 1; k <= to && left > 0; k++) {
    const dx = pts[k][0] - pts[k - 1][0], dy = pts[k][1] - pts[k - 1][1], d = Math.hypot(dx, dy);
    if (d < 1e-9) continue;
    if (d >= left) { const f = left / d; p.lineTo(pts[k - 1][0] + dx * f, pts[k - 1][1] + dy * f); break; }
    p.lineTo(pts[k][0], pts[k][1]); left -= d;
  }
  return p;
}
function segPath(a, b) { const p = new Path2D(); p.moveTo(a[0], a[1]); p.lineTo(b[0], b[1]); return p; }

// Линии по физике: начало настоящего пути битка и прицельного при выбранных силе, винте и подъёме кия.
// Короткие (длина из панели), без отметок лузы и остановки — иначе игра становится слишком лёгкой.
function drawPrediction(b, pr) {
  const R = S.sim.R, L = S.params.aimLen;
  worldTf(ctx); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const end = pr.cb.length - 1, mi = pr.markIdx >= 0 ? pr.markIdx : end;
  let k0 = 0;
  while (k0 < mi && Math.hypot(pr.cb[k0][0] - b.p[0], pr.cb[k0][1] - b.p[1]) < R) k0++;
  const main = k0 < mi ? polyPath(pr.cb, k0, mi, Infinity) : segPath([b.p[0] + Math.cos(S.aim) * R, b.p[1] + Math.sin(S.aim) * R], pr.cb[mi]);
  strokeAim(main, 'rgba(255,255,255,.93)', 2);
  if (pr.contact) {
    ghostBall(pr.contact);
    if (pr.obPath && pr.obPath.length > 1) strokeAim(polyPath(pr.obPath, 0, pr.obPath.length - 1, L), 'rgba(255,255,255,.96)', 2.4);
    if (end > mi) strokeAim(polyPath(pr.cb, mi, end, L), 'rgba(255,255,255,.92)', 2);
  } else if (end > mi) strokeAim(polyPath(pr.cb, mi, end, L), 'rgba(255,255,255,.92)', 2);
}

function drawAim(b) {
  const R = S.sim.R, L = S.params.aimLen;
  const pr = prediction();
  if (pr) { drawPrediction(b, pr); return; }
  const ray = castRay(b, S.aim);
  worldTf(ctx); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  strokeAim(segPath([b.p[0] + ray.u[0] * R, b.p[1] + ray.u[1] * R], ray.g), 'rgba(255,255,255,.93)', 2);
  if (!ray.hit) return;
  const g = ray.g;
  ghostBall(g);
  if (S.aids === 'off') return;
  if (ray.hit.type === 'ball') {
    const o = ray.hit.o, n = unit(o.p[0] - g[0], o.p[1] - g[1]);
    strokeAim(segPath([o.p[0] + n[0] * R, o.p[1] + n[1] * R], [o.p[0] + n[0] * L, o.p[1] + n[1] * L]), 'rgba(255,255,255,.96)', 2.4);
    const dp = ray.u[0] * n[0] + ray.u[1] * n[1], tg = [ray.u[0] - dp * n[0], ray.u[1] - dp * n[1]], tl = Math.hypot(tg[0], tg[1]);
    if (tl > 0.02) strokeAim(segPath(g, [g[0] + tg[0] / tl * L, g[1] + tg[1] / tl * L]), 'rgba(255,255,255,.92)', 2);
  } else {
    const n = ray.hit.n, dp = ray.u[0] * n[0] + ray.u[1] * n[1], rf = [ray.u[0] - 2 * dp * n[0], ray.u[1] - 2 * dp * n[1]];
    strokeAim(segPath(g, [g[0] + rf[0] * L, g[1] + rf[1] * L]), 'rgba(255,255,255,.92)', 2);
  }
}

function drawCue(b) {
  const R = S.sim.R, px = 1 / V.s, u = [Math.cos(S.aim), Math.sin(S.aim)], side = [u[1], -u[0]];
  const pull = 0.012 + S.power * 0.17, off = S.spin[0] * R;
  const tip = [b.p[0] - u[0] * (R + pull) + side[0] * off, b.p[1] - u[1] * (R + pull) + side[1] * off];
  worldTf(ctx);
  ctx.save(); ctx.translate(tip[0], tip[1]); ctx.rotate(Math.atan2(-u[1], -u[0]));
  const len = 1.45, poly = (pts) => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); };
  ctx.save(); ctx.translate(0.012, -0.012); poly([[0, -0.006], [len, -0.015], [len, 0.015], [0, 0.006]]); ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fill(); ctx.restore();
  const sg = ctx.createLinearGradient(0, -0.015, 0, 0.015);
  sg.addColorStop(0, '#9c7a4c'); sg.addColorStop(0.45, '#f3e2bd'); sg.addColorStop(1, '#a5835a');
  poly([[0.02, -0.0058], [0.98, -0.0098], [0.98, 0.0098], [0.02, 0.0058]]); ctx.fillStyle = sg; ctx.fill();
  const bg = ctx.createLinearGradient(0, -0.015, 0, 0.015);
  bg.addColorStop(0, '#1f0f08'); bg.addColorStop(0.45, '#6b3820'); bg.addColorStop(1, '#22110a');
  poly([[0.98, -0.0098], [len, -0.0148], [len, 0.0148], [0.98, 0.0098]]); ctx.fillStyle = bg; ctx.fill();
  ctx.fillStyle = '#d8c08a'; ctx.fillRect(1.02, -0.0103, 0.006, 0.0206); ctx.fillRect(1.36, -0.0142, 0.006, 0.0284);
  ctx.fillStyle = '#f4efe6'; poly([[0.004, -0.0056], [0.02, -0.0058], [0.02, 0.0058], [0.004, 0.0056]]); ctx.fill();
  ctx.fillStyle = '#3f6fbf'; poly([[0, -0.0054], [0.004, -0.0056], [0.004, 0.0056], [0, 0.0054]]); ctx.fill();
  ctx.restore();
  void px;
}

// Те же линии прицела, но точками — для 3D (логика как в drawPrediction и drawAim)
function polyPts(pts, from, to, len) {
  const out = [[pts[from][0], pts[from][1]]];
  let left = len;
  for (let k = from + 1; k <= to && left > 0; k++) {
    const dx = pts[k][0] - pts[k - 1][0], dy = pts[k][1] - pts[k - 1][1], d = Math.hypot(dx, dy);
    if (d < 1e-9) continue;
    if (d >= left) { const f = left / d; out.push([pts[k - 1][0] + dx * f, pts[k - 1][1] + dy * f]); break; }
    out.push([pts[k][0], pts[k][1]]); left -= d;
  }
  return out;
}
function aimPolys(b) {
  const R = S.sim.R, L = S.params.aimLen, lines = [];
  const pr = prediction();
  if (pr) {
    const end = pr.cb.length - 1, mi = pr.markIdx >= 0 ? pr.markIdx : end;
    let k0 = 0;
    while (k0 < mi && Math.hypot(pr.cb[k0][0] - b.p[0], pr.cb[k0][1] - b.p[1]) < R) k0++;
    lines.push({ pts: k0 < mi ? polyPts(pr.cb, k0, mi, Infinity) : [[b.p[0] + Math.cos(S.aim) * R, b.p[1] + Math.sin(S.aim) * R], pr.cb[mi]], w: 2 });
    if (pr.contact && pr.obPath && pr.obPath.length > 1) lines.push({ pts: polyPts(pr.obPath, 0, pr.obPath.length - 1, L), w: 2.4 });
    if (end > mi) lines.push({ pts: polyPts(pr.cb, mi, end, L), w: 2 });
    return { lines, ghost: pr.contact || null };
  }
  const ray = castRay(b, S.aim);
  lines.push({ pts: [[b.p[0] + ray.u[0] * R, b.p[1] + ray.u[1] * R], ray.g], w: 2 });
  if (!ray.hit) return { lines, ghost: null };
  const g = ray.g;
  if (S.aids === 'off') return { lines, ghost: g };
  if (ray.hit.type === 'ball') {
    const o = ray.hit.o, n = unit(o.p[0] - g[0], o.p[1] - g[1]);
    lines.push({ pts: [[o.p[0] + n[0] * R, o.p[1] + n[1] * R], [o.p[0] + n[0] * L, o.p[1] + n[1] * L]], w: 2.4 });
    const dp = ray.u[0] * n[0] + ray.u[1] * n[1], tg = [ray.u[0] - dp * n[0], ray.u[1] - dp * n[1]], tl = Math.hypot(tg[0], tg[1]);
    if (tl > 0.02) lines.push({ pts: [g, [g[0] + tg[0] / tl * L, g[1] + tg[1] / tl * L]], w: 2 });
  } else {
    const n = ray.hit.n, dp = ray.u[0] * n[0] + ray.u[1] * n[1], rf = [ray.u[0] - 2 * dp * n[0], ray.u[1] - 2 * dp * n[1]];
    lines.push({ pts: [g, [g[0] + rf[0] * L, g[1] + rf[1] * L]], w: 2 });
  }
  return { lines, ghost: g };
}

// ---------- шары ----------
const AX6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
function decal(b, axis, X, Y, r, draw) {
  const d = Ph.quatRotate(b.q, axis);
  if (d[2] < 0.06) return;
  const [sx, sy] = vecScreen(d[0], d[1]);
  ctx.save(); ctx.translate(X + sx * r, Y + sy * r);
  const ra = Math.atan2(sy, sx);
  ctx.rotate(ra); ctx.scale(Math.max(0.06, d[2]), 1); ctx.rotate(-ra);
  draw(d);
  ctx.restore();
}
function drawBallAt(b, X, Y, r, alpha) {
  ctx.globalAlpha = alpha;
  const red = b.num === 0;
  const gr = ctx.createRadialGradient(X - r * 0.35, Y - r * 0.4, r * 0.08, X, Y, r * 1.02);
  if (red) { gr.addColorStop(0, '#ef7383'); gr.addColorStop(0.38, '#b31f37'); gr.addColorStop(1, '#480a13'); }
  else { gr.addColorStop(0, '#fffdf6'); gr.addColorStop(0.5, '#efe5cf'); gr.addColorStop(1, '#a3957b'); }
  ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(X, Y, r, 0, 2 * Math.PI); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.arc(X, Y, r * 0.97, 0, 2 * Math.PI); ctx.clip();
  if (red) {
    for (const ax of AX6) decal(b, ax, X, Y, r, () => { ctx.beginPath(); ctx.arc(0, 0, r * 0.17, 0, 2 * Math.PI); ctx.fillStyle = 'rgba(255,240,230,.92)'; ctx.fill(); });
  } else {
    for (const s of [1, -1]) decal(b, [0, 0, s], X, Y, r, () => {
      const up = Ph.quatRotate(b.q, [0, s, 0]), [ux, uy] = vecScreen(up[0], up[1]);
      ctx.rotate(Math.atan2(uy, ux) + Math.PI / 2);
      ctx.fillStyle = '#21160f'; ctx.font = '700 ' + (r * (b.num > 9 ? 0.82 : 0.95)).toFixed(1) + 'px "Golos Text",system-ui,sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(b.num), 0, r * 0.05);
      if (b.num === 6 || b.num === 9) ctx.fillRect(-r * 0.22, r * 0.42, r * 0.44, r * 0.08);
    });
  }
  ctx.restore();
  const sg = ctx.createRadialGradient(X - r * 0.38, Y - r * 0.42, 0, X - r * 0.38, Y - r * 0.42, r * 0.5);
  sg.addColorStop(0, 'rgba(255,255,255,.85)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(X, Y, r, 0, 2 * Math.PI); ctx.fill();
  ctx.globalAlpha = 1;
}

/** Кадр партии в 3D; 2D-холст поверх остаётся прозрачным и только принимает касания */
function render3d() {
  const sim = S.sim, selB = sim.balls[S.sel];
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  const idle = !S.moving && !S.place && selB && selB.on && showAim();
  if (!S.moving && selB && selB.on && refreshZone()) { drawSpin(); statusLine(); }
  const al = idle ? aimPolys(selB) : { lines: [], ghost: null };
  const more = v3.render({
    moving: S.moving, aimBall: idle ? S.sel : -1, aim: S.aim, power: S.power, spin: S.spin,
    elev: S.zone ? S.zone.elevDeg : S.sim.P.cueElev, lines: al.lines, ghost: al.ghost,
    ring: !S.moving && selB && selB.on && showAim() ? S.sel : -1,
    kitchen: !!(G.match && G.match.phase === 'break' && !S.moving),
    penalty: !!(G.match && G.match.phase === 'penalty'),
    stroke: S.stroke,
  }, performance.now());
  if (more) S.dirty = true;
}

function render() {
  if (use3d()) { render3d(); return; }
  const sim = S.sim, R = sim.R, r = R * V.s;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(layer, 0, 0);
  if (S.trails && !G.match && S.trail.length) {
    worldTf(ctx); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const cue = S.last ? S.last.sel : -1;
    S.trail.forEach((pts, i) => {
      if (pts.length < 2) return;
      ctx.strokeStyle = i === cue ? 'rgba(255,212,150,.8)' : 'rgba(255,255,255,.33)';
      ctx.lineWidth = (i === cue ? 2 : 1.4) / V.s;
      ctx.beginPath(); pts.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke();
    });
  }
  const selB = sim.balls[S.sel];
  const idle = !S.moving && !S.place && selB && selB.on && showAim();
  if (!S.moving && selB && selB.on && refreshZone()) { drawSpin(); statusLine(); }
  if (G.match && G.match.phase === 'break' && !S.moving) drawKitchen();
  if (idle) drawAim(selB);
  ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
  const now = performance.now();
  S.pots = S.pots.filter(p => now - p.t0 < p.dur);
  for (const p of S.pots) {
    const b = sim.balls[p.id], pk = sim.T.pockets[p.pocket], k = (now - p.t0) / p.dur;
    const [X, Y] = toScreen(b.p[0] + pk.d[0] * 0.05 * k, b.p[1] + pk.d[1] * 0.05 * k);
    drawBallAt(b, X, Y, r * (1 - 0.35 * k), 1 - k);
  }
  for (const b of sim.balls) {
    if (!b.on) continue;
    const [X, Y] = toScreen(b.p[0], b.p[1]);
    const sh = ctx.createRadialGradient(X + r * 0.25, Y + r * 0.3, r * 0.3, X + r * 0.25, Y + r * 0.3, r * 1.25);
    sh.addColorStop(0, 'rgba(0,0,0,.45)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(X + r * 0.25, Y + r * 0.3, r * 1.25, 0, 2 * Math.PI); ctx.fill();
  }
  for (const b of sim.balls) if (b.on) { const [X, Y] = toScreen(b.p[0], b.p[1]); drawBallAt(b, X, Y, r, 1); }
  if (G.match && G.match.phase === 'penalty') {
    ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(239,230,214,.8)'; ctx.lineWidth = 1.5;
    for (const b of sim.balls) if (b.on) { const [X, Y] = toScreen(b.p[0], b.p[1]); ctx.beginPath(); ctx.arc(X, Y, r * 1.45 + 2, 0, 2 * Math.PI); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  if (!S.moving && selB && selB.on && showAim()) {
    const [X, Y] = toScreen(selB.p[0], selB.p[1]);
    ctx.beginPath(); ctx.arc(X, Y, r * 1.45 + 2, 0, 2 * Math.PI);
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = 'rgba(233,196,106,.95)'; ctx.lineWidth = 2; ctx.stroke();
  }
  if (idle) drawCue(selB);
}

// ---------- удар ----------
function ballSpeed(power) { return S.sim.ballSpeedFor(power); }
function shotRisk() {
  const b = S.sim.balls[S.sel];
  if (!b || !b.on) return { elev: S.sim.P.cueElev, risk: 0, blocker: null };
  const e = S.sim.cueElevation(S.sel, S.aim, S.spin[0], S.spin[1]);
  const risk = S.params.miscues && !G.match ? Ph.miscueRisk(Math.hypot(S.spin[0], S.spin[1]), S.power, e.elevDeg) : 0;
  return { elev: e.elevDeg, risk, blocker: e.blocker };
}
function blockerName(w) { return w === 'rail' ? 'борт' : w === null || w === undefined ? '' : w === 0 ? 'биток' : 'шар ' + w; }
function shoot() {
  if (S.moving) { S.ff = true; return; }
  if (!canShoot()) return;
  if (G.match && G.match.phase === 'break') S.sel = G.match.breakBall;
  Snd.init();
  const b = S.sim.balls[S.sel];
  if (!b || !b.on) return;
  refreshZone();
  S.pre = S.sim.snapshot();
  const r = shotRisk(), rnd = Ph.mulberry32((S.seed = (S.seed * 48271) % 2147483647));
  let miscue = null;
  if (rnd() < r.risk) miscue = Ph.miscueOutcome(S.spin[0], S.spin[1], rnd);
  S.last = { sel: S.sel, aim: S.aim, power: S.power, spin: S.spin.slice(), elev: r.elev, risk: r.risk, miscue };
  startShot();
}
function startShot() {
  const L = S.last;
  S.trail = S.sim.balls.map(b => b.on ? [[b.p[0], b.p[1]]] : []);
  S.trailT = S.sim.time; S.potted = [];
  G.rec = G.match ? new Game.ShotRecorder(S.sim, L.sel) : null;
  const cb = S.sim.balls[L.sel], now = performance.now();
  // в 3D кий сначала доходит до шара: физика стоит, пока не случится касание
  S.stroke = use3d() ? { t0: now, ball: L.sel, from: [cb.p[0], cb.p[1]], aim: L.aim, power: L.power, spin: L.spin.slice(), elev: L.elev } : null;
  S.hold = S.stroke ? now + 110 : 0;
  S.info = S.sim.strike(L.sel, L.aim, L.power, L.spin[0], L.spin[1], { elev: L.elev, miscue: L.miscue });
  S.moving = true; S.ff = false; S.acc = 0; S.hint = false; S.note = '';
  updateUI();
}
function replay() {
  if (!S.pre || !S.last) return;
  Snd.init();
  S.sim.restore(S.pre);
  S.sel = S.last.sel; S.aim = S.last.aim; S.power = S.last.power; S.spin = S.last.spin.slice();
  startShot();
}
function undo() {
  if (!S.pre) return;
  S.moving = false; S.sim.restore(S.pre);
  S.sel = S.last.sel; S.aim = S.last.aim; S.power = S.last.power; S.spin = S.last.spin.slice();
  S.trail = []; S.pots = []; S.potted = []; S.info = null;
  updateUI();
}
function recordTrail() {
  S.trailT = S.sim.time;
  S.sim.balls.forEach((b, i) => {
    if (!b.on || !S.trail[i]) return;
    const t = S.trail[i], l = t[t.length - 1];
    if (!l || Math.hypot(b.p[0] - l[0], b.p[1] - l[1]) > 0.003) t.push([b.p[0], b.p[1]]);
  });
}
function drainEvents() {
  const ev = S.sim.events; S.sim.events = [];
  let n = 0;
  for (const e of ev) {
    if (e.type === 'pocket') {
      S.potted.push({ num: S.sim.balls[e.i].num, pocket: e.pocket });
      S.pots.push({ id: e.i, pocket: e.pocket, t0: performance.now(), dur: S.slow ? 1200 : 320 });
    }
    if (!S.sound || (e.type !== 'pocket' && e.type !== 'cue' && e.speed < 0.02) || n++ > 8) continue;
    if (e.type === 'ball') Snd.ball(e.speed);
    else if (e.type === 'cushion') Snd.cushion(e.speed, e.jaw);
    else if (e.type === 'pocket') Snd.pocket(e.speed);
    else if (e.type === 'cue') { if (e.miscue) Snd.miscue(); else Snd.cue(e.speed); }
  }
}
function endShot() {
  S.moving = false; S.ff = false; S.stroke = null; S.hold = 0;
  S.sim.settle(); recordTrail();
  if (G.match && G.rec) {
    const v = G.match.afterShot(S.sim, G.rec.finish());
    G.rec = null; S.pots = []; S.note = v.text;
    prepareTurn(); renderGame(); updateUI();
    return;
  }
  const b = S.sim.balls[S.sel];
  if (!b || !b.on) {
    const red = S.sim.balls.find(x => x.on && x.num === 0), any = S.sim.balls.find(x => x.on);
    if (red || any) S.sel = (red || any).id;
  }
  updateUI();
}

let lastTs = 0;
function frame(ts) {
  const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000)); lastTs = ts;
  if (S.moving && S.hold && ts < S.hold) S.dirty = true;
  else if (S.moving) {
    S.hold = 0;
    S.acc += dt * (S.ff ? 8 : S.slow ? 0.2 : 1);
    let n = 0;
    while (S.acc >= Ph.DT && n < 800) {
      S.sim.advance(Ph.DT); S.acc -= Ph.DT; n++;
      if (G.rec) G.rec.capture(S.sim);
      if (S.sim.time - S.trailT >= 0.008) recordTrail();
    }
    if (n >= 800) S.acc = 0;
    drainEvents();
    if (!S.sim.isMoving()) endShot(); else statusLine();
    S.dirty = true;
  }
  if (S.pots.length) S.dirty = true;
  if (S.dirty) { S.dirty = false; render(); }
  requestAnimationFrame(frame);
}

// ---------- интерфейс ----------
const POCKET = ['угловая', 'угловая', 'угловая', 'угловая', 'средняя', 'средняя'];
function spinText(short) {
  const a = S.spin[0] * 34, b = S.spin[1] * 34, out = [];
  if (Math.abs(b) >= 0.5) out.push((b > 0 ? 'накат ' : 'оттяжка ') + Math.round(Math.abs(b)) + ' мм');
  if (Math.abs(a) >= 0.5) out.push((a > 0 ? 'правый винт ' : 'левый винт ') + Math.round(Math.abs(a)) + ' мм');
  if (!out.length) out.push('в центр');
  return out.join(short ? ', ' : '<br>');
}
function statusLine() {
  const sim = S.sim, b = sim.balls[S.sel];
  const who = !b ? '—' : b.num === 0 ? 'битком' : 'шаром ' + b.num;
  const v = ballSpeed(S.power), r = S.moving ? null : shotRisk();
  let warn = '';
  if (r && r.elev > S.sim.P.cueElev + 3) warn += ', кий поднят на ~' + Math.round(r.elev) + '°' + (r.blocker !== null ? ' (мешает ' + blockerName(r.blocker) + ')' : '');
  const z = S.zone;
  if (!S.moving && z && z.limited) warn += z.steep ? ', удар «с горы»: только верх шара' : ', низ шара закрыт' + (r && r.elev > S.sim.P.cueElev + 3 ? '' : ' (' + blockerName(z.blocker) + ')');
  if (r && r.risk >= 0.01) warn += ', <b class="risk">риск кикса ' + Math.round(r.risk * 100) + '&nbsp;%</b>';
  $('st1').innerHTML = 'Бьём <b>' + who + '</b>, сила <b>' + Math.round(S.power * 100) + '&nbsp;%</b>, шар <b>' + fmt(v, 2) + '&nbsp;м/с</b>, ' + spinText(true) + warn;
  let s2 = '';
  if (S.moving && S.last) {
    const cb = sim.balls[S.last.sel], st = sim.ballState(cb);
    s2 = cb.on ? 'Биток ' + (st === 1 ? 'скользит' : st === 2 ? 'катится' : 'стоит') + ', ' + fmt(Math.hypot(cb.v[0], cb.v[1]), 2) + ' м/с' : 'Биток в лузе';
  } else if (S.place) {
    s2 = 'Перетаскивайте шары. Унесите шар за борт, чтобы убрать его со стола.';
  } else if (S.note) {
    s2 = S.note;
  } else if (S.info) {
    s2 = (S.info.miscue ? 'Кикс! Наклейка соскользнула (риск был ' + Math.round(S.last.risk * 100) + ' %). ' : '') +
      'Последний удар: шар ' + fmt(S.info.ballSpeed, 2) + ' м/с' + (Math.abs(S.info.squirtDeg) > 0.05 ? ', снос от винта ' + fmt(Math.abs(S.info.squirtDeg), 2) + '°' : '') +
      (S.info.elevDeg > S.sim.P.cueElev + 3 ? ', кий ' + Math.round(S.info.elevDeg) + '°' : '') +
      (S.potted.length ? '. Забиты: ' + S.potted.map(p => (p.num === 0 ? 'биток' : p.num) + ' (' + POCKET[p.pocket] + ')').join(', ') : '. Ничего не забито');
  } else if (S.hint) {
    s2 = 'Тяните по столу — прицел. Тап по шару — бить этим шаром.';
  }
  $('st2').textContent = s2;
}
function drawPower() {
  const el = $('power'), vertical = el.clientHeight > el.clientWidth;
  const f = $('powerFill'), pc = (S.power * 100).toFixed(1) + '%';
  f.style.cssText = vertical
    ? 'left:0;right:0;bottom:0;top:auto;width:auto;height:' + pc + ';border-radius:0 0 11px 11px;background:linear-gradient(to top,#5c0f1a,#c42a40)'
    : 'left:0;top:0;bottom:0;right:auto;height:auto;width:' + pc + ';border-radius:11px 0 0 11px;background:linear-gradient(to right,#5c0f1a,#c42a40)';
  $('powerText').innerHTML = Math.round(S.power * 100) + '&nbsp;%<small>' + fmt(ballSpeed(S.power), 1) + ' м/с</small>';
  el.setAttribute('aria-valuenow', String(Math.round(S.power * 100)));
}
const spc = $('spin'), sctx = spc.getContext('2d');
function drawSpin() {
  const w = spc.clientWidth;
  if (w < 10) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const pxw = Math.round(w * dpr);
  if (spc.width !== pxw || spc.height !== pxw) { spc.width = pxw; spc.height = pxw; }
  const g = sctx, c = w / 2, rad = c - 2, VW = spinView(), M = spinMax(), game = !!G.match;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, w);
  const b = S.sim.balls[S.sel], red = b && b.num === 0;
  const gr = g.createRadialGradient(c - rad * 0.3, c - rad * 0.35, rad * 0.1, c, c, rad);
  if (red) { gr.addColorStop(0, '#e2576b'); gr.addColorStop(1, '#6d1020'); } else { gr.addColorStop(0, '#fffaf0'); gr.addColorStop(1, '#cbbd9f'); }
  g.fillStyle = gr; g.beginPath(); g.arc(c, c, rad, 0, 2 * Math.PI); g.fill();
  const ring = (mm) => rad * (mm / 34) / VW;
  const ink = red ? 'rgba(255,255,255,' : 'rgba(60,40,20,';
  if (game) {
    // за второй линией бить нельзя: эта часть круга затемнена
    g.beginPath(); g.arc(c, c, rad, 0, 2 * Math.PI); g.arc(c, c, rad * M / VW, 0, 2 * Math.PI, true);
    g.fillStyle = red ? 'rgba(25,5,10,.6)' : 'rgba(46,32,20,.55)'; g.fill('evenodd');
  } else if (S.params.miscues) {
    // кольцо у края: 16–17 мм — небольшой риск кикса на силе
    g.beginPath(); g.arc(c, c, rad, 0, 2 * Math.PI); g.arc(c, c, rad * Ph.MISCUE_SAFE / VW, 0, 2 * Math.PI, true);
    g.fillStyle = red ? 'rgba(40,8,14,.45)' : 'rgba(170,25,45,.5)'; g.fill('evenodd');
    g.save(); g.setLineDash([3, 3]); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1;
    g.beginPath(); g.arc(c, c, rad * Ph.MISCUE_SAFE / VW, 0, 2 * Math.PI); g.stroke(); g.restore();
  }
  g.strokeStyle = ink + '.35)'; g.lineWidth = 1;
  for (const mm of game ? [5] : [5, 10, 15]) { g.beginPath(); g.arc(c, c, ring(mm), 0, 2 * Math.PI); g.stroke(); }
  g.beginPath(); g.moveTo(c - rad, c); g.lineTo(c + rad, c); g.moveTo(c, c - rad); g.lineTo(c, c + rad); g.stroke();
  if (game) { g.strokeStyle = ink + '.75)'; g.lineWidth = 1.6; g.beginPath(); g.arc(c, c, ring(10), 0, 2 * Math.PI); g.stroke(); }
  // недоступная часть шара: кий туда не провести (борт или шары позади)
  const z = S.zone;
  if (z && z.limited) {
    const X = (a) => c + a / VW * rad, Y = (bb) => c - bb / VW * rad, n = z.bmin.length - 1;
    const blocked = new Path2D();
    blocked.moveTo(X(z.a0) - 2, c + rad + 2);
    for (let k = 0; k <= n; k++) blocked.lineTo(X(z.a0 + k * z.da), Y(isFinite(z.bmin[k]) ? z.bmin[k] : VW * 1.5));
    blocked.lineTo(X(z.a0 + n * z.da) + 2, c + rad + 2); blocked.closePath();
    g.save(); g.beginPath(); g.arc(c, c, rad, 0, 2 * Math.PI); g.clip();
    g.fillStyle = 'rgba(24,17,12,.78)'; g.fill(blocked);
    g.clip(blocked);
    g.strokeStyle = 'rgba(239,230,214,.16)'; g.lineWidth = 1;
    g.beginPath(); for (let t = -w; t < 2 * w; t += 6) { g.moveTo(t, 0); g.lineTo(t + w, w); } g.stroke();
    g.restore();
    g.save(); g.beginPath(); g.arc(c, c, rad, 0, 2 * Math.PI); g.clip();
    g.beginPath(); let st = false;
    for (let k = 0; k <= n; k++) { if (!isFinite(z.bmin[k])) { st = false; continue; } const px = X(z.a0 + k * z.da), py = Y(z.bmin[k]); if (st) g.lineTo(px, py); else { g.moveTo(px, py); st = true; } }
    g.strokeStyle = 'rgba(233,196,106,.9)'; g.lineWidth = 1.5; g.stroke();
    g.restore();
  }
  const x = c + S.spin[0] / VW * rad, y = c - S.spin[1] / VW * rad;
  g.fillStyle = '#3f6fbf'; g.beginPath(); g.arc(x, y, Math.max(5, rad * 0.11), 0, 2 * Math.PI); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
  const zone = z && z.limited ? (z.steep ? 'с горы: только верх шара' : 'ниже мешает ' + blockerName(z.blocker)) : '';
  if (game) $('spinRead').innerHTML = zone ? '<span class="zn">' + zone + '</span>' : spinText(true);
  else $('spinRead').innerHTML = spinText(false) + (zone ? '<br><span class="zn">' + zone + '</span>' : '');
}
function updateUI() {
  $('bPlace').setAttribute('aria-pressed', String(S.place));
  $('bSlow').setAttribute('aria-pressed', String(S.slow));
  $('bTrails').setAttribute('aria-pressed', String(S.trails));
  $('bAids').setAttribute('aria-pressed', String(S.aids !== 'off'));
  $('bAids').textContent = 'Линии: ' + (S.aids === 'phys' ? 'физика' : S.aids === 'geom' ? 'геометрия' : 'нет');
  $('bSound').setAttribute('aria-pressed', String(S.sound));
  for (const el of document.querySelectorAll('input[name=aids]')) el.checked = el.value === S.aids;
  for (const el of document.querySelectorAll('input[name=snd]')) el.checked = el.value === (S.sound ? 'on' : 'off');
  for (const el of document.querySelectorAll('input[name=view]')) el.checked = el.value === S.view;
  const sb = $('bShoot');
  sb.textContent = S.moving ? 'Быстрее' : 'Удар';
  sb.dataset.state = S.moving ? 'moving' : '';
  sb.disabled = !S.moving && !canShoot();
  drawPower(); drawSpin(); statusLine();
  S.dirty = true;
}

// ---------- ввод на столе ----------
let ptr = null;
function localXY(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
function pickBall(w) {
  const R = S.sim.R, lim = Math.max(1.3 * R, 22 / (use3d() ? v3.pxPerM(w) : V.s));
  let best = -1, bd = lim;
  for (const b of S.sim.balls) { if (!b.on) continue; const d = Math.hypot(b.p[0] - w[0], b.p[1] - w[1]); if (d < bd) { bd = d; best = b.id; } }
  return best;
}
function aimAt(w) {
  const b = S.sim.balls[S.sel];
  if (!b || !b.on) return;
  if (Math.hypot(w[0] - b.p[0], w[1] - b.p[1]) < 0.01) return;
  S.aim = Math.atan2(w[1] - b.p[1], w[0] - b.p[0]);
}
function dropBall(i) {
  const sim = S.sim, b = sim.balls[i], T = sim.T, R = sim.R, m = T.Dc + 0.0005;
  if (Math.abs(b.p[0]) > T.L / 2 + 0.03 || Math.abs(b.p[1]) > T.W / 2 + 0.03) {
    b.on = false; b.pocket = -1;
    if (S.sel === i) { const o = sim.balls.find(x => x.on); if (o) S.sel = o.id; }
    return;
  }
  for (let it = 0; it < 30; it++) {
    b.p[0] = Math.max(-T.L / 2 + m, Math.min(T.L / 2 - m, b.p[0]));
    b.p[1] = Math.max(-T.W / 2 + m, Math.min(T.W / 2 - m, b.p[1]));
    let moved = false;
    for (const o of sim.balls) {
      if (!o.on || o === b) continue;
      const dx = b.p[0] - o.p[0], dy = b.p[1] - o.p[1], d = Math.hypot(dx, dy);
      if (d < 2 * R + 0.0002) { const n = d > 1e-9 ? [dx / d, dy / d] : [1, 0]; b.p[0] = o.p[0] + n[0] * (2 * R + 0.0003); b.p[1] = o.p[1] + n[1] * (2 * R + 0.0003); moved = true; }
    }
    if (!moved) break;
  }
  S.pre = null;
}
cv.addEventListener('pointerdown', (e) => {
  if (S.moving) return;
  Snd.init();
  try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  const [X, Y] = localXY(e), w = worldXY(X, Y);
  ptr = { id: e.pointerId, X, Y, lastX: X, moved: false, ball: pickBall(w) };
  if (S.place && ptr.ball >= 0) S.drag = ptr.ball;
  // разбой: цветной шар можно двигать в пределах дома
  if (G.match && G.match.phase === 'break' && ptr.ball === S.sel) G.dragCue = true;
  // пока двигаем биток в доме, камера из-за кия стоит на месте
  if (use3d() && G.dragCue) v3.freeze = true;
});
cv.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const [X, Y] = localXY(e), w = worldXY(X, Y);
  if (!ptr.moved && Math.hypot(X - ptr.X, Y - ptr.Y) > 6) ptr.moved = true;
  if (!ptr.moved) return;
  if (G.dragCue) { moveCueInKitchen(w); S.dirty = true; return; }
  if (!canShoot()) return;
  // вид из-за кия: палец влево-вправо поворачивает кий, камера идёт следом
  if (use3d() && v3.mode === 'cue' && !S.place) { S.aim -= (X - ptr.lastX) * 0.003; ptr.lastX = X; S.dirty = true; return; }
  if (S.place) { if (S.drag != null) { const b = S.sim.balls[S.drag]; b.p = [w[0], w[1]]; } }
  else aimAt(w);
  S.dirty = true;
});
cv.addEventListener('pointerup', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const [X, Y] = localXY(e), w = worldXY(X, Y);
  if (v3) v3.freeze = false;
  if (G.dragCue) { G.dragCue = false; ptr = null; updateUI(); return; }
  if (G.match && G.match.phase === 'penalty') { if (!ptr.moved && ptr.ball >= 0 && !botActs()) pickPenalty(ptr.ball); ptr = null; return; }
  if (!canShoot()) { ptr = null; return; }
  if (S.place) { if (S.drag != null) dropBall(S.drag); S.drag = null; }
  else if (!ptr.moved) {
    // тап по шару — бить этим шаром; на разбое биток один, поэтому тап по шару наводит на него
    if (ptr.ball >= 0 && ptr.ball !== S.sel) {
      if (G.match && G.match.phase === 'break') aimAt(S.sim.balls[ptr.ball].p);
      else S.sel = ptr.ball;
    } else if (ptr.ball < 0) aimAt(w);
  }
  ptr = null; updateUI();
});
cv.addEventListener('pointercancel', () => { ptr = null; S.drag = null; G.dragCue = false; if (v3) v3.freeze = false; });
cv.addEventListener('wheel', (e) => { if (S.moving || S.place) return; e.preventDefault(); S.aim += e.deltaY * 0.00012; S.dirty = true; }, { passive: false });

// ---------- точка удара, сила, наводка ----------
let spinTap = 0;
function spinFrom(e) {
  if (G.match && !canShoot()) return;
  const r = spc.getBoundingClientRect(), c = r.width / 2, VW = spinView();
  const a = (e.clientX - r.left - c) / c * VW, b = -(e.clientY - r.top - c) / c * VW;
  refreshZone();
  S.spin = clampSpin(a, b); drawSpin(); drawPower(); statusLine(); S.dirty = true;
}
spc.addEventListener('pointerdown', (e) => {
  const now = performance.now();
  if (now - spinTap < 350) { refreshZone(); S.spin = clampSpin(0, 0); spinTap = 0; updateUI(); return; }
  spinTap = now;
  try { spc.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  spinFrom(e);
});
spc.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') { if (spc.hasPointerCapture && spc.hasPointerCapture(e.pointerId)) spinFrom(e); } });
spc.addEventListener('keydown', (e) => {
  const st = 0.5 / 34, k = { ArrowUp: [0, st], ArrowDown: [0, -st], ArrowLeft: [-st, 0], ArrowRight: [st, 0] }[e.key];
  if (!k) return;
  e.preventDefault(); e.stopPropagation();
  refreshZone();
  S.spin = clampSpin(S.spin[0] + k[0] * 2, S.spin[1] + k[1] * 2);
  updateUI();
});
const pw = $('power');
function powerFrom(e) {
  if (G.match && !canShoot()) return;
  const r = pw.getBoundingClientRect(), vertical = r.height > r.width;
  const v = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
  S.power = Math.max(0, Math.min(1, v)); drawPower(); statusLine(); S.dirty = true;
}
pw.addEventListener('pointerdown', (e) => { try { pw.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } powerFrom(e); });
pw.addEventListener('pointermove', (e) => { if (pw.hasPointerCapture && pw.hasPointerCapture(e.pointerId)) powerFrom(e); });
pw.addEventListener('keydown', (e) => {
  const k = { ArrowUp: 0.01, ArrowRight: 0.01, ArrowDown: -0.01, ArrowLeft: -0.01 }[e.key];
  if (k === undefined) return;
  e.preventDefault(); e.stopPropagation(); S.power = Math.max(0, Math.min(1, S.power + k)); updateUI();
});
// Колесо наводки: палец на 1 пиксель — прицел на 0,014°; рёбра крутятся вместе с пальцем
const fine = $('fine'), FINE_STEP = 0.00025;
let fineP = null, ribOff = 0;
function turnFine(px) {
  ribOff += px; fine.style.setProperty('--rib', ribOff.toFixed(1) + 'px');
  if (S.moving || !canShoot()) return;
  S.aim -= px * FINE_STEP; S.dirty = true;
}
fine.addEventListener('pointerdown', (e) => { fineP = [e.clientX, e.clientY]; fine.classList.add('on'); try { fine.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } });
fine.addEventListener('pointermove', (e) => {
  if (!fineP) return;
  const vertical = fine.clientHeight > fine.clientWidth;
  const d = vertical ? e.clientY - fineP[1] : (e.clientX - fineP[0]) * (V.portrait ? -1 : 1);
  fineP = [e.clientX, e.clientY];
  turnFine(d);
});
const fineEnd = () => { fineP = null; fine.classList.remove('on'); };
fine.addEventListener('pointerup', fineEnd);
fine.addEventListener('pointercancel', fineEnd);
fine.addEventListener('keydown', (e) => {
  const k = { ArrowUp: -2, ArrowLeft: -2, ArrowDown: 2, ArrowRight: 2 }[e.key];
  if (!k) return;
  e.preventDefault(); e.stopPropagation(); turnFine(k);
});
document.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if ($('home').classList.contains('open')) return;
  if (G.match && !canShoot() && !S.moving) return;
  if (e.key === ' ') { e.preventDefault(); shoot(); return; }
  if (S.moving) return;
  const step = e.shiftKey ? Math.PI / 180 : 0.0006;
  if (e.key === 'ArrowLeft') { S.aim += step; S.dirty = true; }
  else if (e.key === 'ArrowRight') { S.aim -= step; S.dirty = true; }
  else if (e.key === 'ArrowUp') { S.power = Math.min(1, S.power + 0.01); updateUI(); }
  else if (e.key === 'ArrowDown') { S.power = Math.max(0, S.power - 0.01); updateUI(); }
  else if (!G.match && (e.key === 'z' || e.key === 'я')) undo();
  else if (!G.match && (e.key === 'r' || e.key === 'к')) replay();
  else return;
  e.preventDefault();
});

// ---------- кнопки ----------
function toast(msg, ms = 1600) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), ms); }
$('bShoot').addEventListener('click', shoot);
$('bRack').addEventListener('click', () => setup('rack'));
$('bUndo').addEventListener('click', undo);
$('bReplay').addEventListener('click', replay);
$('bPlace').addEventListener('click', () => { if (S.moving) return; S.place = !S.place; updateUI(); });
$('bSlow').addEventListener('click', () => { S.slow = !S.slow; updateUI(); });
$('bTrails').addEventListener('click', () => { S.trails = !S.trails; updateUI(); });
$('bAids').addEventListener('click', () => {
  S.aids = S.aids === 'phys' ? 'geom' : S.aids === 'geom' ? 'off' : 'phys';
  toast(S.aids === 'phys' ? 'Линии по физике: начало пути с учётом силы и винта' : S.aids === 'geom' ? 'Линии по геометрии: касательная без учёта винта' : 'Линии выключены');
  saveUi();
  updateUI();
});
$('bSound').addEventListener('click', () => { S.sound = !S.sound; if (S.sound) Snd.init(); saveUi(); updateUI(); });

const menu = $('menu');
menu.innerHTML = PRESETS.map(p => '<button role="menuitem" data-p="' + p[0] + '">' + p[1] + '</button>').join('');
function closeMenu() { menu.classList.remove('open'); $('bPresets').setAttribute('aria-expanded', 'false'); }
$('bPresets').addEventListener('click', (e) => {
  e.stopPropagation();
  if (menu.classList.contains('open')) { closeMenu(); return; }
  const r = e.currentTarget.getBoundingClientRect();
  menu.style.left = Math.min(r.left, window.innerWidth - 250) + 'px'; menu.style.top = (r.bottom + 6) + 'px';
  menu.classList.add('open'); e.currentTarget.setAttribute('aria-expanded', 'true');
  menu.querySelector('button').focus();
});
menu.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; closeMenu(); setup(b.dataset.p); });
document.addEventListener('click', (e) => { if (!menu.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(); $('lab').classList.remove('open'); } });

// ---------- панель физики ----------
const lab = $('lab');
function rowValue(it) { return fmt(S.params[it.k] * (it.scale || 1), it.d) + (it.unit ? ' ' + it.unit : ''); }
$('params').innerHTML = GROUPS.map(g => '<h3>' + g.title + '</h3>' + g.items.map(it => it.toggle
  ? '<div class="row"><label for="p_' + it.k + '">' + it.label + '</label><input type="checkbox" class="chk" id="p_' + it.k + '">' + (it.hint ? '<div class="hint">' + it.hint + '</div>' : '') + '</div>'
  : '<div class="row"><label for="p_' + it.k + '">' + it.label + '</label><output id="o_' + it.k + '"></output>' +
  '<input type="range" id="p_' + it.k + '" min="' + it.min + '" max="' + it.max + '" step="' + it.step + '">' +
  (it.hint ? '<div class="hint">' + it.hint + '</div>' : '') + '</div>').join('')).join('');
const ITEMS = GROUPS.flatMap(g => g.items);
function syncRows() {
  for (const it of ITEMS) {
    if (it.toggle) { $('p_' + it.k).checked = !!S.params[it.k]; continue; }
    $('p_' + it.k).value = String(S.params[it.k]); $('o_' + it.k).textContent = rowValue(it);
  }
}
function applyParams() { S.sim.setParams(S.params); S.scratch.setParams(S.params); S.paramVer++; clampBalls(); saveParams(); resize(); updateUI(); }
for (const it of ITEMS) {
  $('p_' + it.k).addEventListener(it.toggle ? 'change' : 'input', (e) => {
    if (it.toggle) S.params[it.k] = e.target.checked;
    else { S.params[it.k] = parseFloat(e.target.value); $('o_' + it.k).textContent = rowValue(it); }
    applyParams();
  });
}
$('bLab').addEventListener('click', () => { lab.classList.add('open'); $('bLab').setAttribute('aria-expanded', 'true'); });
$('bLabClose').addEventListener('click', () => { lab.classList.remove('open'); $('bLab').setAttribute('aria-expanded', 'false'); });
$('bReset').addEventListener('click', () => { S.params = Object.assign(Ph.defaultParams(), { miscues: true, aimLen: AIM_LEN }); syncRows(); applyParams(); toast('Значения по умолчанию'); });
$('bCopy').addEventListener('click', () => {
  const out = {};
  for (const it of ITEMS) out[it.k] = it.toggle ? !!S.params[it.k] : +S.params[it.k].toFixed(5);
  const txt = JSON.stringify(out, null, 1);
  const area = $('copyArea');
  area.value = txt;
  const fallback = () => { area.style.display = 'block'; area.focus(); area.select(); toast('Выделите текст и скопируйте'); };
  try { navigator.clipboard.writeText(txt).then(() => toast('Настройки скопированы — пришлите их мне'), fallback); } catch (err) { fallback(); }
});


// ---------- партия в американку ----------
const GKEY = 'pyramid-game-v1';
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ballName = (b) => (b.num === 0 ? 'цветной' : String(b.num));

function newMatch(opts) {
  G.opts = opts;
  try { localStorage.setItem(GKEY, JSON.stringify(opts)); } catch (e) { /* хранилище недоступно */ }
  S.moving = false; S.ff = false; G.rec = null; G.dragCue = false;
  stopBot();
  G.bot = opts.vs === 'bot' ? { level: opts.level } : null;
  const names = G.bot ? [opts.names[0], Bot.LEVELS[opts.level].title] : opts.names;
  G.botSeed = (Date.now() % 2147483646) + 1;
  G.match = new Game.Match({ ...opts, names, seed: Date.now() >>> 0 });
  G.match.startFrame(S.sim);
  $('app').classList.add('game');
  $('home').classList.remove('open');
  S.place = false; S.pre = null; S.last = null; S.info = null; S.trail = []; S.pots = []; S.potted = [];
  S.note = 'Жребий: разбивает ' + G.match.names[G.match.current] + '.';
  prepareTurn(); renderGame(); resize(); updateUI();
}

function openHome() {
  $('bResume').hidden = !(G.match ? G.match.phase !== 'match-over' : G.saved);
  $('home').classList.add('open');
  const first = $('bResume').hidden ? $('p1') : $('bResume');
  setTimeout(() => first.focus(), 0);
}

function toLab() {
  stopBot();
  G.match = null; G.rec = null; G.dragCue = false; G.bot = null;
  $('app').classList.remove('game', 'deciding');
  $('home').classList.remove('open');
  setup('rack'); sync3d();
}

/** Перед ударом: каким шаром бить и куда целиться по умолчанию */
function prepareTurn() {
  const m = G.match, sim = S.sim;
  if (!m) return;
  if (m.phase === 'break') {
    S.sel = m.breakBall;
    aimAtApex();
    S.power = Math.max(S.power, 0.8); S.spin = [0, 0];
  } else if (m.phase === 'play') {
    const b = sim.balls[S.sel];
    if (!b || !b.on) { const c = sim.balls.find(x => x.on && x.num === 0) || sim.balls.find(x => x.on); if (c) S.sel = c.id; }
  }
}

function aimAtApex() {
  const cb = S.sim.balls[S.sel];
  let apex = null;
  for (const b of S.sim.balls) if (b.on && b.id !== S.sel && (!apex || b.p[0] < apex.p[0])) apex = b;
  if (cb && apex) S.aim = Math.atan2(apex.p[1] - cb.p[1], apex.p[0] - cb.p[0]);
}

function moveCueInKitchen(w) {
  const p = Game.clampToKitchen(S.sim, w[0], w[1]);
  if (Game.isFree(S.sim, p[0], p[1], 0.0003, S.sel)) { S.sim.balls[S.sel].p = p; aimAtApex(); }
}

function pickPenalty(id) {
  const m = G.match, b = S.sim.balls[id];
  const taker = m.names[m.offender === 0 ? 1 : 0];
  if (!m.takePenalty(S.sim, id)) return;
  Snd.init(); if (S.sound) Snd.pocket(0.6);
  toast('Штрафной шар ' + ballName(b) + ' — ' + taker);
  S.note = taker + ' снял штрафной шар ' + ballName(b) + '.';
  prepareTurn(); renderGame(); updateUI();
}

/** Дом подсвечивается на разбое: биток ставят только туда */
function drawKitchen() {
  const T = S.sim.T;
  worldTf(ctx);
  ctx.fillStyle = 'rgba(233,196,106,.07)';
  ctx.fillRect(-T.L / 2, -T.W / 2, T.L / 4, T.W);
  ctx.strokeStyle = 'rgba(233,196,106,.55)'; ctx.lineWidth = 1.5 / V.s;
  ctx.beginPath(); ctx.moveTo(-T.L / 4, -T.W / 2); ctx.lineTo(-T.L / 4, T.W / 2); ctx.stroke();
}

const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

function renderGame() {
  const m = G.match;
  if (!m) return;
  const turn = m.phase === 'play' || m.phase === 'break';
  $('score').innerHTML = [0, 1].map(i => '<span class="pl' + (turn && m.current === i ? ' on' : '') + '"><span class="nm">' + esc(m.names[i]) + '</span><b>' + m.score[i] + '</b></span>').join('') +
    '<span class="meta">до ' + m.target + (m.framesToWin > 1 ? ', партии ' + m.frames[0] + ':' + m.frames[1] : '') + '</span>';
  const n = m.names.map(esc), cur = n[m.current];
  const off = n[m.offender], vic = n[m.offender === 0 ? 1 : 0];
  const why = m.lastVerdict && m.lastVerdict.foul ? '<span class="why">' + esc(m.lastVerdict.reason) + '</span>' : '';
  let line = '', text = '', acts = [];
  if (botTurn()) line = G.botLine || (m.phase === 'break' ? 'Разбивает <b>' + cur + '</b>.' : (S.note ? esc(S.note) : 'Бьёт <b>' + cur + '</b>.'));
  else if (botActs()) {
    line = 'Нарушение. Решает <b>' + vic + '</b>.';
    text = why + '<b>' + vic + '</b> решает…';
  } else if (m.phase === 'break') line = 'Разбивает <b>' + cur + '</b>. Биток можно передвинуть в доме.';
  else if (m.phase === 'play') line = S.note ? esc(S.note) : 'Бьёт <b>' + cur + '</b>.';
  else if (m.phase === 'penalty') {
    line = '<b>' + vic + '</b> снимает штрафной шар.';
    text = why + '<b>' + vic + '</b>, ' + (coarse ? 'нажмите' : 'щёлкните') + ' на любой шар на столе — он уйдёт к вам на полку штрафным.';
  } else if (m.phase === 'foul-choice') {
    line = 'Нарушение. Выбирает <b>' + vic + '</b>.';
    text = why + '<b>' + vic + '</b>, кто бьёт следующий удар?';
    acts = [['self', 'Бью сам', true], ['give', 'Пусть бьёт ' + off]];
  } else if (m.phase === 'break-choice') {
    line = 'Неправильный разбой. Выбирает <b>' + vic + '</b>.';
    text = why + '<b>' + vic + '</b>, ваш выбор:';
    acts = [['play', 'Играть с этой позиции', true], ['make-play', 'Пусть играет ' + off], ['rerack', 'Расставить и разбить самому'], ['make-rerack', 'Расставить, разбивает ' + off]];
  } else if (m.phase === 'frame-over' || m.phase === 'match-over') {
    const w = m.score[0] >= m.target ? 0 : 1;
    const res = n[w] + '</b>, ' + m.score[w] + ':' + m.score[1 - w];
    line = (m.phase === 'match-over' ? 'Матч' : 'Партию') + ' выиграл <b>' + res;
    text = (m.phase === 'match-over' ? 'Матч выиграл' : 'Партию выиграл') + ' <b>' + res + (m.framesToWin > 1 ? '. Счёт по партиям ' + m.frames[0] + ':' + m.frames[1] : '') + '.';
    acts = m.phase === 'match-over' ? [['rematch', 'Реванш', true], ['home', 'В меню']] : [['next', 'Следующая партия', true]];
  }
  $('prompt').innerHTML = line;
  $('app').classList.toggle('deciding', !!text);
  // подсказки по управлению — один раз за запуск
  const tap = coarse ? 'Нажмите' : 'Щёлкните';
  if (m.phase === 'break' && !G.hintBreak && canShoot()) { G.hintBreak = true; toast('Тяните по столу, чтобы целиться', 3500); }
  else if (m.phase === 'play' && !G.hintPlay && canShoot()) { G.hintPlay = true; toast(tap + ' на любой шар, чтобы бить им', 3500); }
  $('decide').innerHTML = text ? '<p>' + text + '</p>' + (acts.length ? '<div class="acts">' + acts.map(a => '<button type="button" data-act="' + a[0] + '"' + (a[2] ? ' class="main"' : '') + '>' + a[1] + '</button>').join('') + '</div>' : '') : '';
  saveMatch();
  setTimeout(botStep, 0);
}

// ---------- бот ----------
// Думает в отдельном потоке (Web Worker); если поток недоступен — в основном, с короткой паузой.
const BC = { worker: null, failed: false, seq: 0, wait: new Map() };
function botCall(kind, state) {
  return new Promise((resolve) => {
    const local = () => setTimeout(() => { let r = null; try { r = Bot.runTask(kind, state); } catch (err) { r = null; } resolve(r); }, 30);
    if (!BC.failed && !BC.worker) {
      try {
        BC.worker = new BotWorker();
        BC.worker.onmessage = (e) => { const f = BC.wait.get(e.data.id); if (f) { BC.wait.delete(e.data.id); f(e.data.error ? null : e.data.result); } };
        BC.worker.onerror = () => { BC.failed = true; BC.worker = null; const all = [...BC.wait.values()]; BC.wait.clear(); for (const f of all) f(undefined); };
      } catch (err) { BC.failed = true; BC.worker = null; }
    }
    if (BC.worker) {
      const id = ++BC.seq;
      // воркер молчит дольше 20 с — считаем его сломанным и дальше считаем в основном потоке
      const timer = setTimeout(() => {
        if (!BC.wait.has(id)) return;
        if (BC.worker) BC.worker.terminate();
        BC.failed = true; BC.worker = null;
        const all = [...BC.wait.values()]; BC.wait.clear(); for (const f of all) f(undefined);
      }, 20000);
      BC.wait.set(id, (r) => { clearTimeout(timer); if (r === undefined) local(); else resolve(r); });
      BC.worker.postMessage({ id, kind, state });
    } else local();
  });
}

/** Должен ли сейчас действовать бот: бить или решать после нарушения человека */
function botActs() {
  const m = G.match;
  if (!m || !G.bot) return false;
  if (m.phase === 'break' || m.phase === 'play') return m.current === BOT;
  if (m.phase === 'penalty' || m.phase === 'foul-choice' || m.phase === 'break-choice') return m.offender !== null && m.offender !== BOT;
  return false;
}

function botState() {
  const m = G.match;
  G.botSeed = (G.botSeed * 48271) % 2147483647;
  return { params: S.params, snapshot: S.sim.snapshot(), rule: m.rule, level: G.bot.level, seed: G.botSeed,
    me: m.score[BOT], opp: m.score[1 - BOT], target: m.target, breakBall: m.breakBall };
}

let botToken = 0;
function stopBot() { botToken++; G.botBusy = false; G.botAiming = false; G.botLine = ''; }

/** Плавное изменение за ms миллисекунд: f(k), k от 0 до 1 */
function tween(ms, f, done) {
  const t0 = performance.now(), token = botToken;
  const tick = (now) => {
    if (token !== botToken) return;
    const k = Math.min(1, (now - t0) / ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    f(e); S.dirty = true;
    if (k < 1) requestAnimationFrame(tick); else done();
  };
  requestAnimationFrame(tick);
}

function botStep() {
  const m = G.match;
  if (!m || !botActs() || G.botBusy || S.moving || $('home').classList.contains('open')) return;
  G.botBusy = true;
  const token = ++botToken, phase = m.phase, t0 = performance.now();
  const kind = phase === 'break' ? 'break' : phase === 'play' ? 'shot' : phase === 'penalty' ? 'penalty' : phase;
  if (kind === 'shot' || kind === 'break') { G.botLine = '<b>' + esc(m.names[BOT]) + '</b> думает…'; renderLine(); }
  botCall(kind, botState()).then((res) => {
    if (token !== botToken || G.match !== m || m.phase !== phase) return;
    // бот не отвечает мгновенно: так за ним можно уследить
    const wait = Math.max(0, (kind === 'shot' || kind === 'break' ? 500 : 900) - (performance.now() - t0));
    setTimeout(() => { if (token === botToken) botApply(kind, res, token); }, wait);
  });
}

function renderLine() { if (G.match && botTurn()) $('prompt').innerHTML = G.botLine; }

function botApply(kind, res, token) {
  const m = G.match, name = m.names[BOT];
  if (kind === 'penalty') {
    const id = typeof res === 'number' && res >= 0 ? res : S.sim.balls.find(b => b.on)?.id;
    G.botBusy = false;
    if (id !== undefined) pickPenalty(id);
    return;
  }
  if (kind === 'foul-choice') {
    const c = res === 'give' ? 'give' : 'self';
    m.chooseAfterFoul(c);
    toast(c === 'self' ? name + ' бьёт сам' : name + ' отдаёт удар вам', 2500);
    G.botBusy = false; S.pre = null; prepareTurn(); renderGame(); updateUI();
    return;
  }
  if (kind === 'break-choice') {
    const c = ['play', 'make-play', 'rerack', 'make-rerack'].includes(res) ? res : 'play';
    m.chooseAfterBadBreak(S.sim, c);
    toast({ play: name + ' играет с этой позиции', 'make-play': name + ' отдаёт удар вам', rerack: name + ' расставляет и разбивает сам', 'make-rerack': 'Шары расставлены заново: разбиваете вы' }[c], 2800);
    if (c === 'rerack' || c === 'make-rerack') S.trail = [];
    G.botBusy = false; S.pre = null; prepareTurn(); renderGame(); updateUI();
    return;
  }
  // удар: если поток ответил пусто — считаем здесь
  let s = res;
  if (!s || typeof s.angle !== 'number') { try { s = Bot.runTask(kind, botState()); } catch (err) { s = null; } }
  if (!s) { G.botBusy = false; return; }
  G.botLine = '<b>' + esc(name) + '</b>: ' + esc(s.plan);
  renderLine();
  const b = S.sim.balls[s.striker];
  const aimShot = () => {
    // бот поворачивает кий, ставит точку удара и силу — это видно на экране
    S.sel = s.striker; G.botAiming = true;
    const a0 = S.aim, da = ((s.angle - a0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, p0 = S.power, sp0 = S.spin.slice();
    tween(750, (k) => {
      S.aim = a0 + da * k; S.power = p0 + (s.power - p0) * k;
      S.spin = [sp0[0] + (s.a - sp0[0]) * k, sp0[1] + (s.b - sp0[1]) * k];
      drawPower(); drawSpin();
    }, () => setTimeout(() => {
      if (token !== botToken) return;
      S.aim = s.angle; S.power = s.power; S.spin = [s.a, s.b];
      G.botAiming = false; G.botBusy = false;
      Snd.init();
      S.pre = S.sim.snapshot();
      S.last = { sel: s.striker, aim: s.angle, power: s.power, spin: [s.a, s.b], elev: s.elev, risk: 0, miscue: null };
      startShot();
    }, 350));
  };
  if (s.place && b) {
    // разбой: бот ставит цветной в доме
    const p0 = b.p.slice();
    tween(450, (k) => { b.p = [p0[0] + (s.place[0] - p0[0]) * k, p0[1] + (s.place[1] - p0[1]) * k]; }, aimShot);
  } else aimShot();
}

// ---------- сохранение партии ----------
// Партия переживает выгрузку приложения: после каждого удара и решения она лежит в localStorage.
const MKEY = 'pyramid-match-v1';
function saveMatch() {
  if (!G.match || S.moving) return;
  try {
    if (G.match.phase === 'match-over') { localStorage.removeItem(MKEY); G.saved = null; return; }
    localStorage.setItem(MKEY, JSON.stringify({ m: G.match.toData(), snap: S.sim.snapshot(), bot: G.bot, opts: G.opts, sel: S.sel, aim: S.aim, note: S.note }));
  } catch (e) { /* хранилище недоступно */ }
}
function loadSaved() {
  try {
    const d = JSON.parse(localStorage.getItem(MKEY) || 'null');
    if (d && d.m && d.snap && Array.isArray(d.snap.balls)) G.saved = d;
  } catch (e) { G.saved = null; }
}
function resumeSaved() {
  const d = G.saved;
  if (!d) return;
  stopBot();
  G.match = Game.Match.fromData(d.m);
  G.bot = d.bot || null; G.opts = d.opts || G.opts;
  S.sim.restore(d.snap); S.sim.settle();
  S.sel = d.sel || 0; S.aim = d.aim || 0; S.note = d.note || '';
  S.moving = false; S.place = false; S.pre = null; S.last = null; S.trail = []; S.pots = []; S.potted = [];
  $('app').classList.add('game');
  $('home').classList.remove('open');
  prepareTurn(); renderGame(); resize(); updateUI();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) saveMatch(); });

$('decide').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]'), m = G.match;
  if (!btn || !m || S.moving || botActs()) return;
  const act = btn.dataset.act;
  if (act === 'self' || act === 'give') m.chooseAfterFoul(act);
  else if (act === 'play' || act === 'make-play' || act === 'rerack' || act === 'make-rerack') {
    m.chooseAfterBadBreak(S.sim, act);
    if (act === 'rerack' || act === 'make-rerack') { S.trail = []; S.note = 'Шары расставлены заново.'; }
  } else if (act === 'next') { m.nextFrame(S.sim); S.trail = []; S.note = 'Новая партия. Разбивает ' + m.names[m.current] + '.'; }
  else if (act === 'rematch') { newMatch(G.opts); return; }
  else if (act === 'home') { openHome(); return; }
  S.pre = null;
  prepareTurn(); renderGame(); updateUI();
});

const UKEY = 'pyramid-ui-v1';
function saveUi() { try { localStorage.setItem(UKEY, JSON.stringify({ aids: S.aids, sound: S.sound, view: S.view, cam: S.cam })); } catch (e) { /* хранилище недоступно */ } }
try {
  const u = JSON.parse(localStorage.getItem(UKEY) || 'null');
  if (u && ['phys', 'geom', 'off'].includes(u.aids)) S.aids = u.aids;
  if (u && typeof u.sound === 'boolean') S.sound = u.sound;
  if (u && ['3d', '2d'].includes(u.view)) S.view = u.view;
  if (u && ['table', 'cue'].includes(u.cam)) S.cam = u.cam;
} catch (e) { /* хранилище недоступно */ }
for (const el of document.querySelectorAll('input[name=view]')) el.addEventListener('change', () => { if (el.checked) { S.view = el.value; saveUi(); resize(); updateUI(); } });
$('bCam').addEventListener('click', () => {
  S.cam = S.cam === 'cue' ? 'table' : 'cue';
  if (v3) v3.setMode(S.cam);
  toast(S.cam === 'cue' ? 'Вид из-за кия: ведите пальцем влево-вправо, чтобы повернуть кий' : 'Вид на весь стол', 2600);
  saveUi(); sync3d(); S.dirty = true;
});
for (const el of document.querySelectorAll('input[name=aids]')) el.addEventListener('change', () => { if (el.checked) { S.aids = el.value; saveUi(); updateUI(); } });
for (const el of document.querySelectorAll('input[name=snd]')) el.addEventListener('change', () => { if (el.checked) { S.sound = el.value === 'on'; if (S.sound) Snd.init(); saveUi(); updateUI(); } });

$('bHome').addEventListener('click', openHome);
$('bResume').addEventListener('click', () => {
  if (G.match) { $('home').classList.remove('open'); setTimeout(botStep, 0); }
  else resumeSaved();
});
$('bToLab').addEventListener('click', toLab);
let confirmNew = 0;
$('newGame').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.currentTarget, nb = $('bNew');
  const ongoing = G.match ? G.match.phase !== 'match-over' : !!G.saved;
  if (ongoing && Date.now() - confirmNew > 4000) {
    // текущая партия пропадёт — спросим ещё раз прямо на кнопке
    confirmNew = Date.now();
    nb.textContent = 'Начать заново? Текущая партия пропадёт'; nb.classList.add('confirm');
    setTimeout(() => { if (Date.now() - confirmNew >= 4000) { nb.textContent = 'Новая партия'; nb.classList.remove('confirm'); } }, 4100);
    return;
  }
  confirmNew = 0; nb.textContent = 'Новая партия'; nb.classList.remove('confirm');
  const name = (id, def) => ($(id).value.trim() || def).slice(0, 16);
  const vs = f.elements.vs.value === 'human' ? 'human' : 'bot';
  const level = Bot.LEVELS[f.elements.level.value] ? f.elements.level.value : 'master';
  G.saved = null;
  try { localStorage.removeItem(MKEY); } catch (err) { /* хранилище недоступно */ }
  newMatch({
    names: [name('p1', 'Игрок 1'), name('p2', 'Игрок 2')], vs, level,
    framesToWin: parseInt(f.elements.frames.value, 10) || 1,
    rule: f.elements.rule.value === 'simple' ? 'simple' : 'fbsr2025'
  });
});
function syncVs() {
  const bot = $('newGame').elements.vs.value !== 'human';
  $('p2wrap').hidden = bot; $('levelSet').hidden = !bot;
}
for (const el of document.querySelectorAll('input[name=vs]')) el.addEventListener('change', syncVs);
try {
  const saved = JSON.parse(localStorage.getItem(GKEY) || 'null');
  if (saved && Array.isArray(saved.names)) {
    $('p1').value = saved.names[0] || 'Игрок 1'; $('p2').value = saved.names[1] || 'Игрок 2';
    const f = $('newGame');
    for (const r of f.elements.frames) r.checked = r.value === String(saved.framesToWin);
    for (const r of f.elements.rule) r.checked = r.value === saved.rule;
    if (saved.vs) for (const r of f.elements.vs) r.checked = r.value === saved.vs;
    if (saved.level) for (const r of f.elements.level) r.checked = r.value === saved.level;
  }
} catch (e) { /* хранилище недоступно */ }
syncVs();
loadSaved();
if (G.saved) $('bResume').hidden = false;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('home').classList.contains('open') && G.match) { $('home').classList.remove('open'); setTimeout(botStep, 0); } });

// кнопка «Назад» на Android: закрывает панель или меню, в игре открывает меню, из главного меню — выход
if (Capacitor.isNativePlatform()) {
  NativeApp.addListener('backButton', () => {
    if ($('lab').classList.contains('open')) { $('lab').classList.remove('open'); return; }
    if ($('menu').classList.contains('open')) { closeMenu(); return; }
    if ($('home').classList.contains('open')) {
      if (G.match && G.match.phase !== 'match-over') { $('home').classList.remove('open'); setTimeout(botStep, 0); }
      else NativeApp.exitApp();
      return;
    }
    openHome();
  });
}

// ---------- запуск ----------
const roStage = new ResizeObserver(() => resize());
roStage.observe($('cwrap'));
const roCtl = new ResizeObserver(() => { drawSpin(); drawPower(); });
roCtl.observe($('ctl'));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { S.dirty = true; drawSpin(); });
window.claude?.hot?.snapshot?.(() => ({ snap: S.sim.snapshot(), sel: S.sel, aim: S.aim, power: S.power, spin: S.spin }));
function start(data) {
  syncRows();
  if (data && data.snap && data.snap.balls && data.snap.balls.length) {
    S.sim.restore(data.snap); S.sel = data.sel || 0; S.aim = data.aim || 0; S.power = data.power ?? 0.45; S.spin = data.spin || [0, 0];
    resize(); updateUI();
  } else setup('rack');
  requestAnimationFrame((t) => { lastTs = t; frame(t); });
}
window.PyramidLab = { S, G, BC, setup, shoot, replay, undo, newMatch, openHome, toScreen, botActs, saveMatch, resumeSaved,
  // для проверок: 3D-вид и мгновенный переход камеры без анимации
  v3: () => v3, snap3d: () => { if (v3) { v3.camInit = false; S.dirty = true; } } };
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
}
