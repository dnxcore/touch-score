/**
 * The sound of each action type. A type is told apart by its rhythm (number and
 * length of pulses) first; pitch is only a second cue, so the difference
 * survives poor speakers and listeners who do not separate pitches well.
 */

export type Pulse = 'short' | 'long';
export type Timbre = 'sine' | 'triangle' | 'sawtooth';

export interface Rhythm {
  pulses: readonly Pulse[];
  /** Hertz. */
  pitch: number;
  timbre: Timbre;
  /** True for the shared "other action" sound. */
  fallback: boolean;
}

function rhythm(code: string, pitch: number, timbre: Timbre = 'sine'): Rhythm {
  const pulses = [...code].map((mark): Pulse => (mark === '-' ? 'long' : 'short'));
  return { pulses, pitch, timbre, fallback: false };
}

/** Types with their own rhythm. `.` is a short pulse and `-` a long one. */
export const RHYTHMS = {
  payment: rhythm('.', 660),
  manage_data: rhythm('..', 520),
  bump_sequence: rhythm('..-', 390, 'triangle'),
  create_account: rhythm('-.', 440),
  change_trust: rhythm('-.-', 587),
  set_options: rhythm('--', 349, 'triangle'),
  account_merge: rhythm('--.', 294, 'triangle'),
  set_trust_line_flags: rhythm('-...', 622),
  manage_sell_offer: rhythm('.-', 494),
  manage_buy_offer: rhythm('.-.', 554),
  path_payment_strict_send: rhythm('...', 698),
  path_payment_strict_receive: rhythm('...-', 740),
  invoke_host_function: rhythm('.--', 784, 'triangle'),
} as const satisfies Record<string, Rhythm>;

export type SupportedType = keyof typeof RHYTHMS;

export const SUPPORTED_TYPES = Object.keys(RHYTHMS) as SupportedType[];

/** Every other type: a low, rough, very long tone that no listed type uses. */
export const FALLBACK_RHYTHM: Rhythm = { pulses: ['long', 'long', 'long'], pitch: 147, timbre: 'sawtooth', fallback: true };

export function isSupported(type: string): type is SupportedType {
  return Object.hasOwn(RHYTHMS, type);
}

export function rhythmFor(type: string): Rhythm {
  return isSupported(type) ? RHYTHMS[type] : FALLBACK_RHYTHM;
}

/** Types that sound the same share a key: every unlisted type uses the fallback. */
export function soundKey(type: string): string {
  return isSupported(type) ? type : 'other';
}

export function rhythmWords(value: Rhythm): string {
  return value.fallback ? 'three long, low buzzes' : value.pulses.join(', ');
}

export function rhythmSymbols(value: Rhythm): string {
  return value.pulses.map((pulse) => (pulse === 'long' ? '▬' : '●')).join(' ');
}

export interface Tone {
  /** Seconds from the start of the pattern. */
  start: number;
  duration: number;
  frequency: number;
  timbre: Timbre;
  gain: number;
}

export interface Schedule {
  tones: Tone[];
  /** Seconds from the first pulse to the end of the last. */
  duration: number;
}

const SHORT_SECONDS = 0.11;
const LONG_SECONDS = 0.36;
const GAP_SECONDS = 0.11;
const PEAK_GAIN: Record<Timbre, number> = { sine: 0.35, triangle: 0.4, sawtooth: 0.16 };

/** Turn a rhythm into timed tones. `rate` 2 plays twice as fast. */
export function schedule(value: Rhythm, rate = 1): Schedule {
  let at = 0;
  const tones = value.pulses.map((pulse) => {
    const duration = (pulse === 'long' ? LONG_SECONDS : SHORT_SECONDS) / rate;
    const tone = { start: at, duration, frequency: value.pitch, timbre: value.timbre, gain: PEAK_GAIN[value.timbre] };
    at += duration + GAP_SECONDS / rate;
    return tone;
  });
  return { tones, duration: at - GAP_SECONDS / rate };
}
