/** Read-only Stellar Testnet access over Horizon's HTTP API. */

import {
  MalformedRecordError,
  parseOperation,
  parsePage,
  parseTransaction,
  type OperationRecord,
  type TransactionRecord,
} from './records.ts';

export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
export const HORIZON_URL = 'https://horizon-testnet.stellar.org';

export type SourceFailure = 'not-found' | 'unavailable' | 'rate-limited' | 'malformed' | 'wrong-network';

export class SourceError extends Error {
  override name = 'SourceError';
  readonly kind: SourceFailure;

  constructor(kind: SourceFailure, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface Page {
  records: OperationRecord[];
  /** True when Horizon holds more records than were requested. */
  truncated: boolean;
}

export interface Horizon {
  readonly baseUrl: string;
  /** Throws unless the server says it serves Stellar Testnet. */
  assertTestnet(): Promise<void>;
  operation(id: string): Promise<OperationRecord>;
  transaction(hash: string): Promise<TransactionRecord>;
  transactionOperations(hash: string): Promise<Page>;
  /** Most recent operations of an account, returned oldest first. */
  accountOperations(account: string, limit: number): Promise<Page>;
  /** First operations of a ledger, in order. */
  ledgerOperations(ledger: number, limit: number): Promise<Page>;
}

export interface HorizonOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function createHorizon(options: HorizonOptions = {}): Horizon {
  const baseUrl = options.baseUrl ?? HORIZON_URL;
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? 15_000;
  let network: Promise<void> | null = null;

  async function get(path: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new SourceError('unavailable', 'Horizon could not be reached.');
    }
    if (response.status === 404 || response.status === 410) {
      throw new SourceError('not-found', 'Horizon has no such record on Testnet.');
    }
    if (response.status === 429) {
      throw new SourceError('rate-limited', 'Horizon is limiting requests. Try again shortly.');
    }
    if (!response.ok) {
      throw new SourceError('unavailable', `Horizon answered with status ${response.status}.`);
    }
    try {
      return await response.json();
    } catch {
      throw new SourceError('malformed', 'Horizon returned something that is not JSON.');
    }
  }

  function parsed<T>(parse: () => T): T {
    try {
      return parse();
    } catch (error) {
      if (error instanceof MalformedRecordError) {
        throw new SourceError('malformed', `Unexpected record from Horizon: ${error.message}.`);
      }
      throw error;
    }
  }

  async function page(path: string, limit: number): Promise<Page> {
    // Ask for one extra record to learn whether anything was left out.
    const json = await get(`${path}&limit=${limit + 1}`);
    const records = parsed(() => parsePage(json).map(parseOperation));
    return { records: records.slice(0, limit), truncated: records.length > limit };
  }

  return {
    baseUrl,
    assertTestnet() {
      network ??= get('/')
        .then((root) => {
          const passphrase = (root as { network_passphrase?: unknown }).network_passphrase;
          if (passphrase !== TESTNET_PASSPHRASE) {
            throw new SourceError('wrong-network', 'This server is not Stellar Testnet.');
          }
        })
        .catch((error: unknown) => {
          network = null; // allow a later retry
          throw error;
        });
      return network;
    },
    async operation(id) {
      const json = await get(`/operations/${encodeURIComponent(id)}`);
      return parsed(() => parseOperation(json));
    },
    async transaction(hash) {
      const json = await get(`/transactions/${encodeURIComponent(hash)}`);
      return parsed(() => parseTransaction(json));
    },
    transactionOperations(hash) {
      return page(`/transactions/${encodeURIComponent(hash)}/operations?order=asc`, 100);
    },
    async accountOperations(account, limit) {
      const result = await page(`/accounts/${encodeURIComponent(account)}/operations?order=desc`, limit);
      return { records: result.records.reverse(), truncated: result.truncated };
    },
    ledgerOperations(ledger, limit) {
      return page(`/ledgers/${ledger}/operations?order=asc`, limit);
    },
  };
}
