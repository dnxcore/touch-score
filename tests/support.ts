/** A Horizon that answers from responses recorded on Testnet. */

import { createHorizon, HORIZON_URL, type Horizon } from '../src/core/horizon.ts';
import type { ProjectLesson, ReferenceLesson } from '../src/core/lesson.ts';
import project from '../src/lessons/project.json' with { type: 'json' };
import publicExample from '../src/lessons/public-example.json' with { type: 'json' };
import responses from './fixtures/horizon.json' with { type: 'json' };

export type Responses = Record<string, unknown>;

export function copyResponses(): Responses {
  return structuredClone(responses) as Responses;
}

export function fakeHorizon(data: Responses = copyResponses()): Horizon {
  return createHorizon({
    fetchImpl: async (input) => {
      const path = String(input).slice(HORIZON_URL.length);
      const body = data[path];
      return body === undefined ? new Response('{}', { status: 404 }) : Response.json(body);
    },
  });
}

export function projectLesson(index = 0): ProjectLesson {
  const entry = structuredClone(project.lessons[index]!);
  return { kind: 'project', title: entry.title, sourceAccount: project.sourceAccount, steps: entry.steps };
}

export function exampleLesson(): ReferenceLesson {
  return { kind: 'public-example', ...structuredClone(publicExample) };
}
