import { createPianoSound } from './pianoSound';

/* an AudioContext that does nothing, and a count of what's been downloaded */
const node = (): unknown =>
  new Proxy(() => undefined, { get: (_, k) => (k === 'then' ? undefined : k === 'getChannelData' ? () => new Float32Array(1) : node()), set: () => true, apply: () => node() });
let asked: string[] = [];
beforeEach(() => {
  asked = [];
  class FakeContext {
    sampleRate = 1;
    currentTime = 0;
    state = 'running';
    destination = node();
    createGain = node;
    createConvolver = node;
    createDynamicsCompressor = node;
    createBuffer = node;
    decodeAudioData = async () => ({});
  }
  (window as never as { AudioContext: unknown }).AudioContext = FakeContext;
  global.fetch = ((url: string) => {
    asked.push(url);
    return Promise.resolve({ arrayBuffer: async () => new ArrayBuffer(0) });
  }) as never;
});
const pointer = (mouse: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: mouse && /hover/.test(query) })) as never;
};

test('with a mouse, the first click fetches the samples ready for the keys', () => {
  pointer(true);
  const s = createPianoSound();
  s.unlock();
  s.unlock();
  expect(asked).toHaveLength(30);
});

test('on a touch screen nothing is fetched until a key is struck', () => {
  pointer(false);
  const s = createPianoSound();
  s.unlock();
  expect(asked).toHaveLength(0);
  s.play(60, 0.5);
  expect(asked).toHaveLength(30);
});

test('muted, nothing is fetched until the sound is turned on', () => {
  pointer(true);
  const s = createPianoSound();
  s.setMuted(true);
  s.unlock();
  s.play(60, 0.5);
  expect(asked).toHaveLength(0);
  s.setMuted(false);
  s.unlock();
  expect(asked).toHaveLength(30);
});
