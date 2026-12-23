/** Small element helpers. Text is only ever set as text, never parsed as HTML. */

import { rhythmSymbols, rhythmWords, type Rhythm } from '../core/rhythm.ts';

type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | boolean | ((event: Event) => void)> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === 'function') element.addEventListener(name, value);
    else if (value === true) element.setAttribute(name, '');
    else if (value !== false) element.setAttribute(name, value);
  }
  element.append(...children.filter((child): child is Node | string => Boolean(child)));
  return element;
}

/**
 * Mark a control unavailable without the `disabled` attribute, which would throw
 * keyboard focus back to the top of the page while the control is being used.
 */
export function setAvailable(control: HTMLElement, available: boolean): void {
  control.setAttribute('aria-disabled', String(!available));
}

export function isAvailable(control: HTMLElement): boolean {
  return control.getAttribute('aria-disabled') !== 'true';
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

/** The rhythm drawn as dots and bars, with the same thing in words for screen readers. */
export function rhythmMark(value: Rhythm): HTMLElement {
  const marks = rhythmSymbols(value)
    .split(' ')
    .map((mark) => h('span', { class: 'pulse' }, mark));
  return h(
    'span',
    { class: value.fallback ? 'rhythm fallback' : 'rhythm' },
    h('span', { 'aria-hidden': 'true', class: 'pulses' }, ...marks),
    h('span', { class: 'rhythm-words' }, rhythmWords(value)),
  );
}

export function utc(date: Date | string): string {
  const value = typeof date === 'string' ? new Date(date) : date;
  return Number.isNaN(value.getTime()) ? 'unknown time' : `${value.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

export function externalLink(href: string, label: string): HTMLAnchorElement {
  return h('a', { href, target: '_blank', rel: 'noreferrer' }, label);
}
