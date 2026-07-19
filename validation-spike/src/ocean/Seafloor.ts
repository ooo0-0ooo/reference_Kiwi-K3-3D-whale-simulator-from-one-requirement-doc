/**
 * Seafloor — 海床地形唯一真源（纯函数，无 three 依赖）。
 *
 * floorHeight(x, z) 同时供：WhaleMotor 触底钳制、FishSchool 边界、
 * 海床渲染网格、Rapier heightfield 碰撞体使用，禁止各系统各写一套。
 *
 * 深水开放海域：出生点下方即为不可见的深渊平原，远处才有海岭与海沟。
 * 海床不是持续占据画面的舞台，而是玩家真正下潜后才偶尔显现的地标。
 */

/** 世界软边界半径（米），超出后海床快速下沉并被雾遮蔽 */
export const WORLD_RADIUS = 340;

export interface ReefSiteSpec {
  x: number;
  z: number;
  radius: number;
  lift: number;
  palette: number;
}

/** 珊瑚台地真源：海床、植物与礁区鱼群共用这些位置。 */
const REEF_SITES: readonly ReefSiteSpec[] = [
  { x: 54, z: 42, radius: 68, lift: 106, palette: 0 },
  { x: -96, z: 74, radius: 76, lift: 92, palette: 1 },
  { x: 92, z: -118, radius: 64, lift: 80, palette: 2 },
  { x: -152, z: -92, radius: 72, lift: 72, palette: 3 },
];

export function reefSiteSpecs(): readonly ReefSiteSpec[] {
  return REEF_SITES;
}

/**
 * 深水开放海域：
 *  - 出生区海床约 -140m，正常巡游时看不见底；
 *  - 西北方向有缓慢抬升的海岭，提供深潜探索地标；
 *  - 东南方向海沟可下降到 -220m 以下。
 * 函数确定性，不依赖运行时随机。
 */
export function floorHeight(x: number, z: number): number {
  const d = Math.hypot(x, z);
  // 大尺度起伏只在真正接近海床时可读，浅层主要感受开放水体。
  const rolling =
    Math.sin(x * 0.009 + 1.7) * Math.cos(z * 0.011 - 0.6) * 8.0 +
    Math.sin(x * 0.023 - 0.4) * Math.sin(z * 0.021 + 2.2) * 3.5 +
    Math.sin((x + z) * 0.006 + 0.9) * 5.0;
  let h = -142 + rolling;

  // Four broad seamounts rise from the plain. Their shoulders stay gradual so a deep
  // dive reads as open ocean rather than a corridor between near-vertical dark walls.
  for (const reef of REEF_SITES) {
    const dx = x - reef.x;
    const dz = z - reef.z;
    const d = Math.hypot(dx, dz);
    const normalized = d / (reef.radius * 0.9);
    h += reef.lift * Math.exp(-Math.pow(normalized, 3.2));
  }

  // 西北海岭：只有主动深潜并远游后才会从雾中浮现。
  const ridgeX = x + 150;
  const ridgeZ = z - 110;
  const ridgeD = Math.hypot(ridgeX * 0.72, ridgeZ);
  h += 48 * Math.exp(-(ridgeD * ridgeD) / (115 * 115));

  // 东南向海沟：在已经很深的平原上继续向下打开空间。
  const trenchAxis = (x + z * 0.6) / 1.66;
  const trenchDist = Math.abs(trenchDist0(trenchAxis));
  h -= 78 * Math.exp(-(trenchDist * trenchDist) / (62 * 62));
  // 边界外陡降，配合雾隐藏有限世界
  if (d > WORLD_RADIUS * 0.8) {
    const b = Math.min(1, (d - WORLD_RADIUS * 0.8) / (WORLD_RADIUS * 0.6));
    h -= b * b * 55;
  }
  return h;
}

function trenchDist0(axis: number): number {
  return axis - 120;
}

/** 岩石落位（确定性，供渲染与 Rapier 碰撞体共用） */
export interface RockSpec {
  x: number;
  z: number;
  r: number;
}

export function rockSpecs(): readonly RockSpec[] {
  // 手写少量岩石，避免运行时随机导致渲染/碰撞不一致
  return [
    { x: -120, z: 92, r: 15.0 },
    { x: -168, z: 126, r: 22.0 },
    { x: -82, z: 156, r: 12.0 },
    { x: 112, z: 148, r: 10.0 },
    { x: 176, z: 82, r: 14.0 },
    { x: -138, z: -126, r: 11.0 },
    { x: 82, z: -172, r: 13.0 },
    { x: 218, z: -58, r: 17.0 },
  ];
}
