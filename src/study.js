// Works through the whole library in the background: splits each song, reads its words, finds its sections, sets its cues.
// Steps aside for anything you do, and picks up where it stopped after a restart.
import { SAMPLE } from './library.js';
import { partial } from './whole.js';

export const LOW = 0.25, QUIET = 20; // on battery, stop below this; seconds without a touch before work goes on
export const VERSION = 2; // goes up when there is more to find out about each song
export const isDone = (t) => t.studied >= VERSION || !!(t.map?.tv && t.words);
export const songsIn = (tracks) => tracks.filter((t) => t.a && t.a.duration >= SAMPLE && !t.copyOf && !partial(t)); // no time spent on second copies, acapellas and stems
/** `voices`: the songs whose voice was kept (a Set). When all songs are done, the ones that were split before voices were kept get theirs. */
export const nextSong = (tracks, locked = new Set(), voices = null, first = null) => { const list = songsIn(tracks).filter((t) => !t.studyError && !(t.link && locked.has(t.link))); const left = list.filter((t) => !isDone(t)); return first?.(left) || left[0] || (voices && list.find((t) => t.words?.length && !voices.has(t.id))); };

export class Study extends EventTarget {
  state = 'off'; // off | working | waiting (see `why`)
  why = ''; now = null; audio = 0; spent = 0;
  held = false; lost = 0; // seconds of this song spent frozen
  /** tools: { hold(on), urgent() -> a song on a deck needs the splitter now, sleep, busy() -> '' | why, learn(track) -> work done on it, power() -> { charging, level } | null } */
  constructor(lib, tools) { super(); Object.assign(this, { lib, ...tools }); }
  tell(state, why = '', now = null) { if (state === this.state && why === this.why && now === this.now) return; Object.assign(this, { state, why, now }); this.dispatchEvent(new Event('change')); }
  counts() { const s = songsIn(this.lib.tracks); return { all: s.length, done: s.filter(isDone).length, failed: s.filter((t) => t.studyError && !isDone(t)).length }; }
  /** Seconds left, going by the songs done so far; null until there is something to go by. */
  left() { if (this.audio < 300) return null; return (songsIn(this.lib.tracks).filter((t) => !isDone(t) && !t.studyError).reduce((s, t) => s + t.a.duration, 0) * this.spent) / this.audio; }
  /** Seconds since you last did anything here. Called all the time; freezes a song that is half done, and lets it go on. */
  async watch(idle) {
    const wanted = this.on && this.state === 'working' && (this.busy() === 'paused while music plays' || idle < QUIET) && !this.urgent();
    if (!wanted && !this.held) return;
    if (wanted !== this.held) { if (wanted) this.froze = performance.now(); else this.lost += (performance.now() - this.froze) / 1000; }
    this.held = wanted; await this.hold(wanted); this.dispatchEvent(new Event('change'));
  }
  stop() { this.on = false; this.tell('off'); }
  async start(retry = false) {
    if (retry) for (const t of this.lib.tracks) delete t.studyError;
    this.on = true;
    if (this.running) return;
    this.running = true;
    let bad = 0;
    while (this.on) {
      const p = await this.power(), low = p && !p.charging && p.level < LOW, why = low ? 'battery low, plug in to continue' : this.busy();
      if (!this.on) break;
      if (why) { this.tell('waiting', why); await this.sleep(3000); continue; }
      const t = nextSong(this.lib.tracks, this.lib.locked, await this.voices?.(), this.first);
      if (!t) { this.tell('waiting', this.lib.jobs.size ? 'new songs are being read' : this.lib.tracks.some((x) => x.link && this.lib.locked.has(x.link) && !isDone(x) && x.a?.duration >= SAMPLE) ? 'your music folder needs permission' : 'done'); await this.sleep(5000); continue; }
      this.tell('working', '', t);
      const at = performance.now(); this.lost = 0;
      try {
        await this.learn(t);
        t.studied = VERSION; bad = 0; this.audio += t.a.duration; this.spent += (performance.now() - at) / 1000 - this.lost;
        if (this.lib.get(t.id)) await this.lib.save(t);
      } catch (e) {
        // Trouble with the computer, not the song: wait and try the same one again.
        if (e.wait) { this.tell('waiting', e.message); await this.sleep(20000); continue; }
        t.studyError = e.message; // not saved, so it is tried again next time the app opens
        if (++bad >= 5) { this.on = false; this.tell('off', `stopped after 5 songs in a row failed: ${e.message}`); }
      }
      this.dispatchEvent(new Event('change'));
    }
    this.running = false;
  }
}
