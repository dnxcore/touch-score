/** Plain-language names for operations. Account data values and memos are never shown. */

import { decodeContractCall } from './contract.ts';
import type { OperationRecord } from './records.ts';
import { isSupported, type SupportedType } from './rhythm.ts';

export const TYPE_NAMES: Record<SupportedType, string> = {
  payment: 'Payment',
  manage_data: 'Account data change',
  bump_sequence: 'Advance account counter',
  create_account: 'Create account',
  change_trust: 'Change trustline',
  set_options: 'Change account settings',
  account_merge: 'Merge account',
  set_trust_line_flags: 'Change trustline permissions',
  manage_sell_offer: 'Sell offer',
  manage_buy_offer: 'Buy offer',
  path_payment_strict_send: 'Path payment, fixed send',
  path_payment_strict_receive: 'Path payment, fixed receive',
  invoke_host_function: 'Smart contract operation',
};

/** The name of one particular operation. Unsupported types keep their exact source label. */
export function describeOperation(record: OperationRecord): string {
  if (record.type === 'manage_data') return record.storesData ? 'Set account data' : 'Remove account data';
  const call = decodeContractCall(record);
  if (call) {
    if (call.kind === 'create') return 'Create a smart contract';
    if (call.kind === 'upload') return 'Upload contract code';
    if (call.kind === 'call') return `Contract call: ${call.functionName ?? 'unnamed function'}`;
  }
  return isSupported(record.type) ? TYPE_NAMES[record.type] : `Other action: ${record.type}`;
}

/** The name of a type, for legends and answers. */
export function typeName(type: string): string {
  return isSupported(type) ? TYPE_NAMES[type] : `Other action: ${type}`;
}

export function shortKey(key: string): string {
  return key.length > 12 ? `${key.slice(0, 4)}…${key.slice(-4)}` : key;
}
