/** What a smart contract operation called, and which events it emitted. */

import { scValToNative, StrKey, xdr } from '@stellar/stellar-sdk/base';
import type { OperationRecord } from './records.ts';

export const RPC_URL = 'https://soroban-testnet.stellar.org';

export interface ContractCall {
  kind: 'call' | 'create' | 'upload' | 'other';
  contractId: string | null;
  functionName: string | null;
}

/** Contract function and event names are Symbols; anything else is not shown. */
const NAME_PATTERN = /^[A-Za-z0-9_]{1,32}$/;

function decodeName(value: unknown): string | null {
  return typeof value === 'string' && NAME_PATTERN.test(value) ? value : null;
}

function scVal(base64: string): unknown {
  try {
    return scValToNative(xdr.ScVal.fromXDR(base64, 'base64'));
  } catch {
    return null;
  }
}

export function decodeContractCall(record: OperationRecord): ContractCall | null {
  const host = record.hostFunction;
  if (host === null) return null;
  if (host.endsWith('InvokeContract')) {
    const [contract, name] = record.parameters;
    const address = contract ? scVal(contract.value) : null;
    return {
      kind: 'call',
      contractId: typeof address === 'string' ? address : null,
      functionName: name ? decodeName(scVal(name.value)) : null,
    };
  }
  const kind = host.includes('CreateContract') ? 'create' : host.includes('Upload') ? 'upload' : 'other';
  return { kind, contractId: null, functionName: null };
}

export interface ContractEvent {
  contractId: string | null;
  /** The first topic, which by convention names the event. */
  name: string | null;
}

/** Events copied while RPC still held the transaction. Never presented as a live read. */
export interface SavedEvents {
  readAt: string;
  events: ContractEvent[];
}

export type EventReading =
  | { status: 'read'; events: ContractEvent[] }
  /** RPC keeps only about a week of transactions. */
  | { status: 'expired' }
  | { status: 'unavailable' };

export function decodeEvent(base64: string): ContractEvent {
  const event = xdr.ContractEvent.fromXDR(base64, 'base64');
  const topic = event.body.type === 'v0' ? event.body.v0.topics[0] : undefined;
  return {
    contractId: event.contractId ? StrKey.encodeContract(event.contractId.value as Buffer) : null,
    name: topic ? decodeName(scValToNative(topic)) : null,
  };
}

export async function readEvents(
  transactionHash: string,
  options: { rpcUrl?: string; fetchImpl?: typeof fetch } = {},
): Promise<EventReading> {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  try {
    const response = await fetchImpl(options.rpcUrl ?? RPC_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: { hash: transactionHash } }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return { status: 'unavailable' };
    const body = (await response.json()) as { result?: { status?: unknown; events?: { contractEventsXdr?: unknown } } };
    if (body.result?.status === 'NOT_FOUND') return { status: 'expired' };
    if (body.result?.status !== 'SUCCESS') return { status: 'unavailable' };
    // One list per operation; a contract transaction has exactly one operation.
    const perOperation = body.result.events?.contractEventsXdr;
    const encoded: unknown[] = Array.isArray(perOperation) ? perOperation.flat() : [];
    return { status: 'read', events: encoded.filter((item) => typeof item === 'string').map(decodeEvent) };
  } catch {
    return { status: 'unavailable' };
  }
}
