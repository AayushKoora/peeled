// The run's canvas (§10). Draws only: it never feeds anything back into the engine.
// Layers, back to front: dojo, juice, fruit (+ slash), plate, HUD. Shake moves the first three.
import 'pixi.js/unsafe-eval'; // must load before the renderer so the strict CSP works (§10)
import {
  Application, BitmapFont, BitmapText, Container, Graphics, Sprite, Texture,
} from 'pixi.js';
import { bakeArt, drawDojo, FRUIT_R, type Art, type FruitArt } from './art';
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
    style: { fontFamily: FONT_FAMILY, fontSize: 64, fontWeight: 'bold', fill: 0xffffff, stroke: { color: 0x2a1a0e, width: 8 } },
    chars: [['a', 'z'], ['A', 'Z'], ['0', '9'], ' ×!:.-'],
    resolution: 2,
  });
}

const SLICE_HALF_LIFE = 520; // ms the halves stay on screen
const SHAKE_PX = 4, SHAKE_MS = 150;

interface Half { s: Sprite; live: boolean; vx: number; vy: number; spin: number; age: number }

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
  private sweat!: ParticlePool; // drawn over the fruit (counts toward the 300-sprite budget)
  private fruitLayer = new Container();
  private plateLayer = new Container();
  private hud = new Container();

  // fruit
  private fruit = new Sprite();
  private fruitArt: FruitArt | null = null;
  private fruitEnterAt = 0;
  private shownAt = 0;
  private lastSweat = 0;
  private halves: Half[] = [];
  private streaks: Array<{ s: Sprite; age: number }> = [];

  // plate
  private plate = new Graphics();
  private plateText!: BitmapText;
  private answerBox = new Graphics();
  private answerText!: BitmapText;
  private wrongAt = -1e9;

  // HUD
  private hudBar = new Graphics();
  private timerText!: BitmapText;
  private scoreText!: BitmapText;
  private comboText!: BitmapText;
  private bannerText!: BitmapText;
  private vignette = new Graphics();
  private scorePopAt = -1e9;
  private bannerAt = -1e9;
  private lastSecond = -1;

  // layout
  private W = 0; private H = 0; private hudH = 56;
  private cx = 0; private cy = 0; private fruitR = 120; private fontSize = 48;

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

  private async init() {
    installFonts();
    this.app = new Application();
    await this.app.init({
      width: Math.max(1, this.host.clientWidth), height: Math.max(1, this.host.clientHeight),
      background: 0xb97a45, antialias: true, autoStart: false, sharedTicker: false,
      resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true,
    });
    this.host.appendChild(this.app.canvas);
    this.art = bakeArt(this.app.renderer);

    this.juice = new ParticlePool(this.art.dot, 280);
    this.sweat = new ParticlePool(this.art.drop, 20);
    this.fruit.anchor.set(0.5);
    this.fruit.visible = false;
    this.fruitLayer.addChild(this.fruit);
    for (let i = 0; i < 8; i++) {
      const s = new Sprite(this.art.fruits[0].half);
      s.anchor.set(0, 0.5);
      s.visible = false;
      this.fruitLayer.addChild(s);
      this.halves.push({ s, live: false, vx: 0, vy: 0, spin: 0, age: 0 });
    }
    for (let i = 0; i < 3; i++) {
      const s = new Sprite(this.art.streak);
      s.anchor.set(0.5);
      s.visible = false;
      this.fruitLayer.addChild(s);
      this.streaks.push({ s, age: 1e9 });
    }
    this.fruitLayer.addChild(this.sweat.view);
    this.shakeGroup.addChild(this.dojo, this.juice.view, this.fruitLayer);

    this.plateText = new BitmapText({ text: '', style: { fontFamily: PLATE_FONT, fontSize: 48 } });
    this.plateText.anchor.set(0.5);
    this.answerText = new BitmapText({ text: '', style: { fontFamily: PLATE_FONT, fontSize: 40 } });
    this.answerText.anchor.set(0.5);
    this.plateLayer.addChild(this.plate, this.plateText, this.answerBox, this.answerText);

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
    this.hud.addChild(this.vignette, this.hudBar, this.timerText, this.scoreText, this.comboText, this.bannerText);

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
    const g = new Graphics();
    drawDojo(g, W, H);
    const old = this.dojo.texture;
    this.dojo.texture = this.app.renderer.generateTexture({ target: g, resolution: this.app.renderer.resolution });
    if (old !== Texture.EMPTY) old.destroy(true);
    g.destroy();
    this.hudH = Math.round(Math.min(64, Math.max(44, H * 0.08)));
    const play = H - this.hudH;
    this.cx = W / 2;
    this.cy = this.hudH + play * 0.45;
    this.fruitR = Math.max(70, Math.min(170, Math.min(W, play) * 0.3));
    this.fontSize = Math.max(30, Math.min(60, W * 0.1)) * (this.opts.settings.bigText ? 1.3 : 1);
    this.fruit.scale.set(this.fruitR / FRUIT_R);

    this.hudBar.clear().rect(0, 0, W, this.hudH).fill({ color: 0x2a1a0e, alpha: 0.75 });
    const hs = this.hudH * 0.55;
    this.timerText.style.fontSize = hs;
    this.scoreText.style.fontSize = hs;
    this.comboText.style.fontSize = hs * 0.75;
    this.bannerText.style.fontSize = hs * 1.3;
    this.timerText.position.set(16, this.hudH / 2);
    this.scoreText.position.set(W - 16, this.hudH / 2);
    this.comboText.position.set(W / 2, this.hudH / 2);
    this.bannerText.position.set(W / 2, this.hudH + hs * 1.1);
    this.drawPlate();
    this.drawAnswer(this.answerText.text);
  }

  // ---- plate (never shaken; readable on the first frame) ----

  private drawPlate() {
    const fs = this.fontSize;
    this.plateText.style.fontSize = fs;
    this.plateText.scale.set(1);
    const maxW = this.W - 32;
    const tw = this.plateText.width;
    if (tw + fs > maxW) this.plateText.scale.set((maxW - fs) / tw);
    const w = Math.min(maxW, Math.max(fs * 4, this.plateText.width + fs));
    const h = fs * 1.5;
    this.plate.clear()
      .roundRect(this.cx - w / 2 + 3, this.cy - h / 2 + 5, w, h, h * 0.3).fill({ color: 0x000000, alpha: 0.25 })
      .roundRect(this.cx - w / 2, this.cy - h / 2, w, h, h * 0.3).fill(0xfffaf0)
      .stroke({ width: 3, color: 0x2a1a0e });
    this.plateText.position.set(this.cx, this.cy);
  }

  private drawAnswer(text: string) {
    const fs = this.fontSize * 0.85;
    this.answerText.style.fontSize = fs;
    this.answerText.text = text;
    const w = fs * 3.4, h = fs * 1.35;
    const y = this.cy + this.fontSize * 0.75 + 14 + h / 2;
    const wrong = performance.now() - this.wrongAt < 160;
    this.answerBox.clear()
      .roundRect(this.cx - w / 2, y - h / 2, w, h, h * 0.25).fill({ color: 0xfffaf0, alpha: 0.92 })
      .stroke({ width: wrong ? 5 : 2, color: wrong ? this.colors.bad : 0x2a1a0e });
    this.answerText.position.set(this.cx, y);
  }

  showCountdown(n: number) {
    this.plateText.text = String(n);
    this.drawPlate();
    this.drawAnswer('');
    this.fruit.visible = false;
  }

  /** Put a problem on the plate and a new fruit behind it. Call in the same frame as the solve. */
  showProblem(text: string, now: number) {
    this.plateText.text = `${text} =`;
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
    this.fruitEnterAt = now;
  }

  setBuffer(buf: string) { this.drawAnswer(buf); }

  wrong() {
    this.wrongAt = performance.now();
    this.drawAnswer(this.answerText.text);
  }

  // ---- slice ----

  slice(now: number) {
    const art = this.fruitArt;
    if (!art) return;
    const x = this.fruit.x, y = this.fruit.y, r = this.fruitR;
    const theta = -Math.PI / 4 + (Math.random() - 0.5) * 1.2; // slash direction
    const nx = Math.sin(theta), ny = -Math.cos(theta);      // right half's outward side
    const sc = r / FRUIT_R;
    const full = !this.opts.reducedMotion;

    let placed = 0;
    for (const h of this.halves) {
      if (h.live) continue;
      const side = placed === 0 ? 1 : -1;
      h.live = true; h.age = 0;
      h.s.texture = art.half;
      h.s.tint = this.fruit.tint;
      h.s.position.set(x, y);
      h.s.rotation = theta - Math.PI / 2;
      h.s.scale.set(side * sc, sc);
      h.s.alpha = 1;
      h.s.visible = true;
      const sp = full ? 0.35 : 0.12;
      h.vx = side * nx * sp;
      h.vy = side * ny * sp - (full ? 0.25 : 0.05);
      h.spin = side * (full ? 0.004 : 0.001);
      if (++placed === 2) break;
    }

    const st = this.streaks.find((s) => s.age > 140) ?? this.streaks[0];
    st.age = 0;
    st.s.position.set(x, y);
    st.s.rotation = theta;
    st.s.width = r * 2.8;
    st.s.visible = true;

    this.fruit.visible = false;
    this.fruitArt = null;
    this.sweat.clear();

    const q = this.quality;
    const n = (k: number) => Math.max(1, Math.round(k * q));
    for (let i = 0; i < n(2); i++) {
      this.juice.emit({ tex: this.art.splat, x: x + (Math.random() - 0.5) * r, y: y + (Math.random() - 0.5) * r,
        vx: 0, vy: 0, tint: art.juice, life: 1600, scale: (r / 45) * (0.6 + Math.random() * 0.5), alpha: 0.45,
        rotation: Math.random() * 6.28 });
    }
    for (let i = 0; i < n(18); i++) {
      const a = Math.random() * Math.PI * 2, v = 0.2 + Math.random() * 0.5;
      this.juice.emit({ tex: this.art.drop, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.15, tint: art.juice,
        life: 450 + Math.random() * 300, scale: 0.6 + Math.random() * 0.8, endScale: 0.2, gravity: 0.0012, stretch: true });
    }
    for (let i = 0; i < n(6); i++) {
      const a = Math.random() * Math.PI * 2, v = 0.1 + Math.random() * 0.25;
      this.juice.emit({ tex: this.art.dot, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.1, tint: art.pulp,
        life: 600, scale: 1 + Math.random() * 0.8, endScale: 0.4, gravity: 0.001 });
    }
    for (let i = 0; i < n(5); i++) {
      const a = Math.random() * Math.PI * 2, v = 0.15 + Math.random() * 0.3;
      this.juice.emit({ tex: this.art.seed, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.2, tint: art.seed,
        life: 650, scale: 1, gravity: 0.0014, spin: (Math.random() - 0.5) * 0.03, rotation: Math.random() * 6 });
    }

    if (full) this.shakeAt = now;
    this.scorePopAt = now;
  }

  setScore(n: number) { this.scoreText.text = String(n); }

  setCombo(count: number, tierUp: boolean, now: number) {
    this.comboText.text = count >= 3 ? `${count}× combo` : '';
    if (tierUp) {
      this.bannerText.text = `${count}× combo!`;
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
    const full = !this.opts.reducedMotion;

    // fruit: fly up behind the plate, then wobble / sweat / brown while waiting (§10.4)
    if (this.fruit.visible) {
      const k = Math.min(1, (now - this.fruitEnterAt) / (full ? 220 : 1));
      const ease = 1 - (1 - k) ** 3;
      const startY = this.H + this.fruitR;
      this.fruit.position.set(this.cx, startY + (this.cy - startY) * ease);
      const waited = now - this.shownAt;
      this.fruit.rotation = full ? (1 - ease) * 0.6 + (waited > 3000 ? Math.sin(now / 70) * 0.07 : 0) : 0;
      if (waited > 6000 && now - this.lastSweat > 350) {
        this.lastSweat = now;
        const side = Math.random() < 0.5 ? -1 : 1;
        const a = -Math.PI / 2 + side * (0.5 + Math.random() * 0.5); // upper-left or upper-right rim
        this.sweat.emit({ tex: this.art.drop, x: this.fruit.x + Math.cos(a) * this.fruitR * 0.85,
          y: this.fruit.y + Math.sin(a) * this.fruitR * 0.85, vx: side * 0.04, vy: -0.02, tint: 0xbfe8ff,
          life: 800, scale: 1.3, endScale: 0.8, gravity: 0.0007, stretch: true });
      }
      if (waited > 10000) this.fruit.tint = lerpColor(0xffffff, 0x7a5230, Math.min(0.85, (waited - 10000) / 2000));
    }

    for (const h of this.halves) {
      if (!h.live) continue;
      h.age += dt;
      if (h.age >= SLICE_HALF_LIFE) { h.live = false; h.s.visible = false; continue; }
      h.vy += 0.0016 * dt;
      h.s.x += h.vx * dt;
      h.s.y += h.vy * dt;
      h.s.rotation += h.spin * dt;
      h.s.alpha = h.age < 250 ? 1 : 1 - (h.age - 250) / (SLICE_HALF_LIFE - 250);
    }
    for (const st of this.streaks) {
      if (!st.s.visible) continue;
      st.age += dt;
      if (st.age > 140) { st.s.visible = false; continue; }
      st.s.alpha = 1 - st.age / 140;
    }
    this.juice.update(dt);
    this.sweat.update(dt);

    // shake: layers 1–3 only
    const sk = (now - this.shakeAt) / SHAKE_MS;
    if (full && sk < 1) {
      const amp = SHAKE_PX * (1 - sk);
      this.shakeGroup.position.set((Math.random() * 2 - 1) * amp, (Math.random() * 2 - 1) * amp);
    } else this.shakeGroup.position.set(0, 0);

    // HUD
    const pop = (now - this.scorePopAt) / 160;
    this.scoreText.scale.set(full && pop < 1 ? 1 + 0.35 * (1 - pop) : 1);
    const b = (now - this.bannerAt) / 800;
    if (this.bannerText.visible) {
      if (b >= 1) this.bannerText.visible = false;
      else {
        this.bannerText.alpha = b < 0.7 ? 1 : 1 - (b - 0.7) / 0.3;
        this.bannerText.scale.set(full ? 1 + 0.25 * Math.max(0, 1 - b * 4) : 1);
      }
    }
    if (now - this.wrongAt < 200) this.drawAnswer(this.answerText.text);

    // final 10 s: red pulse at the edges, or only the timer colour with reduced motion
    this.vignette.clear();
    if (full && msLeft > 0 && msLeft <= 10_000) {
      const phase = (msLeft % 1000) / 1000;
      const a = 0.45 * phase * phase;
      const t = Math.max(10, Math.min(this.W, this.H) * 0.05);
      this.vignette.rect(0, 0, this.W, this.H).stroke({ width: t * 2, color: this.colors.bad, alpha: a });
    }

    this.app.render();
  }

  destroy() {
    this.ro?.disconnect();
    const textures = this.art ? [...this.art.fruits.flatMap((f) => [f.whole, f.half]),
      this.art.dot, this.art.drop, this.art.seed, this.art.splat, this.art.streak] : [];
    const dojo = this.dojo.texture;
    this.app?.destroy(true, { children: true });
    if (dojo !== Texture.EMPTY) dojo.destroy(true);
    for (const t of textures) t.destroy(true);
  }
}

function lerpColor(a: number, b: number, k: number): number {
  const ch = (s: number) => {
    const x = (a >> s) & 255, y = (b >> s) & 255;
    return Math.round(x + (y - x) * k) << s;
  };
  return ch(16) | ch(8) | ch(0);
}
