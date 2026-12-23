/** Collect steps from any source into a lesson that can be shared as a link. */

import { describeOperation } from '../core/describe.ts';
import { MAX_LESSON_STEPS, type LessonStep } from '../core/lesson.ts';
import { encodeLesson, MAX_TITLE_LENGTH } from '../core/link.ts';
import type { OperationRecord } from '../core/records.ts';
import { h } from './dom.ts';

export interface Builder {
  add(records: readonly OperationRecord[]): void;
}

interface Item extends LessonStep {
  label: string;
}

export function createBuilder(root: HTMLElement, announce: (message: string) => void): Builder {
  const items: Item[] = [];
  let title = '';

  const list = h('ol', { class: 'builder-list' });
  const output = h('div', {});
  const titleInput = h('input', {
    type: 'text',
    id: 'lesson-title',
    maxlength: String(MAX_TITLE_LENGTH),
    autocomplete: 'off',
    input: (event) => {
      title = (event.target as HTMLInputElement).value;
      output.replaceChildren();
    },
  });

  root.replaceChildren(
    h('h2', { id: 'builder-heading' }, 'Your lesson'),
    h('p', {}, 'The link holds only public operation references. Whoever opens it reads each record from Testnet again.'),
    list,
    h('label', { for: 'lesson-title' }, 'Lesson title'),
    titleInput,
    h('button', { type: 'button', click: () => createLink() }, 'Create lesson link'),
    output,
  );

  function createLink(): void {
    if (items.length === 0) return;
    const url = new URL(location.href);
    url.hash = `#/shared/${encodeLesson(title || 'Untitled lesson', items)}`;
    const field = h('input', { type: 'text', readonly: true, value: url.href, 'aria-label': 'Lesson link' });
    output.replaceChildren(
      field,
      h('button', {
        type: 'button',
        click: () => {
          field.select();
          void navigator.clipboard?.writeText(url.href).then(
            () => announce('Lesson link copied.'),
            () => announce('Could not copy. The link is selected, so copy it by hand.'),
          );
        },
      }, 'Copy link'),
      h('a', { href: url.hash }, 'Open the lesson'),
    );
    announce('Lesson link ready.');
  }

  /** A short visible label, completed for screen readers with the step it acts on. */
  function control(label: string, item: Item, index: number, act: () => void, disabled = false): HTMLButtonElement {
    return h('button', { type: 'button', disabled, click: act }, label, h('span', { class: 'visually-hidden' }, ` step ${index + 1}, ${item.label}`));
  }

  /** Keep keyboard focus in the list after it is redrawn. */
  function focusStep(index: number): void {
    const item = list.children[Math.min(index, items.length - 1)];
    item?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }

  function move(index: number, by: number): void {
    const target = index + by;
    if (target < 0 || target >= items.length) return;
    const [item] = items.splice(index, 1);
    items.splice(target, 0, item as Item);
    draw();
    focusStep(target);
  }

  function draw(): void {
    output.replaceChildren();
    root.hidden = items.length === 0;
    list.replaceChildren(
      ...items.map((item, index) =>
        h(
          'li',
          {},
          h('span', {}, item.label),
          control('Earlier', item, index, () => move(index, -1), index === 0),
          control('Later', item, index, () => move(index, 1), index === items.length - 1),
          control('Remove', item, index, () => {
            items.splice(index, 1);
            draw();
            focusStep(index);
            announce('Step removed.');
          }),
        ),
      ),
    );
  }

  draw();

  return {
    add(records) {
      let added = 0;
      for (const record of records) {
        if (items.length >= MAX_LESSON_STEPS || items.some((item) => item.operationId === record.id)) continue;
        items.push({ operationId: record.id, transactionHash: record.transactionHash, type: record.type, label: describeOperation(record) });
        added += 1;
      }
      draw();
      announce(added === 0 ? `Nothing added. A lesson holds up to ${MAX_LESSON_STEPS} different steps.` : `Added ${added} to your lesson, now ${items.length} steps.`);
    },
  };
}
