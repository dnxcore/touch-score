import { describe, expect, it } from 'vitest';
import { firstChange, nextChange } from '../src/core/changes.ts';
import { decodeContractCall, readEvents } from '../src/core/contract.ts';
import { describeOperation } from '../src/core/describe.ts';
import { createHorizon } from '../src/core/horizon.ts';
import { cleanTitle, decodeLesson, encodeLesson, LinkError } from '../src/core/link.ts';
import { parseQuery, QueryError, runQuery } from '../src/core/lookup.ts';
import { ledgerOfOperation, parseOperation } from '../src/core/records.ts';
import { FALLBACK_RHYTHM, rhythmFor, schedule, soundKey, SUPPORTED_TYPES } from '../src/core/rhythm.ts';
import project from '../src/lessons/project.json' with { type: 'json' };
import recording from '../src/lessons/recording.json' with { type: 'json' };
import rpcCall from './fixtures/rpc-contract-call.json' with { type: 'json' };
import { fakeHorizon, projectLesson } from './support.ts';

const account = project.sourceAccount;

describe('rhythms', () => {
  it('gives every listed type a pattern no other type has, whatever the pitch', () => {
    const patterns = SUPPORTED_TYPES.map((type) => rhythmFor(type).pulses.join());
    expect(new Set([...patterns, FALLBACK_RHYTHM.pulses.join()]).size).toBe(SUPPORTED_TYPES.length + 1);
  });

  it('uses one marked fallback for unlisted types', () => {
    expect(rhythmFor('clawback')).toBe(FALLBACK_RHYTHM);
    expect(rhythmFor('toString')).toBe(FALLBACK_RHYTHM);
    expect(soundKey('clawback')).toBe(soundKey('inflation'));
  });

  it('lays pulses out one after another and scales with speed', () => {
    const slow = schedule(rhythmFor('bump_sequence'));
    for (const [index, tone] of slow.tones.entries()) {
      const next = slow.tones[index + 1];
      if (next) expect(next.start).toBeGreaterThan(tone.start + tone.duration);
    }
    expect(schedule(rhythmFor('bump_sequence'), 2).duration).toBeCloseTo(slow.duration / 2);
  });
});

describe('describeOperation', () => {
  const base = { id: '5', transaction_hash: 'a'.repeat(64), transaction_successful: true, source_account: account, created_at: '2026-12-23T00:00:00Z' };

  it('says whether account data was set or removed, never its value', () => {
    const set = describeOperation(parseOperation({ ...base, type: 'manage_data', name: 'n', value: 'c2VjcmV0' }));
    const removed = describeOperation(parseOperation({ ...base, type: 'manage_data', name: 'n', value: null }));
    expect([set, removed]).toEqual(['Set account data', 'Remove account data']);
  });

  it('keeps the exact source label of an unlisted type', () => {
    expect(describeOperation(parseOperation({ ...base, type: 'clawback_claimable_balance' }))).toBe('Other action: clawback_claimable_balance');
  });

  it('rejects a type that is not a plain label', () => {
    expect(() => parseOperation({ ...base, type: '<img src=x>' })).toThrow();
  });

  it('keeps 64-bit IDs exact', () => {
    const record = parseOperation({ ...base, id: '9223372036854775807', type: 'payment' });
    expect(record.id).toBe('9223372036854775807');
    expect(ledgerOfOperation('27440752212586497')).toBe(6389048);
  });
});

describe('contract calls', () => {
  it('names the function and its event from real Testnet data', async () => {
    const lesson = projectLesson(1);
    const step = lesson.steps[2]!;
    const page = await fakeHorizon().transactionOperations(step.transactionHash);
    const record = page.records[0]!;
    expect(describeOperation(record)).toBe('Contract call: transfer');
    expect(decodeContractCall(record)?.contractId).toMatch(/^C[A-Z2-7]{55}$/);
    const reading = await readEvents(step.transactionHash, { fetchImpl: async () => Response.json(rpcCall) });
    expect(reading).toMatchObject({ status: 'read', events: [{ name: 'transfer' }] });
  });

  it('separates an expired transaction from an unreachable server', async () => {
    const gone = await readEvents('a'.repeat(64), { fetchImpl: async () => Response.json({ result: { status: 'NOT_FOUND' } }) });
    const down = await readEvents('a'.repeat(64), { fetchImpl: async () => Promise.reject(new TypeError('offline')) });
    expect([gone.status, down.status]).toEqual(['expired', 'unavailable']);
  });
});

describe('saved events', () => {
  it('match what RPC returned for the contract-call lesson', async () => {
    const hash = projectLesson(1).steps[2]!.transactionHash;
    const reading = await readEvents(hash, { fetchImpl: async () => Response.json(rpcCall) });
    expect(reading.status === 'read' && reading.events).toEqual(recording.events[hash as keyof typeof recording.events].events);
  });
});

describe('lookup', () => {
  it('recognises what was pasted', () => {
    expect(parseQuery(` ${'A'.repeat(64)} `)).toEqual({ kind: 'transaction', value: 'a'.repeat(64) });
    expect(parseQuery(account).kind).toBe('account');
    expect(parseQuery('6389048').kind).toBe('ledger');
    expect(parseQuery('27440752212586497').kind).toBe('operation');
  });

  it('explains what it cannot read', () => {
    expect(() => parseQuery(`C${'A'.repeat(55)}`)).toThrow(/Contract addresses/);
    expect(() => parseQuery('../../admin')).toThrow(QueryError);
  });

  it('returns an account history oldest first', async () => {
    const result = await runQuery(fakeHorizon(), parseQuery(account));
    const ids = result.records.map((record) => BigInt(record.id));
    expect(ids.length).toBeGreaterThan(3);
    expect(ids).toEqual([...ids].sort((a, b) => (a < b ? -1 : 1)));
  });
});

describe('shared lesson links', () => {
  const steps = projectLesson().steps;

  it('round-trips the title and exact steps', () => {
    const lesson = decodeLesson(encodeLesson('Ünïcode ♪ title', steps));
    expect(lesson.title).toBe('Ünïcode ♪ title');
    expect(lesson.steps).toEqual(steps.map(({ operationId, transactionHash, type }) => ({ operationId, transactionHash, type })));
  });

  it('strips characters that could disguise the page', () => {
    expect(cleanTitle('a‮b\u0000c')).toBe('abc');
    expect(cleanTitle('x'.repeat(200))).toHaveLength(80);
  });

  it.each([
    'not base64 !!',
    btoa('{"v":2}'),
    btoa(JSON.stringify({ v: 1, t: 'x', s: [['1', '../x', 'payment']] })),
    btoa(JSON.stringify({ v: 1, t: 'x', s: Array(21).fill(['1', 'a'.repeat(64), 'payment']) })),
    'A'.repeat(7000),
  ])('rejects a bad link %#', (encoded) => {
    expect(() => decodeLesson(encoded)).toThrow(LinkError);
  });
});

describe('finding changes', () => {
  it('points at the first and next differences', () => {
    const types = ['a', 'a', 'b', 'b', 'a'];
    expect(firstChange(types)).toBe(2);
    expect(nextChange(types, 2)).toBe(4);
    expect(nextChange(types, 4)).toBeNull();
    expect(firstChange(['a', 'a'])).toBeNull();
  });
});

describe('Horizon client', () => {
  it.each([
    [404, 'not-found'],
    [429, 'rate-limited'],
    [500, 'unavailable'],
  ])('reports status %i as %s', async (status, kind) => {
    const horizon = createHorizon({ fetchImpl: async () => new Response('{}', { status }) });
    await expect(horizon.operation('5')).rejects.toMatchObject({ kind });
  });

  it('reports a network failure and a malformed answer', async () => {
    const down = createHorizon({ fetchImpl: async () => Promise.reject(new TypeError('offline')) });
    const odd = createHorizon({ fetchImpl: async () => Response.json({ id: 5 }) });
    await expect(down.operation('5')).rejects.toMatchObject({ kind: 'unavailable' });
    await expect(odd.operation('5')).rejects.toMatchObject({ kind: 'malformed' });
  });
});
