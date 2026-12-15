// The run's canvas (§10). Draws only: it never feeds anything back into the engine.
// Layers, back to front: dojo, juice, fruit (+ slash), plate, HUD. Shake moves the first three.
import 'pixi.js/unsafe-eval'; // must load before the renderer so the strict CSP works (§10)
import {
  Application, BitmapFont, BitmapText, Container, FillGradient, Graphics, Sprite, Texture,
} from 'pixi.js';
import { bakeArt, drawDojo, FRUIT_R, mix, releaseGradients, type Art, type FruitArt } from './art';
import { ParticlePool } from './particles';
import { paletteColors, type Settings } from '../../lib/settings';

const PLATE_FONT = 'PeeledPlate';
const HUD_FONT = 'PeeledHud';
const FONT_FAMILY = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
let fontsInstalled = false;

function installFonts() {
  if (fontsInstalled) return;
  fontsInstalled = true;
  BitmapFont.install({
    name: PLATE_FONT,
    style: { fontFamily: FONT_FAMILY, fontSize: 96, fontWeight: 'bold', fill: 0x2a1a0e },
    chars: [['0', '9'], ' +−×÷=?'],
    resolution: 2,
  });
  BitmapFont.install({
    name: HUD_FONT,
    style: { fontFamily: FONT_FAMILY, fontSize: 64, fontWeight: 'bold', fill: 0xffffff, stroke: { color: 0x2a1a0e, width: 10, join: 'round' } },
    chars: [['a', 'z'], ['A', 'Z'], ['0', '9'], ' ×!:.-+'],
    resolution: 2,
  });
}

// Timings (ms). The whole slice reads in ~250 ms and never blocks input (§10.2).
const HALF_LIFE = 620, SPLIT_MS = 120;
const BLADE_MS = 240, FLASH_MS = 150, RING_MS = 340, PLUS_MS = 650;
const SHAKE_PX = 4, SHAKE_MS = 150;
const ENTER_MS = 240;

/** Combo tier colours: white, gold, ember, cyan, magenta (tiers 3/6/10/15, §10.4). */
export function tierColor(count: number): number {
  if (count >= 15) return 0xff5ce1;
  if (count >= 10) return 0x5ff2ff;
  if (count >= 6) return 0xff7a2e;
  if (count >= 3) return 0xffd23f;
  return 0xffffff;
}

interface Half { s: Sprite; live: boolean; vx: number; vy: number; spin: number; age: number; sc: number; side: number }
interface Fx { s: Sprite; age: number; life: number }
interface Plus { t: BitmapText; age: number; x: number; y: number }

export interface SceneOptions { settings: Settings; reducedMotion: boolean }

export class RunScene {
  private app!: Application;
  private art!: Art;
  private host: HTMLElement;
  private opts: SceneOptions;
  private colors: ReturnType<typeof paletteColors>;
  private ro?: ResizeObserver;

  // layers
  private shakeGroup = new Container();
  private dojo = new Sprite(); // baked from drawDojo on each resize
  private juice!: ParticlePool;
  private sweat!: ParticlePool; // drawn over the fruit
  private sparks!: ParticlePool; // additive sparkles and mist (the three pools total 300 sprites)
  private fruitLayer = new Container();
  private plateLayer = new Container();
  private hud = new Container();

  // fruit
  private shadow = new Sprite();
  private fruit = new Sprite();
  private fruitArt: FruitArt | null = null;
  private fruitEnterAt = -1e9;
  private shownAt = 0;
  private lastSweat = 0;
  private halves: Half[] = [];
  private bladeGlow: Fx[] = [];
  private bladeCore: Fx[] = [];
  private flash!: Fx;
  private ring!: Fx;
  private pluses: Plus[] = [];
  private lastSlice: { glow: Fx; plus: Plus; x: number; y: number } | null = null;

  // plate
  private plate = new Graphics();
  private plateFill!: FillGradient;
  private plateText!: BitmapText;
  private answerBox = new Graphics();
  private answerText!: BitmapText;
  private caret = new Graphics();
  private answerGroup = new Container();
  private wrongAt = -1e9;
  private goodAt = -1e9;
  private countAt = -1e9;
  private answerY = 0;
  private boxState = '';

  // HUD
  private hudBar = new Graphics();
  private timeTrack = new Sprite(Texture.WHITE);
  private timeFill = new Sprite(Texture.WHITE);
  private timerText!: BitmapText;
  private scoreText!: BitmapText;
  private comboText!: BitmapText;
  private bannerText!: BitmapText;
  private vignette = new Graphics();
  private scorePopAt = -1e9;
  private bannerAt = -1e9;
  private secondAt = -1e9;
  private lastSecond = -1;
  private combo = 0;

  // layout
  private W = 0; private H = 0; private hudH = 56;
  private cx = 0; private cy = 0; private fy = 0; private fruitR = 120; private fontSize = 48;

  // effects state
  private shakeAt = -1e9;
  private lastFrame = 0;
  private slowMs = 0;
  /** Particle multiplier: halves when frames stay slow (§10.3); 0.2 with reduced motion. */
  quality = 1;

  private constructor(host: HTMLElement, opts: SceneOptions) {
    this.host = host;
    this.opts = opts;
    this.colors = paletteColors(opts.settings.palette);
  }

  static async create(host: HTMLElement, opts: SceneOptions): Promise<RunScene> {
    const s = new RunScene(host, opts);
    await s.init();
    return s;
  }

  private get full() { return !this.opts.reducedMotion; }

  private async init() {
    installFonts();
    this.app = new Application();
    await this.app.init({
      width: Math.max(1, this.host.clientWidth), height: Math.max(1, this.host.clientHeight),
      background: 0x3a2012, antialias: true, autoStart: false, sharedTicker: false,
      resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true,
    });
    this.host.appendChild(this.app.canvas);
    this.art = bakeArt(this.app.renderer);

    // 300 particle sprites in all (§10.3)
    this.juice = new ParticlePool(this.art.dot, 240);
    this.sweat = new ParticlePool(this.art.drop, 16);
    this.sparks = new ParticlePool(this.art.star, 44, 'add');

    const sprite = (tex: Texture, blend: 'normal' | 'add' = 'normal') => {
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      s.visible = false;
      s.blendMode = blend;
      return s;
    };
    this.shadow = sprite(this.art.shadow);
    this.fruit.anchor.set(0.5);
    this.fruit.visible = false;
    // Halves sit behind the next fruit, so the new problem's fruit is never covered.
    this.fruitLayer.addChild(this.shadow);
    for (let i = 0; i < 8; i++) {
      const s = sprite(this.art.fruits[0].half);
      s.anchor.set(0, 0.5);
      this.fruitLayer.addChild(s);
      this.halves.push({ s, live: false, vx: 0, vy: 0, spin: 0, age: 0, sc: 1, side: 1 });
    }
    this.fruitLayer.addChild(this.fruit, this.sweat.view);
    this.ring = { s: sprite(this.art.ring, 'add'), age: 1e9, life: RING_MS };
    this.flash = { s: sprite(this.art.glow, 'add'), age: 1e9, life: FLASH_MS };
    this.fruitLayer.addChild(this.ring.s);
    for (let i = 0; i < 3; i++) {
      const g = { s: sprite(this.art.bladeGlow, 'add'), age: 1e9, life: BLADE_MS };
      const c = { s: sprite(this.art.bladeCore, 'add'), age: 1e9, life: BLADE_MS };
      this.fruitLayer.addChild(g.s, c.s);
      this.bladeGlow.push(g);
      this.bladeCore.push(c);
    }
    this.fruitLayer.addChild(this.flash.s, this.sparks.view);
    for (let i = 0; i < 4; i++) {
      const t = new BitmapText({ text: '+1', style: { fontFamily: HUD_FONT, fontSize: 34 } });
      t.anchor.set(0.5);
      t.visible = false;
      this.fruitLayer.addChild(t);
      this.pluses.push({ t, age: 1e9, x: 0, y: 0 });
    }
    this.shakeGroup.addChild(this.dojo, this.juice.view, this.fruitLayer);

    this.plateFill = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 },
      colorStops: [{ offset: 0, color: 0xffffff }, { offset: 0.55, color: 0xfff8ea }, { offset: 1, color: 0xf3e3c4 }] });
    this.plateText = new BitmapText({ text: '', style: { fontFamily: PLATE_FONT, fontSize: 48 } });
    this.plateText.anchor.set(0.5);
    this.answerText = new BitmapText({ text: '', style: { fontFamily: PLATE_FONT, fontSize: 40 } });
    this.answerText.anchor.set(0.5);
    this.answerGroup.addChild(this.answerBox, this.answerText, this.caret);
    this.plateLayer.addChild(this.plate, this.plateText, this.answerGroup);

    const hudStyle = (size: number) => ({ fontFamily: HUD_FONT, fontSize: size });
    this.timerText = new BitmapText({ text: '120', style: hudStyle(30) });
    this.scoreText = new BitmapText({ text: '0', style: hudStyle(30) });
    this.comboText = new BitmapText({ text: '', style: hudStyle(22) });
    this.bannerText = new BitmapText({ text: '', style: hudStyle(40) });
    this.timerText.anchor.set(0, 0.5);
    this.scoreText.anchor.set(1, 0.5);
    this.comboText.anchor.set(0.5);
    this.bannerText.anchor.set(0.5);
    this.bannerText.visible = false;
    this.hud.addChild(this.vignette, this.hudBar, this.timeTrack, this.timeFill, this.timerText, this.scoreText, this.comboText, this.bannerText);

    this.app.stage.addChild(this.shakeGroup, this.plateLayer, this.hud);
    if (this.opts.reducedMotion) this.quality = 0.2;

    this.layout();
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.host);
  }

  private layout() {
    const W = Math.max(1, this.host.clientWidth), H = Math.max(1, this.host.clientHeight);
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H;
    this.app.renderer.resize(W, H);
    this.hudH = Math.round(Math.min(64, Math.max(44, H * 0.08)));
    const play = H - this.hudH;
    this.cx = W / 2;
    this.fontSize = Math.max(30, Math.min(60, W * 0.1)) * (this.opts.settings.bigText ? 1.3 : 1);
    // The fruit sits above the plate, which overlaps its lower part (§10.1 order kept).
    this.cy = this.hudH + play * 0.56;
    const room = this.cy - this.hudH - this.fontSize * 1.4;
    this.fruitR = Math.max(56, Math.min(150, Math.min(W * 0.3, play * 0.25), room / 1.62));
    this.fy = this.cy - this.fruitR * 0.62;
    this.fruit.scale.set(this.fruitR / FRUIT_R);

    const g = new Graphics();
    drawDojo(g, W, H, this.fy);
    const old = this.dojo.texture;
    this.dojo.texture = this.app.renderer.generateTexture({ target: g, resolution: this.app.renderer.resolution });
    if (old !== Texture.EMPTY) old.destroy(true);
    g.destroy();
    releaseGradients();

    const hs = this.hudH * 0.55;
    this.hudBar.clear()
      .rect(0, 0, W, this.hudH).fill({ color: 0x1a0d05, alpha: 0.82 })
      .rect(0, this.hudH - 2, W, 2).fill({ color: 0xffd23f, alpha: 0.25 });
    this.timeTrack.tint = 0x000000; this.timeTrack.alpha = 0.35;
    this.timeTrack.position.set(0, this.hudH - 5); this.timeTrack.setSize(W, 5);
    this.timeFill.position.set(0, this.hudH - 5); this.timeFill.height = 5;
    this.timerText.style.fontSize = hs;
    this.scoreText.style.fontSize = hs * 1.05;
    this.comboText.style.fontSize = hs * 0.75;
    this.bannerText.style.fontSize = hs * 1.35;
    for (const p of this.pluses) p.t.style.fontSize = Math.max(26, this.fruitR * 0.32);
    this.timerText.position.set(16, this.hudH / 2);
    this.scoreText.position.set(W - 16, this.hudH / 2);
    this.comboText.position.set(W / 2, this.hudH / 2);
    this.bannerText.position.set(W / 2, this.hudH + hs * 1.2);
    this.drawPlate();
    this.drawAnswer(this.answerText.text, true);
  }

  // ---- plate (never shaken; readable on the first frame) ----

  private drawPlate() {
    const fs = this.fontSize;
    this.plateText.style.fontSize = fs;
    this.plateText.scale.set(1);
    const maxW = this.W - 32;
    const tw = this.plateText.width;
    if (tw + fs > maxW) this.plateText.scale.set((maxW - fs) / tw);
    const w = Math.min(maxW, Math.max(fs * 4.4, this.plateText.width + fs * 1.2));
    const h = fs * 1.55, x = this.cx - w / 2, y = this.cy - h / 2, rr = h * 0.32;
    this.plate.clear()
      .roundRect(x + 2, y + 7, w, h, rr).fill({ color: 0x000000, alpha: 0.35 })
      .roundRect(x, y, w, h, rr).fill(this.plateFill).stroke({ width: 4, color: 0x2a1a0e })
      .roundRect(x + 6, y + 5, w - 12, h * 0.38, rr * 0.7).fill({ color: 0xffffff, alpha: 0.6 });
    this.plateText.position.set(this.cx, this.cy + fs * 0.02);
    this.answerY = this.cy + h / 2 + 12 + fs * 0.62;
  }

  private drawAnswer(text: string, force = false) {
    const now = performance.now();
    const wrong = now - this.wrongAt < 220, good = now - this.goodAt < 180;
    const state = `${text}|${wrong}|${good}|${this.W}`;
    if (!force && state === this.boxState) return;
    this.boxState = state;
    const fs = this.fontSize * 0.85;
    this.answerText.style.fontSize = fs;
    this.answerText.text = text;
    const w = fs * 3.6, h = fs * 1.4;
    const edge = wrong ? this.colors.bad : good ? this.colors.good : 0x2a1a0e;
    this.answerBox.clear()
      .roundRect(-w / 2 + 2, -h / 2 + 5, w, h, h * 0.28).fill({ color: 0x000000, alpha: 0.3 })
      .roundRect(-w / 2, -h / 2, w, h, h * 0.28).fill({ color: good ? mix(0xfffaf0, this.colors.good, 0.18) : 0xfffaf0, alpha: 0.96 })
      .stroke({ width: wrong || good ? 5 : 3, color: edge });
    this.answerGroup.position.set(this.cx, this.answerY);
    this.caret.clear().roundRect(0, -fs * 0.42, Math.max(3, fs * 0.07), fs * 0.84, 2).fill(0x2a1a0e);
    this.caret.x = text ? this.answerText.width / 2 + fs * 0.1 : -fs * 0.03;
  }

  showCountdown(n: number) {
    this.plateText.text = String(n);
    this.drawPlate();
    this.drawAnswer('');
    this.fruit.visible = false;
    this.shadow.visible = false;
    this.countAt = performance.now();
  }

  /** Put a problem on the plate and a new fruit behind it. Call in the same frame as the solve. */
  showProblem(text: string, now: number) {
    this.plateText.text = `${text} =`;
    this.plateText.scale.set(1);
    this.countAt = -1e9;
    this.drawPlate();
    this.drawAnswer('');
    this.shownAt = now;
    this.lastSweat = now;
    const art = this.art.fruits[Math.floor(Math.random() * this.art.fruits.length)];
    this.fruitArt = art;
    this.fruit.texture = art.whole;
    this.fruit.tint = 0xffffff;
    this.fruit.rotation = 0;
    this.fruit.visible = true;
    this.shadow.visible = true;
    this.fruitEnterAt = now;
  }

  setBuffer(buf: string) { this.drawAnswer(buf); }

  wrong() {
    this.wrongAt = performance.now();
    this.drawAnswer(this.answerText.text, true);
  }

  // ---- slice ----

  slice(now: number) {
    const art = this.fruitArt;
    if (!art) return;
    const x = this.fruit.x, y = this.fruit.y, r = this.fruitR;
    const theta = -Math.PI / 4 + (Math.random() - 0.5) * 1.1; // slash direction
    const nx = Math.sin(theta), ny = -Math.cos(theta);      // right half's outward side
    const sc = r / FRUIT_R;
    const full = this.full;
    this.goodAt = now;

    let placed = 0;
    for (const h of this.halves) {
      if (h.live) continue;
      const side = placed === 0 ? 1 : -1;
      h.live = true; h.age = 0; h.sc = sc * 0.92; h.side = side;
      h.s.texture = art.half;
      h.s.tint = this.fruit.tint;
      h.s.position.set(x + side * nx * 3, y + side * ny * 3);
      h.s.rotation = theta - Math.PI / 2;
      h.s.scale.set(side * sc, sc);
      h.s.alpha = 1;
      h.s.visible = true;
      const sp = full ? 0.6 + Math.random() * 0.15 : 0.15;
      h.vx = side * nx * sp + (full ? (Math.random() - 0.5) * 0.1 : 0);
      h.vy = side * ny * sp * 0.6 - (full ? 0.22 : 0.05);
      h.spin = side * (full ? 0.006 + Math.random() * 0.004 : 0.001);
      if (++placed === 2) break;
    }

    // blade: glow (tinted by combo tier in setCombo) + white core, swiping through
    const k = this.bladeGlow.findIndex((b) => b.age > BLADE_MS);
    const i = k < 0 ? 0 : k;
    const glow = this.bladeGlow[i], core = this.bladeCore[i];
    for (const b of [glow, core]) {
      b.age = 0;
      b.s.position.set(x, y);
      b.s.rotation = theta;
      b.s.visible = true;
      b.s.alpha = 1;
      b.s.scale.set((r * 3) / 340, Math.max(0.8, r / 110));
    }
    glow.s.tint = tierColor(this.combo + 1);

    this.flash.age = 0;
    this.flash.s.position.set(x, y);
    this.flash.s.tint = mix(art.juice, 0xffffff, 0.6);
    this.flash.s.visible = true;
    if (full) {
      this.ring.age = 0;
      this.ring.s.position.set(x, y);
      this.ring.s.tint = mix(art.juice, 0xffffff, 0.35);
      this.ring.s.visible = true;
    }

    const plus = this.pluses.find((p) => p.age > PLUS_MS) ?? this.pluses[0];
    plus.age = 0;
    plus.x = x + r * (0.95 + Math.random() * 0.2) * (Math.random() < 0.5 ? -1 : 1);
    plus.y = y - r * (0.35 + Math.random() * 0.25);
    plus.t.visible = true;
    plus.t.tint = 0xffffff;
    this.lastSlice = { glow, plus, x, y };

    this.fruit.visible = false;
    this.shadow.visible = false;
    this.fruitArt = null;
    this.sweat.clear();

    const q = this.quality;
    const n = (c: number) => Math.max(1, Math.round(c * q));
    // stains that stay on the floor for a while
    for (let j = 0; j < n(3); j++) {
      const a = theta + (j - 1) * 0.6 + (Math.random() - 0.5) * 0.5, d = r * (0.3 + Math.random() * 0.7);
      this.juice.emit({ tex: this.art.splat, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: 0, vy: 0, tint: mix(art.juice, 0xffffff, 0.15),
        life: 2400, scale: (r / 80) * (0.45 + Math.random() * 0.5), endScale: (r / 80) * 0.7, alpha: 0.42, rotation: Math.random() * 6.28 });
    }
    // spray, mostly along the cut
    for (let j = 0; j < n(30); j++) {
      const along = Math.random() < 0.6;
      const a = along ? theta + (Math.random() < 0.5 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.7 : Math.random() * Math.PI * 2;
      const v = 0.3 + Math.random() * 0.75;
      this.juice.emit({ tex: this.art.drop, x: x + (Math.random() - 0.5) * r * 0.4, y: y + (Math.random() - 0.5) * r * 0.4,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.2, tint: Math.random() < 0.25 ? mix(art.juice, 0xffffff, 0.45) : art.juice,
        life: 500 + Math.random() * 350, scale: (0.6 + Math.random() * 1.1) * Math.max(0.8, r / 110), endScale: 0.25, gravity: 0.0019, stretch: true });
    }
    for (let j = 0; j < n(5); j++) {
      const a = Math.random() * Math.PI * 2, v = 0.12 + Math.random() * 0.3;
      this.juice.emit({ tex: this.art.dot, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.15, tint: art.pulp,
        life: 650, scale: 0.7 + Math.random() * 0.6, endScale: 0.3, gravity: 0.0012 });
    }
    for (let j = 0; j < n(5); j++) {
      const a = Math.random() * Math.PI * 2, v = 0.18 + Math.random() * 0.35;
      this.juice.emit({ tex: this.art.seed, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.25, tint: art.seed,
        life: 700, scale: 1.1, gravity: 0.0018, spin: (Math.random() - 0.5) * 0.04, rotation: Math.random() * 6 });
    }
    // fine glowing mist along the blade
    for (let j = 0; j < n(8); j++) {
      const t = (Math.random() - 0.5) * 2.4 * r, v = 0.05 + Math.random() * 0.12, a = Math.random() * Math.PI * 2;
      this.sparks.emit({ tex: this.art.glow, x: x + Math.cos(theta) * t, y: y + Math.sin(theta) * t, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        tint: mix(art.juice, 0xffffff, 0.5), life: 260 + Math.random() * 120, scale: 0.18 + Math.random() * 0.15, endScale: 0.02, alpha: 0.8 });
    }

    if (full) this.shakeAt = now;
    this.scorePopAt = now;
  }

  setScore(n: number) { this.scoreText.text = String(n); }

  setCombo(count: number, tierUp: boolean, now: number) {
    this.combo = count;
    const c = tierColor(count);
    this.comboText.text = count >= 3 ? `${count}× combo` : '';
    this.comboText.tint = c;
    const s = this.lastSlice;
    if (s) {
      s.glow.s.tint = c;
      s.plus.t.tint = c;
      // sparkles once a combo is going, more at higher tiers
      if (count >= 3) {
        const m = Math.round((count >= 10 ? 12 : count >= 6 ? 8 : 5) * (tierUp ? 2 : 1) * this.quality) || 1;
        for (let j = 0; j < m; j++) {
          const a = Math.random() * Math.PI * 2, v = 0.15 + Math.random() * 0.35;
          this.sparks.emit({ tex: this.art.star, x: s.x, y: s.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.1, tint: c,
            life: 420 + Math.random() * 250, scale: 0.6 + Math.random() * 0.7, endScale: 0.1, spin: (Math.random() - 0.5) * 0.02,
            gravity: 0.0004 });
        }
      }
      this.lastSlice = null;
    }
    if (tierUp) {
      this.bannerText.text = `${count}× combo!`;
      this.bannerText.tint = c;
      this.bannerText.visible = true;
      this.bannerAt = now;
    }
  }

  /** Timer and the final-10-second warning. Returns true when a new second ticked under 10 s. */
  setTime(msLeft: number): boolean {
    const sec = Math.ceil(msLeft / 1000);
    if (sec === this.lastSecond) return false;
    this.lastSecond = sec;
    this.timerText.text = String(sec);
    this.timerText.tint = sec <= 10 ? this.colors.bad : 0xffffff;
    if (sec <= 10) this.secondAt = performance.now();
    return sec <= 10 && sec > 0;
  }

  // ---- per frame ----

  render(now: number, msLeft: number) {
    const dt = this.lastFrame ? Math.min(now - this.lastFrame, 100) : 16;
    const rawDt = this.lastFrame ? now - this.lastFrame : 16;
    this.lastFrame = now;
    if (rawDt > 20 && rawDt < 250) {
      this.slowMs += rawDt;
      if (this.slowMs >= 2000) { this.quality = Math.max(0.125, this.quality / 2); this.slowMs = 0; }
    } else if (rawDt <= 20) this.slowMs = 0;
    const full = this.full;
    const r = this.fruitR;

    // fruit: pops up behind the plate with a little overshoot, then bobs; wobble / sweat /
    // brown while waiting (§10.4)
    if (this.fruit.visible) {
      const k = full ? Math.min(1, (now - this.fruitEnterAt) / ENTER_MS) : 1;
      const back = 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2; // easeOutBack
      const startY = this.H + r;
      const waited = now - this.shownAt;
      const bob = full && k >= 1 ? Math.sin(now / 420) * r * 0.025 : 0;
      this.fruit.position.set(this.cx, startY + (this.fy - startY) * back + bob);
      const squash = full && k < 1 ? 1 + 0.08 * Math.sin(k * Math.PI) : 1;
      const base = r / FRUIT_R;
      this.fruit.scale.set(base / squash, base * squash);
      this.fruit.rotation = full ? (1 - k) * 0.5 + (waited > 3000 ? Math.sin(now / 70) * 0.07 : 0) : 0;
      this.shadow.position.set(this.cx + r * 0.1, this.fy + r * 0.86);
      this.shadow.scale.set((r * 1.15) / 60, (r * 0.32) / 60);
      this.shadow.alpha = k * (1 - bob / r * 3);
      if (waited > 6000 && now - this.lastSweat > 350) {
        this.lastSweat = now;
        const side = Math.random() < 0.5 ? -1 : 1;
        const a = -Math.PI / 2 + side * (0.5 + Math.random() * 0.5); // upper-left or upper-right rim
        this.sweat.emit({ tex: this.art.drop, x: this.fruit.x + Math.cos(a) * r * 0.85,
          y: this.fruit.y + Math.sin(a) * r * 0.85, vx: side * 0.04, vy: -0.02, tint: 0xbfe8ff,
          life: 800, scale: 1.3, endScale: 0.8, gravity: 0.0007, stretch: true });
      }
      if (waited > 10000) this.fruit.tint = mix(0xffffff, 0x7a5230, Math.min(0.85, (waited - 10000) / 2000));
    }

    for (const h of this.halves) {
      if (!h.live) continue;
      h.age += dt;
      if (h.age >= HALF_LIFE) { h.live = false; h.s.visible = false; continue; }
      // fast split in the first 120 ms, then they tumble away under gravity
      const burst = h.age < SPLIT_MS ? 1.6 : 1;
      h.vy += 0.0024 * dt;
      h.s.x += h.vx * dt * burst;
      h.s.y += h.vy * dt * burst;
      h.s.rotation += h.spin * dt;
      const punch = full && h.age < 90 ? 1 + 0.12 * (1 - h.age / 90) : 1;
      h.s.scale.set(h.side * h.sc * punch, h.sc * punch);
      h.s.alpha = h.age < 320 ? 1 : 1 - (h.age - 320) / (HALF_LIFE - 320);
    }

    for (let i = 0; i < this.bladeGlow.length; i++) {
      const g = this.bladeGlow[i], c = this.bladeCore[i];
      if (!g.s.visible) continue;
      g.age += dt; c.age = g.age;
      if (g.age > BLADE_MS) { g.s.visible = false; c.s.visible = false; continue; }
      const t = g.age / BLADE_MS;
      const sweep = full ? Math.min(1, g.age / 45) : 1;
      const sx = (r * 3) / 340;
      g.s.scale.x = sx * (0.35 + 0.65 * sweep) * (1 + 0.15 * t);
      c.s.scale.x = g.s.scale.x;
      c.s.scale.y = Math.max(0.8, r / 110) * (1 - t * 0.7);
      g.s.alpha = 1 - t * t;
      c.s.alpha = 1 - t;
    }
    if (this.flash.s.visible) {
      this.flash.age += dt;
      const t = this.flash.age / FLASH_MS;
      if (t >= 1) this.flash.s.visible = false;
      else { this.flash.s.alpha = (full ? 0.95 : 0.5) * (1 - t); this.flash.s.scale.set((r / 64) * (1.1 + 0.9 * t)); }
    }
    if (this.ring.s.visible) {
      this.ring.age += dt;
      const t = this.ring.age / RING_MS;
      if (t >= 1) this.ring.s.visible = false;
      else { const e = 1 - (1 - t) ** 3; this.ring.s.alpha = 0.7 * (1 - t); this.ring.s.scale.set((r / 60) * (0.5 + 1.7 * e)); }
    }
    for (const p of this.pluses) {
      if (!p.t.visible) continue;
      p.age += dt;
      if (p.age > PLUS_MS) { p.t.visible = false; continue; }
      const t = p.age / PLUS_MS;
      p.t.position.set(p.x, p.y - (full ? 50 * (1 - (1 - t) ** 2) : 0));
      p.t.scale.set(full && t < 0.15 ? 0.6 + (t / 0.15) * 0.6 : 1.2 - Math.min(0.2, (t - 0.15) * 0.6));
      p.t.alpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    }
    this.juice.update(dt);
    this.sweat.update(dt);
    this.sparks.update(dt);

    // shake + a small zoom punch: layers 1–3 only
    const sk = (now - this.shakeAt) / SHAKE_MS;
    if (full && sk < 1) {
      const amp = SHAKE_PX * (1 - sk);
      const z = 1 + 0.018 * (1 - sk) ** 2;
      this.shakeGroup.scale.set(z);
      this.shakeGroup.position.set(this.cx * (1 - z) + (Math.random() * 2 - 1) * amp, this.fy * (1 - z) + (Math.random() * 2 - 1) * amp);
    } else { this.shakeGroup.position.set(0, 0); this.shakeGroup.scale.set(1); }

    // plate: countdown numbers punch in; the answer box wiggles on a wrong attempt
    const cd = (now - this.countAt) / 220;
    if (cd < 1 && full) this.plateText.scale.set(1 + 0.45 * (1 - cd) ** 2);
    this.drawAnswer(this.answerText.text);
    const w = (now - this.wrongAt) / 240;
    const gp = (now - this.goodAt) / 160;
    this.answerGroup.x = this.cx + (full && w < 1 ? Math.sin(w * Math.PI * 6) * 9 * (1 - w) : 0);
    this.answerGroup.scale.set(full && gp < 1 ? 1 + 0.08 * (1 - gp) : 1);
    this.caret.visible = this.fruit.visible && Math.floor(now / 480) % 2 === 0;

    // HUD
    const pop = (now - this.scorePopAt) / 200;
    this.scoreText.scale.set(full && pop < 1 ? 1 + 0.5 * (1 - pop) ** 2 : 1);
    this.scoreText.tint = pop < 1 ? mix(tierColor(this.combo), 0xffffff, Math.max(0, pop)) : 0xffffff;
    const sp = (now - this.secondAt) / 300;
    this.timerText.scale.set(full && sp < 1 ? 1 + 0.3 * (1 - sp) : 1);
    const b = (now - this.bannerAt) / 900;
    if (this.bannerText.visible) {
      if (b >= 1) this.bannerText.visible = false;
      else {
        this.bannerText.alpha = b < 0.7 ? 1 : 1 - (b - 0.7) / 0.3;
        const inK = Math.min(1, b * 6);
        this.bannerText.scale.set(full ? 0.5 + 0.7 * inK - 0.2 * Math.max(0, Math.min(1, (b - 0.17) * 5)) : 1);
        this.bannerText.rotation = full ? (1 - inK) * -0.25 : 0;
      }
    }
    const frac = Math.max(0, Math.min(1, msLeft / 120_000));
    const low = msLeft > 0 && msLeft <= 10_000;
    this.timeFill.width = this.W * frac;
    this.timeFill.tint = low ? this.colors.bad : 0xffd23f;

    // final 10 s: red pulse at the edges, or only the timer colour with reduced motion
    this.vignette.clear();
    if (full && low) {
      const phase = (msLeft % 1000) / 1000;
      const a = 0.45 * phase * phase;
      const t = Math.max(10, Math.min(this.W, this.H) * 0.05);
      this.vignette.rect(0, 0, this.W, this.H).stroke({ width: t * 2, color: this.colors.bad, alpha: a });
    }

    this.app.render();
  }

  destroy() {
    this.ro?.disconnect();
    const a = this.art;
    const textures = a ? [...a.fruits.flatMap((f) => [f.whole, f.half]), a.dot, a.drop, a.seed, a.splat,
      a.glow, a.ring, a.star, a.shadow, a.bladeCore, a.bladeGlow] : [];
    const dojo = this.dojo.texture;
    this.app?.destroy(true, { children: true });
    if (dojo !== Texture.EMPTY) dojo.destroy(true);
    for (const t of textures) t.destroy(true);
    this.plateFill?.destroy();
  }
}
