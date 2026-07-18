/**
 * GameConfig — URL 参数与画质档。
 *
 * 支持的 URL 参数（见 architecture.md §12）：
 *   ?seed=<n>            固定随机种子（默认 7），E2E 复现用
 *   ?quality=low|medium|high
 *   ?debug=1             显示 #debug-overlay
 *   ?chapter=feeding     直接出生在摄食区（仅开发用）
 *   ?reducedMotion=1     降低镜头运动
 *   ?breathHud=1         显示呼吸辅助条（默认隐藏）
 *   ?maxsteps=<n>        固定步进最大补步（默认 10；仅开发/测试——慢速软渲染
 *                        环境（如 SwiftShader E2E）下让模拟跟上墙钟，生产不需要）
 */

export type QualityTier = 'low' | 'medium' | 'high';

export interface QualitySpec {
  tier: QualityTier;
  /** 设备像素比上限 */
  dpr: number;
  shadows: boolean;
  fishCount: number;
  /** 水面 shader 使用的波分量数（CPU 真源始终 4 分量，GPU 按档裁剪） */
  waveComponents: number;
  lightShafts: boolean;
  particleCount: number;
}

export const QUALITY_ORDER: readonly QualityTier[] = ['low', 'medium', 'high'];

export function qualitySpec(tier: QualityTier): QualitySpec {
  switch (tier) {
    case 'low':
      return { tier, dpr: 1, shadows: false, fishCount: 140, waveComponents: 3, lightShafts: false, particleCount: 70 };
    case 'medium':
      return { tier, dpr: 1.5, shadows: true, fishCount: 280, waveComponents: 3, lightShafts: true, particleCount: 110 };
    case 'high':
      return { tier, dpr: 2, shadows: true, fishCount: 360, waveComponents: 3, lightShafts: true, particleCount: 150 };
  }
}

export interface GameConfig {
  seed: number;
  quality: QualityTier;
  debug: boolean;
  chapterFeeding: boolean;
  reducedMotion: boolean;
  breathHud: boolean;
  /** FixedStep 最大补步（开发/测试辅助，默认 10） */
  maxSubSteps: number;
}

export function parseGameConfig(search: string): GameConfig {
  const p = new URLSearchParams(search);
  const seedRaw = Number(p.get('seed'));
  const q = p.get('quality');
  const stepsRaw = Number(p.get('maxsteps'));
  return {
    seed: Number.isFinite(seedRaw) && p.get('seed') !== null ? seedRaw : 7,
    quality: q === 'low' || q === 'medium' || q === 'high' ? q : 'medium',
    debug: p.get('debug') === '1',
    chapterFeeding: p.get('chapter') === 'feeding',
    reducedMotion: p.get('reducedMotion') === '1',
    breathHud: p.get('breathHud') === '1',
    maxSubSteps:
      Number.isFinite(stepsRaw) && p.get('maxsteps') !== null
        ? Math.max(1, Math.min(40, Math.round(stepsRaw)))
        : 10,
  };
}
