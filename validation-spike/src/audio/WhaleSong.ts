export type SongUnitId = 'lowMoan' | 'risingSweep' | 'softPulse' | 'fallingAnswer';
export type SongPhraseId = 'anchor' | 'callReturn' | 'answerVariation';
export type SongThemeVariant = 'player' | 'reply';

export interface SongUnit {
  id: SongUnitId;
  baseHz: number;
  duration: number;
  gain: number;
  gapAfter: number;
}

export interface SongPhrase {
  id: SongPhraseId;
  units: readonly SongUnitId[];
}

export interface SongTheme {
  id: SongThemeVariant;
  phrases: readonly SongPhraseId[];
}

export interface ScheduledSongUnit {
  at: number;
  phraseId: SongPhraseId;
  unit: SongUnit;
}

export const SONG_UNITS: Readonly<Record<SongUnitId, SongUnit>> = {
  lowMoan: { id: 'lowMoan', baseHz: 92, duration: 1.05, gain: 0.34, gapAfter: 0.2 },
  risingSweep: { id: 'risingSweep', baseHz: 126, duration: 0.9, gain: 0.3, gapAfter: 0.42 },
  softPulse: { id: 'softPulse', baseHz: 108, duration: 0.72, gain: 0.25, gapAfter: 0.18 },
  fallingAnswer: { id: 'fallingAnswer', baseHz: 78, duration: 1.18, gain: 0.32, gapAfter: 0.35 },
};

export const SONG_PHRASES: Readonly<Record<SongPhraseId, SongPhrase>> = {
  anchor: { id: 'anchor', units: ['lowMoan', 'risingSweep'] },
  callReturn: { id: 'callReturn', units: ['softPulse', 'lowMoan'] },
  answerVariation: { id: 'answerVariation', units: ['softPulse', 'fallingAnswer'] },
};

export const CONNECTION_THEMES: Readonly<Record<SongThemeVariant, SongTheme>> = {
  player: { id: 'player', phrases: ['anchor', 'callReturn'] },
  reply: { id: 'reply', phrases: ['anchor', 'answerVariation'] },
};

/**
 * Converts the explicit unit -> phrase -> theme graph into deterministic audio events.
 * The reply shares the anchor phrase, then changes only the closing phrase.
 */
export function scheduleConnectionTheme(variant: SongThemeVariant): ScheduledSongUnit[] {
  const events: ScheduledSongUnit[] = [];
  let at = 0;
  for (const phraseId of CONNECTION_THEMES[variant].phrases) {
    const phrase = SONG_PHRASES[phraseId];
    for (const unitId of phrase.units) {
      const unit = SONG_UNITS[unitId];
      events.push({ at, phraseId, unit });
      at += unit.duration + unit.gapAfter;
    }
    at += 0.28;
  }
  return events;
}

export function connectionThemeDuration(variant: SongThemeVariant): number {
  const events = scheduleConnectionTheme(variant);
  const last = events[events.length - 1];
  return last ? last.at + last.unit.duration : 0;
}
