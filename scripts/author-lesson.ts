/**
 * Write the project's lessons to Stellar Testnet and record their references.
 *
 * Creates (once) a throwaway Testnet account funded by the free faucet, submits
 * two `manage_data` transactions, one `bump_sequence` and one contract call from
 * it, then reads everything back and checks it the same way the app does.
 *
 * The secret key stays in keys/, which git ignores. Run it again after a Testnet
 * reset: `npm run author-lesson -- --force`.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  Asset,
  BASE_FEE,
  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  type Transaction,
  type xdr,
} from '@stellar/stellar-sdk';
import { readEvents, RPC_URL, type SavedEvents } from '../src/core/contract.ts';
import { createHorizon, HORIZON_URL } from '../src/core/horizon.ts';
import { verifyLesson, type AuthoredStep, type ProjectLesson } from '../src/core/lesson.ts';
import type { OperationRecord } from '../src/core/records.ts';

const KEY_FILE = new URL('../keys/lesson-account.secret', import.meta.url);
const LESSON_FILE = new URL('../src/lessons/project.json', import.meta.url);
const RECORDING_FILE = new URL('../src/lessons/recording.json', import.meta.url);

const horizonServer = new Horizon.Server(HORIZON_URL);
const rpcServer = new rpc.Server(RPC_URL);

function loadKey(): Keypair {
  if (existsSync(KEY_FILE)) return Keypair.fromSecret(readFileSync(KEY_FILE, 'utf8').trim());
  const key = Keypair.random();
  mkdirSync(new URL('.', KEY_FILE), { recursive: true });
  writeFileSync(KEY_FILE, `${key.secret()}\n`, { mode: 0o600 });
  return key;
}

async function ensureFunded(publicKey: string): Promise<void> {
  try {
    await horizonServer.loadAccount(publicKey);
  } catch {
    const response = await fetch(`https://friendbot.stellar.org?addr=${publicKey}`);
    if (!response.ok) throw new Error(`Faucet refused (status ${response.status}).`);
  }
}

async function build(key: Keypair, operation: xdr.Operation): Promise<Transaction> {
  const account = await horizonServer.loadAccount(key.publicKey());
  return new TransactionBuilder(account, { fee: (Number(BASE_FEE) * 10).toString(), networkPassphrase: Networks.TESTNET })
    .addOperation(operation)
    .setTimeout(60)
    .build();
}

interface Submitted {
  transactionHash: string;
  ledger: number;
}

async function submitClassic(key: Keypair, operation: xdr.Operation): Promise<Submitted> {
  const transaction = await build(key, operation);
  transaction.sign(key);
  const result = await horizonServer.submitTransaction(transaction);
  return { transactionHash: result.hash, ledger: result.ledger };
}

async function submitContractCall(key: Keypair): Promise<Submitted> {
  // Move one stroop of Testnet XLM from the account to itself through the XLM asset contract,
  // which emits a `transfer` event.
  const xlm = new Contract(Asset.native().contractId(Networks.TESTNET));
  const self = nativeToScVal(key.publicKey(), { type: 'address' });
  const draft = await build(key, xlm.call('transfer', self, self, nativeToScVal(1n, { type: 'i128' })));
  const prepared = await rpcServer.prepareTransaction(draft);
  prepared.sign(key);
  const sent = await rpcServer.sendTransaction(prepared);
  if (sent.status === 'ERROR') throw new Error('The network refused the contract call.');
  const final = await rpcServer.pollTransaction(sent.hash, { attempts: 30, sleepStrategy: () => 1000 });
  if (final.status !== 'SUCCESS') throw new Error(`Contract call ended as ${final.status}.`);
  return { transactionHash: sent.hash, ledger: final.ledger };
}

async function authoredStep(submitted: Submitted): Promise<AuthoredStep> {
  const reader = createHorizon();
  // Horizon can trail the network by a few seconds.
  for (let attempt = 0; ; attempt += 1) {
    try {
      const [transaction, page] = await Promise.all([
        reader.transaction(submitted.transactionHash),
        reader.transactionOperations(submitted.transactionHash),
      ]);
      const operation = page.records[0];
      if (!operation) throw new Error('No operation yet.');
      return {
        operationId: operation.id,
        transactionHash: transaction.hash,
        type: operation.type,
        ledger: transaction.ledger,
        sequence: transaction.sequence.toString(),
      };
    } catch (error) {
      if (attempt >= 20) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
}

async function main(): Promise<void> {
  if (existsSync(LESSON_FILE) && !process.argv.includes('--force')) {
    console.log('src/lessons/project.json already exists. Pass --force to write new lessons.');
    return;
  }
  const key = loadKey();
  console.log(`Lesson account: ${key.publicKey()}`);
  await ensureFunded(key.publicKey());

  const submitted: Submitted[] = [];
  for (const value of ['synthetic lesson value one', 'synthetic lesson value two']) {
    submitted.push(await submitClassic(key, Operation.manageData({ name: 'touch-score-lesson', value })));
  }
  const account = await horizonServer.loadAccount(key.publicKey());
  const bumpTo = (BigInt(account.sequenceNumber()) + 1000n).toString();
  submitted.push(await submitClassic(key, Operation.bumpSequence({ bumpTo })));
  submitted.push(await submitContractCall(key));

  const [first, second, bump, call] = (await Promise.all(submitted.map(authoredStep))) as [
    AuthoredStep,
    AuthoredStep,
    AuthoredStep,
    AuthoredStep,
  ];

  const lessons = [
    { id: 'first-change', title: 'Lesson 1: two alike, then a change', steps: [first, second, bump] },
    { id: 'contract-call', title: 'Lesson 2: a contract call arrives', steps: [first, second, call] },
  ];

  const reader = createHorizon();
  const recorded: Record<string, OperationRecord[]> = {};
  for (const { id, title, steps } of lessons) {
    const lesson: ProjectLesson = { kind: 'project', title, sourceAccount: key.publicKey(), steps };
    recorded[id] = await verifyLesson(reader, lesson);
    console.log(`Verified "${title}"`);
    for (const step of steps) console.log(`  ${step.type.padEnd(22)} ${step.transactionHash}`);
  }

  // RPC drops transactions after about a week, so keep a dated copy of the events.
  const events: Record<string, SavedEvents> = {};
  const reading = await readEvents(call.transactionHash);
  if (reading.status !== 'read') throw new Error(`Could not read the contract events (${reading.status}).`);
  events[call.transactionHash] = { readAt: new Date().toISOString(), events: reading.events };

  const now = new Date().toISOString();
  mkdirSync(new URL('.', LESSON_FILE), { recursive: true });
  writeFileSync(LESSON_FILE, `${JSON.stringify({ authoredAt: now, sourceAccount: key.publicKey(), lessons }, null, 2)}\n`);
  writeFileSync(RECORDING_FILE, `${JSON.stringify({ recordedAt: now, lessons: recorded, events }, null, 2)}\n`);
}

await main();
