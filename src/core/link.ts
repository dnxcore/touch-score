/**
 * A shared lesson lives entirely in the link's fragment, so there is no server
 * and nothing is uploaded. Everything read back from a link is checked.
 */

import { MAX_LESSON_STEPS, type LessonStep, type ReferenceLesson } from './lesson.ts';
import { HASH_PATTERN, OPERATION_ID_PATTERN } from './records.ts';

export const MAX_TITLE_LENGTH = 80;
const MAX_ENCODED_LENGTH = 6000;

export class LinkError extends Error {
  override name = 'LinkError';
}

export function cleanTitle(title: string): string {
  // Strip control and direction-override characters so a title cannot disguise the page text.
  return title.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, MAX_TITLE_LENGTH);
}

export function encodeLesson(title: string, steps: readonly LessonStep[]): string {
  const data = {
    v: 1,
    t: cleanTitle(title),
    s: steps.map((step) => [step.operationId, step.transactionHash, step.type]),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decodeLesson(encoded: string): ReferenceLesson {
  const broken = new LinkError('This lesson link is damaged or incomplete.');
  if (encoded.length > MAX_ENCODED_LENGTH) throw broken;
  let data: unknown;
  try {
    const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'));
    data = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))));
  } catch {
    throw broken;
  }
  const { v, t, s } = (data ?? {}) as { v?: unknown; t?: unknown; s?: unknown };
  if (v !== 1 || typeof t !== 'string' || !Array.isArray(s) || s.length === 0 || s.length > MAX_LESSON_STEPS) throw broken;
  const steps = s.map((entry): LessonStep => {
    if (!Array.isArray(entry) || entry.length !== 3) throw broken;
    const [operationId, transactionHash, type] = entry as unknown[];
    if (
      typeof operationId !== 'string' ||
      typeof transactionHash !== 'string' ||
      typeof type !== 'string' ||
      !OPERATION_ID_PATTERN.test(operationId) ||
      !HASH_PATTERN.test(transactionHash) ||
      !/^[a-z0-9_]{1,64}$/.test(type)
    ) {
      throw broken;
    }
    return { operationId, transactionHash, type };
  });
  return { kind: 'shared', title: cleanTitle(t) || 'Untitled lesson', steps };
}
