/**
 * Check every shipped lesson against live Stellar Testnet, using the same code
 * the app runs on Play. Read-only: it needs no key and sends nothing.
 */

import { decodeContractCall, readEvents } from '../src/core/contract.ts';
import { createHorizon } from '../src/core/horizon.ts';
import { verifyLesson, type Lesson } from '../src/core/lesson.ts';
import project from '../src/lessons/project.json' with { type: 'json' };
import publicExample from '../src/lessons/public-example.json' with { type: 'json' };

const horizon = createHorizon();
const lessons: Lesson[] = [
  ...project.lessons.map((entry): Lesson => ({ kind: 'project', title: entry.title, sourceAccount: project.sourceAccount, steps: entry.steps })),
  { kind: 'public-example', ...publicExample },
];

let failed = false;
for (const lesson of lessons) {
  try {
    const records = await verifyLesson(horizon, lesson);
    console.log(`ok   ${lesson.title}`);
    for (const record of records) {
      const call = decodeContractCall(record);
      const events = call ? await readEvents(record.transactionHash) : null;
      const eventText =
        events === null ? '' : events.status === 'read' ? ` events: ${events.events.map((event) => event.name).join(', ')}` : ` events: ${events.status}`;
      console.log(`       ${record.type.padEnd(22)} ${horizon.baseUrl}/transactions/${record.transactionHash}${eventText}`);
    }
  } catch (error) {
    failed = true;
    console.error(`FAIL ${lesson.title}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (failed) {
  console.error('\nIf Testnet was reset, write new lessons with: npm run author-lesson -- --force');
  process.exit(1);
}
