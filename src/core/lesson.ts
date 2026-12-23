/**
 * A lesson is an ordered list of exact operation IDs and their transaction
 * hashes. Playing one reads every record again and checks it against the list.
 * Nothing is ever rebuilt from a ledger listing or filled in from a stored copy.
 */

import type { Horizon } from './horizon.ts';
import { ledgerOfOperation, type OperationRecord, type TransactionRecord } from './records.ts';

export interface LessonStep {
  operationId: string;
  transactionHash: string;
  type: string;
}

export interface AuthoredStep extends LessonStep {
  ledger: number;
  /** Source account sequence number of the transaction, as a decimal string. */
  sequence: string;
}

/** A lesson made by this project: one account, one operation per transaction. */
export interface ProjectLesson {
  kind: 'project';
  title: string;
  sourceAccount: string;
  steps: AuthoredStep[];
}

/** Records this project did not author, or a lesson someone built and shared. */
export interface ReferenceLesson {
  kind: 'public-example' | 'shared';
  title: string;
  steps: LessonStep[];
}

export type Lesson = ProjectLesson | ReferenceLesson;

export const MAX_LESSON_STEPS = 20;

export class VerificationError extends Error {
  override name = 'VerificationError';
}

function check(condition: boolean, step: number, problem: string): asserts condition {
  if (!condition) throw new VerificationError(`Step ${step}: ${problem}`);
}

interface Fetched {
  transaction: TransactionRecord;
  operations: OperationRecord[];
}

/** Read and check every step. Returns the fresh records in lesson order. */
export async function verifyLesson(horizon: Horizon, lesson: Lesson): Promise<OperationRecord[]> {
  if (lesson.steps.length === 0 || lesson.steps.length > MAX_LESSON_STEPS) {
    throw new VerificationError(`A lesson needs 1 to ${MAX_LESSON_STEPS} steps.`);
  }
  if (new Set(lesson.steps.map((step) => step.operationId)).size !== lesson.steps.length) {
    throw new VerificationError('The lesson lists the same operation twice.');
  }
  if (lesson.kind === 'project' && new Set(lesson.steps.map((step) => step.transactionHash)).size !== lesson.steps.length) {
    throw new VerificationError('The lesson lists the same transaction twice.');
  }

  await horizon.assertTestnet();
  const fetched: Fetched[] = await Promise.all(
    lesson.steps.map(async (step) => {
      const [transaction, page] = await Promise.all([
        horizon.transaction(step.transactionHash),
        horizon.transactionOperations(step.transactionHash),
      ]);
      return { transaction, operations: page.records };
    }),
  );

  const records = lesson.steps.map((step, index) => {
    const number = index + 1;
    const { transaction, operations } = fetched[index] as Fetched;
    check(transaction.hash === step.transactionHash, number, 'Horizon returned a different transaction.');
    check(transaction.successful, number, 'the transaction did not succeed.');
    const record = operations.find((operation) => operation.id === step.operationId);
    check(record !== undefined, number, 'the operation is not part of the listed transaction.');
    check(record.transactionHash === step.transactionHash, number, 'the operation points to another transaction.');
    check(record.successful, number, 'the operation did not succeed.');
    check(record.type === step.type, number, `the record is a ${record.type}, not the listed ${step.type}.`);
    check(ledgerOfOperation(record.id) === transaction.ledger, number, 'the operation ID and ledger disagree.');
    return record;
  });

  if (lesson.kind === 'project') {
    checkAuthorship(lesson, records, fetched);
  }
  return records;
}

/** The extra checks that back the "project-authored" label. */
function checkAuthorship(lesson: ProjectLesson, records: OperationRecord[], fetched: Fetched[]): void {
  let previous: TransactionRecord | undefined;
  lesson.steps.forEach((step, index) => {
    const number = index + 1;
    const { transaction, operations } = fetched[index] as Fetched;
    const record = records[index] as OperationRecord;
    check(transaction.sourceAccount === lesson.sourceAccount, number, 'the transaction is from another account.');
    check(record.sourceAccount === lesson.sourceAccount, number, 'the operation is from another account.');
    check(transaction.operationCount === 1 && operations.length === 1, number, 'the transaction holds more than one operation.');
    check(transaction.ledger === step.ledger, number, 'the ledger differs from the lesson.');
    check(transaction.sequence === BigInt(step.sequence), number, 'the sequence number differs from the lesson.');
    if (previous) {
      check(transaction.ledger > previous.ledger, number, 'it is not in a later ledger than the step before.');
      check(transaction.sequence > previous.sequence, number, 'it does not follow the step before in account order.');
    }
    previous = transaction;
  });
}
