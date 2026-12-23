/** Sounds a rhythm with the Web Audio API. Created on the first user action. */

import type { Playback } from '../core/player.ts';
import { schedule, type Rhythm } from '../core/rhythm.ts';

export interface SoundOptions {
  rate: number;
  muted: boolean;
}

export interface AudioEngine {
  play(rhythm: Rhythm, options: SoundOptions): Playback;
  /** False when the browser offers no audio output. */
  readonly available: boolean;
}

/** Announced on `window` each time a rhythm starts; the demo recorder listens for it. */
export const TONES_EVENT = 'touchscore:tones';

export function createAudioEngine(): AudioEngine {
  const Context = typeof AudioContext === 'undefined' ? null : AudioContext;
  let context: AudioContext | null = null;

  return {
    available: Context !== null,
    play(rhythm, { rate, muted }) {
      const plan = schedule(rhythm, rate);
      const nodes: OscillatorNode[] = [];
      if (!muted && Context) {
        context ??= new Context();
        if (context.state === 'suspended') void context.resume();
        const begin = context.currentTime + 0.02;
        for (const tone of plan.tones) {
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          const start = begin + tone.start;
          const end = start + tone.duration;
          oscillator.type = tone.timbre;
          oscillator.frequency.value = tone.frequency;
          // Short ramps avoid clicks at the start and end of each pulse.
          gain.gain.setValueAtTime(0, start);
          gain.gain.linearRampToValueAtTime(tone.gain, start + 0.008);
          gain.gain.setValueAtTime(tone.gain, end - 0.02);
          gain.gain.linearRampToValueAtTime(0, end);
          oscillator.connect(gain).connect(context.destination);
          oscillator.start(start);
          oscillator.stop(end);
          nodes.push(oscillator);
        }
      }
      window.dispatchEvent(new CustomEvent(TONES_EVENT, { detail: { pulses: rhythm.pulses, rate, muted } }));

      let timer: ReturnType<typeof setTimeout> | undefined;
      let finish: () => void = () => {};
      const done = new Promise<void>((resolve) => {
        finish = resolve;
        timer = setTimeout(resolve, plan.duration * 1000 + 40);
      });
      return {
        done,
        stop() {
          clearTimeout(timer);
          for (const node of nodes) {
            try {
              node.stop();
            } catch {
              // already stopped
            }
          }
          finish();
        },
      };
    },
  };
}
