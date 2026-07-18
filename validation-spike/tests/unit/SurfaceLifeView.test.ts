import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { OceanSurface } from '../../src/ocean/OceanSurface.js';
import { SurfaceLifeView } from '../../src/render/SurfaceLifeView.js';

describe('SurfaceLifeView', () => {
  it('鲸体必须真正接触船体才会撞开并触发摇晃事件', () => {
    const scene = new THREE.Scene();
    const view = new SurfaceLifeView(scene, new OceanSurface(3));
    view.update(1 / 60, 0, { x: 12, y: -1, z: 18, vx: 4, vz: 0 });
    expect(view.count).toBe(4);
    expect(view.impactCount).toBe(1);
    expect(view.lastImpactStrength).toBeGreaterThan(2);
    view.dispose();
  });

  it('十米外不会提前推船，不存在远距离空气墙', () => {
    const scene = new THREE.Scene();
    const view = new SurfaceLifeView(scene, new OceanSurface(3));
    view.update(1 / 60, 0, { x: 2, y: -1, z: 18, vx: 6, vz: 0 });
    expect(view.impactCount).toBe(0);
    view.dispose();
  });
});
