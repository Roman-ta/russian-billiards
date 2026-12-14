// Стол в 3D на Three.js. Координаты те же, что у физики: x вдоль стола, y поперёк, z вверх, сукно — z = 0.
// Геометрия резины, губок и луз строится из той же модели, что считает физика (buildTable), — что видно, то и считается.
// Рисуем только по запросу: render() возвращает true, пока идёт анимация камеры или падение шара.

import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { Sim, Vec2 } from '../physics';
import type { Jaw, Piece, Pocket } from '../physics/table';
import {
  ballTexture, blobTexture, clothTexture, clubEnvironment, leatherTexture, napTexture, netTexture, railTexture, woodSideTexture,
} from './textures';

export type CamMode = 'table' | 'cue';

/** Что показать в кадре помимо шаров */
export interface ViewState {
  /** Идёт удар (шары катятся) */
  moving: boolean;
  /** Чей прицел показать: индекс шара или −1 */
  aimBall: number;
  aim: number;
  power: number;
  /** Точка удара в долях радиуса: a — винт, b — накат (+) / оттяжка (−) */
  spin: [number, number];
  /** Подъём кия, градусы */
  elev: number;
  /** Белые линии прицела в координатах стола; w — толщина, px */
  lines: Array<{ pts: Vec2[]; w: number }>;
  /** «Призрак» — где биток коснётся прицельного */
  ghost: Vec2 | null;
  /** Кольцо выбора вокруг шара или −1 */
  ring: number;
  /** Подсветить дом (разбой) */
  kitchen: boolean;
  /** Отметить все шары (снятие штрафного) */
  penalty: boolean;
  /** Удар кием: когда начался (performance.now) и откуда бил — для анимации кия */
  stroke: { t0: number; ball: number; from: Vec2; aim: number; power: number; spin: [number, number]; elev: number } | null;
}

interface Hole { pk: Pocket; c: Vec2; ro: number }
interface PotAnim { t0: number; from: THREE.Vector3; v: Vec2; slot: THREE.Vector3 }

const RAIL_TOP = 0.051;
const CUSHION_TOP = 0.0495;
/** Сукно уходит под брус на столько от линии носиков, м */
const CLOTH_EXT = 0.135;
const STROKE_IN = 0.11, STROKE_OUT = 0.5;

const unit2 = (x: number, y: number): Vec2 => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

/** Точки закругления губки от A (конец носика) до B (начало грани), как в 2D */
function arcPts(j: Jaw, n = 12): Vec2[] {
  if (j.r <= 0) return [[j.A[0], j.A[1]], [j.B[0], j.B[1]]];
  const a0 = Math.atan2(j.A[1] - j.C[1], j.A[0] - j.C[0]), a1 = Math.atan2(j.B[1] - j.C[1], j.B[0] - j.C[0]);
  let da = a1 - a0;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  const out: Vec2[] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + da * i / n; out.push([j.C[0] + j.r * Math.cos(a), j.C[1] + j.r * Math.sin(a)]); }
  return out;
}

export class Table3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.02, 40);
  mode: CamMode = 'table';
  private sim: Sim;
  private R: number;
  private holes: Hole[] = [];
  private balls: THREE.Mesh[] = [];
  private shadows: THREE.Mesh[] = [];
  private ballGeo: THREE.SphereGeometry;
  private prevOn: boolean[] = [];
  private pots = new Map<number, PotAnim>();
  private cue = new THREE.Group();
  private lamps = new THREE.Group();
  private ghost: THREE.Mesh;
  private aimLines: Line2[] = [];
  private lineMats: LineMaterial[] = [];
  private ringLine: Line2;
  private penaltyLines: Line2[] = [];
  private kitchen = new THREE.Group();
  private lineKey = '';
  private size = { w: 1, h: 1, dpr: 1 };
  // камера: где сейчас и куда едет
  private camPos = new THREE.Vector3(0, -3, 5);
  private camTgt = new THREE.Vector3();
  private camInit = false;
  private lastT = 0;
  /** Пока игрок тянет по столу в виде из-за кия — камеру не двигаем */
  freeze = false;
  private raycaster = new THREE.Raycaster();

  constructor(canvas: HTMLCanvasElement, sim: Sim) {
    this.sim = sim; this.R = sim.R;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // нейтральная тонкомпрессия бережёт насыщенность сукна (ACES делает зелёный блёклым)
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.camera.up.set(0, 0, 1);
    this.scene.background = new THREE.Color('#0c0907');
    this.scene.environment = clubEnvironment(this.renderer, sim.T.L);
    this.scene.environmentIntensity = 0.5;
    this.ballGeo = new THREE.SphereGeometry(this.R, 48, 32);
    this.buildTable();
    this.buildLights();
    this.buildBalls();
    this.buildCue();
    const gm = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.26, depthWrite: false, toneMapped: false });
    this.ghost = new THREE.Mesh(this.ballGeo, gm);
    this.ghost.visible = false;
    this.scene.add(this.ghost);
    this.ringLine = this.makeLine('#e9c46a', 2.2, true);
    this.scene.add(this.kitchen);
    this.buildKitchen();
  }

  // ---------- стол ----------

  private buildTable(): void {
    const T = this.sim.T, P = this.sim.P, L = T.L, W = T.W, cd = T.cushionDepth, rw = T.railWidth;
    // отверстие лузы: чуть шире створа, начинается ровно на линии провала
    this.holes = T.pockets.map(pk => {
      const ro = (pk.kind === 'corner' ? P.cornerMouth : P.sideMouth) / 2 + 0.012;
      return { pk, ro, c: [pk.K[0] + pk.d[0] * (pk.fall + ro), pk.K[1] + pk.d[1] * (pk.fall + ro)] as Vec2 };
    });
    const nap = napTexture();
    nap.repeat.set(1 / 0.05, 1 / 0.05);

    // сукно с вырезами луз; вырез начинается ровно за линией провала, как в физике
    const ext = CLOTH_EXT, fw = L + 2 * ext, fh = W + 2 * ext;
    const cloth = new THREE.Shape();
    cloth.moveTo(-fw / 2, -fh / 2); cloth.lineTo(fw / 2, -fh / 2); cloth.lineTo(fw / 2, fh / 2); cloth.lineTo(-fw / 2, fh / 2); cloth.closePath();
    for (const h of this.holes) {
      const path = new THREE.Path(), pts: Vec2[] = [];
      for (let i = 0; i < 64; i++) {
        const a = i / 64 * Math.PI * 2, p: Vec2 = [h.c[0] + h.ro * Math.cos(a), h.c[1] + h.ro * Math.sin(a)];
        const along = (p[0] - h.pk.K[0]) * h.pk.d[0] + (p[1] - h.pk.K[1]) * h.pk.d[1];
        if (along >= h.pk.fall) pts.push(p);
        else {
          // точка ближе линии провала — переносим на саму линию
          const k = h.pk.fall - along;
          pts.push([p[0] + h.pk.d[0] * k, p[1] + h.pk.d[1] * k]);
        }
      }
      pts.forEach((p, i) => i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1]));
      path.closePath();
      cloth.holes.push(path);
    }
    const cmap = clothTexture(L, W, ext);
    cmap.repeat.set(1 / fw, 1 / fh); cmap.offset.set(0.5, 0.5);
    const clothMat = new THREE.MeshPhysicalMaterial({
      map: cmap, bumpMap: nap, bumpScale: 0.3, roughness: 0.96, metalness: 0, envMapIntensity: 0.35,
      sheen: 0.3, sheenRoughness: 0.8, sheenColor: new THREE.Color('#2e8f60'),
    });
    const clothMesh = new THREE.Mesh(new THREE.ShapeGeometry(cloth, 6), clothMat);
    this.scene.add(clothMesh);

    // резина: профиль носика протягивается вдоль куска между лузами — с подрезом снизу, как настоящая
    const cushMat = new THREE.MeshPhysicalMaterial({
      color: '#0b6e47', bumpMap: nap, bumpScale: 0.3, roughness: 0.94, metalness: 0, envMapIntensity: 0.35,
      sheen: 0.3, sheenRoughness: 0.8, sheenColor: new THREE.Color('#2e8f60'),
    });
    for (const pc of T.pieces) this.scene.add(new THREE.Mesh(this.cushionGeometry(pc, cd), cushMat));

    // брус: рамка с вырезами под лузы, лак отражает лампы
    const ox = L / 2 + cd + rw, oy = W / 2 + cd + rw;
    const frame = new THREE.Shape(), cr = 0.07;
    frame.moveTo(-ox + cr, -oy); frame.lineTo(ox - cr, -oy); frame.quadraticCurveTo(ox, -oy, ox, -oy + cr);
    frame.lineTo(ox, oy - cr); frame.quadraticCurveTo(ox, oy, ox - cr, oy); frame.lineTo(-ox + cr, oy);
    frame.quadraticCurveTo(-ox, oy, -ox, oy - cr); frame.lineTo(-ox, -oy + cr); frame.quadraticCurveTo(-ox, -oy, -ox + cr, -oy);
    const bev = 0.008;
    const open = this.openingContour(L / 2 + cd + bev, W / 2 + cd + bev, bev);
    const hole = new THREE.Path();
    open.forEach((p, i) => i ? hole.lineTo(p[0], p[1]) : hole.moveTo(p[0], p[1]));
    hole.closePath();
    frame.holes.push(hole);
    const bottom = -0.075;
    const railGeo = new THREE.ExtrudeGeometry(frame, {
      depth: RAIL_TOP - bottom - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 4, curveSegments: 24,
    });
    railGeo.translate(0, 0, bottom + bev);
    const rt = railTexture(L, W, cd, rw);
    rt.map.repeat.set(1 / rt.fw, 1 / rt.fh); rt.map.offset.set(0.5, 0.5);
    const side = woodSideTexture();
    side.repeat.set(2, 6);
    const railTop = new THREE.MeshPhysicalMaterial({ map: rt.map, roughness: 0.42, metalness: 0, clearcoat: 0.9, clearcoatRoughness: 0.12 });
    const railSide = new THREE.MeshPhysicalMaterial({ map: side, color: '#7a4a2c', roughness: 0.45, clearcoat: 0.7, clearcoatRoughness: 0.2 });
    this.scene.add(new THREE.Mesh(railGeo, [railTop, railSide]));

    // царга под брусом и ножки
    const bodyMat = new THREE.MeshStandardMaterial({ map: side, color: '#6b3d22', roughness: 0.55 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2 * ox - 0.06, 2 * oy - 0.06, 0.2), bodyMat);
    body.position.z = bottom - 0.1; this.scene.add(body);
    const legGeo = new THREE.CylinderGeometry(0.055, 0.04, 0.62, 20);
    legGeo.rotateX(Math.PI / 2);
    for (const x of [-ox + 0.18, 0, ox - 0.18]) for (const y of [-oy + 0.16, oy - 0.16]) {
      const leg = new THREE.Mesh(legGeo, bodyMat); leg.position.set(x, y, -0.49); this.scene.add(leg);
    }
    // пол: тёмный, под столом светлее от ламп
    const fc = document.createElement('canvas'); fc.width = fc.height = 256;
    const g = fc.getContext('2d')!, rg = g.createRadialGradient(128, 128, 10, 128, 128, 128);
    rg.addColorStop(0, '#3a2a1e'); rg.addColorStop(0.55, '#1c140e'); rg.addColorStop(1, '#0c0907');
    g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
    const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 8), new THREE.MeshBasicMaterial({ map: ft }));
    floor.position.z = -0.8; this.scene.add(floor);

    // лузы: кожаный обод на брусе, стенка вниз, под ней сетка
    const leather = leatherTexture(); leather.repeat.set(4, 1);
    const rimMat = new THREE.MeshPhysicalMaterial({ map: leather, color: '#8a5638', roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.4 });
    const wallMat = new THREE.MeshStandardMaterial({ color: '#1a0f09', roughness: 0.9, side: THREE.BackSide });
    const netMat = new THREE.MeshStandardMaterial({ map: netTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
    (netMat.map as THREE.Texture).repeat.set(10, 4);
    const brass = new THREE.MeshStandardMaterial({ color: '#c9a35b', metalness: 0.85, roughness: 0.28 });
    const ix = L / 2 + cd, iy = W / 2 + cd;
    for (const h of this.holes) {
      // обод — только там, где под ним брус (снаружи линии бруса)
      const rr = h.ro + 0.013, arc = this.arcOutside(h.c, rr, ix, iy);
      if (arc) {
        const curve = new THREE.CatmullRomCurve3(arc.map(p => new THREE.Vector3(p[0], p[1], RAIL_TOP + 0.002)));
        this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.0115, 12, false), rimMat));
        const curve2 = new THREE.CatmullRomCurve3(this.arcOutside(h.c, h.ro + 0.0005, ix, iy)!.map(p => new THREE.Vector3(p[0], p[1], RAIL_TOP + 0.001)));
        this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve2, 64, 0.0022, 6, false), brass));
      }
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(h.ro, h.ro * 0.94, 0.1, 40, 1, true), wallMat);
      wall.rotation.x = Math.PI / 2; wall.position.set(h.c[0], h.c[1], -0.05); this.scene.add(wall);
      // выше сукна стенка лузы — там, где брус: кожаная чашка до верха бруса
      const up = this.arcOutside(h.c, h.ro, ix - 0.012, iy - 0.012);
      if (up) {
        const a0 = Math.atan2(up[0][1] - h.c[1], up[0][0] - h.c[0]);
        let a1 = Math.atan2(up[up.length - 1][1] - h.c[1], up[up.length - 1][0] - h.c[0]);
        while (a1 <= a0) a1 += Math.PI * 2;
        // CylinderGeometry считает угол от оси +z локально; после поворота на 90° вокруг x это ось −y мира
        const cyl = new THREE.CylinderGeometry(h.ro, h.ro, RAIL_TOP + 0.004, 32, 1, true, 0, a1 - a0);
        cyl.rotateX(Math.PI / 2);
        const m = new THREE.Mesh(cyl, wallMat);
        m.rotation.z = a0 + Math.PI / 2;
        m.position.set(h.c[0], h.c[1], RAIL_TOP / 2); this.scene.add(m);
      }
      const net = new THREE.Mesh(new THREE.SphereGeometry(h.ro * 0.94, 28, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), netMat);
      net.rotation.x = Math.PI / 2; net.scale.set(1, 1.35, 1); net.position.set(h.c[0], h.c[1], -0.1); this.scene.add(net);
    }
  }

  /** Профиль резины вдоль куска между лузами: (отступ вглубь, высота) */
  private cushionGeometry(pc: Piece, cd: number): THREE.BufferGeometry {
    const h = this.sim.P.cushionHeight * this.sim.P.ballDiameter;
    // последняя точка — стенка вниз: у луз губка уходит в чашку лузы, а не висит над отверстием
    const prof: Array<[number, number]> = [
      [0.009, 0], [0.003, h * 0.62], [0.0004, h * 0.92], [0, h], [0.0025, h + 0.0034], [0.009, CUSHION_TOP - 0.0006], [0.02, CUSHION_TOP], [cd + 0.004, CUSHION_TOP + 0.0004], [cd + 0.004, -0.1],
    ];
    // путь по носику: грань губки 1 → закругление → носик → закругление → грань губки 2
    const out = (j: Jaw): Vec2 => {
      const fn = j.f[0] * pc.n[0] + j.f[1] * pc.n[1];
      const t = (-cd - ((j.B[0] - j.A[0]) * pc.n[0] + (j.B[1] - j.A[1]) * pc.n[1])) / (Math.abs(fn) < 1e-3 ? -1e-3 : fn);
      return [j.B[0] + j.f[0] * t, j.B[1] + j.f[1] * t];
    };
    const path: Vec2[] = [], body: Vec2[] = [];
    const push = (p: Vec2, b: Vec2) => { path.push(p); body.push(b); };
    const j1 = pc.j1, j2 = pc.j2;
    // грань губки идёт до линии бруса, но не дальше края лузы: дальше — отверстие
    const trim = (B: Vec2, F: Vec2): Vec2 => {
      let lo = 0, hi = 1;
      const inHole = (t: number) => { const x = B[0] + (F[0] - B[0]) * t, y = B[1] + (F[1] - B[1]) * t; return this.holes.some(h => Math.hypot(x - h.c[0], y - h.c[1]) < h.ro + 0.004); };
      if (!inHole(1)) return F;
      if (inHole(0)) return B;
      for (let it = 0; it < 20; it++) { const m = (lo + hi) / 2; if (inHole(m)) hi = m; else lo = m; }
      return [B[0] + (F[0] - B[0]) * lo, B[1] + (F[1] - B[1]) * lo];
    };
    const F1 = trim(j1.B, out(j1)), F2 = trim(j2.B, out(j2));
    push(F1, [-j1.nf[0], -j1.nf[1]]);
    for (let k = 1; k < 4; k++) { const t = k / 4; push([F1[0] + (j1.B[0] - F1[0]) * t, F1[1] + (j1.B[1] - F1[1]) * t], [-j1.nf[0], -j1.nf[1]]); }
    for (const p of arcPts(j1, 10).reverse()) push(p, unit2(j1.C[0] - p[0], j1.C[1] - p[1]));
    const nose = [-pc.n[0], -pc.n[1]] as Vec2;
    const a1 = j1.A, a2 = j2.A, len = Math.hypot(a2[0] - a1[0], a2[1] - a1[1]), steps = Math.max(2, Math.ceil(len / 0.25));
    for (let k = 1; k < steps; k++) push([a1[0] + (a2[0] - a1[0]) * k / steps, a1[1] + (a2[1] - a1[1]) * k / steps], nose);
    for (const p of arcPts(j2, 10)) push(p, unit2(j2.C[0] - p[0], j2.C[1] - p[1]));
    for (let k = 1; k < 4; k++) { const t = k / 4; push([j2.B[0] + (F2[0] - j2.B[0]) * t, j2.B[1] + (F2[1] - j2.B[1]) * t], [-j2.nf[0], -j2.nf[1]]); }
    push(F2, [-j2.nf[0], -j2.nf[1]]);
    // в закруглениях губок направление вглубь — к центру закругления; на стыках сглаживаем
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const np = prof.length;
    // вглубь не дальше края отверстия лузы
    const reach = (p: Vec2, b: Vec2): number => {
      let best = Infinity;
      for (const ho of this.holes) {
        const r = ho.ro + 0.002, dx = p[0] - ho.c[0], dy = p[1] - ho.c[1], bd = dx * b[0] + dy * b[1], c2 = dx * dx + dy * dy - r * r;
        if (c2 < 0) { best = 0.0015; continue; }
        const disc = bd * bd - c2;
        if (disc >= 0) { const t = -bd - Math.sqrt(disc); if (t > 0) best = Math.min(best, t); }
      }
      return best;
    };
    let s = 0;
    for (let i = 0; i < path.length; i++) {
      if (i) s += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
      const lim = Math.max(0.0015, reach(path[i], body[i]) - 0.001);
      let pl = 0;
      for (let k = 0; k < np; k++) {
        if (k) pl += Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]);
        const off = Math.min(prof[k][0], lim);
        pos.push(path[i][0] + body[i][0] * off, path[i][1] + body[i][1] * off, prof[k][1]);
        uv.push(s, pl);
      }
    }
    // обход треугольников: верх резины должен смотреть вверх при любом направлении пути
    const pd = unit2(a2[0] - a1[0], a2[1] - a1[1]), flip = pd[0] * nose[1] - pd[1] * nose[0] < 0;
    for (let i = 0; i + 1 < path.length; i++) for (let k = 0; k + 1 < np; k++) {
      const a = i * np + k, b = a + np;
      if (flip) idx.push(a, a + 1, b, a + 1, b + 1, b);
      else idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    // торцы в лузах: веер из середины сечения
    for (const i of [0, path.length - 1]) {
      const base = pos.length / 3;
      let cx = 0, cy = 0, cz = 0;
      for (let k = 0; k < np; k++) {
        const x = pos[(i * np + k) * 3], y = pos[(i * np + k) * 3 + 1], z = pos[(i * np + k) * 3 + 2];
        pos.push(x, y, z); uv.push(0, 0); cx += x / np; cy += y / np; cz += z / np;
      }
      pos.push(cx, cy, cz); uv.push(0, 0);
      const c = base + np;
      for (let k = 0; k < np; k++) {
        const k2 = (k + 1) % np;
        if ((i === 0) !== flip) idx.push(c, base + k2, base + k); else idx.push(c, base + k, base + k2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /** Вырез в брусе: прямоугольник поля, объединённый с кругами луз (по лучам из центра стола) */
  private openingContour(ix: number, iy: number, grow: number): Vec2[] {
    const n = 1440, out: Vec2[] = [];
    for (let i = 0; i < n; i++) {
      const th = i / n * Math.PI * 2, ex = Math.cos(th), ey = Math.sin(th);
      const rr = Math.min(Math.abs(ex) > 1e-9 ? ix / Math.abs(ex) : Infinity, Math.abs(ey) > 1e-9 ? iy / Math.abs(ey) : Infinity);
      let r = rr;
      for (const h of this.holes) {
        const rad = h.ro + 0.003 + grow, ec = ex * h.c[0] + ey * h.c[1], disc = ec * ec - (h.c[0] * h.c[0] + h.c[1] * h.c[1]) + rad * rad;
        if (disc < 0) continue;
        const t1 = ec - Math.sqrt(disc), t2 = ec + Math.sqrt(disc);
        if (t1 <= rr + 1e-6 && t2 > r) r = t2;
      }
      out.push([ex * r, ey * r]);
    }
    return out;
  }

  /** Дуга окружности (c, r), лежащая снаружи прямоугольника ±ix × ±iy (там, где под ободом брус) */
  private arcOutside(c: Vec2, r: number, ix: number, iy: number): Vec2[] | null {
    const n = 180, inside: boolean[] = [];
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, x = c[0] + r * Math.cos(a), y = c[1] + r * Math.sin(a); inside.push(Math.abs(x) <= ix && Math.abs(y) <= iy); }
    let start = inside.findIndex((v, i) => !v && inside[(i + n - 1) % n]);
    if (start < 0) { if (inside[0]) return null; start = 0; }
    const pts: Vec2[] = [];
    for (let k = 0; k <= n; k++) {
      const i = (start + k) % n;
      if (inside[i]) break;
      const a = i / n * Math.PI * 2; pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
    }
    return pts.length > 2 ? pts : null;
  }

  private buildLights(): void {
    const L = this.sim.T.L;
    // снизу шары подсвечивает отражённый от сукна зелёный свет
    this.scene.add(new THREE.HemisphereLight('#fff1dc', '#2f7a52', 0.35));
    // три лампы над столом: тёплый свет, к бортам темнее
    for (const x of [-L / 3, 0, L / 3]) {
      const s = new THREE.SpotLight('#ffe8c8', 5.2, 5, Math.PI * 0.27, 0.95, 1.7);
      s.position.set(x, 0, 1.05); s.target.position.set(x, 0, 0);
      this.scene.add(s, s.target);
    }
    // светильник: штанга и три плафона
    const shadeMat = new THREE.MeshStandardMaterial({ color: '#1f3a2a', metalness: 0.5, roughness: 0.35, side: THREE.DoubleSide });
    const inner = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.0, 1.6), side: THREE.BackSide });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(L * 0.82, 0.03, 0.03), new THREE.MeshStandardMaterial({ color: '#2a1d12', metalness: 0.6, roughness: 0.4 }));
    bar.position.z = 1.32; this.lamps.add(bar);
    for (const x of [-L / 3, 0, L / 3]) {
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.24, 0.2, 32, 1, true), shadeMat);
      cone.rotation.x = Math.PI / 2; cone.position.set(x, 0, 1.17); this.lamps.add(cone);
      const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.235, 0.19, 32, 1, true), inner);
      glow.rotation.x = Math.PI / 2; glow.position.set(x, 0, 1.17); this.lamps.add(glow);
    }
    this.scene.add(this.lamps);
  }

  private buildBalls(): void {
    const blob = blobTexture();
    const shGeo = new THREE.PlaneGeometry(this.R * 4.2, this.R * 4.2);
    for (const b of this.sim.balls) {
      const mat = new THREE.MeshPhysicalMaterial({
        map: ballTexture(b.num), roughness: 0.18, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04,
      });
      const m = new THREE.Mesh(this.ballGeo, mat);
      this.scene.add(m); this.balls.push(m);
      const sh = new THREE.Mesh(shGeo, new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: 0.85, toneMapped: false }));
      sh.renderOrder = 1; this.scene.add(sh); this.shadows.push(sh);
      this.prevOn.push(b.on);
    }
  }

  private buildCue(): void {
    // кий вдоль локальной оси +y: наклейка в начале координат, турняк дальше
    const shaftMat = new THREE.MeshPhysicalMaterial({ color: '#ead6aa', roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    const buttMat = new THREE.MeshPhysicalMaterial({ map: woodSideTexture(), color: '#5a2c16', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
    const brass = new THREE.MeshStandardMaterial({ color: '#d2ad62', metalness: 0.9, roughness: 0.25 });
    const part = (r0: number, r1: number, y0: number, y1: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, y1 - y0, 24), mat);
      m.position.y = (y0 + y1) / 2; this.cue.add(m);
    };
    part(0.0064, 0.0065, 0, 0.004, new THREE.MeshStandardMaterial({ color: '#3a6fc2', roughness: 0.95 }));
    part(0.0065, 0.0066, 0.004, 0.02, new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.3 }));
    part(0.0066, 0.0098, 0.02, 0.98, shaftMat);
    part(0.0099, 0.0102, 0.98, 0.995, brass);
    part(0.0102, 0.0146, 0.995, 1.45, buttMat);
    part(0.0142, 0.0146, 1.36, 1.368, brass);
    part(0.0147, 0.015, 1.45, 1.47, new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.6 }));
    this.cue.visible = false;
    this.scene.add(this.cue);
  }

  private buildKitchen(): void {
    const T = this.sim.T, L = T.L, W = T.W;
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(L / 4, W), new THREE.MeshBasicMaterial({ color: '#e9c46a', transparent: true, opacity: 0.05, depthWrite: false, toneMapped: false }));
    fill.position.set(-L / 2 + L / 8, 0, 0.0008); this.kitchen.add(fill);
    const line = this.makeLine('#e9c46a', 1.6, false);
    (line.geometry as LineGeometry).setPositions([-L / 4, -W / 2, 0.0012, -L / 4, W / 2, 0.0012]);
    line.computeLineDistances();
    this.scene.remove(line); this.kitchen.add(line);
    this.kitchen.visible = false;
  }

  // ---------- линии ----------

  private makeLine(color: string, width: number, outline: boolean): Line2 {
    const mat = new LineMaterial({ color, linewidth: width, transparent: true, opacity: 0.96, depthWrite: false, toneMapped: false });
    mat.resolution.set(this.size.w / this.size.dpr, this.size.h / this.size.dpr);
    this.lineMats.push(mat);
    const l = new Line2(new LineGeometry(), mat);
    l.renderOrder = 3;
    if (outline) {
      const om = new LineMaterial({ color: '#000000', linewidth: width + 2.4, transparent: true, opacity: 0.42, depthWrite: false });
      om.resolution.set(this.size.w / this.size.dpr, this.size.h / this.size.dpr);
      this.lineMats.push(om);
      const o = new Line2(l.geometry as LineGeometry, om);
      o.renderOrder = 2;
      l.userData.outline = o;
      this.scene.add(o);
    }
    l.visible = false;
    this.scene.add(l);
    return l;
  }

  private setLine(l: Line2, pts: Vec2[] | null, z: number): void {
    const o = l.userData.outline as Line2 | undefined;
    if (!pts || pts.length < 2) { l.visible = false; if (o) o.visible = false; return; }
    const arr: number[] = [];
    for (const p of pts) arr.push(p[0], p[1], z);
    (l.geometry as LineGeometry).setPositions(arr);
    l.computeLineDistances();
    l.visible = true; if (o) o.visible = true;
  }

  private circle(c: Vec2, r: number, n = 64): Vec2[] {
    const out: Vec2[] = [];
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
    return out;
  }

  // ---------- кадр ----------

  resize(w: number, h: number, dpr: number): void {
    this.size = { w: Math.max(1, Math.round(w * dpr)), h: Math.max(1, Math.round(h * dpr)), dpr };
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    for (const m of this.lineMats) m.resolution.set(w, h);
  }

  setMode(m: CamMode): void { this.mode = m; this.freeze = false; }

  /** Вид на весь стол: камера над серединой со стороны ближнего длинного борта, стол целиком в кадре */
  private tablePose(): { pos: THREE.Vector3; tgt: THREE.Vector3; fov: number } {
    const T = this.sim.T, ox = T.L / 2 + T.cushionDepth + T.railWidth, oy = T.W / 2 + T.cushionDepth + T.railWidth;
    const fov = 34, tilt = 24 * Math.PI / 180, tgt = new THREE.Vector3(0, 0.03, 0);
    const dir = new THREE.Vector3(0, -Math.sin(tilt), Math.cos(tilt));
    const cam = this.camera.clone(); cam.fov = fov; cam.updateProjectionMatrix();
    const corners: THREE.Vector3[] = [];
    for (const x of [-ox, ox]) for (const y of [-oy, oy]) for (const z of [-0.08, RAIL_TOP + 0.01]) corners.push(new THREE.Vector3(x, y, z));
    let lo = 1, hi = 30;
    for (let it = 0; it < 30; it++) {
      const d = (lo + hi) / 2;
      cam.position.copy(tgt).addScaledVector(dir, d); cam.up.set(0, 0, 1); cam.lookAt(tgt); cam.updateMatrixWorld();
      let ok = true;
      for (const c of corners) { const p = c.clone().project(cam); if (Math.abs(p.x) > 0.965 || Math.abs(p.y) > 0.93) { ok = false; break; } }
      if (ok) hi = d; else lo = d;
    }
    return { pos: tgt.clone().addScaledVector(dir, hi), tgt, fov };
  }

  /** Вид из-за кия: за битком по линии прицела, чуть выше стола */
  private cuePose(b: Vec2, aim: number, elev: number): { pos: THREE.Vector3; tgt: THREE.Vector3; fov: number } {
    const ux = Math.cos(aim), uy = Math.sin(aim), back = 1.05, hgt = 0.42 + Math.max(0, elev - 5) * 0.012;
    return {
      pos: new THREE.Vector3(b[0] - ux * back, b[1] - uy * back, hgt),
      tgt: new THREE.Vector3(b[0] + ux * 0.62, b[1] + uy * 0.62, 0),
      fov: 52,
    };
  }

  /** Точка стола под пальцем (на высоте центров шаров) */
  worldAt(x: number, y: number): Vec2 | null {
    const w = this.size.w / this.size.dpr, h = this.size.h / this.size.dpr;
    this.raycaster.setFromCamera(new THREE.Vector2(x / w * 2 - 1, -(y / h) * 2 + 1), this.camera);
    const r = this.raycaster.ray, dz = r.direction.z;
    if (Math.abs(dz) < 1e-6) return null;
    const t = (this.R - r.origin.z) / dz;
    if (t <= 0) return null;
    return [r.origin.x + r.direction.x * t, r.origin.y + r.direction.y * t];
  }

  /** Сколько пикселей экрана приходится на метр стола возле точки p */
  pxPerM(p: Vec2): number {
    const w = this.size.w / this.size.dpr, h = this.size.h / this.size.dpr;
    const a = new THREE.Vector3(p[0], p[1], this.R).project(this.camera), b = new THREE.Vector3(p[0] + 0.05, p[1], this.R).project(this.camera);
    const c = new THREE.Vector3(p[0], p[1] + 0.05, this.R).project(this.camera);
    const d1 = Math.hypot((b.x - a.x) * w / 2, (b.y - a.y) * h / 2), d2 = Math.hypot((c.x - a.x) * w / 2, (c.y - a.y) * h / 2);
    return Math.max(1, (d1 + d2) / 2 / 0.05);
  }

  /** Куда в сетке лузы ложится k-й упавший в неё шар */
  private slot(h: Hole, k: number): THREE.Vector3 {
    const R = this.R, base = -0.1 - h.ro * 0.94 * 1.35 + R + 0.004;
    if (k === 0) return new THREE.Vector3(h.c[0], h.c[1], base);
    const ring = k <= 3 ? 1 : 2, i = ring === 1 ? k - 1 : k - 4, n = ring === 1 ? 3 : 4;
    const a = i / n * Math.PI * 2 + ring * 0.7, rad = ring === 1 ? R * 1.05 : R * 0.6;
    return new THREE.Vector3(h.c[0] + Math.cos(a) * rad, h.c[1] + Math.sin(a) * rad, base + (ring === 1 ? R * 1.2 : R * 2.6));
  }

  /** Нарисовать кадр. Возвращает true, если нужен следующий (едет камера, падает шар, бьёт кий) */
  render(st: ViewState, now: number): boolean {
    const sim = this.sim, R = this.R;
    const dt = this.lastT ? Math.min(0.1, (now - this.lastT) / 1000) : 1;
    this.lastT = now;
    let more = false;

    // шары на столе, падающие и лежащие в сетках
    const inPocket = new Map<number, number[]>();
    sim.balls.forEach((b, i) => { if (!b.on && b.pocket >= 0) { const a = inPocket.get(b.pocket) || []; a.push(i); inPocket.set(b.pocket, a); } });
    for (const a of inPocket.values()) a.sort((x, y) => sim.balls[x].potTime - sim.balls[y].potTime);
    sim.balls.forEach((b, i) => {
      const m = this.balls[i], sh = this.shadows[i];
      m.quaternion.set(b.q[1], b.q[2], b.q[3], b.q[0]);
      if (b.on) {
        this.pots.delete(i);
        let z = R;
        if (b.holeT >= 0) { const t = sim.time - b.holeT; z = R - 0.5 * 9.81 * t * t; }
        m.position.set(b.p[0], b.p[1], z); m.visible = true;
        sh.visible = z > R * 0.5; sh.position.set(b.p[0] + 0.004, b.p[1] - 0.006, 0.0006);
      } else if (b.pocket >= 0) {
        const h = this.holes[b.pocket], k = (inPocket.get(b.pocket) || []).indexOf(i), slot = this.slot(h, Math.max(0, k));
        if (this.prevOn[i]) this.pots.set(i, { t0: now, from: new THREE.Vector3(b.p[0], b.p[1], R), v: [b.potV[0], b.potV[1]], slot });
        const an = this.pots.get(i);
        if (an) {
          const t = (now - an.t0) / 1000, dur = 0.45;
          if (t >= dur) { this.pots.delete(i); m.position.copy(slot); }
          else {
            const k2 = t / dur, e = k2 * k2;
            const x = an.from.x + an.v[0] * Math.min(t, 0.08), y = an.from.y + an.v[1] * Math.min(t, 0.08);
            m.position.set(x + (slot.x - x) * e, y + (slot.y - y) * e, an.from.z + (slot.z - an.from.z) * Math.min(1, k2 * 1.3));
            more = true;
          }
        } else m.position.copy(slot);
        m.visible = true; sh.visible = false;
      } else { m.visible = false; sh.visible = false; }
      this.prevOn[i] = b.on;
    });

    // кий: пока целимся — оттянут по силе; после удара — бросок вперёд и уход
    let cueBall = -1, cueAim = 0, cueSpin: [number, number] = [0, 0], cueElev = 0, pull = 0;
    if (st.stroke) {
      const t = (now - st.stroke.t0) / 1000, p0 = 0.012 + st.stroke.power * 0.17;
      cueBall = st.stroke.ball; cueAim = st.stroke.aim; cueSpin = st.stroke.spin; cueElev = st.stroke.elev;
      if (t < STROKE_IN) { const k = t / STROKE_IN; pull = p0 * (1 - k * k); more = true; }
      else if (t < STROKE_IN + STROKE_OUT) { const k = (t - STROKE_IN) / STROKE_OUT; pull = -0.035 * Math.sin(Math.min(1, k * 3) * Math.PI / 2) + k * k * 0.25; more = true; }
      else cueBall = -1;
    } else if (st.aimBall >= 0 && !st.moving) {
      cueBall = st.aimBall; cueAim = st.aim; cueSpin = st.spin; cueElev = st.elev; pull = 0.012 + st.power * 0.17;
    }
    if (cueBall >= 0) {
      // биток там, где стоял в момент удара: кий бьёт туда, даже когда шар уже покатился
      const from = st.stroke ? st.stroke.from : sim.balls[cueBall].p;
      const ux = Math.cos(cueAim), uy = Math.sin(cueAim), el = cueElev * Math.PI / 180;
      const a = cueSpin[0] * R, bb = cueSpin[1] * R, depth = Math.sqrt(Math.max(0, R * R - a * a - bb * bb));
      const tip = new THREE.Vector3(from[0] - ux * (depth + pull) + uy * a, from[1] - uy * (depth + pull) - ux * a, R + bb);
      const dir = new THREE.Vector3(-ux * Math.cos(el), -uy * Math.cos(el), Math.sin(el)).normalize();
      this.cue.position.copy(tip);
      this.cue.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.cue.visible = true;
    } else this.cue.visible = false;

    // линии прицела, «призрак», кольцо
    const key = st.aimBall >= 0 && !st.moving ? JSON.stringify([st.lines.map(l => l.pts.map(p => [p[0].toFixed(4), p[1].toFixed(4)])), st.ghost]) : '';
    if (key !== this.lineKey) {
      this.lineKey = key;
      while (this.aimLines.length < st.lines.length) this.aimLines.push(this.makeLine('#ffffff', 2, true));
      this.aimLines.forEach((l, i) => {
        const ln = key ? st.lines[i] : undefined;
        if (ln) (l.material as LineMaterial).linewidth = ln.w;
        this.setLine(l, ln ? ln.pts : null, 0.0015);
      });
      if (key && st.ghost) { this.ghost.position.set(st.ghost[0], st.ghost[1], R); this.ghost.visible = true; }
      else this.ghost.visible = false;
      if (!this.ghostRing) this.ghostRing = this.makeLine('#ffffff', 1.3, true);
      this.setLine(this.ghostRing, key && st.ghost ? this.circle(st.ghost, R) : null, R);
    }
    if (st.ring >= 0 && sim.balls[st.ring] && sim.balls[st.ring].on && !st.moving) this.setLine(this.ringLine, this.circle(sim.balls[st.ring].p, R * 1.45), 0.0012);
    else this.setLine(this.ringLine, null, 0);
    const pen = st.penalty ? sim.balls.filter(b => b.on) : [];
    while (this.penaltyLines.length < pen.length) this.penaltyLines.push(this.makeLine('#efe6d6', 1.5, true));
    this.penaltyLines.forEach((l, i) => this.setLine(l, pen[i] ? this.circle(pen[i].p, R * 1.45) : null, 0.0012));
    this.kitchen.visible = st.kitchen;

    // камера
    const aimB = st.aimBall >= 0 ? sim.balls[st.aimBall] : null;
    const strokeT = st.stroke ? (now - st.stroke.t0) / 1000 : 99;
    let want = this.tablePose();
    if (this.mode === 'cue') {
      if (aimB && aimB.on && !st.moving) want = this.cuePose(aimB.p, st.aim, st.elev);
      else if (st.stroke && strokeT < 0.7) want = this.cuePose(st.stroke.from, st.stroke.aim, st.stroke.elev);
    }
    if (!this.camInit) { this.camPos.copy(want.pos); this.camTgt.copy(want.tgt); this.camera.fov = want.fov; this.camInit = true; }
    if (!this.freeze) {
      const k = 1 - Math.exp(-dt / 0.16);
      this.camPos.lerp(want.pos, k); this.camTgt.lerp(want.tgt, k);
      this.camera.fov += (want.fov - this.camera.fov) * k;
      if (this.camPos.distanceTo(want.pos) > 0.002 || this.camTgt.distanceTo(want.tgt) > 0.002 || Math.abs(this.camera.fov - want.fov) > 0.05) more = true;
    }
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camTgt);
    this.lamps.visible = this.camPos.z < 1.0;
    this.camera.updateProjectionMatrix();

    this.renderer.render(this.scene, this.camera);
    return more;
  }

  private ghostRing: Line2 | null = null;

  dispose(): void { this.renderer.dispose(); }
}
