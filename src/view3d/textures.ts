// Текстуры стола и шаров рисуются кодом на canvas: чужих фото не берём (права).
// Свои фото из клуба потом можно подставить вместо любой из них.

import * as THREE from 'three';
import { mulberry32 } from '../physics';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

function tex(c: HTMLCanvasElement, srgb = true, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Плавный шум: сумма синусов с разными частотами, без зависимостей */
function smoothNoise(rnd: () => number, n: number): (x: number, y: number) => number {
  const w: Array<[number, number, number, number]> = [];
  for (let i = 0; i < n; i++) w.push([(rnd() - 0.5) * 2 * (1 + i), (rnd() - 0.5) * 2 * (1 + i), rnd() * 6.283, 1 / (1 + i)]);
  return (x, y) => { let s = 0; for (const [a, b, p, k] of w) s += Math.sin(a * x + b * y + p) * k; return s; };
}

/**
 * Сукно в координатах стола: ровный зелёный с едва заметными пятнами,
 * полумрак у резины и линия дома (точек на сукне нет — так решил чемпион).
 * ext — на сколько сукно уходит под борта от линии носиков, м.
 */
export function clothTexture(L: number, W: number, ext: number): THREE.CanvasTexture {
  const fw = L + 2 * ext, fh = W + 2 * ext, px = 2048, py = Math.round(px * fh / fw);
  const [c, g] = canvas(px, py), s = px / fw;
  const X = (x: number) => (x + fw / 2) * s, Y = (y: number) => (fh / 2 - y) * s;
  g.fillStyle = '#0a6a44'; g.fillRect(0, 0, px, py);
  // пятна чуть светлее и темнее — сукно не бывает идеально ровным
  const img = g.getImageData(0, 0, px, py), d = img.data, nz = smoothNoise(mulberry32(5150), 7);
  for (let j = 0; j < py; j += 1) for (let i = 0; i < px; i += 1) {
    const v = nz(i / px * 9, j / py * 5) * 2.2, k = (j * px + i) * 4;
    d[k] = Math.max(0, d[k] + v); d[k + 1] = Math.max(0, d[k + 1] + v * 1.6); d[k + 2] = Math.max(0, d[k + 2] + v);
  }
  g.putImageData(img, 0, 0);
  // полумрак у резины: внутри поля тёмная полоса вдоль носиков
  const edge = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number, a: number) => {
    const e = g.createLinearGradient(X(x0), Y(y0), X(x1), Y(y1));
    e.addColorStop(0, 'rgba(0,10,5,' + a + ')'); e.addColorStop(1, 'rgba(0,10,5,0)');
    g.fillStyle = e; g.fillRect(X(rx), Y(ry + rh), rw * s, rh * s);
  };
  for (const [dd, a] of [[0.05, 0.5], [0.22, 0.12]] as const) {
    edge(0, W / 2, 0, W / 2 - dd, -fw / 2, W / 2 - dd, fw, dd, a);
    edge(0, -W / 2, 0, -W / 2 + dd, -fw / 2, -W / 2, fw, dd, a);
    edge(L / 2, 0, L / 2 - dd, 0, L / 2 - dd, -fh / 2, dd, fh, a);
    edge(-L / 2, 0, -L / 2 + dd, 0, -L / 2, -fh / 2, dd, fh, a);
  }
  // линия дома
  g.fillStyle = 'rgba(255,255,255,.17)';
  g.fillRect(X(-L / 4) - 1, Y(W / 2), 2, W * s);
  return tex(c);
}

/** Ворс сукна: мелкий шум для рельефа, повторяется */
export function napTexture(): THREE.CanvasTexture {
  const n = 256, [c, g] = canvas(n, n), img = g.createImageData(n, n), rnd = mulberry32(20261214);
  for (let i = 0; i < n * n; i++) {
    const v = 128 + (rnd() - 0.5) * 90, k = i * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, false, true);
}

/**
 * Брус из ореха в координатах стола: на длинных бортах волокна вдоль x, на коротких — вдоль y,
 * на углах косые стыки; перламутровые марки. Как в 2D, только крупнее.
 */
export function railTexture(L: number, W: number, cd: number, rw: number): { map: THREE.CanvasTexture; fw: number; fh: number } {
  const ox = L / 2 + cd + rw, oy = W / 2 + cd + rw, ix = L / 2 + cd, iy = W / 2 + cd;
  const fw = 2 * ox + 0.04, fh = 2 * oy + 0.04, px = 2048, py = Math.round(px * fh / fw), s = px / fw;
  const [c, g] = canvas(px, py), rnd = mulberry32(77);
  g.setTransform(s, 0, 0, -s, px / 2, py / 2);
  const base = g.createLinearGradient(-ox, -oy, ox, oy);
  base.addColorStop(0, '#4c2713'); base.addColorStop(0.5, '#5b301a'); base.addColorStop(1, '#472411');
  g.fillStyle = base; g.fillRect(-fw / 2, -fh / 2, fw, fh);
  const quad = (pts: number[][]) => { g.beginPath(); pts.forEach((v, i) => i ? g.lineTo(v[0], v[1]) : g.moveTo(v[0], v[1])); g.closePath(); };
  const grain = (pts: number[][], horiz: boolean, a0: number, a1: number, s0: number, s1: number) => {
    g.save(); quad(pts); g.clip();
    for (let i = 0; i < 90; i++) {
      const c0 = a0 + (a1 - a0) * (i + rnd()) / 90;
      const amp = 0.001 + rnd() * 0.003, f1 = 1.5 + rnd() * 5, f2 = 8 + rnd() * 18, p1 = rnd() * 6.283, p2 = rnd() * 6.283;
      g.beginPath();
      for (let q = s0, k = 0; q <= s1 + 0.01; q += 0.01, k++) {
        const cc = c0 + amp * Math.sin(q * f1 + p1) + amp * 0.35 * Math.sin(q * f2 + p2);
        if (k) g.lineTo(horiz ? q : cc, horiz ? cc : q); else g.moveTo(horiz ? q : cc, horiz ? cc : q);
      }
      const dark = rnd() < 0.7;
      g.strokeStyle = dark ? 'rgba(26,10,3,' + (0.1 + rnd() * 0.25).toFixed(3) + ')' : 'rgba(255,210,160,' + (0.03 + rnd() * 0.06).toFixed(3) + ')';
      g.lineWidth = (0.4 + rnd() * 1.4) / s; g.stroke();
    }
    g.restore();
  };
  const OX = fw / 2, OY = fh / 2;
  grain([[-OX, OY], [OX, OY], [ix, iy], [-ix, iy]], true, iy, OY, -OX, OX);
  grain([[-OX, -OY], [OX, -OY], [ix, -iy], [-ix, -iy]], true, -iy, -OY, -OX, OX);
  grain([[-OX, -OY], [-OX, OY], [-ix, iy], [-ix, -iy]], false, -ix, -OX, -OY, OY);
  grain([[OX, -OY], [OX, OY], [ix, iy], [ix, -iy]], false, ix, OX, -OY, OY);
  g.strokeStyle = 'rgba(18,7,2,.6)'; g.lineWidth = 1.2 / s;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) { g.beginPath(); g.moveTo(sx * ix, sy * iy); g.lineTo(sx * OX, sy * OY); g.stroke(); }
  // марки — перламутровые ромбы посередине бруса
  const sl = 0.014, sw = sl * 0.55;
  const sight = (x: number, y: number, horiz: boolean) => {
    const u = horiz ? [sl, 0] : [0, sl], v = horiz ? [0, sw] : [sw, 0];
    quad([[x - u[0], y - u[1]], [x + v[0], y + v[1]], [x + u[0], y + u[1]], [x - v[0], y - v[1]]]);
    const pg = g.createLinearGradient(x - u[0] - v[0], y - u[1] - v[1], x + u[0] + v[0], y + u[1] + v[1]);
    pg.addColorStop(0, '#fbf7ee'); pg.addColorStop(0.45, '#d9d2c6'); pg.addColorStop(0.7, '#e9f0f2'); pg.addColorStop(1, '#f3ede2');
    g.fillStyle = pg; g.fill(); g.strokeStyle = 'rgba(40,20,8,.7)'; g.lineWidth = 1 / s; g.stroke();
  };
  const yr = W / 2 + cd + rw * 0.5, xr = L / 2 + cd + rw * 0.5;
  for (const k of [-3, -2, -1, 1, 2, 3]) for (const sy of [-1, 1]) sight(k * L / 8, sy * yr, true);
  for (const k of [-1, 0, 1]) for (const sx of [-1, 1]) sight(sx * xr, k * W / 4, false);
  return { map: tex(c), fw, fh };
}

/** Тёмный орех для боковин бруса и царги: волокна вдоль, повторяется */
export function woodSideTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 128), rnd = mulberry32(9090);
  g.fillStyle = '#3b1d0e'; g.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 60; i++) {
    const y0 = rnd() * 128, amp = 1 + rnd() * 3, f = 0.01 + rnd() * 0.03, p = rnd() * 6.283;
    g.beginPath();
    for (let x = 0; x <= 512; x += 4) { const y = y0 + amp * Math.sin(x * f + p); if (x) g.lineTo(x, y); else g.moveTo(x, y); }
    g.strokeStyle = rnd() < 0.7 ? 'rgba(20,8,2,.35)' : 'rgba(255,200,150,.07)'; g.lineWidth = 0.6 + rnd() * 1.6; g.stroke();
  }
  return tex(c, true, true);
}

/** Кожа луз: тёмно-коричневая с мелкими порами */
export function leatherTexture(): THREE.CanvasTexture {
  const n = 256, [c, g] = canvas(n, n), img = g.createImageData(n, n), rnd = mulberry32(4242);
  for (let i = 0; i < n * n; i++) {
    const v = rnd(), k = i * 4, dark = v < 0.08 ? 0.55 : 1;
    img.data[k] = 74 * dark + v * 10; img.data[k + 1] = 40 * dark + v * 6; img.data[k + 2] = 24 * dark + v * 4; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, true, true);
}

/** Сетка лузы: светлые нити ромбами, ячейки прозрачные */
export function netTexture(): THREE.CanvasTexture {
  const n = 128, [c, g] = canvas(n, n);
  g.clearRect(0, 0, n, n);
  g.strokeStyle = 'rgba(236,226,206,1)'; g.lineWidth = 5;
  g.beginPath();
  for (const k of [-n, 0, n]) { g.moveTo(k, 0); g.lineTo(k + n, n); g.moveTo(k + n, 0); g.lineTo(k, n); }
  g.stroke();
  // узлы
  g.fillStyle = 'rgba(245,238,222,1)';
  for (const [x, y] of [[0, 0], [n, 0], [0, n], [n, n], [n / 2, n / 2]]) { g.beginPath(); g.arc(x, y, 5, 0, 6.283); g.fill(); }
  return tex(c, true, true);
}

/** Мягкая тень под шаром: тёмное пятно с размытым краем */
export function blobTexture(): THREE.CanvasTexture {
  const n = 128, [c, g] = canvas(n, n);
  const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  r.addColorStop(0, 'rgba(0,0,0,.78)'); r.addColorStop(0.32, 'rgba(0,0,0,.55)'); r.addColorStop(0.62, 'rgba(0,0,0,.2)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, n, n);
  return tex(c, false);
}

/**
 * Шар: развёртка 1024×512 на сферу. Номер — на двух противоположных сторонах (оси ±z шара в Three, как в 2D).
 * Биток — бордовый с белыми точками на шести осях, чтобы было видно вращение.
 */
export function ballTexture(num: number): THREE.CanvasTexture {
  const w = 1024, h = 512, [c, g] = canvas(w, h);
  if (num === 0) {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#8f1426'); gr.addColorStop(0.5, '#a51b30'); gr.addColorStop(1, '#8f1426');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fbf2e8';
    // точки на экваторе (оси ±x, ±z) и на полюсах (оси ±y): на развёртке полюс — полоса сверху и снизу
    const dot = 0.16 * h / Math.PI * 1.0;
    for (const u of [0, 0.25, 0.5, 0.75, 1]) { g.beginPath(); g.ellipse(u * w, h / 2, dot * 1.0, dot, 0, 0, 6.283); g.fill(); }
    g.fillRect(0, 0, w, dot * 0.95); g.fillRect(0, h - dot * 0.95, w, dot * 0.95);
  } else {
    // слоновая кость с едва заметной неровностью
    g.fillStyle = '#f7f1e4'; g.fillRect(0, 0, w, h);
    const rnd = mulberry32(num * 977);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = 'rgba(' + (rnd() < 0.5 ? '255,250,240' : '200,180,150') + ',' + (0.03 + rnd() * 0.04).toFixed(3) + ')';
      g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 20 + rnd() * 80, 10 + rnd() * 40, rnd() * 3, 0, 6.283); g.fill();
    }
    g.fillStyle = '#1d140e'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const txt = String(num), size = num > 9 ? 112 : 128;
    g.font = '800 ' + size + 'px "Golos Text", "Segoe UI", system-ui, sans-serif';
    for (const u of [0.25, 0.75]) {
      g.save(); g.translate(u * w, h / 2);
      // по горизонтали развёртка растянута вдвое (1024 на 360°, 512 на 180°) — сжимаем обратно
      g.scale(0.5 * 2, 1);
      g.fillText(txt, 0, 6);
      if (num === 6 || num === 9) g.fillRect(-26, 58, 52, 9);
      g.restore();
    }
  }
  const t = tex(c);
  t.anisotropy = 8;
  return t;
}

/** Окружение для отражений: тёмный зал и три светлых плафона над столом */
export function clubEnvironment(renderer: THREE.WebGLRenderer, L: number): THREE.Texture {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b0806');
  const room = new THREE.Mesh(new THREE.BoxGeometry(12, 9, 5), new THREE.MeshBasicMaterial({ color: '#1a120c', side: THREE.BackSide }));
  room.position.z = 1.6; scene.add(room);
  // плафоны: яркие прямоугольники над столом
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 7.6, 5.6) });
  for (const x of [-L / 3, 0, L / 3]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.36), lampMat);
    m.position.set(x, 0, 1.05); m.rotation.x = Math.PI; scene.add(m);
  }
  // тёплый пол и слабый свет от стен
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 9), new THREE.MeshBasicMaterial({ color: '#21160e' }));
  floor.position.z = -0.8; scene.add(floor);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(scene, 0.02).texture;
  pm.dispose();
  return env;
}
