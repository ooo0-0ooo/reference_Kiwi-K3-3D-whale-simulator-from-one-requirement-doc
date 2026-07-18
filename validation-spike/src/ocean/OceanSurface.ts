/**
 * 水面高度唯一真源。
 *
 * 呼吸判定、相机水上/水下状态、跃水事件、水花、AI 上浮全部从这里采样，
 * 渲染 shader 使用同一组波分量参数（见 OceanView），禁止任何系统各自写 `y > 0`。
 *
 * 采用多频正弦叠加（垂直位移），CPU/GPU 解析一致；
 * shader 端的细节法线扰动只影响光照、不改变逻辑高度。
 */

export interface WaveComponent {
  /** 传播方向（水平单位向量） */
  dirX: number;
  dirZ: number;
  /** 振幅（米） */
  amplitude: number;
  /** 波长（米） */
  wavelength: number;
  /** 相速度（米/秒） */
  speed: number;
  /** 初相（弧度） */
  phase: number;
}

export interface WaterSample {
  height: number;
  normalX: number;
  normalY: number;
  normalZ: number;
}

/** 各画质档使用的波分量数量上限：High 4 / Medium 3 / Low 2 */
const WAVE_BANK: readonly WaveComponent[] = [
  { dirX: 0.94, dirZ: 0.34, amplitude: 0.48, wavelength: 46.0, speed: 5.8, phase: 0.0 },
  { dirX: -0.58, dirZ: 0.81, amplitude: 0.26, wavelength: 23.0, speed: 4.1, phase: 1.7 },
  { dirX: 0.2, dirZ: -0.98, amplitude: 0.14, wavelength: 11.0, speed: 2.8, phase: 3.9 },
  { dirX: -0.87, dirZ: -0.49, amplitude: 0.06, wavelength: 5.5, speed: 1.6, phase: 5.2 },
];

export class OceanSurface {
  readonly components: WaveComponent[];

  /** @param componentCount 使用的波分量数（画质档），2–4 */
  constructor(componentCount = 4) {
    const n = Math.max(2, Math.min(WAVE_BANK.length, Math.round(componentCount)));
    this.components = WAVE_BANK.slice(0, n).map((c) => ({ ...c }));
  }

  sampleHeight(x: number, z: number, time: number): number {
    let h = 0;
    for (const c of this.components) {
      const k = (Math.PI * 2) / c.wavelength;
      h += c.amplitude * Math.sin((c.dirX * x + c.dirZ * z) * k + c.speed * k * time + c.phase);
    }
    return h;
  }

  /** 解析导数求法线（同时返回高度，避免二次采样）。 */
  sampleHeightAndNormal(x: number, z: number, time: number, out: WaterSample): WaterSample {
    let h = 0;
    let dhx = 0;
    let dhz = 0;
    for (const c of this.components) {
      const k = (Math.PI * 2) / c.wavelength;
      const arg = (c.dirX * x + c.dirZ * z) * k + c.speed * k * time + c.phase;
      h += c.amplitude * Math.sin(arg);
      const d = c.amplitude * k * Math.cos(arg);
      dhx += d * c.dirX;
      dhz += d * c.dirZ;
    }
    const invLen = 1 / Math.sqrt(dhx * dhx + 1 + dhz * dhz);
    out.height = h;
    out.normalX = -dhx * invLen;
    out.normalY = invLen;
    out.normalZ = -dhz * invLen;
    return out;
  }
}
