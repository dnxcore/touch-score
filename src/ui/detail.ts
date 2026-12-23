/** The selected step: what it is, how it sounds, and where to check it. */

import { decodeContractCall, type EventReading } from '../core/contract.ts';
import { describeOperation, shortKey } from '../core/describe.ts';
import { ledgerOfOperation, type OperationRecord } from '../core/records.ts';
import { rhythmFor } from '../core/rhythm.ts';
import { externalLink, h, rhythmMark, utc } from './dom.ts';

const EXPLORER = 'https://stellar.expert/explorer/testnet';

export interface DetailInput {
  record: OperationRecord;
  index: number;
  total: number;
  horizonUrl: string;
  /** For example "Read from Testnet Horizon at …" or "From the recording made …". */
  provenance: string;
  readEvents(hash: string): Promise<EventReading | { status: 'recording' }>;
  onAdd(record: OperationRecord): void;
}

function row(term: string, ...value: (Node | string)[]): HTMLElement[] {
  return [h('dt', {}, term), h('dd', {}, ...value)];
}

function eventText(reading: EventReading | { status: 'recording' }): string {
  if (reading.status === 'recording') return 'Not part of the recording.';
  if (reading.status === 'expired') return 'No longer available: Stellar RPC keeps about a week of transactions.';
  if (reading.status === 'unavailable') return 'Could not be read from Stellar RPC.';
  if (reading.events.length === 0) return 'This transaction emitted no contract events.';
  return reading.events.map((event) => event.name ?? 'unnamed event').join(', ');
}

function contractRows(input: DetailInput): HTMLElement[] {
  const { record } = input;
  const call = decodeContractCall(record);
  if (!call) return [];
  const rows: HTMLElement[] = [];
  if (call.contractId) {
    rows.push(...row('Contract', externalLink(`${EXPLORER}/contract/${call.contractId}`, call.contractId)));
  }
  if (call.functionName) rows.push(...row('Function', call.functionName));

  const events = h('span', { 'data-testid': 'events' }, 'Reading from Stellar RPC…');
  void input.readEvents(record.transactionHash).then((reading) => {
    events.textContent = eventText(reading);
  });
  rows.push(...row('Events', events));

  if (record.balanceChanges.length > 0) {
    const changes = record.balanceChanges.map((change) => {
      const from = change.from ? ` from ${shortKey(change.from)}` : '';
      const to = change.to ? ` to ${shortKey(change.to)}` : '';
      return `${change.type}${from}${to}`;
    });
    rows.push(...row('Balance changes', changes.join('; ')));
  }
  return rows;
}

export function renderDetail(input: DetailInput): Node[] {
  const { record, index, total, horizonUrl } = input;
  const rhythm = rhythmFor(record.type);
  return [
    h('h3', {}, `Step ${index + 1} of ${total}: ${describeOperation(record)}`),
    h('p', {}, 'Rhythm: ', rhythmMark(rhythm), rhythm.fallback ? ' (shared sound for types without their own)' : ''),
    h(
      'dl',
      {},
      ...row('Source label', h('code', {}, record.type)),
      ...row('Result', record.successful ? 'Succeeded' : 'Failed: nothing changed on the network'),
      ...row('Operation', externalLink(`${horizonUrl}/operations/${record.id}`, record.id)),
      ...row('Parent transaction', externalLink(`${horizonUrl}/transactions/${record.transactionHash}`, record.transactionHash)),
      ...row('Ledger', String(ledgerOfOperation(record.id))),
      ...row('Closed', utc(record.createdAt)),
      ...row('Account', externalLink(`${EXPLORER}/account/${record.sourceAccount}`, record.sourceAccount)),
      ...contractRows(input),
    ),
    h('p', { class: 'provenance' }, input.provenance, ' ', externalLink(`${EXPLORER}/tx/${record.transactionHash}`, 'Open in Stellar Expert')),
    h('button', { type: 'button', click: () => input.onAdd(record) }, 'Add this step to my lesson'),
  ];
}
