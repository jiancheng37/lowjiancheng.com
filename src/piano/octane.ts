import type { Levels } from './rig';

/* ──────────────────────────────────────────────────────────────────────────
   What the rig plays: Octane, Don Toliver (2026), top to bottom and round again. Each track is
   public/octane/<file>, the same way the setlist's recordings sit in public/song. A track that isn't there is
   skipped. The music goes through an analyser on its way out, so the rig can move with it; muting turns the
   output down after the analyser, so the speakers keep going with the sound off.
   ────────────────────────────────────────────────────────────────────────── */

export type Track = { title: string; file: string; with?: string };

export const ALBUM = { title: 'octane', by: 'don toliver' };

export const TRACKS: Track[] = [
  { title: 'e85', file: '01-e85.mp3' },
  { title: 'body', file: '02-body.mp3' },
  { title: 'rendezvous', file: '03-rendezvous.mp3', with: 'yeat' },
  { title: 'secondhand', file: '04-secondhand.mp3', with: 'rema' },
  { title: 'tiramisu', file: '05-tiramisu.mp3' },
  { title: 'atm', file: '06-atm.mp3' },
  { title: 'long way to calabasas', file: '07-long-way-to-calabasas.mp3' },
  { title: 'rosary', file: '08-rosary.mp3', with: 'travis scott' },
  { title: 'all the signs', file: '09-all-the-signs.mp3', with: 'teezo touchdown' },
  { title: 'call back', file: '10-call-back.mp3' },
  { title: 'tuition', file: '11-tuition.mp3' },
  { title: 'k9', file: '12-k9.mp3', with: 'sahbabii' },
  { title: 'excavator', file: '13-excavator.mp3' },
  { title: 'gemstone', file: '14-gemstone.mp3' },
  { title: 'opposite', file: '15-opposite.mp3' },
  { title: 'tmu', file: '16-tmu.mp3' },
  { title: "pleasure's mine", file: '17-pleasures-mine.mp3' },
  { title: 'sweet home', file: '18-sweet-home.mp3' },
];

export type Deck = {
  /* call from inside the tap or click that plugs the rig in: wakes the audio and starts at track one */
  start: () => void;
  stop: () => void;
  skip: (dir: 1 | -1) => void;
  setMuted: (muted: boolean) => void;
  levels: () => Levels;
};

const QUIET: Levels = { bass: 0, mid: 0, high: 0 };

export const createDeck = (onTrack: (index: number | null) => void): Deck => {
  let el: HTMLAudioElement | null = null;
  let ctx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let out: GainNode | null = null;
  let bins = new Uint8Array(0);
  let index = 0;
  let on = false;
  let muted = false;
  let missing = 0; // tracks in a row that wouldn't load: once it's all of them, give up
  let stopTimer = 0;

  const go = (i: number) => {
    if (!el) return;
    index = (i + TRACKS.length) % TRACKS.length;
    el.src = `${process.env.PUBLIC_URL}/octane/${TRACKS[index].file}`;
    onTrack(index);
    el.play().catch(() => {
      /* a missing file comes through as an error event too, which moves on */
    });
  };

  const wake = () => {
    if (el) return;
    el = new Audio();
    el.preload = 'auto';
    el.addEventListener('ended', () => {
      if (on) go(index + 1);
    });
    el.addEventListener('playing', () => {
      missing = 0;
    });
    el.addEventListener('error', () => {
      if (!on) return;
      missing += 1;
      if (missing >= TRACKS.length) {
        on = false;
        onTrack(null);
        return;
      }
      go(index + 1);
    });
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
      const src = ctx.createMediaElementSource(el);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.5;
      bins = new Uint8Array(analyser.frequencyBinCount);
      out = ctx.createGain();
      out.gain.value = 0;
      src.connect(analyser);
      analyser.connect(out);
      out.connect(ctx.destination);
    } catch {
      /* no Web Audio: it still plays, straight out, and the rig just stands there */
      ctx = null;
      analyser = null;
      out = null;
    }
  };

  /* the level of a band of the spectrum, 0..1, with the floor of quiet hiss taken off */
  const band = (from: number, to: number, floor: number) => {
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += bins[i];
    const v = sum / ((to - from) * 255);
    return Math.max(0, (v - floor) / (1 - floor));
  };

  return {
    start() {
      wake();
      window.clearTimeout(stopTimer);
      on = true;
      missing = 0;
      if (ctx && out) {
        void ctx.resume();
        /* comes up with the rig rather than all at once */
        const t = ctx.currentTime;
        out.gain.cancelScheduledValues(t);
        out.gain.setValueAtTime(0, t);
        out.gain.linearRampToValueAtTime(muted ? 0 : 1, t + 1.8);
      } else if (el) {
        el.muted = muted;
      }
      go(0);
    },
    stop() {
      on = false;
      onTrack(null);
      const audio = el;
      if (!audio) return;
      if (ctx && out) {
        const t = ctx.currentTime;
        out.gain.cancelScheduledValues(t);
        out.gain.setValueAtTime(out.gain.value, t);
        out.gain.linearRampToValueAtTime(0, t + 0.6);
        stopTimer = window.setTimeout(() => audio.pause(), 650);
      } else audio.pause();
    },
    skip(dir) {
      if (on) go(index + dir);
    },
    setMuted(m) {
      muted = m;
      if (ctx && out) {
        if (on) out.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.05);
      } else if (el) el.muted = m;
    },
    levels() {
      if (!analyser || !el || el.paused) return QUIET;
      analyser.getByteFrequencyData(bins);
      /* at 1024 points a bin is about 47Hz (at 48kHz): the kick and the 808 down low, the voice in the middle, the
         hats and the air up top */
      return { bass: band(1, 4, 0.45), mid: band(6, 48, 0.3), high: band(60, 200, 0.12) };
    },
  };
};
