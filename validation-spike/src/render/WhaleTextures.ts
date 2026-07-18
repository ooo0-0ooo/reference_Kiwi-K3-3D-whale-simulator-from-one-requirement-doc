/**
 * WhaleTextures — Canvas 程序化贴图。
 *
 * SCI-12：每头鲸的尾鳍腹面花纹由 seed 决定，互不重复，作为个体识别手段；
 * SCI-14：伤疤与藤壶克制分布（头部呼吸孔周围一小片藤壶、少量划痕），不满铺。
 *
 * 身体 UV 约定（见 WhaleRig）：u 沿体轴（0 尾 → 1 吻端），v 沿周向（0 背顶 → 0.5 腹底 → 1 背顶）。
 */

import * as THREE from 'three';
import { SeededRandom } from '../core/SeededRandom.js';

/** 全局水世界时间（OceanView.update 每帧写入；鲸身焦散等共享） */
export const GLOBAL_TIME: THREE.IUniform<number> = { value: 0 };

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 不可用');
  return [c, ctx];
}

export interface BodyMaps {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/** 身体皮肤：深灰蓝背部 → 浅腹，喉腹褶线条、克制的伤疤/藤壶、轻微色差。 */
export function makeBodyMaps(seed: number): BodyMaps {
  const rng = new SeededRandom(seed * 7919 + 13);
  const W = 1024, H = 512;
  const [c, ctx] = makeCanvas(W, H);

  // 基底：背部灰蓝（v=0/1），腹部奶白（v=0.5）——治愈基调：整体提亮、对比柔和
  const grad = ctx.createLinearGradient(0, 0, 0, H / 2);
  grad.addColorStop(0, '#1b282e');
  grad.addColorStop(0.4, '#33454b');
  grad.addColorStop(0.6, '#708286');
  grad.addColorStop(0.76, '#c3ceca');
  grad.addColorStop(1, '#e1e5df');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H / 2);
  // 镜像到下半周（v 0.5→1 回到背部）
  ctx.save();
  ctx.translate(0, H);
  ctx.scale(1, -1);
  ctx.drawImage(c, 0, 0, W, H / 2, 0, 0, W, H / 2);
  ctx.restore();

  // 大尺度不均匀色差（湿润皮肤不是均匀塑料）
  for (let i = 0; i < 90; i++) {
    const x = rng.range(0, W), y = rng.range(0, H);
    const r = rng.range(30, 130);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rng.next() < 0.5;
    g.addColorStop(0, dark ? 'rgba(20,32,40,0.10)' : 'rgba(200,215,218,0.07)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Ventral pleats run along the body axis, from the broad jaw toward the belly.
  ctx.strokeStyle = 'rgba(31,42,46,0.46)';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 20; i++) {
    const v = 0.34 + (i / 19) * 0.32 + rng.range(-0.004, 0.004);
    const y = v * H;
    ctx.beginPath();
    ctx.moveTo(W * 0.62, y);
    ctx.quadraticCurveTo(W * 0.8, y + rng.range(-3, 3), W * 0.985, y);
    ctx.stroke();
  }

  // The lateral mouth seam is one of the strongest humpback facial landmarks.
  ctx.strokeStyle = 'rgba(8,13,16,0.88)';
  ctx.lineWidth = 4;
  for (const v of [0.245, 0.755]) {
    ctx.beginPath();
    ctx.moveTo(W * 0.79, H * v);
    ctx.bezierCurveTo(W * 0.88, H * (v + (v < 0.5 ? 0.015 : -0.015)), W * 0.95, H * v, W * 0.995, H * v);
    ctx.stroke();
  }

  // 藤壶：仅头顶/吻端一小簇（SCI-14 克制）
  for (let i = 0; i < 26; i++) {
    const u = rng.range(0.86, 0.99);
    const vv = rng.next() < 0.7 ? rng.range(0.02, 0.14) : rng.range(0.86, 0.98);
    const x = u * W, y = vv * H;
    const r = rng.range(1.5, 4.5);
    ctx.fillStyle = 'rgba(214,216,200,0.85)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(90,100,95,0.6)';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  // 伤疤：少量浅色短划痕，躯干随机 5~9 条
  const scars = 5 + Math.floor(rng.next() * 5);
  ctx.strokeStyle = 'rgba(190,205,205,0.5)';
  for (let i = 0; i < scars; i++) {
    const x = rng.range(0.1, 0.75) * W;
    const y = rng.range(0.1, 0.9) * H;
    const len = rng.range(15, 60);
    const a = rng.range(0, Math.PI);
    ctx.lineWidth = rng.range(1, 2.5);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len * 0.3);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  // 粗糙度：背部偏低（湿润光泽），腹部/褶区偏高；整体不让其恒定
  const [rc, rctx] = makeCanvas(256, 128);
  const rg = rctx.createLinearGradient(0, 0, 0, 64);
  rg.addColorStop(0, '#5a5a5a');
  rg.addColorStop(0.5, '#8c8c8c');
  rg.addColorStop(1, '#767676');
  rctx.fillStyle = rg;
  rctx.fillRect(0, 0, 256, 64);
  rctx.save();
  rctx.translate(0, 128);
  rctx.scale(1, -1);
  rctx.drawImage(rc, 0, 0, 256, 64, 0, 0, 256, 64);
  rctx.restore();
  for (let i = 0; i < 60; i++) {
    rctx.fillStyle = `rgba(${rng.next() < 0.5 ? '40,40,40' : '180,180,180'},0.12)`;
    const r = rng.range(4, 22);
    rctx.beginPath();
    rctx.arc(rng.range(0, 256), rng.range(0, 128), r, 0, Math.PI * 2);
    rctx.fill();
  }
  const roughnessMap = new THREE.CanvasTexture(rc);

  return { map, roughnessMap };
}

/**
 * 尾鳍腹面花纹（SCI-12）：黑白斑纹，由 seed 决定且个体间明显不同。
 * UV 约定：u 沿翼展（0 根 → 1 尖），v 沿弦向（0 前缘 → 1 后缘）。
 */
export function makeFlukeMap(seed: number): THREE.CanvasTexture {
  const rng = new SeededRandom(seed * 31337 + 101);
  const W = 512, H = 256;
  const [c, ctx] = makeCanvas(W, H);

  // 个体差异：白底占比从近全白到近全黑
  const whiteBase = rng.next() < 0.45;
  ctx.fillStyle = whiteBase ? '#cfd8d6' : '#232d33';
  ctx.fillRect(0, 0, W, H);

  // 大理石斑纹：若干不规则斑块
  const patches = 8 + Math.floor(rng.next() * 8);
  for (let i = 0; i < patches; i++) {
    const x = rng.range(0, W), y = rng.range(0, H);
    const r = rng.range(20, 90);
    ctx.fillStyle = whiteBase ? 'rgba(25,34,40,0.92)' : 'rgba(205,216,214,0.9)';
    ctx.beginPath();
    const n = 7;
    for (let j = 0; j <= n; j++) {
      const a = (j / n) * Math.PI * 2;
      const rr = r * (0.55 + rng.next() * 0.6);
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr * 0.6;
      if (j === 0) ctx.moveTo(px, py);
      else ctx.quadraticCurveTo(x + Math.cos(a - 0.3) * rr * 1.1, y + Math.sin(a - 0.3) * rr * 0.7, px, py);
    }
    ctx.fill();
  }
  // 后缘深色描边（座头鲸尾鳍后缘特征）
  ctx.fillStyle = 'rgba(20,28,34,0.85)';
  ctx.fillRect(0, H - 14, W, 14);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** White pectoral underside with restrained charcoal mottling from the references. */
export function makePectoralMap(seed: number): THREE.CanvasTexture {
  const rng = new SeededRandom(seed * 10103 + 47);
  const W = 512, H = 256;
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#d8ded9';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 34; i++) {
    const x = rng.range(0, W);
    const y = rng.range(0, H);
    const rx = rng.range(12, 62);
    const ry = rng.range(5, 28);
    ctx.fillStyle = `rgba(30,42,47,${rng.range(0.22, 0.72)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rng.range(-0.45, 0.45), 0, Math.PI * 2);
    ctx.fill();
  }
  const edge = ctx.createLinearGradient(0, 0, W, 0);
  edge.addColorStop(0, 'rgba(20,30,35,0.58)');
  edge.addColorStop(0.16, 'rgba(20,30,35,0)');
  edge.addColorStop(0.86, 'rgba(20,30,35,0)');
  edge.addColorStop(1, 'rgba(20,30,35,0.48)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, W, H);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** 粒子系统共用的柔和圆点精灵。 */
export function makeSoftCircleSprite(size = 64): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 焦散纹理：程序化网状亮纹（浅水海床用，可平铺近似）。 */
export function makeCausticsTexture(size = 256): THREE.CanvasTexture {
  const rng = new SeededRandom(4242);
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  // 多层随机细胞网：画大量亮弧近似焦散亮纹
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 240; i++) {
    const x = rng.range(0, size), y = rng.range(0, size);
    const r = rng.range(6, 26);
    const a0 = rng.range(0, Math.PI * 2);
    ctx.lineWidth = rng.range(0.6, 1.8);
    ctx.beginPath();
    ctx.arc(x, y, r, a0, a0 + rng.range(0.8, 2.4));
    ctx.stroke();
  }
  // 模糊化让网纹柔和
  ctx.filter = 'blur(1.5px)';
  ctx.drawImage(c, 0, 0);
  ctx.filter = 'none';
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
