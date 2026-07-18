/**
 * BubbleNet — 气泡网力场（纯逻辑，无 three/yuka 依赖）。
 *
 * SCI-10 / BUBBLE-001：气泡不是粒子装饰，而是真实的 steering 力源：
 * 靠近气泡壁的鱼受到沿壁向内的排斥力，环内鱼群被圈禁并向中心收缩。
 * 每个气泡有上浮、扩散与寿命，网随时间消散。
 */

export interface Bubble {
  x: number; y: number; z: number;
  /** 当前视觉半径（米），随上升微涨 */
  r: number;
  /** 上升速度 */
  vy: number;
  /** 剩余寿命（秒） */
  life: number;
}

export interface BubbleNetDebug {
  active: boolean;
  center: { x: number; y: number; z: number };
  radius: number;
  enclosedFishCount: number;
  meanFishDistanceToCenter: number;
}

export interface BubbleNetParams {
  riseSpeed: number;
  lifetime: number;
  /** 气泡对鱼的作用半径（米） */
  influenceRadius: number;
  /** 排斥力强度 */
  repelStrength: number;
  maxBubbles: number;
}

export function defaultBubbleNetParams(): BubbleNetParams {
  return {
    riseSpeed: 1.6,
    lifetime: 14,
    influenceRadius: 4.0,
    repelStrength: 8.0,
    maxBubbles: 900,
  };
}

interface FishLike {
  x: number; y: number; z: number;
}

export class BubbleNet {
  readonly bubbles: Bubble[] = [];
  readonly params: BubbleNetParams;
  private surfaceY = 0;
  private readonly rng: () => number;

  /** @param rng 确定性随机源（固定 seed 复现） */
  constructor(params = defaultBubbleNetParams(), rng: () => number = Math.random) {
    this.params = params;
    this.rng = rng;
  }

  /** 在指定位置吐出一串气泡（一次呼吸量分成数团） */
  emit(x: number, y: number, z: number, count: number, spread: number): void {
    const rng = this.rng;
    for (let i = 0; i < count; i++) {
      if (this.bubbles.length >= this.params.maxBubbles) this.bubbles.shift();
      const a = rng() * Math.PI * 2;
      const d = rng() * spread;
      this.bubbles.push({
        x: x + Math.cos(a) * d,
        y: y + (rng() - 0.5) * 0.6,
        z: z + Math.sin(a) * d,
        r: 0.25 + rng() * 0.35,
        vy: this.params.riseSpeed * (0.85 + rng() * 0.3),
        life: this.params.lifetime * (0.8 + rng() * 0.4),
      });
    }
  }

  update(dt: number, surfaceY: number): void {
    this.surfaceY = surfaceY;
    const b = this.bubbles;
    for (let i = b.length - 1; i >= 0; i--) {
      const bub = b[i]!;
      bub.y += bub.vy * dt;
      bub.life -= dt;
      bub.r += dt * 0.03;
      if (bub.life <= 0 || bub.y >= surfaceY - 0.15) {
        b[i] = b[b.length - 1]!;
        b.pop();
      }
    }
  }

  /**
   * 气泡对一条鱼的 steering 力（写出到 out，避免分配）。
   * 鱼在影响半径内时，被推离最近气泡——环内壁的鱼因此向环心收缩。
   */
  computeForce(fish: FishLike, out: { x: number; y: number; z: number }): void {
    out.x = 0; out.y = 0; out.z = 0;
    const R = this.params.influenceRadius;
    const strength = this.params.repelStrength;
    for (const bub of this.bubbles) {
      const dx = fish.x - bub.x;
      const dy = fish.y - bub.y;
      const dz = fish.z - bub.z;
      // 气泡墙主要是水平约束，垂直方向作用减弱
      const d2h = dx * dx + dz * dz;
      if (d2h > R * R) continue;
      const dh = Math.sqrt(d2h) || 1e-6;
      const falloff = 1 - dh / R;
      const verticalFalloff = 1 / (1 + Math.abs(dy) * 0.35);
      const f = strength * falloff * falloff * verticalFalloff;
      out.x += (dx / dh) * f;
      out.z += (dz / dh) * f;
      out.y += (dy / (Math.abs(dy) + 1)) * f * 0.15;
    }
  }

  /** 当前气泡网的水平中心与平均半径（XZ 质心） */
  centerAndRadius(out: { cx: number; cz: number; cy: number; radius: number }): boolean {
    const n = this.bubbles.length;
    if (n === 0) return false;
    let cx = 0, cy = 0, cz = 0;
    for (const b of this.bubbles) { cx += b.x; cy += b.y; cz += b.z; }
    cx /= n; cy /= n; cz /= n;
    let r = 0;
    for (const b of this.bubbles) {
      r += Math.hypot(b.x - cx, b.z - cz);
    }
    out.cx = cx; out.cy = cy; out.cz = cz;
    out.radius = r / n;
    return true;
  }

  /**
   * 调试指标（BUBBLE-002 验收用）。
   * enclosed：水平位于网半径内、且垂直不超出气泡柱范围的鱼。
   */
  debugMetrics(fish: ReadonlyArray<FishLike>): BubbleNetDebug {
    const c = { cx: 0, cy: 0, cz: 0, radius: 0 };
    const active = this.centerAndRadius(c);
    let enclosed = 0;
    let sumDist = 0;
    for (const f of fish) {
      const d = Math.hypot(f.x - c.cx, f.z - c.cz);
      sumDist += d;
      if (active && d <= c.radius && f.y <= this.surfaceY && f.y >= c.cy - 14) enclosed++;
    }
    return {
      active,
      center: { x: c.cx, y: c.cy, z: c.cz },
      radius: c.radius,
      enclosedFishCount: enclosed,
      meanFishDistanceToCenter: fish.length > 0 ? sumDist / fish.length : 0,
    };
  }

  clear(): void {
    this.bubbles.length = 0;
  }
}
