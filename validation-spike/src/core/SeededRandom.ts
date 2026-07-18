/** mulberry32 — 确定性伪随机，用于固定 seed 复现场景。 */
export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
    if (this.state === 0) this.state = 0x9e3779b9;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** 单位球内均匀随机点。 */
  insideSphere(out: { x: number; y: number; z: number }, radius: number): void {
    // 拒绝采样保证均匀
    let x = 0, y = 0, z = 0, d2 = 0;
    do {
      x = this.range(-1, 1);
      y = this.range(-1, 1);
      z = this.range(-1, 1);
      d2 = x * x + y * y + z * z;
    } while (d2 > 1 || d2 < 1e-9);
    out.x = x * radius;
    out.y = y * radius;
    out.z = z * radius;
  }
}
