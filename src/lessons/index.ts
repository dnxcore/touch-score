/** The lessons shipped with the app, and the dated copy kept for when Horizon is down. */

import type { SavedEvents } from '../core/contract.ts';
import type { Lesson } from '../core/lesson.ts';
import type { OperationRecord } from '../core/records.ts';
import project from './project.json';
import publicExample from './public-example.json';
import recording from './recording.json';

export interface ShippedLesson {
  id: string;
  lesson: Lesson;
}

export const SHIPPED_LESSONS: ShippedLesson[] = [
  ...project.lessons.map((entry) => ({
    id: entry.id,
    lesson: { kind: 'project' as const, title: entry.title, sourceAccount: project.sourceAccount, steps: entry.steps },
  })),
  { id: 'public-example', lesson: { kind: 'public-example' as const, ...publicExample } },
];

export const RECORDED_AT: string = recording.recordedAt;

/** A copy made when the lessons were authored. It is only ever shown labelled as a recording. */
export function recordedSteps(lessonId: string): OperationRecord[] | null {
  const lessons = recording.lessons as Record<string, OperationRecord[]>;
  return lessons[lessonId] ?? null;
}

/** Contract events copied when the lessons were authored, by transaction hash. */
export function savedEvents(transactionHash: string): SavedEvents | null {
  const events = recording.events as Record<string, SavedEvents>;
  return events[transactionHash] ?? null;
}
