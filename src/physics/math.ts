// Векторы, кватернионы и детерминированный генератор случайных чисел

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
/** Кватернион [w, x, y, z] */
export type Quat = [number, number, number, number];
export type Rng = () => number;

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);

export function unit(x: number, y: number): Vec2 {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

// ---- кватернионы (только для отрисовки вращения номеров) ----

export function quatIntegrate(q: Quat, w: Vec3, dt: number): void {
  const h = 0.5 * dt;
  const a = q[0], b = q[1], c = q[2], d = q[3];
  const nw = a + h * (-w[0] * b - w[1] * c - w[2] * d);
  const nx = b + h * (w[0] * a + w[1] * d - w[2] * c);
  const ny = c + h * (w[1] * a + w[2] * b - w[0] * d);
  const nz = d + h * (w[2] * a + w[0] * c - w[1] * b);
  const l = Math.hypot(nw, nx, ny, nz) || 1;
  q[0] = nw / l; q[1] = nx / l; q[2] = ny / l; q[3] = nz / l;
}

export function quatRotate(q: Quat, v: Vec3): Vec3 {
  const w = q[0], x = q[1], y = q[2], z = q[3];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

export function quatFromAxisAngle(ax: number, ay: number, az: number, ang: number): Quat {
  const s = Math.sin(ang / 2);
  return [Math.cos(ang / 2), ax * s, ay * s, az * s];
}

export function quatMul(p: Quat, q: Quat): Quat {
  return [
    p[0] * q[0] - p[1] * q[1] - p[2] * q[2] - p[3] * q[3],
    p[0] * q[1] + p[1] * q[0] + p[2] * q[3] - p[3] * q[2],
    p[0] * q[2] - p[1] * q[3] + p[2] * q[0] + p[3] * q[1],
    p[0] * q[3] + p[1] * q[2] - p[2] * q[1] + p[3] * q[0]
  ];
}

/** Детерминированный генератор: одинаковый seed — одинаковая последовательность на любом устройстве */
export function mulberry32(seed: number): Rng {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Случайный поворот шара (чтобы номера при расстановке смотрели в разные стороны) */
export function randomOrientation(rnd: Rng): Quat {
  const qz = quatFromAxisAngle(0, 0, 1, rnd() * Math.PI * 2);
  const a = rnd() * Math.PI * 2;
  const tilt = quatFromAxisAngle(Math.cos(a), Math.sin(a), 0, (rnd() - 0.5) * 0.9);
  return quatMul(tilt, qz);
}
