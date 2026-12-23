/**
 * Plays a sequence one step at a time. Every new command invalidates the one
 * before, so a slow or stale playback can never move the highlight afterwards.
 */

export interface Playback {
  done: Promise<void>;
  stop(): void;
}

/** `playing` runs through the list; `replaying` sounds a single step. */
export type PlayerStatus = 'idle' | 'playing' | 'replaying' | 'paused' | 'finished';

export interface PlayerState {
  status: PlayerStatus;
  index: number;
}

export interface PlayerOptions {
  /** Number of steps. */
  length: number;
  /** Sound one step. */
  sound(index: number): Playback;
  /** Silence between two steps, in milliseconds. */
  gap(): number;
  onChange(state: PlayerState): void;
  /** Called when a step has finished sounding. */
  onStepEnd?(index: number): void;
}

export interface Player {
  readonly state: PlayerState;
  /** Resume after a pause; otherwise play from the first step. */
  play(): void;
  pause(): void;
  /** Sound one step and leave it selected. */
  replay(index: number): void;
  /** Move to a step without sound. */
  select(index: number): void;
  stop(): void;
}

export function createPlayer(options: PlayerOptions): Player {
  let state: PlayerState = { status: 'idle', index: 0 };
  let generation = 0;
  let current: Playback | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function set(next: PlayerState): void {
    state = next;
    options.onChange(state);
  }

  function interrupt(): number {
    generation += 1;
    current?.stop();
    current = null;
    clearTimeout(timer);
    return generation;
  }

  function clamp(index: number): number {
    return Math.min(Math.max(index, 0), options.length - 1);
  }

  async function sound(index: number, run: number): Promise<boolean> {
    current = options.sound(index);
    await current.done;
    if (run !== generation) return false;
    options.onStepEnd?.(index);
    return run === generation;
  }

  async function sequence(start: number, run: number): Promise<void> {
    for (let index = start; index < options.length; index += 1) {
      set({ status: 'playing', index });
      if (!(await sound(index, run))) return;
      if (index < options.length - 1) {
        await new Promise<void>((resolve) => {
          timer = setTimeout(resolve, options.gap());
        });
        if (run !== generation) return;
      }
    }
    set({ status: 'finished', index: options.length - 1 });
  }

  return {
    get state() {
      return state;
    },
    play() {
      if (options.length === 0) return;
      const start = state.status === 'paused' ? state.index : 0;
      void sequence(start, interrupt());
    },
    pause() {
      if (state.status !== 'playing') return;
      interrupt();
      set({ status: 'paused', index: state.index });
    },
    replay(index) {
      if (options.length === 0) return;
      const run = interrupt();
      const target = clamp(index);
      set({ status: 'replaying', index: target });
      void sound(target, run).then((completed) => {
        if (completed) set({ status: 'idle', index: target });
      });
    },
    select(index) {
      if (options.length === 0) return;
      interrupt();
      set({ status: 'idle', index: clamp(index) });
    },
    stop() {
      interrupt();
      set({ status: 'idle', index: 0 });
    },
  };
}
