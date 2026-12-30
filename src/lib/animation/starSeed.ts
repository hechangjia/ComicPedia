export const STAR_SEED_DURATION_MS = 20_000;

const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 720;
const TAU = Math.PI * 2;

type Point = { x: number; y: number };
export type StarSeedTheme = "midnight" | "dawn" | "twilight";
export type StarSeedCustomization = { coat?: "red" | "silver" | "arctic"; bloom?: "gold" | "rose" | "ice" };

const BLOOMS = {
  gold: { petals: ["#f5d66e", "#f0ab55"], center: "#ffeaa1", glow: "#ffdd8e", spark: "#ffcb6c", tail: "#ffc66d", core: "#fff5aa", pathGlow: "#f8ce73", pathDot: "#f5c970" },
  rose: { petals: ["#f7a6b8", "#e66f91"], center: "#ffe0d8", glow: "#f6a0b8", spark: "#ff91ae", tail: "#ff9db5", core: "#ffe7ed", pathGlow: "#ef88ab", pathDot: "#f6a9c2" },
  ice: { petals: ["#bdeeff", "#78c7ef"], center: "#e8fbff", glow: "#aaeaff", spark: "#8edcff", tail: "#9edfff", core: "#e8fbff", pathGlow: "#81c8f5", pathDot: "#a3e2fd" },
} as const;

type BloomPalette = (typeof BLOOMS)[keyof typeof BLOOMS];
type Paw = Point & { angle: number };


function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}

function smooth(value: number): number {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}

function easeOut(value: number): number {
  const t = clamp(value);
  return 1 - Math.pow(1 - t, 3);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash(index: number): number {
  const value = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function rgba(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${clamp(alpha)})`;
}

function drawGlow(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, alpha: number): void {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, rgba(color, alpha));
  gradient.addColorStop(0.32, rgba(color, alpha * 0.34));
  gradient.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function line(ctx: CanvasRenderingContext2D, points: readonly Point[], color: string, width: number, alpha = 1): void {
  if (points.length < 2) return;
  ctx.save();
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
  ctx.stroke();
  ctx.restore();
}

function drawStars(ctx: CanvasRenderingContext2D, time: number): void {
  for (let i = 0; i < 52; i += 1) {
    const x = 36 + hash(i * 5 + 2) * 1208;
    const y = 42 + hash(i * 7 + 8) * 280;
    const size = 0.6 + hash(i * 13 + 1) * 1.7;
    const twinkle = 0.32 + 0.5 * (0.5 + 0.5 * Math.sin(time * (1.2 + hash(i) * 1.4) + i));
    ctx.fillStyle = rgba("#d8f3ff", twinkle);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TAU);
    ctx.fill();
    if (i % 9 === 0) {
      ctx.strokeStyle = rgba("#a8e4ff", twinkle * 0.7);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - 5, y);
      ctx.lineTo(x + 5, y);
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x, y + 5);
      ctx.stroke();
    }
  }
}

function drawMoon(ctx: CanvasRenderingContext2D): void {
  const x = 934;
  const y = 141;
  drawGlow(ctx, x, y, 216, "#8fcdf2", 0.25);
  drawGlow(ctx, x, y, 102, "#c7eaff", 0.28);
  const disc = ctx.createLinearGradient(x - 32, y - 40, x + 28, y + 42);
  disc.addColorStop(0, "#f8f5d7");
  disc.addColorStop(1, "#b5dbee");
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 46, 0, TAU);
  ctx.clip();
  ctx.fillStyle = disc;
  ctx.fillRect(x - 48, y - 48, 96, 96);
  for (let i = 0; i < 16; i += 1) {
    ctx.fillStyle = rgba("#7fa7c5", 0.12 + 0.1 * hash(9 * i));
    ctx.beginPath();
    ctx.ellipse(x + (hash(i * 3 + 1) - 0.5) * 72, y + (hash(i * 4 + 2) - 0.5) * 80, 4 + hash(i) * 12, 2 + hash(i + 31) * 7, -0.5, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawDistantForest(ctx: CanvasRenderingContext2D, shift: number, theme: StarSeedTheme): void {
  for (let layer = 0; layer < 3; layer += 1) {
    const colors = theme === "dawn" ? ["#845f72", "#694d67", "#523d59"] : theme === "twilight" ? ["#58758a", "#445e78", "#30495f"] : ["#315678", "#264565", "#1b3954"];
    const tone = colors[layer];
    ctx.save();
    ctx.translate(shift * (0.06 + layer * 0.13), 0);
    for (let i = -2; i < 66; i += 1) {
      const x = i * (26 + layer * 5) + hash(i + layer * 70) * 44;
      const baseline = 460 + layer * 17 + Math.sin(x * 0.007 + layer) * 31;
      const height = 61 + hash(i * 5 + layer * 31) * (55 + layer * 65);
      const width = height * (0.22 + hash(i * 3 + layer) * 0.12);
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.moveTo(x, baseline - height);
      for (let branch = 1; branch <= 4; branch += 1) {
        const level = branch / 4;
        ctx.lineTo(x + width * level, baseline - height * (1 - level) - 5);
        if (branch < 4) ctx.lineTo(x + width * level * 0.6, baseline - height * (1 - level) - 9);
      }
      ctx.lineTo(x + 2, baseline + 45);
      for (let branch = 4; branch >= 1; branch -= 1) {
        const level = branch / 4;
        ctx.lineTo(x - width * level, baseline - height * (1 - level));
        if (branch > 1) ctx.lineTo(x - width * level * 0.52, baseline - height * (1 - level) - 6);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawPine(ctx: CanvasRenderingContext2D, x: number, base: number, height: number, breadth: number, tone: string, rim: string, seed: number): void {
  const lean = (hash(seed) - 0.55) * breadth * 0.3;
  const top = base - height;
  const boughs = 5;
  ctx.fillStyle = tone;
  ctx.beginPath();
  ctx.moveTo(x - breadth * 0.097, base + 13);
  ctx.quadraticCurveTo(x - breadth * 0.022, base - height * 0.38, x + lean, top);
  ctx.quadraticCurveTo(x + breadth * 0.067, base - height * 0.44, x + breadth * 0.14, base + 9);
  ctx.closePath();
  ctx.fill();
  for (let i = boughs; i > 0; i -= 1) {
    const row = i / boughs;
    const up = top + row * height * 0.55;
    const tier = height * (0.17 + row * 0.12);
    const span = breadth * (0.27 + row * 0.71);
    const spine = x + lean * (1 - row * 0.64);
    const left = span * (0.78 + hash(seed * 8 + i) * 0.3);
    const right = span * (0.84 + hash(seed * 5 - i) * 0.35);
    ctx.fillStyle = tone;
    ctx.beginPath();
    ctx.moveTo(spine, up - tier * 0.58);
    ctx.quadraticCurveTo(spine + right * 0.42, up + tier * 0.66, spine + right, up + tier * 0.87);
    ctx.lineTo(spine + right * 0.73, up + tier * 0.9);
    ctx.lineTo(spine + right * 0.82, up + tier);
    ctx.quadraticCurveTo(spine + right * 0.53, up + tier * 0.98, spine + right * 0.43, up + tier * 0.89);
    ctx.lineTo(spine + right * 0.49, up + tier * 1.03);
    ctx.quadraticCurveTo(spine, up + tier * 0.97, spine - left * 0.49, up + tier * 1.03);
    ctx.lineTo(spine - left * 0.42, up + tier * 0.91);
    ctx.quadraticCurveTo(spine - left * 0.67, up + tier * 1.01, spine - left, up + tier * 0.96);
    ctx.quadraticCurveTo(spine - left * 0.38, up + tier * 0.63, spine, up - tier * 0.58);
    ctx.fill();
    ctx.strokeStyle = rgba(rim, (0.21 + row * 0.2) * (i % 2 ? 1 : 0.67));
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(spine + right * 0.19, up + tier * 0.18);
    ctx.quadraticCurveTo(spine + right * 0.47, up + tier * 0.61, spine + right * 0.94, up + tier * 0.87);
    ctx.stroke();
  }
}

function drawTreeLayer(ctx: CanvasRenderingContext2D, shift: number, theme: StarSeedTheme): void {
  ctx.save();
  ctx.translate(shift, 0);
  const tone = theme === "dawn" ? "#392f49" : theme === "twilight" ? "#29364b" : "#172e46";
  const shadow = theme === "dawn" ? "#25283a" : theme === "twilight" ? "#1a2a3e" : "#0f2239";
  const rim = theme === "dawn" ? "#bb7c83" : "#6694a8";
  const trees = [
    [-55, 545, 665, 122], [58, 500, 516, 112], [180, 474, 398, 82],
    [250, 463, 327, 74], [356, 462, 402, 79], [504, 448, 330, 80],
    [649, 444, 409, 100], [734, 439, 296, 78], [807, 445, 276, 63],
    [1011, 457, 373, 90], [1102, 470, 426, 91], [1261, 512, 483, 105], [1374, 545, 652, 132],
  ];
  trees.forEach(([x, y, height, breadth], index) => drawPine(ctx, x, y, height, breadth, index % 4 === 0 || index === 11 ? shadow : tone, rim, 197 + index));
  ctx.restore();
}

function drawGround(ctx: CanvasRenderingContext2D, theme: StarSeedTheme): void {
  const meadow = ctx.createLinearGradient(0, 402, 0, 720);
  meadow.addColorStop(0, theme === "dawn" ? "#625b5a" : theme === "twilight" ? "#38545a" : "#294952");
  meadow.addColorStop(0.34, theme === "dawn" ? "#454b50" : theme === "twilight" ? "#2b484d" : "#1e3a42");
  meadow.addColorStop(1, "#081820");
  ctx.fillStyle = meadow;
  ctx.beginPath();
  ctx.moveTo(-110, 487);
  ctx.bezierCurveTo(227, 438, 361, 489, 562, 450);
  ctx.bezierCurveTo(828, 398, 1007, 471, 1395, 450);
  ctx.lineTo(1395, 810);
  ctx.lineTo(-110, 810);
  ctx.fill();
  for (let i = 0; i < 36; i += 1) {
    const x = hash(i * 11 + 3) * 1400 - 50;
    const y = 458 + hash(i * 19 + 9) * 284;
    ctx.fillStyle = rgba(i % 2 ? "#416758" : "#112d35", 0.15 + hash(i * 31) * 0.2);
    ctx.beginPath();
    ctx.ellipse(x, y, 16 + hash(i * 3 + 6) * 130, 1 + hash(i + 100) * 7, -0.09, 0, TAU);
    ctx.fill();
  }
}

function pathY(x: number): number {
  return 547 + 0.00029 * (x - 502) ** 2 - 0.00000052 * (x - 502) ** 3 - 0.06 * (x - 502);
}

function drawPath(ctx: CanvasRenderingContext2D, time: number, lightAmount: number, flower: BloomPalette): void {
  const path = ctx.createLinearGradient(0, 484, 0, 695);
  path.addColorStop(0, "#324b45");
  path.addColorStop(0.43, "#465650");
  path.addColorStop(1, "#29423c");
  ctx.fillStyle = path;
  ctx.beginPath();
  for (let x = -80; x <= 1360; x += 12) {
    const y = pathY(x) - 17 - Math.max(0, (740 - x) * 0.045) + Math.sin(x * 0.044) * 2.5;
    if (x === -80) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let x = 1360; x >= -80; x -= 12) {
    ctx.lineTo(x, pathY(x) + 15 + Math.max(0, (740 - x) * 0.087) + Math.cos(x * 0.039) * 4);
  }
  ctx.closePath();
  ctx.fill();

  for (let i = 0; i < 100; i += 1) {
    const x = -20 + 1320 * hash(i * 19 + 72);
    const y = pathY(x) + (hash(i * 7 + 59) - 0.42) * (19 + Math.max(0, (760 - x) * 0.15));
    const pebble = 0.7 + 2.5 * hash(i * 3 + 25);
    ctx.fillStyle = rgba(i % 3 ? "#a3a081" : "#121f29", 0.16 + hash(i + 32) * 0.28);
    ctx.beginPath();
    ctx.ellipse(x, y, pebble * 1.65, pebble * 0.52, -0.12, 0, TAU);
    ctx.fill();
  }
  if (lightAmount <= 0) return;
  for (let i = 0; i < 23; i += 1) {
    const percent = i / 22;
    const lit = smooth((lightAmount - percent * 0.82) * 4.4);
    const x = lerp(552, 1223, percent) + Math.sin(i * 25) * 15;
    const y = pathY(x) + (hash(i * 19) - 0.5) * 34;
    const pulse = 0.76 + Math.sin(time * 2.1 + i * 1.78) * 0.24;
    drawGlow(ctx, x, y, 37 + pulse * 18, flower.pathGlow, 0.18 * lit * pulse);
    ctx.fillStyle = rgba(flower.pathDot, 0.66 * lit * pulse);
    ctx.beginPath();
    ctx.ellipse(x, y, 1.3 + pulse * 1.5, 1, 0, 0, TAU);
    ctx.fill();
  }
}

function drawCabin(ctx: CanvasRenderingContext2D, lightAmount: number): void {
  const x = 1148;
  const y = pathY(x - 33) - 88;
  ctx.save();
  ctx.fillStyle = "#172b35";
  ctx.beginPath();
  ctx.moveTo(x - 71, y + 88);
  ctx.lineTo(x - 71, y + 20);
  ctx.lineTo(x, y - 35);
  ctx.lineTo(x + 76, y + 19);
  ctx.lineTo(x + 76, y + 88);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#0d1c28";
  ctx.beginPath();
  ctx.moveTo(x - 84, y + 24);
  ctx.lineTo(x, y - 51);
  ctx.lineTo(x + 88, y + 24);
  ctx.lineTo(x + 72, y + 29);
  ctx.lineTo(x, y - 34);
  ctx.lineTo(x - 70, y + 30);
  ctx.closePath();
  ctx.fill();
  drawGlow(ctx, x + 27, y + 41, 75, "#ffd47c", 0.12 + lightAmount * 0.2);
  ctx.fillStyle = rgba("#f7c86f", 0.72 + lightAmount * 0.22);
  ctx.fillRect(x + 10, y + 28, 35, 31);
  ctx.fillStyle = "#213b46";
  ctx.fillRect(x + 13, y + 31, 13, 25);
  ctx.fillRect(x + 29, y + 31, 13, 25);
  ctx.fillStyle = "#0a1722";
  ctx.fillRect(x - 45, y + 49, 24, 39);
  ctx.restore();
}

function drawFog(ctx: CanvasRenderingContext2D, time: number, theme: StarSeedTheme): void {
  const color = theme === "dawn" ? "#a8d8c4" : theme === "twilight" ? "#7ca5ca" : "#7a9faf";
  ctx.save();
  for (let i = 0; i < 6; i += 1) {
    const y = 430 + i * 34 + Math.sin(time * 0.18 + i) * 7;
    const x = 120 + i * 230 + Math.sin(time * 0.12 + i * 2.4) * 90;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, 210);
    gradient.addColorStop(0, rgba(color, 0.09));
    gradient.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.ellipse(x, y, 270, 42, -0.05, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawFern(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, tilt: number, near: boolean): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(scale, scale);
  ctx.strokeStyle = near ? "#376050" : "#507764";
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(8, -52, 36, -90);
  ctx.stroke();
  for (let i = 0; i < 13; i += 1) {
    const p = (i + 1) / 13;
    const xx = 18 * p * p + 17 * p;
    const yy = p * -90;
    const size = Math.sin((p + 0.12) * Math.PI * 0.92) * 22;
    for (const direction of [-1, 1]) {
      ctx.fillStyle = (near ? ["#24473e", "#33574a", "#2b4e44"] : ["#436d52", "#395d4d", "#547663"])[(i + direction + 2) % 3];
      ctx.beginPath();
      ctx.moveTo(xx, yy);
      ctx.quadraticCurveTo(xx + direction * size * 0.62, yy - size * 0.65, xx + direction * size, yy - size * 0.72);
      ctx.quadraticCurveTo(xx + direction * size * 0.8, yy - size * 0.32, xx + direction * size * 0.21, yy + 2);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawGrass(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, tone: string, seed: number, time: number): void {
  ctx.fillStyle = tone;
  for (let i = 0; i < 5; i += 1) {
    const length = size * (0.5 + 0.5 * hash(seed * 17 + i));
    const bend = (hash(seed * 19 + i) - 0.41) * length * 1.25 + Math.sin(time * 2 + seed) * length * 0.08;
    const foot = x + (i - 2) * 2.5;
    ctx.beginPath();
    ctx.moveTo(foot - 1.3, y);
    ctx.quadraticCurveTo(foot + bend * 0.44, y - length * 0.77, foot + bend, y - length);
    ctx.quadraticCurveTo(foot + bend * 0.54 + 3, y - length * 0.42, foot + 2, y + 1);
    ctx.fill();
  }
}

function drawFoliage(ctx: CanvasRenderingContext2D, time: number, light: number, foreground: boolean, flower: BloomPalette): void {
  if (foreground) {
    for (let i = 0; i < 26; i += 1) {
      const x = -20 + hash(i * 31 + 81) * 1390;
      const y = 682 + hash(i * 23 + 49) * 92;
      const size = 24 + hash(i * 3 + 7) * 60;
      drawGrass(ctx, x, y, size, i % 3 ? "#102b30" : "#193638", i, time);
    }
    const ferns = [[-18, 722, 2.14, -0.72], [62, 722, 1.76, -0.45], [110, 744, 1.88, 0.28], [205, 735, 1.45, 0.52], [1159, 739, 1.52, -0.78], [1228, 727, 2.0, -0.51], [1270, 732, 2.32, 0.19]];
    for (const [x, y, scale, tilt] of ferns) drawFern(ctx, x, y, scale, tilt + Math.sin(time * 1.3 + x) * 0.045, true);
    return;
  }
  for (let i = 0; i < 83; i += 1) {
    const x = -40 + hash(i * 13 + 47) * 1360;
    const depth = hash(i * 75 + 38);
    const y = pathY(x) + (i % 3 ? 24 + depth * 109 : -29 - depth * 31);
    const size = 7 + depth * 21;
    const glow = light * smooth((x - 575) / 470) * (1 - depth);
    drawGrass(ctx, x, y, size, ["#294b47", "#25443c", "#33574b", "#375b50"][i % 4], i + 84, time);
    if (i % 4 === 0) {
      drawGlow(ctx, x, y - size * 0.7, 10 + glow * 7, flower.pathGlow, glow * 0.2);
      ctx.fillStyle = rgba(i % 8 ? "#d8b975" : "#a89cb8", 0.32 + glow * 0.47);
      for (let j = 0; j < 4; j += 1) {
        ctx.beginPath();
        ctx.ellipse(x + (j - 1.5) * 2.3, y - size * 0.7 - (j % 2) * 3, 1.2 + depth * 1.4, 1.15, -0.45, 0, TAU);
        ctx.fill();
      }
    }
  }
  drawFern(ctx, 177, 583, 0.65, -0.68, false);
  drawFern(ctx, 694, 592, 0.64, -0.4, false);
  drawFern(ctx, 894, 631, 0.76, 0.36, false);
  drawFern(ctx, 1186, 543, 0.56, -0.27, false);
}

type FoxPose = {
  x: number;
  ground: number;
  scale: number;
  walk: number;
  run: number;
  phase: number;
  gaitDistance: number;
  gaitStride: number;
  crouch: number;
  pitch: number;
  reach: number;
  reachTarget: Point;
  leap: number;
  turn: number;
  attention: number;
  light: number;
  coat: "red" | "silver" | "arctic";
  magic: string;
};

function drawLeg(ctx: CanvasRenderingContext2D, root: Point, paw: Paw, hind: boolean, distant: boolean, coat: FoxPose["coat"]): void {
  const width = hind ? 19 : 13;
  const knee = {
    x: lerp(root.x, paw.x, 0.43) + (hind ? 14 : -6),
    y: lerp(root.y, paw.y, hind ? 0.52 : 0.48),
  };
  const fur = ctx.createLinearGradient(root.x, root.y, paw.x, paw.y);
  const palette = coat === "silver" ? (distant ? ["#657187", "#8997aa", "#3d465d", "#252c40"] : ["#aeb9c9", "#8794a7", "#4b556a", "#303747"]) : coat === "arctic" ? (distant ? ["#9eb7c7", "#c8dce3", "#657a8b", "#3d5264"] : ["#f2f5ed", "#c5dbe1", "#758d9d", "#506777"]) : (distant ? ["#993c33", "#a24734", "#3d2636", "#302439"] : ["#e6703d", "#c95832", "#62404a", "#4e3546"]);
  fur.addColorStop(0, palette[0]);
  fur.addColorStop(0.52, palette[1]);
  fur.addColorStop(0.8, palette[2]);
  fur.addColorStop(1, palette[3]);
  const cos = Math.cos(paw.angle);
  const sin = Math.sin(paw.angle);
  const joint = (x: number, y: number): [number, number] => [paw.x + x * cos - y * sin, paw.y + x * sin + y * cos];
  ctx.fillStyle = fur;
  ctx.beginPath();
  ctx.moveTo(root.x - width * 0.55, root.y);
  ctx.quadraticCurveTo(knee.x - width * 0.35, knee.y + 2, ...joint(-5, -4));
  ctx.quadraticCurveTo(...joint(5, -7), ...joint(9, -3));
  ctx.quadraticCurveTo(...joint(13, 1), ...joint(7, 2));
  ctx.quadraticCurveTo(...joint(-2, 4), ...joint(-8, 1));
  ctx.quadraticCurveTo(knee.x + width * 0.5, knee.y + 4, root.x + width * 0.57, root.y - 3);
  ctx.closePath();
  ctx.fill();
  if (!distant) {
    ctx.strokeStyle = rgba(coat === "red" ? "#f3ad78" : "#d6e6e9", 0.48);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(...joint(6, -2));
    ctx.lineTo(...joint(7, 0));
    ctx.stroke();
  }
}

function drawEar(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, angle: number, far: boolean, coat: FoxPose["coat"]): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = coat === "silver" ? (far ? "#69768c" : "#aab6c6") : coat === "arctic" ? (far ? "#7d9aaa" : "#e8f0ef") : (far ? "#a6483c" : "#d45b39");
  ctx.beginPath();
  ctx.moveTo(-13, 6);
  ctx.quadraticCurveTo(-15, -height * 0.61, -3, -height);
  ctx.quadraticCurveTo(8, -height * 0.69, 17, 1);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = coat === "silver" ? "#4d5267" : coat === "arctic" ? "#738a9b" : (far ? "#50313d" : "#7e4247");
  ctx.beginPath();
  ctx.moveTo(-7, -4);
  ctx.quadraticCurveTo(-9, -height * 0.61, -2, -height + 7);
  ctx.quadraticCurveTo(5, -height * 0.56, 10, -3);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba("#ffd1a0", 0.68);
  ctx.lineWidth = 1.15;
  ctx.stroke();
  ctx.restore();
}

function drawFoxHead(ctx: CanvasRenderingContext2D, pose: FoxPose, time: number, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  const facing = Math.cos(pose.turn * Math.PI);
  const front = Math.max(0, facing);
  const back = Math.max(0, -facing);
  const noseX = facing * 53;
  const noseY = 5 + (1 - Math.abs(facing)) * 9;
  ctx.rotate(pose.pitch * facing);
  const earFlick = Math.sin(time * 3.7) * 0.085 + pose.run * Math.sin(pose.phase + 0.8) * 0.13;
  drawEar(ctx, -14 - facing * 3, -24, 40 + 4 * facing, -0.3 + earFlick - pose.pitch * 0.3, facing < 0, pose.coat);
  drawEar(ctx, 14 - facing * 3, -24, 40 - 4 * facing, 0.29 + earFlick + pose.pitch * 0.3, facing > 0, pose.coat);
  const fur = ctx.createLinearGradient(-29, -40, 31, 28);
  const headPalette = pose.coat === "silver" ? ["#d7e0ec", "#a3afc0", "#647187"] : pose.coat === "arctic" ? ["#fbfff8", "#d7e7ec", "#9fb7c5"] : ["#fc9b58", "#e97744", "#c05132"];
  fur.addColorStop(0, headPalette[0]);
  fur.addColorStop(0.53, headPalette[1]);
  fur.addColorStop(1, headPalette[2]);
  ctx.fillStyle = fur;
  ctx.beginPath();
  ctx.moveTo(-26 - back * 7, 17);
  ctx.quadraticCurveTo(-30 - back * 13, 13, -32 - back * 22, 5);
  ctx.quadraticCurveTo(-29 - back * 6, -4, -28, -16);
  ctx.bezierCurveTo(-24, -42, 14, -42, 26, -22);
  ctx.quadraticCurveTo(29, -7, 33 + front * 22, 5);
  ctx.quadraticCurveTo(33 + front * 14, 13, 20 + front * 7, 18);
  ctx.quadraticCurveTo(3 + facing * 9, 34, -26 - back * 7, 17);
  ctx.closePath();
  ctx.fill();
  const cream = ctx.createLinearGradient(0, -11, 16, 31);
  cream.addColorStop(0, pose.coat === "arctic" ? "#fffdf4" : pose.coat === "silver" ? "#eef3f5" : "#ffe0aa");
  cream.addColorStop(1, pose.coat === "arctic" ? "#d2e4e8" : pose.coat === "silver" ? "#b9c8d3" : "#da9e7a");
  ctx.fillStyle = cream;
  ctx.beginPath();
  ctx.moveTo(-33 - back * 22, 6);
  ctx.lineTo(-29 - back * 10, 5);
  ctx.lineTo(-31 - back * 6, 1);
  ctx.quadraticCurveTo(-13 + facing * 7, 8, -7 + facing * 16, 2);
  ctx.quadraticCurveTo(3 + facing * 17, -5, 17 + facing * 16, 2);
  ctx.lineTo(33 + front * 22, 5);
  ctx.quadraticCurveTo(39 + front * 10, 10, 22 + front * 7, 17);
  ctx.quadraticCurveTo(3 + facing * 9, 33, -24 - back * 13, 16);
  ctx.quadraticCurveTo(-32 - back * 17, 11, -33 - back * 22, 6);
  ctx.fill();
  const blink = Math.max(0, 1 - Math.abs(time - 3.04) * 10, 1 - Math.abs(time - 6.5) * 10, 1 - Math.abs(time - 9.2) * 10, 1 - Math.abs(time - 18.67) * 10);
  for (const side of [-1, 1]) {
    const visibility = smooth((side * facing + 0.55) / 0.6);
    if (visibility <= 0) continue;
    const pupilX = facing * 4 + side * (11 + pose.attention * 0.9);
    const pupilY = -11 + pose.pitch * 3;
    ctx.strokeStyle = rgba(pose.coat === "red" ? "#7a403d" : "#4e6271", visibility * 0.83);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pupilX - 6, pupilY - 7);
    ctx.quadraticCurveTo(pupilX, pupilY - 12 - pose.attention, pupilX + 6, pupilY - 8);
    ctx.stroke();
    ctx.fillStyle = rgba(pose.coat === "red" ? "#312639" : "#203044", visibility);
    ctx.beginPath();
    ctx.ellipse(pupilX, pupilY, 4 * (0.5 + visibility * 0.5), Math.max(0.65, 5.2 * (1 - blink)), -0.1, 0, TAU);
    ctx.fill();
    if (blink < 0.7) {
      ctx.fillStyle = rgba("#fff8df", visibility);
      ctx.beginPath();
      ctx.arc(pupilX + 1, pupilY - 1.8, 1.45, 0, TAU);
      ctx.fill();
    }
  }
  ctx.fillStyle = pose.coat === "red" ? "#392a3a" : "#243344";
  ctx.beginPath();
  ctx.ellipse(noseX, noseY, 5.5, 3.6, -0.13 * facing, 0, TAU);
  ctx.fill();
  ctx.fillStyle = rgba("#f4e2d4", 0.61);
  ctx.beginPath();
  ctx.ellipse(noseX + 1.9, noseY - 1.55, 1.5, 0.7, -0.2, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(pose.coat === "red" ? "#774544" : "#516573", 0.75);
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(noseX - facing * 2, noseY + 4);
  ctx.quadraticCurveTo(noseX - facing * 12, noseY + 9, noseX - facing * 19 - 3, noseY + 7);
  ctx.stroke();
  if (pose.light > 0) {
    drawGlow(ctx, noseX * 0.62, noseY + 3, 29, pose.magic, pose.light * 0.27);
    ctx.strokeStyle = rgba(pose.magic, pose.light * 0.55);
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(noseX * 0.44, -12);
    ctx.quadraticCurveTo(noseX * 0.7, -4, noseX * 0.88, noseY - 4);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFox(ctx: CanvasRenderingContext2D, pose: FoxPose, time: number): void {
  ctx.save();
  ctx.translate(pose.x, pose.ground);
  ctx.scale(pose.scale, pose.scale);
  ctx.fillStyle = rgba("#0a171e", 0.35 - pose.leap * 0.003);
  ctx.beginPath();
  ctx.ellipse(-11, 4, 65 + pose.leap * 0.22, 9, -0.04, 0, TAU);
  ctx.fill();
  const bob = Math.sin(pose.phase * 2) * (pose.walk * 2 + pose.run * 4) + Math.sin(time * 3) * 1.15;
  const baseY = -62 + pose.crouch * 19 + bob - pose.leap;
  const frontY = baseY + pose.crouch * 6 + pose.pitch * 7;
  const headX = 49 + pose.crouch * 11 - pose.turn * 15 - pose.reach * 24;
  const headY = frontY - 19 + pose.crouch * 11 - pose.reach * 14;
  const foot = (base: number, offset: number, depth: number): Paw => {
    const phase = pose.gaitDistance / pose.gaitStride + offset / TAU;
    const cycle = phase - Math.floor(phase);
    const support = 0.59;
    const swing = clamp((cycle - support) / (1 - support));
    const weight = Math.max(pose.walk, pose.run);
    const step = ((support / 2 - cycle) + smooth(swing)) * pose.gaitStride * weight / pose.scale;
    const x = base + step;
    const worldX = pose.x + x * pose.scale;
    const terrain = (pathY(worldX) + 2 - pose.ground) / pose.scale;
    const lift = Math.sin(swing * Math.PI) * (pose.walk * 13 + pose.run * 21);
    const slope = Math.atan2(pathY(worldX + 4) - pathY(worldX - 4), 8);
    const angle = slope + Math.sin(swing * TAU) * weight * 0.48;
    return { x, y: terrain + depth - lift - pose.leap, angle };
  };
  const frontNear = foot(37, 0, 0);
  frontNear.x = lerp(frontNear.x, pose.reachTarget.x, pose.reach);
  frontNear.y = lerp(frontNear.y, pose.reachTarget.y, pose.reach);
  frontNear.angle = lerp(frontNear.angle, -0.12 + pose.reach * 0.2, pose.reach);
  drawLeg(ctx, { x: 24, y: frontY + 8 }, foot(49, 1.05, -5), false, true, pose.coat);
  drawLeg(ctx, { x: -32, y: baseY + 4 }, foot(-25, 3.62, -5), true, true, pose.coat);

  ctx.save();
  ctx.translate(-45, baseY - 6);
  ctx.rotate(0.12 + Math.sin(time * 3.1 - 0.85) * 0.115 - pose.run * Math.sin(pose.phase - 0.8) * 0.19 - pose.crouch * 0.21);
  const tail = ctx.createLinearGradient(-128, 13, 0, -8);
  const tailColors = pose.coat === "silver" ? ["#f0f2f3", "#d9e0e5", "#8997aa", "#657187", "#4f5c72"] : pose.coat === "arctic" ? ["#fffdf5", "#e9f3f3", "#b6cbd2", "#8da8b5", "#718b9a"] : ["#f2c597", "#e9ac82", "#bb563d", "#e16d41", "#aa4534"];
  tailColors.forEach((color, index) => tail.addColorStop([0, 0.33, 0.34, 0.65, 1][index], color));
  ctx.fillStyle = tail;
  ctx.beginPath();
  ctx.moveTo(9, 0);
  ctx.bezierCurveTo(-19, -10, -35, -22, -63, -18);
  ctx.bezierCurveTo(-89, -17, -113, 0, -130, 28);
  ctx.quadraticCurveTo(-109, 22, -102, 27);
  ctx.bezierCurveTo(-56, 45, -22, 30, 3, 11);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba("#ffd0a2", 0.65);
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.moveTo(-116, 18);
  ctx.bezierCurveTo(-83, -18, -58, -22, -30, -14);
  ctx.stroke();
  ctx.restore();

  const body = ctx.createLinearGradient(-25, baseY - 33, 9, baseY + 29);
  const bodyColors = pose.coat === "silver" ? ["#bcc7d4", "#8f9db0", "#566176"] : pose.coat === "arctic" ? ["#f3f8f4", "#d5e6e8", "#8da8b6"] : ["#f7914e", "#e6733f", "#aa4334"];
  body.addColorStop(0, bodyColors[0]);
  body.addColorStop(0.45, bodyColors[1]);
  body.addColorStop(1, bodyColors[2]);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-53, baseY - 12);
  ctx.bezierCurveTo(-39, baseY - 31, -27, baseY - 28, 0, baseY - 22);
  ctx.bezierCurveTo(31, frontY - 26, 28, headY - 11, headX - 3, headY - 6);
  ctx.bezierCurveTo(headX + 14, headY + 4, 49, frontY + 21, 23, frontY + 27);
  ctx.bezierCurveTo(5, baseY + 25, -5, baseY + 12, -21, baseY + 21);
  ctx.bezierCurveTo(-44, baseY + 30, -62, baseY + 13, -53, baseY - 12);
  ctx.fill();
  ctx.fillStyle = pose.coat === "arctic" ? "#eff8f3" : pose.coat === "silver" ? "#e2e9ed" : "#f2b982";
  ctx.beginPath();
  ctx.moveTo(headX + 2, headY + 6);
  ctx.bezierCurveTo(48, frontY + 8, 45, frontY + 22, 24, frontY + 28);
  ctx.lineTo(28, frontY + 20);
  ctx.lineTo(21, frontY + 22);
  ctx.bezierCurveTo(21, frontY + 12, 30, frontY + 3, 32, frontY - 8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba("#ffc595", 0.62);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-48, baseY - 14);
  ctx.bezierCurveTo(-30, baseY - 32, -20, baseY - 24, 7, baseY - 24);
  ctx.stroke();

  drawLeg(ctx, { x: -35, y: baseY + 10 }, foot(-37, 2.8, 1), true, false, pose.coat);
  drawLeg(ctx, { x: 35, y: frontY + 10 }, frontNear, false, false, pose.coat);
  drawFoxHead(ctx, pose, time, headX, headY);
  ctx.restore();
}

function drawSeed(ctx: CanvasRenderingContext2D, x: number, y: number, phase: number, glow: number): void {
  drawGlow(ctx, x, y, 62 + glow * 70, "#ffe58b", 0.08 + glow * 0.19);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.2 + Math.sin(phase * 2) * 0.04);
  ctx.fillStyle = "#f6df9a";
  ctx.beginPath();
  ctx.moveTo(0, -15);
  ctx.bezierCurveTo(17, -14, 20, 2, 9, 14);
  ctx.bezierCurveTo(-3, 25, -17, 14, -15, -1);
  ctx.bezierCurveTo(-13, -11, -8, -15, 0, -15);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#fff4bd";
  ctx.beginPath();
  ctx.ellipse(-4, -6, 5, 8, -0.4, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba("#fff9cf", 0.9);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-4, 13);
  ctx.quadraticCurveTo(2, -1, 3, -12);
  ctx.stroke();
  ctx.restore();
}

function drawSprout(ctx: CanvasRenderingContext2D, x: number, y: number, progress: number, flower: BloomPalette): void {
  const p = easeOut(progress);
  if (p <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  line(ctx, [{ x: 0, y: 0 }, { x: -4, y: -86 * p }], "#6aa866", 7, 1);
  const stemY = -86 * p;
  ctx.fillStyle = "#83c978";
  ctx.beginPath();
  ctx.ellipse(-20 * p, stemY + 18 * p, 21 * p, 10 * p, -0.55, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(19 * p, stemY + 4 * p, 20 * p, 10 * p, 0.42, 0, TAU);
  ctx.fill();
  if (progress > 0.36) {
    const bloom = easeOut((progress - 0.36) / 0.64);
    ctx.save();
    ctx.translate(-4, stemY);
    ctx.rotate(-0.05);
    for (let i = 0; i < 8; i += 1) {
      ctx.save();
      ctx.rotate(i * TAU / 8);
      ctx.fillStyle = rgba(flower.petals[i % 2], bloom);
      ctx.beginPath();
      ctx.ellipse(0, -20 * bloom, 10 * bloom, 23 * bloom, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = flower.center;
    ctx.beginPath();
    ctx.arc(0, 0, 12 * bloom, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function flyPosition(time: number, index: number, source: Point): Point {
  const variation = hash(index * 21 + 19);
  const age = Math.max(0, time - 9.5 - index * 0.043);
  const launch = smooth(age / 0.65);
  const travel = smooth(age / (5.4 + variation * 3.6));
  const loop = Math.sin(age * (3 + variation * 2) + index);
  const x = lerp(source.x, 1085 + variation * 61, travel) + loop * (11 + variation * 23) * launch;
  const arch = Math.sin(travel * Math.PI) * (80 + variation * 63);
  const y = lerp(source.y, 468 - variation * 42, travel) - arch + Math.cos(age * 4.2 + index * 2.5) * (5 + variation * 13) * launch;
  return { x, y };
}

function drawFireflies(ctx: CanvasRenderingContext2D, time: number, source: Point, flower: BloomPalette): void {
  for (let i = 0; i < 38; i += 1) {
    const age = time - 9.5 - i * 0.043;
    if (age <= 0) continue;
    const firefly = flyPosition(time, i, source);
    const { x, y } = firefly;
    const light = smooth(age / 0.45) * (0.56 + Math.sin(time * (3.6 + hash(i) * 3) + i) * 0.44);
    drawGlow(ctx, x, y, 13 + 20 * light, flower.spark, light * 0.29);
    for (let tail = 6; tail > 0; tail -= 1) {
      const previous = flyPosition(time - tail * 0.042, i, source);
      const next = flyPosition(time - (tail - 1) * 0.042, i, source);
      line(ctx, [previous, next], flower.tail, 1.25, light * (1 - tail / 7) * 0.53);
    }
    ctx.fillStyle = rgba(flower.core, light);
    ctx.beginPath();
    ctx.arc(x, y, 0.7 + light * 1.6, 0, TAU);
    ctx.fill();
  }
}

function drawDust(ctx: CanvasRenderingContext2D, time: number, amount: number): void {
  for (let i = 0; i < 30; i += 1) {
    const x = 150 + hash(i * 4 + 20) * 980;
    const baseY = 420 + hash(i * 7 + 21) * 230;
    const y = baseY - ((time * (8 + hash(i) * 10) + i * 21) % 55);
    const alpha = amount * (0.12 + hash(i * 3) * 0.22);
    ctx.fillStyle = rgba("#9fd4b2", alpha);
    ctx.beginPath();
    ctx.arc(x, y, 1 + hash(i * 9) * 1.4, 0, TAU);
    ctx.fill();
  }
}

function drawVignette(ctx: CanvasRenderingContext2D): void {
  const gradient = ctx.createRadialGradient(640, 350, 220, 640, 360, 720);
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(0.74, "rgba(2,7,18,0.1)");
  gradient.addColorStop(1, "rgba(2,5,15,0.62)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, DESIGN_WIDTH, DESIGN_HEIGHT);
}

export function drawStarSeed(ctx: CanvasRenderingContext2D, timeMs: number, theme: StarSeedTheme = "midnight", customization: StarSeedCustomization = {}): void {
  const time = clamp(Number.isFinite(timeMs) ? timeMs : 0, 0, STAR_SEED_DURATION_MS) / 1000;
  const coat = customization.coat ?? "red";
  const flower = BLOOMS[customization.bloom ?? "gold"];
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  const scale = Math.min(width / DESIGN_WIDTH, height / DESIGN_HEIGHT);
  const closeUp = smooth((time - 2.5) / 1.24) * (1 - smooth((time - 6.35) / 1.7));
  const chasing = smooth((time - 12.4) / 4.95);
  const seedLight = smooth((time - 0.75) / 1.4);
  const touch = smooth((time - 4.62) / 0.2);
  const grow = smooth((time - 5.45) / 4.1);
  const bloom = smooth((time - 8) / 1.8);
  const pathLight = smooth((time - 10.55) / 5.9);
  const seedNudge = smooth((time - 4.74) / 0.38);
  const bounce = Math.sin(seedNudge * Math.PI) * 10;
  const plantX = 607 + seedNudge * 19;
  const plantY = pathY(plantX) + 1;
  const travel = smooth((time - 0.12) / 2.85);
  const approach = smooth((time - 3.12) / 0.66) * (1 - smooth((time - 5.45) / 0.44));
  const startle = smooth((time - 5.48) / 0.18) * (1 - smooth((time - 5.7) / 0.61));
  const windUp = smooth((time - 11.9) / 0.62) * (1 - smooth((time - 12.53) / 0.28));
  const lookBack = smooth((time - 17.2) / 0.94) * (1 - smooth((time - 19.1) / 0.69));
  const foxX = lerp(-112, 493, travel) + approach * 33 - startle * 19 - windUp * 9 + chasing * 558;
  const foxGround = pathY(foxX) + 2;
  const foxScale = lerp(1.03, 0.74, chasing);
  const run = smooth((time - 12.42) / 0.5) * (1 - smooth((time - 16.2) / 1.15));
  const walk = smooth((time - 0.12) / 0.35) * (1 - smooth((time - 2.45) / 0.52));
  const sniff = smooth((time - 2.3) / 0.82) * (1 - smooth((time - 5.31) / 0.41));
  const pawReach = smooth((time - 3.66) / 0.94) * (1 - smooth((time - 4.78) / 0.57));
  const pawHeight = (1 - Math.sin(pawReach * Math.PI / 2)) * 23;
  const jump = clamp((time - 14.1) / 0.77);
  const leap = Math.sin(jump * Math.PI) * 47 + startle * 8;
  const pitch = sniff * (0.32 + Math.sin(time * 15) * 0.03) - grow * (1 - run) * 0.34 - startle * 0.14 + run * (jump > 0 && jump < 1 ? -Math.cos(jump * Math.PI) * 0.26 : 0.085);
  const viewX = lerp(640, 560, closeUp) + chasing * 51;
  const viewY = lerp(360, 487, closeUp);
  const zoom = 1 + closeUp * 0.94;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.translate((width - DESIGN_WIDTH * scale) / 2, (height - DESIGN_HEIGHT * scale) / 2);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.rect(0, 0, DESIGN_WIDTH, DESIGN_HEIGHT);
  ctx.clip();

  const sky = ctx.createLinearGradient(0, 0, 0, 530);
  const skyTop = theme === "dawn" ? "#352740" : theme === "twilight" ? "#151e42" : "#090e28";
  const skyMid = theme === "dawn" ? "#815374" : theme === "twilight" ? "#334473" : "#112852";
  const skyLow = theme === "dawn" ? "#eaa584" : theme === "twilight" ? "#718da3" : "#416c87";
  sky.addColorStop(0, skyTop);
  sky.addColorStop(0.58, skyMid);
  sky.addColorStop(1, skyLow);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, DESIGN_WIDTH, DESIGN_HEIGHT);
  drawStars(ctx, time);
  drawMoon(ctx);

  ctx.save();
  ctx.translate(640, 360);
  ctx.scale(zoom, zoom);
  ctx.translate(-viewX, -viewY);
  drawDistantForest(ctx, (viewX - 640) * 0.71, theme);
  drawTreeLayer(ctx, (viewX - 640) * 0.56, theme);
  drawGround(ctx, theme);
  drawFog(ctx, time, theme);
  drawPath(ctx, time, pathLight, flower);
  drawCabin(ctx, pathLight);
  drawFoliage(ctx, time, pathLight, false, flower);
  drawGlow(ctx, plantX, plantY - 1, 62 + bloom * 66, flower.glow, seedLight * (0.2 + bloom * 0.3));
  if (grow < 0.9) {
    ctx.save();
    ctx.globalAlpha = seedLight * (1 - smooth((grow - 0.01) / 0.8));
    drawSeed(ctx, plantX, plantY - 15 - bounce, time + seedNudge * 14, seedLight + touch);
    ctx.restore();
  }
  drawSprout(ctx, plantX, plantY, grow, flower);
  drawFireflies(ctx, time, { x: plantX - 4, y: plantY - 87 }, flower);

  drawFox(ctx, {
    x: foxX,
    ground: foxGround,
    scale: foxScale,
    walk,
    run,
    phase: travel * 47.5 + chasing * 44.5,
    gaitDistance: time < 12.4 ? travel * 605 : chasing * 558,
    gaitStride: time < 12.4 ? 75 : 96,
    crouch: sniff * 0.82 + windUp * 0.96 - startle * 0.32,
    pitch,
    reach: pawReach,
    reachTarget: { x: (590 + seedNudge * 10 - foxX) / foxScale, y: (plantY - 13 - pawHeight - foxGround) / foxScale },
    leap,
    turn: lookBack,
    attention: grow * 1.7 + lookBack * 0.9,
    light: seedLight * (1 - chasing) * (0.24 + bloom * 0.6) + chasing * 0.5,
    coat,
    magic: flower.glow,
  }, time);
  drawDust(ctx, time, 0.28 + run * 0.65);
  drawFoliage(ctx, time, pathLight, true, flower);
  ctx.restore();
  drawVignette(ctx);
  ctx.restore();
}
