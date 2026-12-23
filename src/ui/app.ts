/** Wires the page to the reader, the player and the sound. */

import { createAudioEngine } from '../audio/engine.ts';
import { firstChange, nextChange } from '../core/changes.ts';
import { readEvents, type EventReading } from '../core/contract.ts';
import { describeOperation, shortKey, typeName } from '../core/describe.ts';
import { createHorizon, SourceError } from '../core/horizon.ts';
import { verifyLesson, VerificationError, type Lesson } from '../core/lesson.ts';
import { decodeLesson, LinkError } from '../core/link.ts';
import { parseQuery, QueryError, runQuery, type Query } from '../core/lookup.ts';
import { createPlayer, type Playback, type PlayerState } from '../core/player.ts';
import type { OperationRecord } from '../core/records.ts';
import { rhythmFor, rhythmWords, schedule, soundKey, SUPPORTED_TYPES, FALLBACK_RHYTHM } from '../core/rhythm.ts';
import { RECORDED_AT, recordedSteps, savedEvents, SHIPPED_LESSONS } from '../lessons/index.ts';
import { createBuilder } from './builder.ts';
import { renderDetail } from './detail.ts';
import { byId, h, isAvailable, rhythmMark, setAvailable, utc } from './dom.ts';

type Source =
  | { state: 'unread' }
  | { state: 'loading' }
  | { state: 'fresh'; readAt: Date }
  | { state: 'recording' }
  | { state: 'unavailable'; reason: string }
  | { state: 'rejected'; reason: string };

interface View {
  heading: string;
  origin: string;
  /** Set for lessons (shipped or shared). */
  lesson: Lesson | null;
  /** Set for shipped lessons, which also have a dated recording. */
  lessonId: string | null;
  /** Set for lookups. */
  query: Query | null;
  records: OperationRecord[] | null;
  source: Source;
  note: string;
  pending: Promise<boolean> | null;
}

const DEFAULT_ROUTE = '#/lesson/first-change';

export function startApp(): void {
  const horizon = createHorizon();
  const engine = createAudioEngine();
  const events = new Map<string, Promise<EventReading>>();

  const elements = {
    main: byId('player'),
    heading: byId('source-heading'),
    origin: byId('source-origin'),
    status: byId('source-status'),
    note: byId('source-note'),
    lookup: byId<HTMLFormElement>('lookup'),
    query: byId<HTMLInputElement>('query'),
    queryError: byId('query-error'),
    stage: byId('stage'),
    steps: byId<HTMLOListElement>('steps'),
    detail: byId('detail'),
    challenge: byId('challenge'),
    play: byId<HTMLButtonElement>('play'),
    pause: byId<HTMLButtonElement>('pause'),
    replay: byId<HTMLButtonElement>('replay'),
    previous: byId<HTMLButtonElement>('previous'),
    next: byId<HTMLButtonElement>('next'),
    change: byId<HTMLButtonElement>('change'),
    quiz: byId<HTMLButtonElement>('quiz'),
    addAll: byId<HTMLButtonElement>('add-all'),
    mute: byId<HTMLInputElement>('mute'),
    speed: byId<HTMLSelectElement>('speed'),
    speak: byId<HTMLInputElement>('speak'),
    announcer: byId('announcer'),
    practice: byId('practice-list'),
  };

  let view: View = emptyView('', '');
  let readToken = 0;
  /** Bumped by every playback command, so a slow read cannot start playing after it. */
  let intent = 0;
  let challenge = false;
  let shownDetail = -1;

  const builder = createBuilder(byId('builder'), announce);

  const player = createPlayer({
    get length() {
      return view.records?.length ?? 0;
    },
    sound,
    gap: () => (elements.speak.checked ? 1400 : 700) / rate(),
    onChange: onPlayerChange,
    onStepEnd(index) {
      if (elements.speak.checked) announce(challenge ? `Step ${index + 1}.` : stepSentence(index));
    },
  });

  function emptyView(heading: string, origin: string): View {
    return { heading, origin, lesson: null, lessonId: null, query: null, records: null, source: { state: 'unread' }, note: '', pending: null };
  }

  function rate(): number {
    return Number(elements.speed.value) || 1;
  }

  function announce(message: string): void {
    // Clearing first makes screen readers repeat an identical message.
    elements.announcer.textContent = '';
    requestAnimationFrame(() => {
      elements.announcer.textContent = message;
    });
  }

  function stepSentence(index: number): string {
    const record = view.records?.[index];
    if (!record) return '';
    return `Step ${index + 1} of ${view.records?.length}: ${describeOperation(record)}. Rhythm: ${rhythmWords(rhythmFor(record.type))}.`;
  }

  function sound(index: number): Playback {
    const record = view.records?.[index] as OperationRecord;
    const rhythm = rhythmFor(record.type);
    const playback = engine.play(rhythm, { rate: rate(), muted: elements.mute.checked });
    const button = elements.steps.children[index]?.querySelector('button');
    const pulses = [...(button?.querySelectorAll<HTMLElement>('.pulse') ?? [])];
    schedule(rhythm, rate()).tones.forEach((tone, position) => {
      const pulse = pulses[position];
      if (pulse) pulse.style.animation = `lit ${tone.duration}s ${tone.start}s`;
    });
    button?.classList.add('sounding');
    const clear = (): void => {
      button?.classList.remove('sounding');
      for (const pulse of pulses) pulse.style.animation = '';
    };
    void playback.done.then(clear);
    return {
      done: playback.done,
      stop() {
        clear();
        playback.stop();
      },
    };
  }

  // Reading

  async function read(target: View): Promise<boolean> {
    const token = ++readToken;
    target.source = { state: 'loading' };
    target.records = null;
    render();
    const current = () => token === readToken && target === view;
    try {
      let records: OperationRecord[];
      if (target.lesson) {
        records = await verifyLesson(horizon, target.lesson);
      } else {
        const result = await runQuery(horizon, target.query as Query);
        if (!current()) return false;
        records = result.records;
        target.note = result.note;
      }
      if (!current()) return false;
      target.records = records;
      target.source = { state: 'fresh', readAt: new Date() };
      render();
      return records.length > 0;
    } catch (error) {
      if (!current()) return false;
      if (error instanceof VerificationError) target.source = { state: 'rejected', reason: error.message };
      else if (error instanceof SourceError) target.source = { state: 'unavailable', reason: error.message };
      else target.source = { state: 'unavailable', reason: 'Something unexpected went wrong while reading.' };
      render();
      announce(statusText(target));
      return false;
    }
  }

  /** Read once even if several commands ask at the same time. */
  function ensureRead(target: View): Promise<boolean> {
    target.pending ??= read(target).finally(() => {
      target.pending = null;
    });
    return target.pending;
  }

  function openRecording(): void {
    const records = view.lessonId ? recordedSteps(view.lessonId) : null;
    if (!records) return;
    readToken += 1;
    intent += 1;
    player.stop();
    view.records = records;
    view.source = { state: 'recording' };
    view.pending = null;
    render();
    announce(statusText(view));
    elements.play.focus();
  }

  // Commands

  /** Returns false when the records could not be read, so nothing will sound. */
  async function play(): Promise<boolean> {
    const mine = ++intent;
    const { status } = player.state;
    if (status === 'playing') return true;
    // A lesson is read and checked again every time it is played from the start.
    const resuming = status === 'paused';
    const reread = view.records === null || (view.lesson !== null && view.source.state !== 'recording' && !resuming);
    if (reread) {
      const target = view;
      const startAt = resuming ? player.state.index : 0;
      if (!(await ensureRead(target))) return false;
      // A later command, or another page, has taken over.
      if (mine !== intent || target !== view) return true;
      player.select(startAt);
    }
    player.play();
    return true;
  }

  async function replay(index: number): Promise<void> {
    const mine = ++intent;
    if (view.records === null) {
      const target = view;
      if (!(await ensureRead(target)) || mine !== intent || target !== view) return;
    }
    player.replay(index);
  }

  function pause(): void {
    intent += 1;
    player.pause();
  }

  async function findChange(): Promise<void> {
    const mine = ++intent;
    if (view.records === null) {
      const target = view;
      if (!(await ensureRead(target)) || mine !== intent || target !== view) return;
    }
    const types = (view.records ?? []).map((record) => record.type);
    // The next change after the selected step, wrapping round to the first.
    const found = nextChange(types, player.state.index) ?? firstChange(types);
    if (found === null) {
      announce('No change: every step is the same kind of action.');
      return;
    }
    player.replay(found);
    elements.steps.children[found]?.querySelector('button')?.focus();
    if (!elements.speak.checked) announce(`${stepSentence(found)} Before it: ${typeName(types[found - 1] as string)}.`);
  }

  // Listen and answer

  async function startChallenge(): Promise<void> {
    intent += 1;
    player.stop();
    challenge = true;
    render();
    elements.challenge.replaceChildren(h('p', {}, 'Listen. The names are hidden until you answer.'));
    const target = view;
    if (!(await play()) && target === view) endChallenge();
  }

  function endChallenge(): void {
    challenge = false;
    elements.challenge.replaceChildren();
    render();
  }

  function askQuestion(): void {
    const records = view.records;
    if (!records) return;
    const keys = records.map((record) => soundKey(record.type));
    const correct = firstChange(keys);
    const options = records.slice(1).map((_, offset) => ({ value: String(offset + 1), label: `Step ${offset + 2}` }));
    options.push({ value: 'none', label: 'None: they all sound alike' });
    const result = h('p', { role: 'status', class: 'result', tabindex: '-1' });
    const form = h(
      'form',
      {
        submit: (event) => {
          event.preventDefault();
          const choice = new FormData(event.target as HTMLFormElement).get('answer');
          if (choice === null) return;
          const right = choice === (correct === null ? 'none' : String(correct));
          const explanation =
            correct === null
              ? 'Every step sounds the same.'
              : `Step ${correct + 1} is the first to sound different: ${describeOperation(records[correct] as OperationRecord)} (${rhythmWords(rhythmFor((records[correct] as OperationRecord).type))}).`;
          challenge = false;
          render();
          result.textContent = `${right ? 'Correct.' : 'Not quite.'} ${explanation}`;
          form.querySelector('button')?.setAttribute('disabled', '');
          result.focus();
        },
      },
      h(
        'fieldset',
        {},
        h('legend', {}, 'Which step is the first to sound different from step 1?'),
        ...options.map((option) => h('label', {}, h('input', { type: 'radio', name: 'answer', value: option.value, required: true }), option.label)),
      ),
      h('button', { type: 'submit' }, 'Check my answer'),
    );
    elements.challenge.replaceChildren(form, result, h('button', { type: 'button', click: endChallenge }, 'Close'));
    form.querySelector('input')?.focus();
  }

  // Drawing

  function statusText(target: View): string {
    const source = target.source;
    switch (source.state) {
      case 'unread':
        return 'Not read yet. Press Play to read the records from Stellar Testnet.';
      case 'loading':
        return 'Reading from Stellar Testnet…';
      case 'fresh': {
        const checked = target.lesson ? ' Every step matched the lesson.' : '';
        return `Fresh read from Testnet Horizon at ${utc(source.readAt)}.${checked}`;
      }
      case 'recording':
        return `Recording made ${utc(RECORDED_AT)}. Nothing was read from the network just now.`;
      case 'unavailable':
        return `Source unavailable. ${source.reason}`;
      case 'rejected':
        return `Check failed, so nothing is played. ${source.reason}`;
    }
  }

  function renderStatus(): void {
    const { state } = view.source;
    elements.status.dataset.state = state;
    const actions: HTMLElement[] = [];
    if (state !== 'loading' && state !== 'unread') {
      actions.push(
        h('button', {
          type: 'button',
          click: () => {
            intent += 1;
            player.stop();
            view.pending = null;
            void ensureRead(view);
          },
        }, 'Read again'),
      );
    }
    if (view.lessonId && state !== 'recording') {
      actions.push(h('button', { type: 'button', click: openRecording }, 'Open the dated recording'));
    }
    elements.status.replaceChildren(h('p', {}, statusText(view)), ...actions);
  }

  function stepButton(index: number): HTMLButtonElement {
    const record = view.records?.[index];
    const hidden = challenge || !record;
    const label = hidden ? `Step ${index + 1}` : `${index + 1}. ${describeOperation(record)}`;
    const button = h(
      'button',
      {
        type: 'button',
        class: 'step',
        tabindex: index === 0 ? '0' : '-1',
        click: () => void replay(index),
        keydown: (event) => {
          const key = (event as KeyboardEvent).key;
          const by = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
          if (by === 0) return;
          event.preventDefault();
          const target = elements.steps.children[index + by]?.querySelector('button');
          if (!target) return;
          target.focus();
          void replay(index + by);
        },
      },
      h('span', { class: 'step-label' }, label),
      // While the names are hidden, the pattern is drawn only as it sounds.
      record ? rhythmMark(rhythmFor(record.type)) : h('span', { class: 'unread' }, 'not read yet'),
      record && !hidden ? h('span', { class: 'step-meta' }, `by ${shortKey(record.sourceAccount)}`) : null,
    );
    if (challenge) button.querySelector('.rhythm')?.classList.add('concealed');
    if (challenge) button.querySelector('.rhythm-words')?.remove();
    return button;
  }

  function renderSteps(): void {
    const count = view.records?.length ?? view.lesson?.steps.length ?? 0;
    const focused = [...elements.steps.children].findIndex((item) => item.contains(document.activeElement));
    elements.steps.replaceChildren(...Array.from({ length: count }, (_, index) => h('li', {}, stepButton(index))));
    if (focused >= 0) elements.steps.children[focused]?.querySelector('button')?.focus();
  }

  function renderSelection(state: PlayerState): void {
    [...elements.steps.children].forEach((item, index) => {
      const button = item.querySelector('button');
      if (!button) return;
      const selected = index === state.index && view.records !== null;
      if (selected) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
      button.tabIndex = index === state.index ? 0 : -1;
    });
    elements.play.textContent = state.status === 'paused' ? 'Resume' : 'Play';
    setAvailable(elements.pause, state.status === 'playing');
    setAvailable(elements.previous, Boolean(view.records) && state.index > 0);
    setAvailable(elements.next, Boolean(view.records) && state.index < (view.records?.length ?? 0) - 1);

    const record = view.records?.[state.index];
    if (!record || challenge) {
      elements.detail.replaceChildren();
      shownDetail = -1;
      return;
    }
    // Rebuild only when the step changes, so links keep focus while audio plays.
    if (shownDetail === state.index && elements.detail.childElementCount > 0) return;
    shownDetail = state.index;
    elements.detail.replaceChildren(
      ...renderDetail({
        record,
        index: state.index,
        total: view.records?.length ?? 0,
        horizonUrl: horizon.baseUrl,
        provenance:
          view.source.state === 'fresh'
            ? `Read from Testnet Horizon at ${utc(view.source.readAt)}.`
            : `From the recording made ${utc(RECORDED_AT)}, not read just now.`,
        readEvents(hash) {
          // A recording is shown as it was; nothing is fetched to fill it out.
          if (view.source.state === 'recording') return Promise.resolve({ status: 'recording' as const });
          let reading = events.get(hash);
          if (!reading) {
            reading = readEvents(hash);
            events.set(hash, reading);
            void reading.then((result) => {
              if (result.status === 'unavailable') events.delete(hash);
            });
          }
          return reading;
        },
        savedEvents,
        onAdd: (added) => builder.add([added]),
      }),
    );
  }

  function onPlayerChange(state: PlayerState): void {
    renderSelection(state);
    if (challenge && state.status === 'finished') askQuestion();
  }

  function render(): void {
    elements.heading.textContent = view.heading;
    elements.origin.textContent = view.origin;
    elements.note.textContent = view.note;
    const hasPlayer = view.lesson !== null || view.query !== null;
    elements.stage.hidden = !hasPlayer;
    elements.status.hidden = !hasPlayer;
    if (hasPlayer) renderStatus();
    if (view.records && view.records.length === 0) elements.note.textContent = 'No successful operations were found.';
    renderSteps();
    const count = view.records?.length ?? view.lesson?.steps.length ?? 0;
    setAvailable(elements.play, hasPlayer && view.source.state !== 'loading');
    setAvailable(elements.replay, count > 0);
    setAvailable(elements.change, count >= 2 && !challenge);
    setAvailable(elements.quiz, count >= 2 && !challenge);
    setAvailable(elements.addAll, Boolean(view.records?.length) && !challenge);
    shownDetail = -1;
    renderSelection(player.state);
  }

  // Routing

  function viewFor(route: string): View {
    const [, section = '', argument = ''] = /^#\/([a-z]+)\/?(.*)$/.exec(route) ?? [];
    if (section === 'look') {
      const lookup = emptyView('Look up your own', 'Any Testnet transaction, account, ledger or operation.');
      if (!argument) return lookup;
      try {
        lookup.query = parseQuery(decodeURIComponent(argument));
        lookup.origin = `Your lookup: ${lookup.query.kind} ${shortKey(lookup.query.value)}. This project did not necessarily write these records.`;
      } catch (error) {
        lookup.note = error instanceof QueryError ? error.message : 'That address could not be read.';
      }
      return lookup;
    }
    if (section === 'shared') {
      try {
        const lesson = decodeLesson(argument);
        return { ...emptyView(lesson.title, 'Shared lesson. Its title and choice of steps come from whoever made the link.'), lesson };
      } catch (error) {
        const broken = emptyView('Shared lesson', '');
        broken.note = error instanceof LinkError ? error.message : 'This lesson link could not be read.';
        return broken;
      }
    }
    const shipped = SHIPPED_LESSONS.find((entry) => entry.id === argument) ?? (SHIPPED_LESSONS[0] as (typeof SHIPPED_LESSONS)[number]);
    const origin =
      shipped.lesson.kind === 'project'
        ? `Project-authored lesson: written to Testnet by this project from account ${shortKey(shipped.lesson.sourceAccount)}. The claim is checked each time you play.`
        : 'Public ledger example: these records exist on Testnet and were not made by this project.';
    return { ...emptyView(shipped.lesson.title, origin), lesson: shipped.lesson, lessonId: shipped.id };
  }

  function navigate(moveFocus: boolean): void {
    const route = location.hash || DEFAULT_ROUTE;
    if (!route.startsWith('#/')) return; // in-page anchors such as the skip link
    readToken += 1;
    intent += 1;
    player.stop();
    challenge = false;
    elements.challenge.replaceChildren();
    view = viewFor(route);
    elements.lookup.hidden = !route.startsWith('#/look');
    elements.queryError.textContent = '';
    if (view.query) elements.query.value = view.query.value;
    for (const link of document.querySelectorAll<HTMLAnchorElement>('nav a')) {
      const current = route.startsWith(link.getAttribute('href') as string);
      if (current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    render();
    if (moveFocus) elements.heading.focus();
    if (view.query) void ensureRead(view);
  }

  // Wiring

  /** A click or key runs a command only while its control is available. */
  function command(control: HTMLButtonElement, run: () => unknown): () => void {
    const guarded = (): void => {
      if (isAvailable(control)) run();
    };
    control.addEventListener('click', guarded);
    return guarded;
  }

  const playCommand = command(elements.play, () => void play());
  const pauseCommand = command(elements.pause, pause);
  const replayCommand = command(elements.replay, () => void replay(player.state.index));
  const previousCommand = command(elements.previous, () => void replay(player.state.index - 1));
  const nextCommand = command(elements.next, () => void replay(player.state.index + 1));
  const changeCommand = command(elements.change, () => void findChange());
  command(elements.quiz, () => void startChallenge());
  command(elements.addAll, () => builder.add(view.records ?? []));

  elements.lookup.addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      const query = parseQuery(elements.query.value);
      const route = `#/look/${encodeURIComponent(query.value)}`;
      if (location.hash === route) navigate(false);
      else location.hash = route;
    } catch (error) {
      elements.queryError.textContent = error instanceof QueryError ? error.message : 'That could not be read.';
      elements.query.focus();
    }
  });

  // Single-letter keys act only while focus is inside the player, so they never
  // collide with screen reader or browser keys elsewhere on the page.
  elements.stage.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.matches('input[type="text"], select, textarea')) return;
    const commands: Record<string, () => void> = {
      p: () => (player.state.status === 'playing' ? pauseCommand() : playCommand()),
      r: replayCommand,
      n: nextCommand,
      b: previousCommand,
      c: changeCommand,
      m: () => {
        elements.mute.checked = !elements.mute.checked;
        announce(elements.mute.checked ? 'Sound muted.' : 'Sound on.');
      },
    };
    const run = commands[event.key.toLowerCase()];
    if (!run) return;
    event.preventDefault();
    run();
  });

  elements.practice.replaceChildren(
    ...[...SUPPORTED_TYPES, null].map((type) => {
      const rhythm = type ? rhythmFor(type) : FALLBACK_RHYTHM;
      const name = type ? typeName(type) : 'Any other type';
      return h(
        'li',
        {},
        h(
          'button',
          { type: 'button', click: () => void engine.play(rhythm, { rate: rate(), muted: elements.mute.checked }) },
          'Hear',
          h('span', { class: 'visually-hidden' }, ` ${name}: ${rhythmWords(rhythm)}`),
        ),
        h('span', { class: 'practice-name' }, name),
        rhythmMark(rhythm),
      );
    }),
  );

  if (!engine.available) {
    elements.mute.checked = true;
    elements.mute.disabled = true;
    announce('This browser has no audio output. Steps are still shown and announced.');
  }

  window.addEventListener('hashchange', () => navigate(true));
  navigate(false);
}
