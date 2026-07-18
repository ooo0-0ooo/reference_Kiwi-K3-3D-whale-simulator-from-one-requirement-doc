import { expect, test } from '@playwright/test';
import { bootGame, waitSim, watchPageIssues } from './helpers.js';

test.describe('GATE-2 空间鲸声', () => {
  test('治愈 BGM 在用户手势解锁后持续播放', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await waitSim(page, `(s) => s.audio.isMusicPlaying === true`, 10_000);
    const audio = await page.evaluate(() => {
      const a = (window as never as {
        __WHALE_SIM__: { audio: { contextState: string; isMusicPlaying: boolean } };
      }).__WHALE_SIM__.audio;
      return { contextState: a.contextState, isMusicPlaying: a.isMusicPlaying };
    });
    expect(audio.contextState).toBe('running');
    expect(audio.isMusicPlaying).toBe(true);
  });

  test('AUD-004：E 发声后远方回应有延迟、方向和距离衰减；先听见后看见', async ({ page }) => {
    const { issues } = watchPageIssues(page);
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');

    await page.keyboard.press('e');

    // 回应调度信息
    await waitSim(page, `(s) => s.audio.replySchedule !== null`, 15_000);
    const reply = await page.evaluate(() => {
      const a = (window as never as {
        __WHALE_SIM__: {
          audio: {
            replySchedule: { delaySeconds: number; azimuthDeg: number; distanceMeters: number; gain: number } | null;
            contextState: string;
          };
        };
      }).__WHALE_SIM__.audio;
      // 原型 getter 不会随对象序列化，必须显式读取
      return { contextState: a.contextState, replySchedule: a.replySchedule };
    });

    expect(reply.contextState).toBe('running');
    const r = reply.replySchedule!;
    expect(r.delaySeconds).toBeGreaterThanOrEqual(3); // 明显晚于按键反馈
    expect(r.distanceMeters).toBeGreaterThan(150);
    expect(r.azimuthDeg).toBeGreaterThanOrEqual(-180);
    expect(r.azimuthDeg).toBeLessThanOrEqual(360);
    expect(r.gain).toBeLessThan(1); // 距离衰减

    // 先听见（音频图激活）后看见（远方鲸影显示） —— 两个事件有先后
    await waitSim(page, `(s) => s.events.some((e) => e.type === 'reply-audible')`, 30_000);
    const order = await page.evaluate(() => {
      const ev = (window as never as { __WHALE_SIM__: { events: Array<{ type: string; t: number }> } }).__WHALE_SIM__.events;
      const heard = ev.find((e) => e.type === 'reply-audible');
      const seen = ev.find((e) => e.type === 'reply-visible');
      return { heard: heard?.t ?? -1, seen: seen?.t ?? -1 };
    });
    expect(order.heard).toBeGreaterThanOrEqual(0);
    if (order.seen >= 0) expect(order.seen).toBeGreaterThanOrEqual(order.heard);

    expect(issues.filter((i) => !i.includes('favicon'))).toEqual([]);
  });

  test('AUD-001：不存在声呐扫描 HUD', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    const found = await page.evaluate(() => {
      const html = document.body.innerHTML.toLowerCase();
      return html.includes('sonar') || html.includes('echolocat') || html.includes('声呐');
    });
    expect(found).toBe(false);
  });

  test('AUD-003/005：深水主题收到有界变奏回应，并让环境逐渐回暖', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');

    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await waitSim(page, `(s) => s.player.y < -24`, 60_000);
    await page.keyboard.up('Control');
    await page.keyboard.up('w');
    await page.keyboard.press('e');

    await waitSim(page, `(s) => s.events.some((e) => e.type === 'reply-audible' && e.kind === 'theme')`, 30_000);
    const themeEvents = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: {
          events: Array<{ type: string; kind?: string; variant?: string; t: number }>;
          game: { connectionLevel: number };
        };
      }).__WHALE_SIM__;
      return {
        vocalize: s.events.find((e) => e.type === 'vocalize'),
        reply: s.events.find((e) => e.type === 'reply-audible'),
      };
    });
    expect(themeEvents.vocalize?.kind).toBe('theme');
    expect(themeEvents.reply?.variant).toBe('answerVariation');

    await waitSim(page, `(s) => s.game.connectionLevel > 0.25`, 15_000);
    await waitSim(page, `(s) => s.events.some((e) => e.type === 'reply-visible')`, 15_000);
  });
});
