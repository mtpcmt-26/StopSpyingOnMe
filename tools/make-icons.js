// Zero-dependency PNG icon generator: draws the StopSpyingOnMe shield and
// writes icons/icon16/32/48/128.png. Run with: node tools/make-icons.js
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "icons");

// ---- PNG encoding --------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++)
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  const stride = 1 + width * 4;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- shield geometry (0..1 space, y down) --------------------------------
function quad(a, b, c, t) {
  const m = 1 - t;
  return m * m * a + 2 * m * t * b + t * t * c;
}

function shieldPolygon() {
  const pts = [
    [0.16, 0.14],
    [0.84, 0.14],
    [0.84, 0.46],
  ];
  for (let i = 1; i <= 14; i++) {
    const t = i / 14;
    pts.push([quad(0.84, 0.8, 0.5, t), quad(0.46, 0.74, 0.9, t)]);
  }
  for (let i = 1; i <= 14; i++) {
    const t = i / 14;
    pts.push([quad(0.5, 0.2, 0.16, t), quad(0.9, 0.74, 0.46, t)]);
  }
  return pts;
}

function inside(poly, x, y) {
  let ok = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      ok = !ok;
  }
  return ok;
}

// checkmark stroke: two segments, drawn where a pixel is near the path
const CHECK = [
  [0.33, 0.5],
  [0.45, 0.62],
  [0.7, 0.36],
];
const STROKE = 0.075;

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function onCheck(x, y) {
  return (
    distToSeg(x, y, ...CHECK[0], ...CHECK[1]) < STROKE ||
    distToSeg(x, y, ...CHECK[1], ...CHECK[2]) < STROKE
  );
}

// ---- rasterize with 4x supersampling for smooth edges ---------------------
const [R, G, B] = [0x2e, 0xa4, 0x4f]; // #2ea44f

function renderIcon(size) {
  const SS = 4;
  const W = size * SS;
  const poly = shieldPolygon();
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let shield = 0;
      let check = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px * SS + sx + 0.5) / W;
          const y = (py * SS + sy + 0.5) / W;
          if (inside(poly, x, y)) {
            shield++;
            if (onCheck(x, y)) check++;
          }
        }
      }
      const frac = shield ? check / shield : 0;
      const idx = (py * size + px) * 4;
      rgba[idx] = Math.round(R + (255 - R) * frac);
      rgba[idx + 1] = Math.round(G + (255 - G) * frac);
      rgba[idx + 2] = Math.round(B + (255 - B) * frac);
      rgba[idx + 3] = Math.round((shield / (SS * SS)) * 255);
    }
  }
  return encodePNG(size, size, rgba);
}

mkdirSync(OUT, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(join(OUT, `icon${size}.png`), renderIcon(size));
  console.log(`wrote icons/icon${size}.png`);
}