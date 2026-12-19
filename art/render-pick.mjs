// Offline material study for the Spectra pick. Outputs transparent WebP via ffmpeg-static.
import { execFileSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';

const { sin, cos, atan2, hypot, min, max, exp, floor, PI } = Math;
const scale = 4,
  w = 270 * scale,
  h = 300 * scale;
const pixels = new Uint8ClampedArray(w * h * 4);
const smooth = (n) => n * n * (3 - 2 * n);
const clamp = (a) => max(0, min(1, a));

const gauss = (x) => exp(-x * x);
const mix = (a, b, t) => a + (b - a) * t;
let seed = 7041;
function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
}
const field = Float32Array.from({ length: 65536 }, () => random() * 2 - 1);
function noise(x, y) {
  const i = floor(x),
    j = floor(y),
    a = smooth(x - i),
    b = smooth(y - j);
  const k = (i + j * 256) & 65535;
  return mix(
    mix(field[k], field[(k + 1) & 65535], a),
    mix(field[(k + 256) & 65535], field[(k + 257) & 65535], a),
    b,
  );
}
function marble(x, y) {
  return (
    noise(x, y) * 0.54 +
    noise(x * 2.1, y * 2.1) * 0.25 +
    noise(-x * 4.2, y * 4.3) * 0.13 +
    noise(x * 9.2, y * 8.9) * 0.055 +
    noise(x * 19, y * 20) * 0.025
  );
}

// Tabulate the right half of Still's Bezier outline by polar angle, storing
// the outward normal as well as the radius so the bevel stays an even width.
const N = 8192,
  radii = new Float64Array(N + 1),
  angles = new Float64Array(N + 1);
const curves = [
  [
    [135, 9],
    [224, 9],
    [263, 40],
    [261, 103],
  ],
  [
    [261, 103],
    [259, 157],
    [196, 254],
    [156, 283],
  ],
  [
    [156, 283],
    [149, 288 + 2 / 3],
    [142, 291.5],
    [135, 291.5],
  ],
];
let prev = -1;
for (const [a, b, c, d] of curves)
  for (let i = 0; i <= N * 2; i++) {
    const t = i / (N * 2),
      s = 1 - t;
    const coord = (k) => a[k] * s * s * s + 3 * b[k] * s * s * t + 3 * c[k] * s * t * t + d[k] * t * t * t;
    const tangent = (k) => (b[k] - a[k]) * s * s + 2 * (c[k] - b[k]) * s * t + (d[k] - c[k]) * t * t;
    const x = coord(0) - 135,
      y = coord(1) - 136;
    const index = Math.round((atan2(max(0, x), -y) / PI) * N);
    while (prev < index) {
      radii[++prev] = hypot(x, y);
      angles[prev] = atan2(tangent(1), tangent(0));
    }
  }
function edge(x, y) {
  const r = hypot(x, y),
    index = Math.round((atan2(Math.abs(x), -y) * N) / PI);
  const a = angles[index] * (x < 0 ? -1 : 1);
  const projection = (x * sin(a) - y * cos(a)) / (r || 1);
  return [(radii[index] - r) * max(0.62, projection), a];
}
function mark(x, y) {
  let dist = 99;
  for (let n = -2; n <= 2; n++) {
    const dy = max(0, Math.abs(y) - (20 - 5.6 * Math.abs(n)));
    dist = min(dist, hypot(x - 12.6 * n, dy) - 4.24);
  }
  return dist;
}
for (let j = 0, p = 0; j < h; j++)
  for (let i = 0; i < w; i++, p += 4) {
    const x = (i + 0.5) / scale - 135,
      y = (j + 0.5) / scale - 136;
    const [z, a] = edge(x, y),
      [back] = edge(x - 2.3, y - 4.25);
    if (max(z, back) < -0.2) continue;
    const u = x / 125,
      v = y / 137;
    const X = 0.86 * u + 0.45 * v,
      Y = -0.45 * u + 0.86 * v;
    const layers = marble(2.2 * X + 1.2, 5.1 * Y + 1.4);
    const drift = marble(3 * X + 4, 9 * Y + layers * 1.5);
    const flake = marble(11 * X, 31 * Y + 4 * drift);
    const warp = layers * 0.22 + drift * 0.11 + flake * 0.039;
    const wave = 0.75 * u + 0.58 * v + 0.17 * sin(3.6 * v - 2 * u) + warp;
    const phase = 4.8 * wave + 0.45 * sin(4 * u + v) + 1.12 * drift + flake * 0.44 + 0.91;
    const vein = gauss(sin(20 * Y + 6 * layers + 5 * drift + 2 * flake) * 6);
    const white = gauss((wave + 0.42) * 4) * 0.69 + gauss((wave - 0.6) * 4) * 0.46;
    const facing = cos(3 * X - 2 * Y + warp * 3);
    const pearl = 38 + 78 * white + 24 * layers + 19 * flake + 12 * vein + random() * 7;
    const sat = 105 + 17 * drift + 26 * facing;
    let rgb = [0, 2.094, 4.189].map((angle, k) => {
      const base = cos(phase + angle);
      const fire = sin(phase * 1.42 + angle + 2.4 + drift * 3);
      return pearl + [18, 10, 36][k] + sat * (0.64 + 0.57 * base) + 27 * (0.5 + 0.5 * fire);
    });
    const glint =
      102 * gauss((X + 0.52) * 9) * gauss((Y + 0.19) * 1.5) +
      90 * gauss((X - 0.54) * 11) * gauss(Y - 0.25) +
      68 * gauss((Y + 0.63 - X * 0.36) * 21) * gauss((X + 0.36) * 2.2);
    const logo = mark(x + (y + 14) * 0.22, y + 14);
    const normal = sin(a - 0.87);
    const studio =
      gauss((normal + 0.82) * 4) + 0.68 * gauss((normal - 0.3) * 8) + 0.75 * gauss((normal - 0.98) * 5);
    for (let k = 0; k < 3; k++) {
      let value = rgb[k] + glint;
      value = mix(
        value,
        [22, 19, 36][k] + (4 + 4 * normal) * cos(phase) + glint * 0.35,
        clamp(0.5 - logo * 3),
      );
      value += gauss((logo - 0.4) * 2.3) * 105 - 32 * gauss((logo + 0.75) * 1.1);
      const edgeLight = studio * 155 + 53 * sin(z * 1.6 + a * 2) + 54 * cos(4 * a + 0.75 * z);
      const metal = [106, 87, 82][k] + edgeLight + rgb[k] * 0.28;
      value = mix(value, metal, clamp((5 - z) / 2.1)) - gauss((z - 4.3) / 1.7) * 48;
      value +=
        gauss((z - 1.1) * 1.65) * 130 +
        gauss((z - 6.12) * 1.9) * (98 + 35 * normal) +
        gauss((z - 10) * 0.21) * studio * 64;
      const side =
        21 + studio * 127 + 38 * cos(9 * a + back * 0.5) + rgb[k] * 0.23 + gauss((back - 0.47) * 2.1) * 84;
      pixels[p + k] = mix(side, value, clamp(z * scale + 0.5));
    }
    pixels[p + 3] = 255 * clamp(max(z, back) * scale + 0.5);
  }
execFileSync(
  ffmpeg,
  [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'rawvideo',
    '-pixel_format',
    'rgba',
    '-video_size',
    w + 'x' + h,
    '-i',
    'pipe:0',
    '-frames:v',
    '1',
    '-c:v',
    'libwebp',
    '-quality',
    '91',
    'public/spectra-pick.webp',
  ],
  { input: pixels },
);
