import { describe, expect, it } from 'vitest';
import { verifyLesson, VerificationError } from '../src/core/lesson.ts';
import { SourceError } from '../src/core/horizon.ts';
import { copyResponses, exampleLesson, fakeHorizon, projectLesson, type Responses } from './support.ts';

type Json = Record<string, any>;

/** Change one recorded transaction or its operation, then verify the lesson. */
function tampered(step: number, change: (transaction: Json, operation: Json) => void, lesson = projectLesson()) {
  const data: Responses = copyResponses();
  const hash = lesson.steps[step]!.transactionHash;
  change(data[`/transactions/${hash}`] as Json, (data[`/transactions/${hash}/operations?order=asc&limit=101`] as Json)._embedded.records[0]);
  return verifyLesson(fakeHorizon(data), lesson);
}

describe('verifyLesson', () => {
  it('reads the three authored steps in order', async () => {
    const records = await verifyLesson(fakeHorizon(), projectLesson());
    expect(records.map((record) => record.type)).toEqual(['manage_data', 'manage_data', 'bump_sequence']);
    expect(records.map((record) => record.id)).toEqual(projectLesson().steps.map((step) => step.operationId));
  });

  it('accepts the contract-call lesson and the public example', async () => {
    await expect(verifyLesson(fakeHorizon(), projectLesson(1))).resolves.toHaveLength(3);
    await expect(verifyLesson(fakeHorizon(), exampleLesson())).resolves.toHaveLength(3);
  });

  it.each<[string, (transaction: Json, operation: Json) => void, RegExp]>([
    ['a failed transaction', (tx) => (tx.successful = false), /did not succeed/],
    ['another account on the transaction', (tx) => (tx.source_account = `G${'A'.repeat(55)}`), /another account/],
    ['another account on the operation', (_, op) => (op.source_account = `G${'A'.repeat(55)}`), /another account/],
    ['a second operation in the transaction', (tx) => (tx.operation_count = 2), /more than one operation/],
    ['a different ledger', (tx) => (tx.ledger += 1), /ledger/],
    ['a different sequence number', (tx) => (tx.source_account_sequence = '1'), /sequence number/],
    ['a different action type', (_, op) => (op.type = 'payment'), /not the listed manage_data/],
    ['a different operation ID', (_, op) => (op.id = '1'), /not part of the listed transaction/],
    ['a link to another transaction', (_, op) => (op.transaction_hash = 'a'.repeat(64)), /another transaction/],
  ])('rejects %s', async (_name, change, message) => {
    await expect(tampered(1, change)).rejects.toThrow(message);
  });

  it('rejects steps listed out of account order', async () => {
    const lesson = projectLesson();
    lesson.steps.reverse();
    await expect(verifyLesson(fakeHorizon(), lesson)).rejects.toThrow(/later ledger|account order/);
  });

  it('rejects a repeated step', async () => {
    const lesson = projectLesson();
    lesson.steps[1] = lesson.steps[0]!;
    await expect(verifyLesson(fakeHorizon(), lesson)).rejects.toThrow(VerificationError);
  });

  it('reports a missing record instead of filling it in', async () => {
    const data = copyResponses();
    delete data[`/transactions/${projectLesson().steps[2]!.transactionHash}`];
    await expect(verifyLesson(fakeHorizon(data), projectLesson())).rejects.toMatchObject({ kind: 'not-found' });
  });

  it('refuses a server that is not Testnet', async () => {
    const data = copyResponses();
    data['/'] = { network_passphrase: 'Public Global Stellar Network ; September 2015' };
    await expect(verifyLesson(fakeHorizon(data), projectLesson())).rejects.toBeInstanceOf(SourceError);
  });
});
