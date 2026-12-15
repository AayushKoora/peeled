// All run art is drawn once with Graphics and baked with renderer.generateTexture (§10.3).
// Shading uses Pixi gradient fills, so the fruit read as round and the cut faces as wet.
import { Container, FillGradient, Graphics, type ColorSource, type Renderer, type Texture } from 'pixi.js';

export const FRUIT_R = 100; // baked radius; sprites are scaled to the layout

// ---- gradient helpers (local coordinates: 0..1 across the shape's bounds) ----

let made: FillGradient[] = [];
type Stops = Array<[number, ColorSource]>;
const stops = (s: Stops) => s.map(([offset, color]) => ({ offset, color }));

function radial(s: Stops, o: { cx?: number; cy?: number; ocx?: number; ocy?: number; r?: number } = {}): FillGradient {
  const g = new FillGradient({
    type: 'radial', center: { x: o.cx ?? 0.5, y: o.cy ?? 0.5 }, innerRadius: 0,
    outerCenter: { x: o.ocx ?? o.cx ?? 0.5, y: o.ocy ?? o.cy ?? 0.5 }, outerRadius: o.r ?? 0.5, colorStops: stops(s),
  });
  made.push(g);
  return g;
}

function linear(s: Stops, x0: number, y0: number, x1: number, y1: number): FillGradient {
  const g = new FillGradient({ type: 'linear', start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, colorStops: stops(s) });
  made.push(g);
  return g;
}

const rgba = (hex: number, a: number) => `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${a})`;

/** Lit from the upper left: bright spot, body colour, dark rim. */
function sphere(g: Graphics, r: number, light: number, mid: number, dark: number, sx = 1, sy = 1) {
  g.ellipse(0, 0, r * sx, r * sy).fill(radial([[0, light], [0.3, mix(light, mid, 0.6)], [0.62, mid], [1, dark]], { cx: 0.36, cy: 0.3, ocx: 0.5, ocy: 0.5, r: 0.6 }));
}

/** Darkens the edge after details are drawn, so stripes and pores sit on a round surface. */
function rimShade(g: Graphics, r: number, sx: number, sy: number, dark: number, a = 0.5) {
  g.ellipse(0, 0, r * sx, r * sy).fill(radial([[0, rgba(dark, 0)], [0.78, rgba(dark, 0)], [1, rgba(dark, a)]], { cx: 0.45, cy: 0.42, ocx: 0.5, ocy: 0.5, r: 0.56 }));
}

function gloss(g: Graphics, r: number, x = -0.36, y = -0.42) {
  g.ellipse(r * x, r * y, r * 0.34, r * 0.22).fill({ color: 0xffffff, alpha: 0.22 });
  g.ellipse(r * (x - 0.02), r * (y - 0.02), r * 0.14, r * 0.08).fill({ color: 0xffffff, alpha: 0.85 });
  g.circle(r * (x + 0.16), r * (y + 0.1), r * 0.035).fill({ color: 0xffffff, alpha: 0.7 });
}

const halfDisc = (g: Graphics, r: number) => g.moveTo(0, -r).arc(0, 0, r, -Math.PI / 2, Math.PI / 2).closePath();
const halfEllipse = (g: Graphics, rx: number, ry: number) => {
  g.moveTo(0, -ry);
  for (let i = 1; i <= 24; i++) { const a = -Math.PI / 2 + (Math.PI * i) / 24; g.lineTo(Math.cos(a) * rx, Math.sin(a) * ry); }
  return g.closePath();
};

/** The cut face: flesh brighter at the core, a wet sheen and a glinting cut edge. */
function wetFace(g: Graphics, r: number, flesh: number, core: number, ry = r) {
  halfEllipse(g, r, ry).fill(radial([[0, core], [0.7, flesh], [1, flesh]], { cx: 0.0, cy: 0.5, r: 1 }));
  g.ellipse(r * 0.42, -ry * 0.35, r * 0.16, ry * 0.07).fill({ color: 0xffffff, alpha: 0.45 });
  g.circle(r * 0.55, -ry * 0.1, r * 0.03).fill({ color: 0xffffff, alpha: 0.6 });
  g.circle(r * 0.3, ry * 0.3, r * 0.02).fill({ color: 0xffffff, alpha: 0.5 });
  g.rect(0, -ry, r * 0.025, ry * 2).fill({ color: 0xffffff, alpha: 0.55 });
}

function seedsOnHalf(g: Graphics, r: number, color: number, n: number, rx = 0.08, ry = 0.04, d = 0.55) {
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (Math.PI * (i + 0.5)) / n;
    const x = Math.cos(a) * r * d * 0.45 + r * 0.12, y = Math.sin(a) * r * d;
    g.ellipse(x, y, r * rx, r * ry).fill(color);
    g.circle(x - r * rx * 0.3, y - r * ry * 0.3, r * ry * 0.35).fill({ color: 0xffffff, alpha: 0.35 });
  }
}

function segments(g: Graphics, r: number, n: number, color: number, width: number) {
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (Math.PI * (i + 1)) / (n + 1);
    g.moveTo(r * 0.06, 0).lineTo(Math.cos(a) * r, Math.sin(a) * r).stroke({ width, color, alpha: 0.85 });
  }
}

interface FruitDef {
  name: string;
  juice: number;    // particle colour
  pulp: number;     // lighter chunks
  seed: number;
  whole: (g: Graphics, r: number) => void;
  /** Right half, cut face on the left (x = 0). */
  half: (g: Graphics, r: number) => void;
}

const FRUITS: FruitDef[] = [
  {
    name: 'watermelon', juice: 0xff2448, pulp: 0xff8094, seed: 0x1a1a1a,
    whole: (g, r) => {
      sphere(g, r, 0x9ae688, 0x36a842, 0x17621f, 1.08, 1);
      for (let i = -3; i <= 3; i++) {
        const x = i * r * 0.29, h = r * Math.sqrt(Math.max(0, 1 - (i * 0.27) ** 2));
        g.moveTo(x, -h);
        for (let k = 1; k <= 10; k++) g.lineTo(x + Math.sin(k * 1.3 + i) * r * 0.04, -h + (2 * h * k) / 10);
        g.stroke({ width: r * 0.1, color: 0x14561f, alpha: 0.85 });
      }
      rimShade(g, r, 1.08, 1, 0x0e4a16, 0.6);
      gloss(g, r);
    },
    half: (g, r) => {
      halfDisc(g, r).fill(linear([[0, 0x2f9a3a], [1, 0x14561f]], 0, 0, 1, 0));
      halfDisc(g, r * 0.91).fill(0xeef5c8);
      wetFace(g, r * 0.85, 0xf2203f, 0xff6a7e);
      seedsOnHalf(g, r, 0x1a1208, 7);
    },
  },
  {
    name: 'orange', juice: 0xff8a00, pulp: 0xffc060, seed: 0xf5e6b0,
    whole: (g, r) => {
      sphere(g, r, 0xffd98a, 0xff9420, 0xd0600a);
      for (let i = 0; i < 46; i++) {
        const a = i * 2.4, d = r * (0.12 + ((i * 37) % 84) / 100);
        g.circle(Math.cos(a) * d, Math.sin(a) * d, r * 0.02).fill({ color: 0xd96a00, alpha: 0.3 });
      }
      rimShade(g, r, 1, 1, 0xc2560a, 0.5);
      g.ellipse(0, -r * 0.93, r * 0.09, r * 0.05).fill(0x5a3a14);
      g.moveTo(r * 0.02, -r * 0.95).quadraticCurveTo(r * 0.3, -r * 1.2, r * 0.45, -r * 0.98).quadraticCurveTo(r * 0.25, -r * 0.88, r * 0.02, -r * 0.95)
        .fill(linear([[0, 0x6ccf3a], [1, 0x2f7a1e]], 0, 0, 1, 1));
      gloss(g, r);
    },
    half: (g, r) => {
      halfDisc(g, r).fill(linear([[0, 0xffa030], [1, 0xc25a00]], 0, 0, 1, 0));
      halfDisc(g, r * 0.9).fill(0xfff3dc);
      wetFace(g, r * 0.84, 0xff9a1f, 0xffd06a);
      segments(g, r * 0.84, 6, 0xfff1d6, r * 0.035);
      g.circle(r * 0.04, 0, r * 0.09).fill(0xfff1d6);
    },
  },
  {
    name: 'lime', juice: 0x9be05a, pulp: 0xd8f7a8, seed: 0xf0f0c0,
    whole: (g, r) => {
      sphere(g, r, 0xc8f590, 0x5cc22e, 0x2e7a12, 1.05, 0.95);
      for (let i = 0; i < 30; i++) {
        const a = i * 2.4, d = r * (0.15 + ((i * 41) % 75) / 100);
        g.circle(Math.cos(a) * d, Math.sin(a) * d * 0.9, r * 0.02).fill({ color: 0x2e7a12, alpha: 0.4 });
      }
      rimShade(g, r, 1.05, 0.95, 0x1e5a0a, 0.5);
      g.ellipse(r * 1.0, 0, r * 0.07, r * 0.1).fill(0x3d8a1a);
      gloss(g, r);
    },
    half: (g, r) => {
      halfDisc(g, r).fill(0x2f7a12);
      halfDisc(g, r * 0.9).fill(0xf4fde4);
      wetFace(g, r * 0.84, 0xa8e063, 0xe4fbb8);
      segments(g, r * 0.84, 6, 0xf2fbe0, r * 0.035);
    },
  },
  {
    name: 'lemon', juice: 0xffe14a, pulp: 0xfff4a8, seed: 0xfaf3d0,
    whole: (g, r) => {
      sphere(g, r, 0xfffbd0, 0xffe03a, 0xe0a800, 1.12, 0.86);
      g.ellipse(-r * 1.1, 0, r * 0.12, r * 0.1).fill(0xf2c400);
      g.ellipse(r * 1.1, 0, r * 0.12, r * 0.1).fill(0xf2c400);
      rimShade(g, r, 1.12, 0.86, 0xd09a00, 0.45);
      gloss(g, r, -0.4, -0.36);
    },
    half: (g, r) => {
      halfEllipse(g, r * 0.86, r).fill(0xf2c400);
      halfEllipse(g, r * 0.78, r * 0.91).fill(0xfffbe8);
      wetFace(g, r * 0.72, 0xffe75a, 0xfff8c0, r * 0.85);
      segments(g, r * 0.72, 6, 0xfffbe8, r * 0.03);
    },
  },
  {
    name: 'apple', juice: 0xfff2b8, pulp: 0xfffbe0, seed: 0x4a2a10,
    whole: (g, r) => {
      const body = radial([[0, 0xff8a7a], [0.45, 0xe0262e], [1, 0x7e0d12]], { cx: 0.36, cy: 0.3, ocx: 0.5, ocy: 0.55, r: 0.62 });
      g.moveTo(0, -r * 0.62)
        .bezierCurveTo(r * 0.55, -r * 1.05, r * 1.15, -r * 0.55, r * 0.95, r * 0.25)
        .bezierCurveTo(r * 0.8, r * 0.85, r * 0.35, r * 1.0, 0, r * 0.82)
        .bezierCurveTo(-r * 0.35, r * 1.0, -r * 0.8, r * 0.85, -r * 0.95, r * 0.25)
        .bezierCurveTo(-r * 1.15, -r * 0.55, -r * 0.55, -r * 1.05, 0, -r * 0.62).fill(body);
      g.moveTo(-r * 0.02, -r * 0.6).quadraticCurveTo(-r * 0.05, -r * 0.95, r * 0.08, -r * 1.05).stroke({ width: r * 0.07, color: 0x5a3414 });
      g.moveTo(r * 0.05, -r * 0.88).quadraticCurveTo(r * 0.35, -r * 1.15, r * 0.6, -r * 0.92).quadraticCurveTo(r * 0.3, -r * 0.75, r * 0.05, -r * 0.88)
        .fill(linear([[0, 0x7ad84a], [1, 0x2f7a1e]], 0, 0, 1, 1));
      gloss(g, r, -0.42, -0.3);
    },
    half: (g, r) => {
      halfDisc(g, r * 0.95).fill(0xb3141c);
      wetFace(g, r * 0.88, 0xfff0c8, 0xfffbe8, r * 0.88);
      g.moveTo(r * 0.05, -r * 0.3).quadraticCurveTo(r * 0.35, 0, r * 0.05, r * 0.3).stroke({ width: r * 0.03, color: 0xe8d49a });
      g.ellipse(r * 0.15, -r * 0.12, r * 0.06, r * 0.11).fill(0x4a2a10);
      g.ellipse(r * 0.15, r * 0.12, r * 0.06, r * 0.11).fill(0x4a2a10);
    },
  },
  {
    name: 'kiwi', juice: 0x86d14a, pulp: 0xcfeea0, seed: 0x1a1a1a,
    whole: (g, r) => {
      sphere(g, r, 0xd6ad78, 0x9a6a38, 0x5a3616, 1.1, 0.88);
      for (let i = 0; i < 70; i++) {
        const a = i * 2.4, d = r * (0.1 + ((i * 53) % 88) / 100);
        g.rect(Math.cos(a) * d * 1.1, Math.sin(a) * d * 0.88, r * 0.035, r * 0.012).fill({ color: 0x5a3a18, alpha: 0.5 });
      }
      rimShade(g, r, 1.1, 0.88, 0x3a2008, 0.5);
      g.ellipse(-r * 0.32, -r * 0.4, r * 0.3, r * 0.14).fill({ color: 0xffffff, alpha: 0.15 });
    },
    half: (g, r) => {
      halfEllipse(g, r, r * 0.88).fill(0x6a4420);
      wetFace(g, r * 0.93, 0x6cc23a, 0xb8e872, r * 0.82);
      halfEllipse(g, r * 0.3, r * 0.27).fill(0xf6f8dc);
      for (let i = 0; i < 16; i++) {
        const a = -Math.PI / 2 + (Math.PI * (i + 0.5)) / 16;
        g.ellipse(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.38, r * 0.035, r * 0.018).fill(0x14100a);
      }
    },
  },
  {
    name: 'plum', juice: 0xc0306e, pulp: 0xf0a040, seed: 0x6a3a1a,
    whole: (g, r) => {
      sphere(g, r, 0xc490e0, 0x7a3a94, 0x3a1048);
      g.moveTo(r * 0.05, -r * 0.95).quadraticCurveTo(r * 0.35, 0, r * 0.05, r * 0.95).stroke({ width: r * 0.04, color: 0x2e0e3c, alpha: 0.7 });
      rimShade(g, r, 1, 1, 0x1e0628, 0.5);
      g.ellipse(0, 0, r * 0.95, r * 0.95).fill({ color: 0xd8c0f0, alpha: 0.08 }); // bloom
      gloss(g, r);
    },
    half: (g, r) => {
      halfDisc(g, r).fill(0x4a1a5c);
      wetFace(g, r * 0.92, 0xf0a040, 0xffd27a);
      g.ellipse(r * 0.1, 0, r * 0.17, r * 0.34).fill(radial([[0, 0xb06a2a], [1, 0x6a3a14]], { r: 0.6 }));
    },
  },
];

export interface FruitArt { name: string; whole: Texture; half: Texture; juice: number; pulp: number; seed: number }

export interface Art {
  fruits: FruitArt[];
  dot: Texture;      // round particle, white, tinted
  drop: Texture;     // teardrop, pointing +x
  seed: Texture;     // small ellipse
  splat: Texture;    // irregular stain
  glow: Texture;     // soft radial light (flash, sparkle halo)
  ring: Texture;     // shockwave
  star: Texture;     // 4-point sparkle
  shadow: Texture;   // soft floor shadow
  bladeCore: Texture; // tapered slash, bright core
  bladeGlow: Texture; // wide soft slash, tinted by combo tier
}

/** Frees gradients made outside bake() (the dojo is baked by the scene on resize). */
export function releaseGradients() { for (const m of made) m.destroy(); made = []; }

function bake(renderer: Renderer, draw: (g: Graphics) => void): Texture {
  const g = new Graphics();
  draw(g);
  const c = new Container();
  c.addChild(g);
  const tex = renderer.generateTexture({ target: c, resolution: 2, antialias: true });
  c.destroy({ children: true });
  for (const m of made) m.destroy();
  made = [];
  return tex;
}

/** A lens-shaped slash along x: thick in the middle, pointed at both ends, slightly bowed. */
function blade(g: Graphics, len: number, thick: number, bow: number) {
  const n = 28;
  const top: number[] = [], bot: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = -1 + (2 * i) / n, x = t * len;
    const w = thick * (1 - t * t) ** 1.4, c = bow * (1 - t * t);
    top.push(x, c - w);
    bot.unshift(x, c + w * 0.45);
  }
  g.poly([...top, ...bot]);
}

export function bakeArt(renderer: Renderer): Art {
  const fruits = FRUITS.map((f) => ({
    name: f.name, juice: f.juice, pulp: f.pulp, seed: f.seed,
    whole: bake(renderer, (g) => f.whole(g, FRUIT_R)),
    half: bake(renderer, (g) => f.half(g, FRUIT_R)),
  }));
  return {
    fruits,
    dot: bake(renderer, (g) => g.circle(0, 0, 8).fill(0xffffff)),
    drop: bake(renderer, (g) => {
      g.circle(0, 0, 7).fill(0xffffff).poly([0, -7, 20, 0, 0, 7]).fill(0xffffff);
      g.circle(-2, -2.5, 2.2).fill({ color: 0xffffff, alpha: 1 });
    }),
    seed: bake(renderer, (g) => g.ellipse(0, 0, 6, 3.5).fill(0xffffff)),
    splat: bake(renderer, (g) => {
      // a soft, round puddle with a few droplets: reads as juice, not a splatter pattern
      const pts: number[] = [];
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const rr = 36 + 5 * Math.sin(a * 3 + 1) + 3 * Math.sin(a * 5 + 2);
        pts.push(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.poly(pts).fill(0xffffff);
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9 + 0.4, d = 46 + (i % 3) * 9;
        g.circle(Math.cos(a) * d, Math.sin(a) * d, 4 + (i % 3) * 2).fill(0xffffff);
      }
    }),
    glow: bake(renderer, (g) => g.circle(0, 0, 64).fill(radial([[0, rgba(0xffffff, 1)], [0.35, rgba(0xffffff, 0.55)], [1, rgba(0xffffff, 0)]]))),
    ring: bake(renderer, (g) => g.circle(0, 0, 60).stroke({ width: 7, color: 0xffffff })),
    star: bake(renderer, (g) => g.poly([0, -16, 3.5, -3.5, 16, 0, 3.5, 3.5, 0, 16, -3.5, 3.5, -16, 0, -3.5, -3.5]).fill(0xffffff)),
    shadow: bake(renderer, (g) => g.circle(0, 0, 60).fill(radial([[0, rgba(0x000000, 0.55)], [0.6, rgba(0x000000, 0.25)], [1, rgba(0x000000, 0)]]))),
    bladeCore: bake(renderer, (g) => { blade(g, 170, 9, 10); g.fill(0xffffff); }),
    bladeGlow: bake(renderer, (g) => {
      for (let i = 5; i >= 1; i--) { blade(g, 170 + i * 6, 8 + i * 8, 10); g.fill({ color: 0xffffff, alpha: 0.2 }); }
    }),
  };
}

/** Static dojo background: dark planks under a warm spotlight, a backlit shoji band, vignette. */
export function drawDojo(g: Graphics, w: number, h: number, focusY: number) {
  g.clear();
  g.rect(0, 0, w, h).fill(0x4a2a16);
  const plank = Math.max(56, w / 8);
  for (let x = 0, i = 0; x < w; x += plank, i++) {
    const base = [0x8c5630, 0x7d4a28, 0x935c35][i % 3];
    g.rect(x, 0, plank, h).fill(linear([[0, base], [0.5, lighten(base, 0.08)], [1, darken(base, 0.18)]], 0, 0, 1, 0));
    for (let y = (i * 97) % 120, k = 0; y < h; y += 90 + ((i * 31 + k * 17) % 70), k++) {
      const gx = x + plank * (0.25 + ((i + k) % 3) * 0.2);
      g.moveTo(gx, y).bezierCurveTo(gx + 8, y + 30, gx - 8, y + 60, gx + 2, y + 90).stroke({ width: 1.5, color: 0x2e1a0c, alpha: 0.25 });
    }
    if ((i * 7) % 3 === 0) g.ellipse(x + plank * 0.6, (i * 173) % h, plank * 0.12, 7).stroke({ width: 2, color: 0x2e1a0c, alpha: 0.35 });
    g.rect(x, 0, 3, h).fill(0x1e0f06);
    g.rect(x + 3, 0, 1, h).fill({ color: 0xffffff, alpha: 0.06 });
  }
  const band = Math.min(h * 0.16, 130);
  g.rect(0, 0, w, band).fill(linear([[0, 0xfff3d6], [1, 0xe6c992]], 0, 0, 0, 1));
  const cell = Math.max(50, w / 8);
  for (let x = 0; x < w; x += cell) g.rect(x, 0, 4, band).fill(0x3a2414);
  g.rect(0, band * 0.5 - 2, w, 4).fill(0x3a2414);
  g.rect(0, band - 10, w, 10).fill(0x24140a);
  g.rect(0, band, w, 14).fill(linear([[0, rgba(0, 0.45)], [1, rgba(0, 0)]], 0, 0, 0, 1));
  // warm spotlight on the play area, then a vignette that pulls the eye to it
  const s = Math.max(w, h);
  g.rect(0, 0, w, h).fill(radial([[0, rgba(0xffd08a, 0.5)], [0.45, rgba(0xffa040, 0.18)], [1, rgba(0xff9a40, 0)]],
    { cx: 0.5, cy: focusY / h, r: (0.55 * s) / Math.min(w, h) * 0.9 }));
  g.rect(0, 0, w, h).fill(radial([[0, rgba(0, 0)], [0.6, rgba(0, 0)], [1, rgba(0x0a0402, 0.55)]], { cx: 0.5, cy: 0.5, r: 0.75 }));
}

function lighten(c: number, k: number) { return mix(c, 0xffffff, k); }
function darken(c: number, k: number) { return mix(c, 0x000000, k); }
export function mix(a: number, b: number, k: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) + ((((b >> s) & 255) - ((a >> s) & 255)) * k)) << s;
  return ch(16) | ch(8) | ch(0);
}
