/** Turn what someone pastes (a hash, account, ledger or operation ID) into steps. */

import type { Horizon } from './horizon.ts';
import { ACCOUNT_PATTERN, HASH_PATTERN, OPERATION_ID_PATTERN, type OperationRecord } from './records.ts';

export type Query =
  | { kind: 'transaction'; value: string }
  | { kind: 'account'; value: string }
  | { kind: 'ledger'; value: string }
  | { kind: 'operation'; value: string };

export const ACCOUNT_LIMIT = 20;
export const LEDGER_LIMIT = 30;
const MAX_LEDGER = 4_294_967_295n;

export class QueryError extends Error {
  override name = 'QueryError';
}

export function parseQuery(input: string): Query {
  const value = input.trim();
  if (HASH_PATTERN.test(value.toLowerCase())) return { kind: 'transaction', value: value.toLowerCase() };
  if (ACCOUNT_PATTERN.test(value)) return { kind: 'account', value };
  if (OPERATION_ID_PATTERN.test(value)) {
    // A ledger sequence fits in 32 bits; an operation ID never does.
    return { kind: BigInt(value) <= MAX_LEDGER ? 'ledger' : 'operation', value };
  }
  if (/^C[A-Z2-7]{55}$/.test(value)) {
    throw new QueryError('Contract addresses are not supported: Horizon lists operations by account, not by contract.');
  }
  throw new QueryError('Enter a transaction hash, an account address (G…), a ledger number or an operation ID.');
}

export interface LookupResult {
  records: OperationRecord[];
  /** Says which part of the source is being shown. */
  note: string;
}

export async function runQuery(horizon: Horizon, query: Query): Promise<LookupResult> {
  await horizon.assertTestnet();
  if (query.kind === 'operation') {
    return { records: [await horizon.operation(query.value)], note: 'One operation.' };
  }
  if (query.kind === 'transaction') {
    const page = await horizon.transactionOperations(query.value);
    const failed = page.records.some((record) => !record.successful);
    return {
      records: page.records,
      note: `All operations of one transaction.${failed ? ' This transaction failed: nothing in it took effect.' : ''}`,
    };
  }
  if (query.kind === 'account') {
    const page = await horizon.accountOperations(query.value, ACCOUNT_LIMIT);
    return {
      records: page.records,
      note: page.truncated
        ? `The latest ${ACCOUNT_LIMIT} successful operations involving this account, oldest first.`
        : 'Every successful operation involving this account that Horizon holds, oldest first.',
    };
  }
  const page = await horizon.ledgerOperations(Number(query.value), LEDGER_LIMIT);
  return {
    records: page.records,
    note: page.truncated
      ? `The first ${LEDGER_LIMIT} successful operations of this ledger.`
      : 'Every successful operation of this ledger.',
  };
}
