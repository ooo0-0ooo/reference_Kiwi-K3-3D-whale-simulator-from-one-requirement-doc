/**
 * 固定时间步累加器。模拟以固定 dt 推进，渲染用 alpha 插值。
 * 低帧率时限制最大补步数，避免死亡螺旋（多出的时间直接丢弃）。
 */
export class FixedStep {
  private accumulator = 0;

  constructor(
    public readonly dt = 1 / 60,
    public readonly maxSubSteps = 5,
  ) {}

  /**
   * @param frameDt 本帧真实耗时（秒）
   * @param step    每调用一次推进一个固定步
   * @returns 插值系数 alpha ∈ [0,1)
   */
  advance(frameDt: number, step: (dt: number) => void): number {
    this.accumulator = Math.min(this.accumulator + frameDt, this.dt * this.maxSubSteps);
    let steps = 0;
    while (this.accumulator >= this.dt && steps < this.maxSubSteps) {
      step(this.dt);
      this.accumulator -= this.dt;
      steps++;
    }
    return this.accumulator / this.dt;
  }

  reset(): void {
    this.accumulator = 0;
  }
}
