// All run art is drawn once with Graphics and baked with renderer.generateTexture (§10.3).
import { Container, Graphics, type Renderer, type Texture } from 'pixi.js';

export const FRUIT_R = 100; // baked radius; sprites are scaled to the layout

interface FruitDef {
  name: string;
  juice: number;    // particle colour
  pulp: number;     // lighter chunks
  seed: number;
  whole: (g: Graphics, r: number) => void;
  /** Right half, cut face on the left (x = 0). */
  half: (g: Graphics, r: number) => void;
}

const halfDisc = (g: Graphics, r: number) =>
  g.moveTo(0, -r).arc(0, 0, r, -Math.PI / 2, Math.PI / 2).closePath();

function shine(g: Graphics, r: number) {
  g.ellipse(-r * 0.35, -r * 0.4, r * 0.22, r * 0.13).fill({ color: 0xffffff, alpha: 0.35 });
}

function seedsOnHalf(g: Graphics, r: number, color: number, n: number, rx = 0.08, ry = 0.04) {
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (Math.PI * (i + 0.5)) / n;
    const d = r * 0.55;
    g.ellipse(Math.cos(a) * d * 0.25 + r * 0.05, Math.sin(a) * d, r * rx, r * ry).fill(color);
  }
}

const FRUITS: FruitDef[] = [
  {
    name: 'watermelon', juice: 0xf0304a, pulp: 0xff7a8a, seed: 0x1a1a1a,
    whole: (g, r) => {
      g.circle(0, 0, r).fill(0x2f8f3a);
      for (let i = -3; i <= 3; i++) {
        g.ellipse(i * r * 0.27, 0, r * 0.07, r * Math.sqrt(1 - (i * 0.27) ** 2) * 0.98).fill(0x1d5e24);
      }
      g.circle(0, 0, r).stroke({ width: r * 0.04, color: 0x174d1d });
      shine(g, r);
    },
    half: (g, r) => {
      halfDisc(g, r).fill(0x2f8f3a);
      halfDisc(g, r * 0.9).fill(0xf6f2c8);
      halfDisc(g, r * 0.84).fill(0xf0304a);
      seedsOnHalf(g, r, 0x1a1a1a, 6);
    },
  },
  {
    name: 'orange', juice: 0xff8a00, pulp: 0xffc060, seed: 0xf5e6b0,
    whole: (g, r) => {
      g.circle(0, 0, r).fill(0xff8c1a).stroke({ width: r * 0.04, color: 0xd96a00 });
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4, d = r * (0.2 + ((i * 37) % 70) / 100);
        g.circle(Math.cos(a) * d, Math.sin(a) * d, r * 0.025).fill({ color: 0xd96a00, alpha: 0.5 });
      }
      g.ellipse(0, -r * 0.92, r * 0.1, r * 0.05).fill(0x3c7a2a);
      shine(g, r);
    },
    half: (g, r) => {
      halfDisc(g, r).fill(0xff8c1a);
      halfDisc(g, r * 0.9).fill(0xfff1d6);
      halfDisc(g, r * 0.84).fill(0xffa630);
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (Math.PI * (i + 1)) / 6;
        g.moveTo(0, 0).lineTo(Math.cos(a) * r * 0.84, Math.sin(a) * r * 0.84).stroke({ width: r * 0.04, color: 0xfff1d6 });
      }
      g.circle(0, 0, r * 0.08).fill(0xfff1d6);
    },
  },
  {
    name: 'lime', juice: 0x8fd14f, pulp: 0xd4f5a0, seed: 0xf0f0c0,
    whole: (g, r) => {
      g.circle(0, 0, r).fill(0x5cb82e).stroke({ width: r * 0.04, color: 0x3d8a1a });
      shine(g, r);
    },
    half: (g, r) => {
      halfDisc(g, r).fill(0x3d8a1a);
      halfDisc(g, r * 0.9).fill(0xf2fbe0);
      halfDisc(g, r * 0.84).fill(0xa8e063);
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (Math.PI * (i + 1)) / 6;
        g.moveTo(0, 0).lineTo(Math.cos(a) * r * 0.84, Math.sin(a) * r * 0.84).stroke({ width: r * 0.04, color: 0xf2fbe0 });
      }
    },
  },
  {
    name: 'apple', juice: 0xfff0b0, pulp: 0xfffbe0, seed: 0x4a2a10,
    whole: (g, r) => {
      g.circle(-r * 0.3, 0, r * 0.75).fill(0xd92b2b);
      g.circle(r * 0.3, 0, r * 0.75).fill(0xd92b2b);
      g.circle(0, r * 0.1, r * 0.85).fill(0xd92b2b);
      g.rect(-r * 0.04, -r * 0.95, r * 0.08, r * 0.3).fill(0x5a3a1a);
      g.ellipse(r * 0.2, -r * 0.8, r * 0.2, r * 0.09).fill(0x3c9a2a);
      shine(g, r);
    },
    half: (g, r) => {
      halfDisc(g, r * 0.95).fill(0xd92b2b);
      halfDisc(g, r * 0.88).fill(0xfff6d0);
      g.ellipse(r * 0.12, -r * 0.12, r * 0.06, r * 0.12).fill(0x4a2a10);
      g.ellipse(r * 0.12, r * 0.12, r * 0.06, r * 0.12).fill(0x4a2a10);
    },
  },
  {
    name: 'kiwi', juice: 0x7bc142, pulp: 0xc6e89a, seed: 0x1a1a1a,
    whole: (g, r) => {
      g.ellipse(0, 0, r, r * 0.85).fill(0x8a5a2b).stroke({ width: r * 0.04, color: 0x6a4420 });
      for (let i = 0; i < 40; i++) {
        const a = i * 2.4, d = r * (0.15 + ((i * 53) % 80) / 100);
        g.rect(Math.cos(a) * d, Math.sin(a) * d * 0.85, r * 0.03, r * 0.01).fill({ color: 0x6a4420, alpha: 0.6 });
      }
    },
    half: (g, r) => {
      halfDisc(g, r).fill(0x8a5a2b);
      halfDisc(g, r * 0.92).fill(0x7bc142);
      halfDisc(g, r * 0.3).fill(0xf2f5d0);
      seedsOnHalf(g, r * 0.7, 0x1a1a1a, 10, 0.05, 0.025);
    },
  },
  {
    name: 'plum', juice: 0xb0306a, pulp: 0xf0a040, seed: 0x6a3a1a,
    whole: (g, r) => {
      g.circle(0, 0, r).fill(0x5b2a6e).stroke({ width: r * 0.04, color: 0x3e1a4c });
      g.moveTo(0, -r).quadraticCurveTo(r * 0.3, 0, 0, r).stroke({ width: r * 0.03, color: 0x3e1a4c });
      shine(g, r);
    },
    half: (g, r) => {
      halfDisc(g, r).fill(0x5b2a6e);
      halfDisc(g, r * 0.92).fill(0xf0a040);
      g.ellipse(0, 0, r * 0.18, r * 0.35).fill(0x8a4a1a);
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
  streak: Texture;   // blade slash
}

function bake(renderer: Renderer, draw: (g: Graphics) => void): Texture {
  const g = new Graphics();
  draw(g);
  const c = new Container();
  c.addChild(g);
  const tex = renderer.generateTexture({ target: c, resolution: 2, antialias: true });
  c.destroy({ children: true });
  return tex;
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
    drop: bake(renderer, (g) => g.circle(0, 0, 7).fill(0xffffff).poly([0, -7, 18, 0, 0, 7]).fill(0xffffff)),
    seed: bake(renderer, (g) => g.ellipse(0, 0, 6, 3.5).fill(0xffffff)),
    splat: bake(renderer, (g) => {
      g.circle(0, 0, 30).fill(0xffffff);
      for (let i = 0; i < 9; i++) {
        const a = i * 0.7 + (i % 3) * 0.4, d = 30 + (i % 4) * 9;
        g.circle(Math.cos(a) * d, Math.sin(a) * d, 6 + (i % 3) * 4).fill(0xffffff);
      }
    }),
    streak: bake(renderer, (g) => g.ellipse(0, 0, 160, 5).fill(0xffffff).ellipse(0, 0, 160, 2).fill(0xffffff)),
  };
}

/** Static dojo background: wooden floor planks and a shoji band. */
export function drawDojo(g: Graphics, w: number, h: number) {
  g.clear();
  g.rect(0, 0, w, h).fill(0xb97a45);
  const plank = Math.max(48, w / 9);
  for (let x = 0, i = 0; x < w; x += plank, i++) {
    g.rect(x, 0, plank, h).fill(i % 2 ? 0xb07040 : 0xc0844e);
    g.rect(x, 0, 3, h).fill(0x7a4a24);
    for (let y = (i * 97) % 140; y < h; y += 140 + ((i * 31) % 60)) {
      g.ellipse(x + plank * 0.5, y, plank * 0.28, 5).stroke({ width: 2, color: 0x9a6236, alpha: 0.6 });
    }
  }
  const band = Math.min(h * 0.18, 140);
  g.rect(0, 0, w, band).fill(0xf3ead6);
  for (let x = 0; x < w; x += 70) g.rect(x, 0, 4, band).fill(0x5a3a22);
  g.rect(0, band / 2 - 2, w, 4).fill(0x5a3a22);
  g.rect(0, band - 8, w, 8).fill(0x3e2716);
  g.rect(0, 0, w, h).fill({ color: 0x000000, alpha: 0.08 });
}
