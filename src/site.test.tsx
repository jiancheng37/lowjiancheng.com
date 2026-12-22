/* what a visitor can count on, with the 3D scene swapped for one that lands every move at once */
import React from 'react';
import fs from 'fs';
import path from 'path';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { applyContent, DEFAULTS } from './piano/liveContent';

let mockNoWebGL = false;
jest.mock('./piano/scene', () => ({
  PART_IDS: ['about', 'name', 'work', 'thoughts', 'off', 'socials'],
  createPianoScene: () => {
    if (mockNoWebGL) throw new Error('Error creating WebGL context.');
    const landing: Record<string, unknown> = {
      flyTo: (_: unknown, done?: () => void) => done?.(),
      openSheet: (done: () => void) => done(),
      closeSheet: (done?: () => void) => done?.(),
      flyIntoLens: (done: () => void) => done(),
      pick: () => ({ part: null, midi: null, camera: false, book: false, dandelion: false, pig: false }),
    };
    return new Proxy(landing, { get: (t, k: string) => t[k] ?? (() => undefined) });
  },
}));

const PAGE = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const ARTICLE = DEFAULTS.thoughts.find((t) => !t.soon && !t.hidden)!;
const ARTICLE_AT = '#thoughts/tier-listing-swe-interview-types';

const arrive = (hash = '') => {
  window.history.pushState(null, '', `/${hash}`);
  document.body.innerHTML = PAGE.slice(PAGE.indexOf('<body>') + 6, PAGE.indexOf('</body>'));
  return render(<App />, { container: document.getElementById('root')! });
};
const label = (name: RegExp) => screen.getByRole('button', { name });
const heading = (name: string) => screen.findByRole('heading', { name });
const closed = () => waitFor(() => expect(document.querySelector('.read-title')).toBeNull());
const press = (init: KeyboardEventInit) => !fireEvent.keyDown(document.activeElement ?? document.body, init); // true if swallowed

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});
beforeEach(() => {
  mockNoWebGL = false;
});
afterEach(() => {
  cleanup();
  document.documentElement.className = '';
  act(() => applyContent(DEFAULTS));
});

test('without WebGL the visitor gets the text version, thoughts included', () => {
  mockNoWebGL = true;
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  arrive();
  quiet.mockRestore();
  expect(document.documentElement.classList.contains('is-text-only')).toBe(true);
  expect(document.getElementById(ARTICLE_AT.slice(1))?.textContent).toContain('it’s kind of insane how broad swe interviews are');
  document.querySelectorAll('main a').forEach((a) => expect(a.getAttribute('tabindex')).toBeNull());
});

test('with WebGL the text version stays out of sight', () => {
  arrive();
  expect(document.documentElement.classList.contains('is-text-only')).toBe(false);
});

test('a malformed thought link still opens the thoughts', async () => {
  arrive('#thoughts/%E0%A4%A');
  expect(await heading('thoughts.')).toBeTruthy();
});

test('browser shortcuts are left to the browser; the plain keys still move the piano', () => {
  arrive();
  expect(press({ key: '=', metaKey: true })).toBe(false);
  expect(press({ key: '-', ctrlKey: true })).toBe(false);
  expect(press({ key: 'ArrowLeft', altKey: true })).toBe(false);
  expect(press({ key: '=' })).toBe(true);
  expect(press({ key: 'ArrowLeft' })).toBe(true);
});

test('arrows are left to scroll the words once a section is open', async () => {
  arrive('#about');
  await heading('about me.');
  expect(press({ key: 'ArrowDown' })).toBe(false);
});

test('closing a section goes back, rather than adding to the history', async () => {
  arrive();
  const before = window.history.length;
  for (const [tag, title] of [[/about me/, 'about me.'], [/where i've been/, "where i've been."], [/socials/, 'socials.']] as const) {
    fireEvent.click(label(tag));
    await heading(title);
    fireEvent.click(screen.getByRole('button', { name: '← back' }));
    await closed();
    expect(window.location.hash).toBe('');
  }
  expect(window.history.length).toBe(before + 1);
});

test('a section reached by its own link closes to the overview without leaving the site', async () => {
  arrive('#about');
  await heading('about me.');
  const before = window.history.length;
  press({ key: 'Escape' });
  await closed();
  expect(window.location.hash).toBe('');
  expect(window.history.length).toBe(before);
});

test('a thought closes to the list, and the list to the overview', async () => {
  arrive();
  const before = window.history.length;
  fireEvent.click(label(/desk\.txt/));
  await heading('thoughts.');
  fireEvent.click(label(/tier-listing/));
  await heading(ARTICLE.title);
  await waitFor(() => expect(document.querySelector('.read-back.is-corner')).toBeTruthy());
  expect(window.location.hash).toBe(ARTICLE_AT);
  press({ key: 'Escape' });
  await waitFor(() => expect(document.querySelector('.sheet-title')).toBeNull());
  expect(window.location.hash).toBe('#thoughts');
  press({ key: 'Escape' });
  await closed();
  expect(window.location.hash).toBe('');
  expect(window.history.length).toBe(before + 2);
});

test('the keyboard follows into a section and back out to its label', async () => {
  arrive();
  const tag = label(/about me/);
  tag.focus();
  fireEvent.click(tag);
  await heading('about me.');
  expect(document.querySelector('.reading')!.contains(document.activeElement)).toBe(true);
  press({ key: 'Escape' });
  await closed();
  expect(document.activeElement).toBe(tag);
});

test('while a thought is open the list behind it can’t be reached', async () => {
  arrive(ARTICLE_AT);
  await heading(ARTICLE.title);
  expect((document.querySelector('.reading') as HTMLElement).inert).toBe(true);
});

test('the thought being read stays put when the live list arrives in another order', async () => {
  arrive(ARTICLE_AT);
  await heading(ARTICLE.title);
  act(() =>
    applyContent({ thoughts: [{ date: 'jan 2027', title: 'something new', body: 'new' }, ...DEFAULTS.thoughts.map((t) => ({ ...t, body: `${t.body}\n\nedited since` }))] }),
  );
  expect(document.querySelector('.sheet-title')!.textContent).toBe(ARTICLE.title);
  expect(document.querySelector('.sheet-body')!.textContent).toContain('edited since');
});
