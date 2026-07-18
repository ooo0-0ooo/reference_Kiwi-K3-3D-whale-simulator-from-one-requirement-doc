import { describe, expect, it } from 'vitest';
import {
  CONNECTION_THEMES,
  SONG_PHRASES,
  SONG_UNITS,
  connectionThemeDuration,
  scheduleConnectionTheme,
} from '../../src/audio/WhaleSong.js';

describe('WhaleSong connection theme', () => {
  it('keeps an explicit unit -> phrase -> theme hierarchy with valid references', () => {
    for (const theme of Object.values(CONNECTION_THEMES)) {
      expect(theme.phrases.length).toBeGreaterThan(0);
      for (const phraseId of theme.phrases) {
        const phrase = SONG_PHRASES[phraseId];
        expect(phrase.units.length).toBeGreaterThan(0);
        for (const unitId of phrase.units) expect(SONG_UNITS[unitId]).toBeDefined();
      }
    }
  });

  it('reply preserves the anchor phrase and varies only the closing phrase', () => {
    expect(CONNECTION_THEMES.reply.phrases[0]).toBe(CONNECTION_THEMES.player.phrases[0]);
    expect(CONNECTION_THEMES.reply.phrases[1]).not.toBe(CONNECTION_THEMES.player.phrases[1]);

    const player = scheduleConnectionTheme('player').map((event) => event.unit.id);
    const reply = scheduleConnectionTheme('reply').map((event) => event.unit.id);
    expect(reply.slice(0, 2)).toEqual(player.slice(0, 2));
    expect(reply.at(-1)).not.toBe(player.at(-1));
  });

  it('produces a compact theme that leaves room for spatial silence', () => {
    for (const variant of ['player', 'reply'] as const) {
      const events = scheduleConnectionTheme(variant);
      expect(events[0]!.at).toBe(0);
      expect(events.every((event, i) => i === 0 || event.at > events[i - 1]!.at)).toBe(true);
      expect(connectionThemeDuration(variant)).toBeGreaterThan(3);
      expect(connectionThemeDuration(variant)).toBeLessThan(7);
    }
  });
});
