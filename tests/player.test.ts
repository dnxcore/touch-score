import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlayer, type PlayerState } from '../src/core/player.ts';

function setup(length = 3) {
  const sounded: number[] = [];
  const stopped: number[] = [];
  const states: PlayerState[] = [];
  const player = createPlayer({
    length,
    sound(index) {
      sounded.push(index);
      let finish = () => {};
      const done = new Promise<void>((resolve) => {
        finish = resolve;
        setTimeout(resolve, 100);
      });
      return { done, stop: () => (stopped.push(index), finish()) };
    },
    gap: () => 50,
    onChange: (state) => states.push(state),
  });
  return { player, sounded, stopped, states };
}

describe('player', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sounds every step in order and finishes on the last', async () => {
    const { player, sounded } = setup();
    player.play();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sounded).toEqual([0, 1, 2]);
    expect(player.state).toEqual({ status: 'finished', index: 2 });
  });

  it('pauses on the current step and resumes from it', async () => {
    const { player, sounded, stopped } = setup();
    player.play();
    await vi.advanceTimersByTimeAsync(180);
    player.pause();
    await vi.advanceTimersByTimeAsync(1000);
    expect(player.state).toEqual({ status: 'paused', index: 1 });
    expect(stopped).toEqual([1]);
    player.play();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sounded).toEqual([0, 1, 1, 2]);
  });

  it('replays one step, leaves it selected and cancels what was playing', async () => {
    const { player, sounded } = setup();
    player.play();
    await vi.advanceTimersByTimeAsync(10);
    player.replay(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sounded).toEqual([0, 2]);
    expect(player.state).toEqual({ status: 'idle', index: 2 });
  });

  it('plays from the start unless it was paused', async () => {
    const { player, sounded } = setup();
    player.select(2);
    player.play();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sounded).toEqual([0, 1, 2]);
  });

  it('keeps the selection within the list', () => {
    const { player } = setup();
    player.select(9);
    expect(player.state.index).toBe(2);
    player.select(-1);
    expect(player.state.index).toBe(0);
  });

  it('does nothing without steps', () => {
    const { player, sounded } = setup(0);
    player.play();
    player.replay(0);
    expect(sounded).toEqual([]);
  });
});
