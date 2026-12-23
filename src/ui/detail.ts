/** The selected step: what it is, how it sounds, and where to check it. */

import { decodeContractCall, type ContractEvent, type EventReading, type SavedEvents } from '../core/contract.ts';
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
  savedEvents(hash: string): SavedEvents | null;
  onAdd(record: OperationRecord): void;
}

function row(term: string, ...value: (Node | string)[]): HTMLElement[] {
  return [h('dt', {}, term), h('dd', {}, ...value)];
}

type Reading = EventReading | { status: 'recording' };

function names(events: ContractEvent[]): string {
  if (events.length === 0) return 'This transaction emitted no contract events.';
  return events.map((event) => event.name ?? 'unnamed event').join(', ');
}

/** Why the saved copy is being shown instead of a live read. */
const SAVED_BECAUSE: Record<Exclude<Reading['status'], 'read'>, string> = {
  expired: 'Stellar RPC no longer holds this transaction: it keeps about a week.',
  unavailable: 'Stellar RPC could not be reached.',
  recording: 'It is part of the recording.',
};

function showEvents(target: HTMLElement, reading: Reading, saved: SavedEvents | null): void {
  if (reading.status === 'read') {
    target.textContent = names(reading.events);
  } else if (saved) {
    target.dataset.source = 'saved';
    target.textContent = `${names(saved.events)} (saved copy from ${utc(saved.readAt)}, not read just now. ${SAVED_BECAUSE[reading.status]})`;
  } else if (reading.status === 'expired') {
    target.textContent = 'No longer available: Stellar RPC keeps about a week of transactions.';
  } else {
    target.textContent = reading.status === 'recording' ? 'Not part of the recording.' : 'Could not be read from Stellar RPC.';
  }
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
    showEvents(events, reading, input.savedEvents(record.transactionHash));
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
