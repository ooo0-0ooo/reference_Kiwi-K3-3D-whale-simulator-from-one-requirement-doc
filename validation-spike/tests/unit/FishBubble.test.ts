import { describe, expect, it } from 'vitest';
import { SeededRandom } from '../../src/core/SeededRandom.js';
import { BubbleNet } from '../../src/fish/BubbleNet.js';
import { FishSchool, defaultFishSchoolParams, fishSizeClassForIndex } from '../../src/fish/FishSchool.js';

function makeWorld(seed = 42, count = 120) {
  const rng = new SeededRandom(seed);
  const net = new BubbleNet(undefined, () => rng.next());
  const school = new FishSchool(defaultFishSchoolParams(count), net, rng);
  school.bounds.waterHeight = () => 0;
  school.bounds.floorHeight = () => -80;
  return { rng, net, school };
}

function run(school: FishSchool, net: BubbleNet, seconds: number): void {
  const dt = 1 / 30; // 鱼群 30Hz 更新档
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    net.update(dt, 0);
    school.setTime(i * dt);
    school.update(dt);
  }
}

describe('FishSchool + BubbleNet（BUBBLE-001/002）', () => {
  it('无气泡时鱼群维持饵球，指标稳定可读', () => {
    const { net, school } = makeWorld();
    run(school, net, 4);
    const m = school.debugMetrics(net);
    expect(m.active).toBe(false);
    expect(m.meanFishDistanceToCenter).toBeGreaterThan(0);
    expect(Number.isFinite(m.meanFishDistanceToCenter)).toBe(true);
  });

  it('气泡环真实改变鱼群：平均中心距离显著下降', () => {
    const { net, school } = makeWorld(7);
    run(school, net, 4);
    const before = school.debugMetrics(net).meanFishDistanceToCenter;

    // 模拟协作围网：连续螺旋收缩（与真实座头鲸吐泡路径一致），
    // 瞬时小环会把鱼困在环外，螺旋壁才能逐渐把鱼群扫向中心。
    const center = school.baitBall.center;
    const dt = 1 / 30;
    let emitTimer = 0;
    let radius = 16;
    for (let t = 0; t < 7; t += dt) {
      emitTimer += dt;
      if (emitTimer >= 0.4 && radius > 4) {
        radius -= 1.0;
        for (let a = 0; a < 16; a++) {
          const ang = (a / 16) * Math.PI * 2;
          net.emit(
            center.x + Math.cos(ang) * radius,
            center.y,
            center.z + Math.sin(ang) * radius,
            3,
            0.8,
          );
        }
        emitTimer = 0;
      }
      net.update(dt, 0);
      school.setTime(t);
      school.update(dt);
    }
    expect(net.bubbles.length).toBeGreaterThan(50);

    const after = school.debugMetrics(net);
    expect(after.active).toBe(true);
    expect(after.meanFishDistanceToCenter).toBeLessThan(before * 0.85);
    expect(after.enclosedFishCount).toBeGreaterThan(15);
  });

  it('NaN 个体被隔离重置，不污染整群', () => {
    const { net, school } = makeWorld(11);
    run(school, net, 1);
    const v = school.vehicles[3]!;
    v.position.set(Number.NaN, 0, 0);
    school.update(1 / 30);
    expect(school.resetCount).toBe(1);
    const p = school.vehicles[3]!.position;
    expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
    const m = school.debugMetrics(net);
    expect(Number.isFinite(m.meanFishDistanceToCenter)).toBe(true);
  });

  it('鲸接近时鱼群避让，突进时逃逸更强', () => {
    const { net, school } = makeWorld(5);
    run(school, net, 2);
    const c = school.baitBall.center;
    // 鲸从中心穿过
    school.setWhales([{ x: c.x, y: c.y, z: c.z }], []);
    const dt = 1 / 30;
    for (let i = 0; i < 60; i++) school.update(dt);
    const nearAvoid = school.vehicles.filter((v) =>
      v.position.distanceTo({ x: c.x, y: c.y, z: c.z } as never) < 4,
    ).length;
    // 突进逃逸：更强的排空
    school.setWhales([], [{ x: c.x, y: c.y, z: c.z }]);
    for (let i = 0; i < 60; i++) school.update(dt);
    const nearFlee = school.vehicles.filter((v) =>
      v.position.distanceTo({ x: c.x, y: c.y, z: c.z } as never) < 4,
    ).length;
    expect(nearFlee).toBeLessThanOrEqual(nearAvoid);
    expect(nearFlee).toBeLessThan(school.vehicles.length / 4);
  });

  it('高速鲸体比低速鲸体产生更大的鱼群冲散位移', () => {
    const lowWorld = makeWorld(19);
    const highWorld = makeWorld(19);
    const center = lowWorld.school.baitBall.center;
    const dt = 1 / 30;
    for (let i = 0; i < 45; i++) {
      lowWorld.school.setWhales([{ ...center, vz: 0.4 }], []);
      highWorld.school.setWhales([{ ...center, vz: 5.5 }], []);
      lowWorld.school.update(dt);
      highWorld.school.update(dt);
    }
    const meanDistance = (school: FishSchool): number => {
      let sum = 0;
      for (const fish of school.vehicles) {
        sum += Math.hypot(
          fish.position.x - center.x,
          fish.position.y - center.y,
          fish.position.z - center.z,
        );
      }
      return sum / school.vehicles.length;
    };
    expect(meanDistance(highWorld.school)).toBeGreaterThan(meanDistance(lowWorld.school) * 1.04);
  });

  it('鱼群同时包含大中小三档体型', () => {
    const { school } = makeWorld(23, 100);
    const sizes = new Set(school.vehicles.map((_, i) => fishSizeClassForIndex(i)));
    expect(sizes).toEqual(new Set(['small', 'medium', 'large']));
    expect(school.scaleOf(0)).toBeGreaterThan(school.scaleOf(1));
    expect(school.scaleOf(1)).toBeGreaterThan(school.scaleOf(4));
  });

  it('鱼进入高速鲸体体积时会收到接触冲量并被撞开', () => {
    const { school } = makeWorld(29, 20);
    const fish = school.vehicles[0]!;
    fish.position.set(0, -10, 0);
    fish.velocity.set(0, 0, 0);
    school.setWhales([{
      x: 0, y: -10, z: 0,
      vx: 0, vy: 0, vz: 5,
      forwardX: () => 0,
      forwardY: () => 0,
      forwardZ: () => 1,
    }], []);
    school.update(1 / 30);
    expect(school.impactCount).toBeGreaterThan(0);
    expect(fish.position.distanceTo({ x: 0, y: -10, z: 0 } as never)).toBeGreaterThan(0.5);
    expect(fish.velocity.length()).toBeGreaterThan(1);
  });

  it('张开的口腔只捕获前方中小鱼，大鱼保留为碰撞对象', () => {
    const { school } = makeWorld(31, 20);
    school.setTime(1);
    school.vehicles[0]!.position.set(0, -10, 4); // large
    school.vehicles[1]!.position.set(0.2, -10, 4); // medium
    const eaten = school.captureNearMouth({
      x: 0, y: -10, z: 0,
      forwardX: () => 0,
      forwardY: () => 0,
      forwardZ: () => 1,
    }, 1, 1);
    expect(eaten).toBeGreaterThanOrEqual(1);
    expect(school.eatenCount).toBe(eaten);
    expect(school.isVisible(0)).toBe(true);
    expect(school.isVisible(1)).toBe(false);
  });
});
