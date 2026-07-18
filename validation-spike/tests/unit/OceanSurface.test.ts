import { describe, expect, it } from 'vitest';
import { OceanSurface } from '../../src/ocean/OceanSurface.js';

describe('OceanSurface（水面统一真源）', () => {
  it('同一位置同一时刻采样结果确定', () => {
    const ocean = new OceanSurface(4);
    const a = ocean.sampleHeight(12.3, -45.6, 7.89);
    const b = ocean.sampleHeight(12.3, -45.6, 7.89);
    expect(a).toBe(b);
  });

  it('高度不超过各波分量振幅之和', () => {
    const ocean = new OceanSurface(4);
    const maxAmp = ocean.components.reduce((s, c) => s + c.amplitude, 0);
    for (let i = 0; i < 200; i++) {
      const h = ocean.sampleHeight(i * 3.7, -i * 11.1, i * 0.37);
      expect(Math.abs(h)).toBeLessThanOrEqual(maxAmp + 1e-9);
    }
  });

  it('法线为单位向量且高度与 sampleHeight 一致', () => {
    const ocean = new OceanSurface(4);
    const out = { height: 0, normalX: 0, normalY: 0, normalZ: 0 };
    for (let i = 0; i < 50; i++) {
      const x = i * 5.13 - 100;
      const z = i * -7.77 + 40;
      const t = i * 0.61;
      ocean.sampleHeightAndNormal(x, z, t, out);
      const len = Math.hypot(out.normalX, out.normalY, out.normalZ);
      expect(len).toBeCloseTo(1, 6);
      expect(out.height).toBeCloseTo(ocean.sampleHeight(x, z, t), 9);
    }
  });

  it('画质档控制波分量数量', () => {
    expect(new OceanSurface(2).components.length).toBe(2);
    expect(new OceanSurface(3).components.length).toBe(3);
    expect(new OceanSurface(4).components.length).toBe(4);
  });
});
