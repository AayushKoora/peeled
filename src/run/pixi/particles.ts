// A fixed pool of particle sprites (§10.3): nothing is created or destroyed during a run.
import { Container, Sprite, type BLEND_MODES, type Texture } from 'pixi.js';

export const POOL_SIZE = 300;

interface P {
  s: Sprite; live: boolean;
  vx: number; vy: number; g: number; spin: number;
  age: number; life: number; a0: number; sc0: number; sc1: number;
  stretch: boolean; // rotate along velocity (droplets)
}

export interface Emit {
  tex: Texture; x: number; y: number; vx: number; vy: number; tint: number;
  life: number; scale: number; endScale?: number; alpha?: number; gravity?: number; spin?: number;
  rotation?: number; stretch?: boolean;
}

export class ParticlePool {
  readonly view = new Container();
  private ps: P[] = [];
  private next = 0;

  private readonly size: number;

  constructor(tex: Texture, size = POOL_SIZE, blend: BLEND_MODES = 'normal') {
    this.size = size;
    for (let i = 0; i < size; i++) {
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      s.blendMode = blend;
      s.visible = false;
      this.view.addChild(s);
      this.ps.push({ s, live: false, vx: 0, vy: 0, g: 0, spin: 0, age: 0, life: 1, a0: 1, sc0: 1, sc1: 1, stretch: false });
    }
  }

  /** Reuses the oldest slot when the pool is full. */
  emit(e: Emit) {
    let p: P | null = null;
    for (let k = 0; k < this.size; k++) {
      const i = (this.next + k) % this.size;
      if (!this.ps[i].live) { p = this.ps[i]; this.next = (i + 1) % this.size; break; }
    }
    if (!p) { p = this.ps[this.next]; this.next = (this.next + 1) % this.size; }
    const s = p.s;
    s.texture = e.tex;
    s.tint = e.tint;
    s.position.set(e.x, e.y);
    s.rotation = e.rotation ?? 0;
    s.visible = true;
    p.live = true;
    p.vx = e.vx; p.vy = e.vy; p.g = e.gravity ?? 0; p.spin = e.spin ?? 0;
    p.age = 0; p.life = e.life; p.a0 = e.alpha ?? 1;
    p.sc0 = e.scale; p.sc1 = e.endScale ?? e.scale; p.stretch = e.stretch ?? false;
    s.alpha = p.a0;
    s.scale.set(p.sc0);
  }

  /** dt in ms. Velocities are px/ms, gravity px/ms². */
  update(dt: number) {
    for (const p of this.ps) {
      if (!p.live) continue;
      p.age += dt;
      if (p.age >= p.life) { p.live = false; p.s.visible = false; continue; }
      const k = p.age / p.life;
      p.vy += p.g * dt;
      p.s.x += p.vx * dt;
      p.s.y += p.vy * dt;
      p.s.rotation = p.stretch ? Math.atan2(p.vy, p.vx) : p.s.rotation + p.spin * dt;
      p.s.alpha = p.a0 * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
      p.s.scale.set(p.sc0 + (p.sc1 - p.sc0) * k);
    }
  }

  clear() {
    for (const p of this.ps) { p.live = false; p.s.visible = false; }
  }
}
