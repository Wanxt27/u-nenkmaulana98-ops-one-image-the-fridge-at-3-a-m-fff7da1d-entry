// The Fridge at 3 A.M. — one image, drawn from scratch.
// Pure Node builtins only. Deterministic: no clock, no random, no network.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const buf = new Float32Array(W * H * 3);

type Col = [number, number, number];
const C = (hex: string): Col => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
const mix = (a: Col, b: Col, t: number): Col => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const INK = C("#17233d");

function blend(x: number, y: number, col: Col, a: number) {
  if (a <= 0 || x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  const t = Math.min(1, a);
  buf[i] += (col[0] - buf[i]) * t;
  buf[i + 1] += (col[1] - buf[i + 1]) * t;
  buf[i + 2] += (col[2] - buf[i + 2]) * t;
}

// Fill wherever sdf(x,y) <= 0, with 1px anti-aliased edge.
function fill(
  x0: number, y0: number, x1: number, y1: number,
  sdf: (x: number, y: number) => number,
  col: Col | ((x: number, y: number) => Col),
  alpha = 1,
) {
  const xa = Math.max(0, Math.floor(x0)), xb = Math.min(W - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const d = sdf(x + 0.5, y + 0.5);
      if (d < 1) blend(x, y, typeof col === "function" ? col(x, y) : col, alpha * Math.min(1, Math.max(0, 0.5 - d)));
    }
  }
}

const sdEllipse = (cx: number, cy: number, rx: number, ry: number, rot = 0) =>
  (x: number, y: number) => {
    let dx = x - cx, dy = y - cy;
    if (rot) {
      const c = Math.cos(rot), s = Math.sin(rot);
      const tx = dx * c + dy * s; dy = -dx * s + dy * c; dx = tx;
    }
    const k = Math.hypot(dx / rx, dy / ry);
    return (k - 1) * Math.min(rx, ry);
  };

const sdRRect = (cx: number, cy: number, hw: number, hh: number, r: number, rot = 0) =>
  (x: number, y: number) => {
    let dx = x - cx, dy = y - cy;
    if (rot) {
      const c = Math.cos(rot), s = Math.sin(rot);
      const tx = dx * c + dy * s; dy = -dx * s + dy * c; dx = tx;
    }
    const qx = Math.abs(dx) - (hw - r), qy = Math.abs(dy) - (hh - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };

const sdSeg = (ax: number, ay: number, bx: number, by: number, w: number) =>
  (x: number, y: number) => {
    const vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
    return Math.hypot(x - (ax + vx * t), y - (ay + vy * t)) - w / 2;
  };

function ellipse(cx: number, cy: number, rx: number, ry: number, col: Col, rot = 0, outline = 0, alpha = 1) {
  const m = Math.max(rx, ry) + outline + 3;
  if (outline > 0) fill(cx - m, cy - m, cx + m, cy + m, sdEllipse(cx, cy, rx + outline, ry + outline, rot), INK, alpha);
  fill(cx - m, cy - m, cx + m, cy + m, sdEllipse(cx, cy, rx, ry, rot), col, alpha);
}
function rrect(cx: number, cy: number, hw: number, hh: number, r: number, col: Col, rot = 0, outline = 0, alpha = 1) {
  const m = Math.hypot(hw, hh) + outline + 3;
  if (outline > 0) fill(cx - m, cy - m, cx + m, cy + m, sdRRect(cx, cy, hw + outline, hh + outline, r + outline, rot), INK, alpha);
  fill(cx - m, cy - m, cx + m, cy + m, sdRRect(cx, cy, hw, hh, r, rot), col, alpha);
}
function line(ax: number, ay: number, bx: number, by: number, w: number, col: Col, alpha = 1) {
  const m = w / 2 + 3;
  fill(Math.min(ax, bx) - m, Math.min(ay, by) - m, Math.max(ax, bx) + m, Math.max(ay, by) + m,
    sdSeg(ax, ay, bx, by, w), col, alpha);
}
function poly(pts: [number, number][], col: Col, outline = 0, alpha = 1) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const sdf = (x: number, y: number) => {
    let inside = false, d = 1e9;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      const vx = xj - xi, vy = yj - yi;
      const t = Math.max(0, Math.min(1, ((x - xi) * vx + (y - yi) * vy) / (vx * vx + vy * vy || 1)));
      d = Math.min(d, Math.hypot(x - (xi + vx * t), y - (yi + vy * t)));
    }
    return inside ? -d : d;
  };
  const m = outline + 3;
  if (outline > 0) fill(Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m,
    (x, y) => sdf(x, y) - outline, INK, alpha);
  fill(Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m, sdf, col, alpha);
}
function glow(cx: number, cy: number, r: number, col: Col, strength: number) {
  for (let y = Math.max(0, cy - r); y < Math.min(H, cy + r); y++) {
    for (let x = Math.max(0, cx - r); x < Math.min(W, cx + r); x++) {
      const d = Math.hypot(x - cx, y - cy) / r;
      if (d < 1) blend(x, y, col, strength * (1 - d) * (1 - d));
    }
  }
}
function shadow(cx: number, cy: number, rx: number, ry: number, a = 0.28) {
  ellipse(cx, cy, rx, ry, C("#1c2b4a"), 0, 0, a);
}
function eye(cx: number, cy: number, r: number, lookX = 0, lookY = 0) {
  ellipse(cx, cy, r, r * 1.15, C("#ffffff"), 0, 2.5);
  ellipse(cx + lookX, cy + lookY, r * 0.45, r * 0.5, INK);
  ellipse(cx + lookX + r * 0.18, cy + lookY - r * 0.2, r * 0.16, r * 0.16, C("#ffffff"));
}
function card(cx: number, cy: number, rot: number, suit: Col) {
  rrect(cx, cy, 30, 43, 7, C("#fffdf4"), rot, 3.5);
  const c = Math.cos(rot), s = Math.sin(rot);
  const px = cx - 13 * c + 24 * s, py = cy - 13 * s - 24 * c;
  ellipse(px, py, 6, 6, suit);
  ellipse(cx, cy, 10, 12, suit, rot);
  ellipse(cx - 9, cy + 6, 7, 7, suit);
  ellipse(cx + 9, cy + 6, 7, 7, suit);
}
function chips(cx: number, cy: number, n: number, col: Col) {
  for (let i = 0; i < n; i++) {
    ellipse(cx, cy - i * 9, 24, 10, col, 0, 2.5);
    ellipse(cx - 13, cy - i * 9, 4, 3.4, C("#fff6e0"));
    ellipse(cx + 13, cy - i * 9, 4, 3.4, C("#fff6e0"));
  }
}
function pickle(cx: number, cy: number, rot: number, tone: string) {
  // body, belly shine, bumps
  ellipse(cx, cy, 52, 96, C(tone), rot, 5);
  const c = Math.cos(rot), s = Math.sin(rot);
  const at = (lx: number, ly: number): [number, number] => [cx + lx * c - ly * s, cy + lx * s + ly * c];
  let [x, y] = at(-20, -18);
  ellipse(x, y, 15, 58, mix(C(tone), C("#e8ffb0"), 0.35), rot, 0, 0.75);
  for (const [lx, ly] of [[24, -52], [34, -6], [22, 42], [-34, 30], [8, 70]] as const) {
    [x, y] = at(lx, ly);
    ellipse(x, y, 6, 6, mix(C(tone), C("#ffffff"), 0.45), 0, 0, 0.9);
  }
  // stem
  const [sx, sy] = at(0, -100);
  line(sx, sy + 8, sx + 12, sy - 14, 11, C("#3d7a2e"));
  return at;
}

// ---------- background: dark kitchen ----------
for (let y = 0; y < H; y++) {
  const col = mix(C("#070d21"), C("#1a2a52"), y / H);
  for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - 512, y - 470) / 760;
    blend(x, y, mix(col, C("#2b3d6e"), Math.max(0, 0.5 - d * 0.5)), 1);
  }
}
// faint kitchen tiles at the edges
for (let i = 0; i < 5; i++) {
  line(0, 130 + i * 190, 78, 130 + i * 190, 3, C("#33477a"), 0.5);
  line(946, 130 + i * 190, 1024, 130 + i * 190, 3, C("#33477a"), 0.5);
}
// moonlit window sliver, top-left corner
rrect(38, 74, 34, 62, 8, C("#22355f"), 0, 4);
ellipse(28, 48, 15, 15, C("#f4ecd2"));
ellipse(38, 42, 13, 13, C("#22355f"));

// ---------- fridge shell ----------
shadow(512, 992, 440, 26, 0.45);
rrect(512, 512, 428, 478, 42, C("#5f7d8c"), 0, 6);
rrect(512, 512, 428, 478, 42, C("#000000"), 0, 0, 0); // no-op keep shape order clear
// door edge highlight (open door rim on the right)
rrect(905, 512, 26, 440, 20, C("#87a7b5"), 0, 5);
for (let i = 0; i < 4; i++) rrect(905, 250 + i * 180, 15, 58, 10, C("#b7d3de"), 0, 3);
// interior cavity with warm-to-cool gradient
fill(140, 92, 884, 932, sdRRect(512, 512, 372, 420, 30), (x, y) => {
  const t = (y - 92) / 840;
  const base = mix(C("#fff3cf"), C("#b9d9e8"), Math.min(1, t * 1.15));
  const side = Math.abs(x - 512) / 372;
  return mix(base, C("#7fa8c4"), side * side * 0.45);
});
// interior side walls
poly([[140, 120], [196, 168], [196, 872], [140, 920]], C("#8fb6cc"), 0, 0.55);
poly([[884, 120], [828, 168], [828, 872], [884, 920]], C("#8fb6cc"), 0, 0.55);

// fridge bulb + halo
glow(512, 150, 430, C("#ffdf8a"), 0.5);
rrect(512, 112, 54, 20, 10, C("#d8e6ee"), 0, 4);
ellipse(512, 142, 34, 26, C("#fff7c4"), 0, 4);
ellipse(512, 142, 17, 13, C("#ffe27a"));
glow(512, 150, 190, C("#fff0b0"), 0.55);

// wall clock, hands at 3:00 (no words anywhere)
ellipse(768, 196, 52, 52, C("#fffdf2"), 0, 6);
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2;
  const r1 = i % 3 === 0 ? 38 : 43;
  line(768 + Math.sin(a) * r1, 196 - Math.cos(a) * r1, 768 + Math.sin(a) * 46, 196 - Math.cos(a) * 46, i % 3 === 0 ? 6 : 3, INK);
}
line(768, 196, 768, 162, 8, INK);           // minute hand up
line(768, 196, 800, 196, 10, C("#d64545")); // hour hand at 3
ellipse(768, 196, 7, 7, INK);

// ---------- top shelf ----------
function shelf(y: number) {
  shadow(512, y + 26, 330, 16, 0.18);
  rrect(512, y + 10, 336, 13, 8, C("#dff2f7"), 0, 4, 0.92);
  line(190, y + 4, 834, y + 4, 4, C("#ffffff"), 0.8);
}
// leftover container, sleepy, lid ajar
shadow(330, 352, 128, 17);
rrect(330, 292, 118, 60, 16, C("#f6c453"), 0, 5);
rrect(330, 292, 118, 60, 16, C("#ffffff"), 0, 0, 0.18);
for (let i = 0; i < 7; i++) ellipse(252 + i * 26, 262 + (i % 2) * 10, 17, 11, C("#e8893b"), 0.4, 2);
rrect(318, 228, 124, 17, 9, C("#7fc8bc"), -0.13, 5); // lid tipped open
eye(292, 304, 15, 4, 4);
eye(356, 304, 15, 4, 4);
rrect(292, 290, 19, 9, 8, C("#f6c453")); // droopy sleepy lids over the top half
rrect(356, 290, 19, 9, 8, C("#f6c453"));
line(274, 298, 310, 298, 6, INK);
line(338, 298, 374, 298, 6, INK);
ellipse(324, 330, 13, 8, C("#8a4b2a"), 0, 3); // little yawn
ellipse(262, 326, 13, 8, C("#f2a65a"), 0, 0, 0.8);
ellipse(388, 326, 13, 8, C("#f2a65a"), 0, 0, 0.8);
// jam jar peeking
shadow(512, 352, 58, 12);
rrect(512, 296, 50, 56, 14, C("#c93b54"), 0, 5);
rrect(512, 240, 54, 15, 7, C("#f6c453"), 0, 4);
eye(494, 296, 11, 0, 5);
eye(530, 296, 11, 0, 5);
line(500, 326, 524, 326, 6, INK);
// egg carton audience, all watching the game below
shadow(690, 354, 118, 15);
for (let i = 0; i < 4; i++) {
  const ex = 612 + i * 52;
  ellipse(ex, 292, 27, 36, C("#fff6e6"), 0, 4);
  eye(ex - 9, 288, 7.5, 0, 3);
  eye(ex + 10, 288, 7.5, 0, 3);
  ellipse(ex, 308, 5, 4, C("#d98a4b"), 0, 2);
}
poly([[576, 318], [804, 318], [786, 356], [594, 356]], C("#c99a68"), 5);
for (let i = 0; i < 4; i++) line(612 + i * 52, 320, 612 + i * 52, 352, 5, C("#a87c4f"));
shelf(356);

// ---------- middle shelf: the main scene ----------
// milk carton standing guard (left), torch in hand
shadow(252, 678, 96, 17);
poly([[182, 470], [252, 408], [322, 470]], C("#4a90d9"), 5);       // gable roof
poly([[252, 408], [322, 470], [252, 470]], C("#3570b8"), 0, 0.85);
rrect(252, 574, 72, 106, 12, C("#fdfefe"), 0, 5);
rrect(252, 628, 72, 52, 12, C("#bfe0f7"), 0, 0, 0.9);
ellipse(252, 560, 34, 34, C("#4a90d9"), 0, 0, 0.22);               // label disc
line(198, 506, 238, 520, 9, INK);                                   // stern brows
line(306, 506, 266, 520, 9, INK);
eye(220, 534, 14, 5, 0);
eye(284, 534, 14, 5, 0);
line(232, 584, 272, 584, 8, INK);                                   // flat mouth
// crossed arm + torch arm
line(196, 612, 300, 648, 17, C("#3570b8"));
line(196, 612, 300, 648, 17, INK, 0.0);
line(318, 600, 366, 640, 17, C("#3570b8"));
ellipse(196, 612, 13, 13, C("#fdfefe"), 0, 4);
rrect(384, 650, 26, 15, 6, C("#33415e"), 0.5, 4);                   // torch
ellipse(404, 662, 12, 12, C("#fff3a6"), 0, 3);
// torch beam toward the poker table
poly([[410, 656], [560, 596], [574, 700], [414, 674]], C("#ffedb0"), 0, 0.34);
glow(408, 662, 66, C("#fff0b0"), 0.5);

// cake slice on the right, pretending nothing happened
shadow(742, 680, 104, 17);
poly([[654, 668], [830, 668], [830, 486], [738, 540]], C("#f7a8b8"), 5);
poly([[654, 668], [830, 668], [830, 616], [684, 616]], C("#fff1d6"), 0, 0.95);
poly([[678, 584], [830, 584], [830, 548], [712, 548]], C("#fff1d6"), 0, 0.9);
poly([[738, 540], [830, 486], [830, 520], [754, 566]], C("#e56b8c"), 0, 0.9);
// the missing bite, scooped out of the pointed end (scalloped, crumb edge)
for (const [bx, by, br] of [[656, 640, 27], [680, 606, 21], [662, 672, 19]] as const) {
  ellipse(bx, by, br, br, C("#d9ecf4"));
  ellipse(bx + br * 0.45, by, br * 0.5, br * 0.5, C("#fff1d6"), 0, 0, 0.9);
}
// cherry on top, whistling innocent face
line(800, 486, 818, 448, 7, C("#3d7a2e"));
ellipse(796, 496, 24, 24, C("#d64545"), 0, 4);
ellipse(788, 488, 7, 7, C("#ffffff"), 0, 0, 0.85);
eye(762, 566, 12, -6, -6);   // eyes looking away, up-left
eye(804, 566, 12, -6, -6);
ellipse(784, 600, 9, 11, C("#8a4b2a"), 0, 3); // whistling O
ellipse(744, 596, 12, 8, C("#f28ba0"), 0, 0, 0.9);
ellipse(818, 596, 12, 8, C("#f28ba0"), 0, 0, 0.9);
// hands behind back + crumb trail leading away from the bite
line(824, 626, 850, 660, 15, C("#e56b8c"));
ellipse(852, 664, 12, 12, C("#fff1d6"), 0, 4);
for (const [cx2, cy2, r2] of [[636, 688, 7], [606, 696, 6], [576, 690, 5], [648, 700, 5]] as const) {
  ellipse(cx2, cy2, r2, r2 * 0.8, C("#e8a75c"), 0, 2);
}

// cheese-wheel poker table (centre)
shadow(512, 684, 168, 22, 0.32);
ellipse(512, 650, 150, 44, C("#e8a93d"), 0, 5);
ellipse(512, 632, 150, 46, C("#ffd34d"), 0, 5);
for (const [hx, hy, hr] of [[440, 624, 17], [560, 644, 13], [512, 612, 10], [612, 622, 9]] as const) {
  ellipse(hx, hy, hr, hr * 0.55, C("#f0b93e"), 0, 2.5);
}
// cards + chip stacks on the table
card(470, 622, -0.35, C("#d64545"));
card(548, 618, 0.3, C("#33415e"));
chips(512, 656, 4, C("#d64545"));
chips(580, 652, 2, C("#4a90d9"));
chips(448, 654, 3, C("#3fae6a"));
ellipse(512, 600, 26, 12, C("#f6c453"), 0, 3); // pot of olive slices
ellipse(500, 598, 8, 5, C("#7a9a3d"), 0, 2);
ellipse(524, 598, 8, 5, C("#7a9a3d"), 0, 2);

// pickle 1 (left of table): sunglasses, ice cold
{
  const at = pickle(392, 540, 0.16, "#5da244");
  line(356, 612, 440, 632, 16, C("#4c8a38"));       // arm reaching to chips
  ellipse(444, 633, 13, 13, C("#5da244"), 0, 4);
  let [x, y] = at(-27, -44); rrect(x, y, 22, 16, 8, C("#141c2e"), 0.16, 3);
  [x, y] = at(27, -44); rrect(x, y, 22, 16, 8, C("#141c2e"), 0.16, 3);
  const [wx, wy] = at(20, -50); line(wx, wy, wx + 14, wy + 7, 5, C("#9fd8ff"), 0.9);
  const [bx, by] = at(0, -50); line(bx - 8, by, bx + 8, by, 7, C("#141c2e"));
  const [gx, gy] = at(-32, -50); line(gx, gy, gx + 16, gy + 8, 5, C("#9fd8ff"), 0.9);
  const [mx, my] = at(2, 6); line(mx - 16, my, mx + 20, my - 5, 8, INK); // smirk
}
// pickle 2 (behind table): sweating, holding cards up
{
  const at = pickle(512, 478, -0.05, "#6fb84f");
  line(468, 540, 452, 600, 16, C("#5da244"));
  line(556, 540, 574, 600, 16, C("#5da244"));
  card(452, 612, -0.25, C("#d64545"));
  card(576, 612, 0.25, C("#33415e"));
  eye(...(at(-22, -42) as [number, number]), 13, 0, 6);
  eye(...(at(24, -42) as [number, number]), 13, 0, 6);
  line(...(at(-38, -66) as [number, number]), ...(at(-8, -58) as [number, number]), 7, INK);
  line(...(at(40, -66) as [number, number]), ...(at(10, -58) as [number, number]), 7, INK);
  const [mx, my] = at(0, 2);
  ellipse(mx, my, 12, 9, C("#3d5a26"), 0, 3); // worried O
  for (const [lx, ly] of [[-58, -70], [60, -84], [66, -34]] as const) {
    const [x, y] = at(lx, ly);
    poly([[x, y - 18], [x + 11, y + 8], [x - 11, y + 8]], C("#9fd8ff"), 2.5);
    ellipse(x, y + 8, 11, 9, C("#9fd8ff"), 0, 2.5);
  }
}
// pickle 3 (right of table): laughing, raking in chips
{
  const at = pickle(642, 542, -0.18, "#4f9440");
  line(612, 618, 560, 646, 16, C("#417d34"));
  ellipse(556, 648, 13, 13, C("#4f9440"), 0, 4);
  const [x1, y1] = at(-24, -44), [x2, y2] = at(24, -44);
  line(x1 - 13, y1 + 4, x1, y1 - 8, 8, INK); line(x1, y1 - 8, x1 + 13, y1 + 4, 8, INK); // happy ^ eyes
  line(x2 - 13, y2 + 4, x2, y2 - 8, 8, INK); line(x2, y2 - 8, x2 + 13, y2 + 4, 8, INK);
  const [mx, my] = at(0, -2);
  poly([[mx - 24, my], [mx + 24, my], [mx, my + 30]], C("#3d5a26"), 3); // open laugh
  ellipse(mx, my + 17, 11, 7, C("#e56b8c"));
  const [hx, hy] = at(0, -104);
  ellipse(hx, hy, 30, 12, C("#f6c453"), -0.18, 3.5); // tiny bottle-cap hat
}
// milk's torch, drawn in front so the guard duty reads at thumbnail size
poly([[352, 622], [520, 560], [540, 668], [360, 650]], C("#ffedb0"), 0, 0.26);
line(316, 598, 356, 634, 18, C("#3570b8"));
rrect(368, 642, 27, 16, 6, C("#33415e"), 0.45, 4);
ellipse(390, 654, 13, 13, C("#fff3a6"), 0, 3);
glow(392, 654, 58, C("#fff0b0"), 0.45);
shelf(688);

// ---------- bottom: crisper drawer + sleepy veg ----------
rrect(512, 824, 330, 100, 22, C("#cfe9f2"), 0, 5, 0.55);
// leafy greens inside the drawer (scalloped lettuce heads)
for (let i = 0; i < 6; i++) {
  const gx = 268 + i * 96, gy = 806 + (i % 2) * 26;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    ellipse(gx + Math.cos(a) * 34, gy + Math.sin(a) * 24, 24, 20,
      i % 2 ? C("#8fd06a") : C("#6fb84f"), 0, 2.5, 0.9);
  }
  ellipse(gx, gy, 30, 24, i % 2 ? C("#b5e48c") : C("#8fd06a"), 0, 2.5, 0.95);
}
// carrot asleep on top of the drawer edge, Zzz as shapes (no letters)
{
  poly([[196, 752], [330, 724], [338, 748], [214, 784]], C("#f08a3c"), 5);
  line(250, 738, 262, 760, 6, C("#c96a28"));
  line(292, 730, 302, 750, 6, C("#c96a28"));
  line(196, 752, 168, 716, 10, C("#4f9440"));
  line(202, 746, 196, 706, 10, C("#6fb84f"));
  line(210, 742, 228, 708, 10, C("#4f9440"));
  line(300, 742, 322, 742, 7, INK); // closed eye
  ellipse(330, 758, 8, 6, C("#c96a28"), 0, 2.5);
}
// bottle lying down, snoring bubbles
rrect(660, 756, 110, 34, 17, C("#7fc8bc"), 0, 5);
rrect(788, 756, 30, 20, 8, C("#5da8a0"), 0, 4);
rrect(824, 756, 14, 22, 5, C("#d64545"), 0, 4);
eye(612, 750, 10, 0, 0);
line(598, 741, 626, 741, 7, INK);
ellipse(580, 766, 9, 7, C("#3d7a72"), 0, 2.5); // snoring mouth
for (const [bx, by, br] of [[548, 740, 7], [522, 722, 10]] as const) {
  ellipse(bx, by, br, br, C("#ffffff"), 0, 3, 0.4);
}
// drawer handle low on the glass + condensation dots
rrect(512, 904, 90, 11, 6, C("#87a7b5"), 0, 4);
for (let i = 0; i < 26; i++) {
  const x = 210 + ((i * 173) % 600), y = 770 + ((i * 97) % 130);
  ellipse(x, y, 4, 6, C("#ffffff"), 0, 0, 0.55);
}
// cool rim light from the bulb over the whole interior
glow(512, 170, 520, C("#ffe9a8"), 0.22);

// ---------- PNG encode ----------
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3, o = y * (1 + W * 3) + 1 + x * 3;
    raw[o] = Math.max(0, Math.min(255, Math.round(buf[i])));
    raw[o + 1] = Math.max(0, Math.min(255, Math.round(buf[i + 1])));
    raw[o + 2] = Math.max(0, Math.min(255, Math.round(buf[i + 2])));
  }
}
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const b of data) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const outDir = process.env.OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/entry.png`, png);
console.log(`wrote ${outDir}/entry.png (${png.length} bytes, ${W}x${H})`);
