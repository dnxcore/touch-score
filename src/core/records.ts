/**
 * The parts of Horizon's JSON this project relies on, parsed and checked.
 * Nothing from the network is trusted until it has passed through here.
 */

export interface ContractParameter {
  type: string;
  /** Base64 XDR of an ScVal. */
  value: string;
}

export interface BalanceChange {
  type: string;
  from: string | null;
  to: string | null;
}

export interface OperationRecord {
  /** Horizon operation ID. A 64-bit integer, so it is never turned into a number. */
  id: string;
  type: string;
  transactionHash: string;
  successful: boolean;
  sourceAccount: string;
  createdAt: string;
  /** `manage_data` only: true when the operation stores a value, false when it removes the entry. */
  storesData: boolean | null;
  /** `invoke_host_function` only. */
  hostFunction: string | null;
  parameters: ContractParameter[];
  balanceChanges: BalanceChange[];
}

export interface TransactionRecord {
  hash: string;
  successful: boolean;
  sourceAccount: string;
  /** Source account sequence number, compared as an integer. */
  sequence: bigint;
  ledger: number;
  operationCount: number;
  createdAt: string;
}

export class MalformedRecordError extends Error {
  override name = 'MalformedRecordError';
}

export const HASH_PATTERN = /^[0-9a-f]{64}$/;
export const OPERATION_ID_PATTERN = /^[1-9][0-9]{0,18}$/;
export const ACCOUNT_PATTERN = /^G[A-Z2-7]{55}$/;
/** Operation types are lower-case words; anything else is not shown to the user. */
const TYPE_PATTERN = /^[a-z0-9_]{1,64}$/;

type Json = Record<string, unknown>;

function object(value: unknown, what: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new MalformedRecordError(`${what} is not an object`);
  }
  return value as Json;
}

function text(record: Json, key: string, pattern?: RegExp): string {
  const value = record[key];
  if (typeof value !== 'string' || (pattern && !pattern.test(value))) {
    throw new MalformedRecordError(`field "${key}" is missing or has an unexpected form`);
  }
  return value;
}

function flag(record: Json, key: string): boolean {
  const value = record[key];
  if (typeof value !== 'boolean') throw new MalformedRecordError(`field "${key}" is not true or false`);
  return value;
}

function count(record: Json, key: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new MalformedRecordError(`field "${key}" is not a whole number`);
  }
  return value;
}

function parseParameters(value: unknown): ContractParameter[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const record = object(entry, 'contract parameter');
    return { type: text(record, 'type'), value: text(record, 'value') };
  });
}

function parseBalanceChanges(value: unknown): BalanceChange[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const record = object(entry, 'balance change');
    return {
      type: text(record, 'type', TYPE_PATTERN),
      from: typeof record.from === 'string' ? record.from : null,
      to: typeof record.to === 'string' ? record.to : null,
    };
  });
}

export function parseOperation(json: unknown): OperationRecord {
  const record = object(json, 'operation');
  const type = text(record, 'type', TYPE_PATTERN);
  return {
    id: text(record, 'id', OPERATION_ID_PATTERN),
    type,
    transactionHash: text(record, 'transaction_hash', HASH_PATTERN),
    successful: flag(record, 'transaction_successful'),
    sourceAccount: text(record, 'source_account', ACCOUNT_PATTERN),
    createdAt: text(record, 'created_at'),
    storesData: type === 'manage_data' ? typeof record.value === 'string' && record.value !== '' : null,
    hostFunction: type === 'invoke_host_function' ? text(record, 'function') : null,
    parameters: type === 'invoke_host_function' ? parseParameters(record.parameters) : [],
    balanceChanges: parseBalanceChanges(record.asset_balance_changes),
  };
}

export function parseTransaction(json: unknown): TransactionRecord {
  const record = object(json, 'transaction');
  return {
    hash: text(record, 'hash', HASH_PATTERN),
    successful: flag(record, 'successful'),
    sourceAccount: text(record, 'source_account', ACCOUNT_PATTERN),
    sequence: BigInt(text(record, 'source_account_sequence', /^[0-9]{1,19}$/)),
    ledger: count(record, 'ledger'),
    operationCount: count(record, 'operation_count'),
    createdAt: text(record, 'created_at'),
  };
}

/** Parse a Horizon collection page into its records. */
export function parsePage(json: unknown): unknown[] {
  const embedded = object(object(json, 'page')._embedded, 'page._embedded');
  if (!Array.isArray(embedded.records)) throw new MalformedRecordError('page has no record list');
  return embedded.records;
}

/** The ledger an operation belongs to is encoded in the top 32 bits of its ID. */
export function ledgerOfOperation(operationId: string): number {
  return Number(BigInt(operationId) >> 32n);
}
