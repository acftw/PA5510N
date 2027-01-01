// More than one Auto DJ window can be open. They tell each other what they are doing, so heavy work in one never disturbs the music in another.
const ALIVE = 5000;
export class Windows {
  /** `mine()` -> { playing, preparing }: what this window is doing now. */
  constructor(mine, channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('autodj'), now = () => performance.now()) {
    Object.assign(this, { mine, channel, now, id: Math.random().toString(36).slice(2), others: new Map() });
    if (channel) channel.onmessage = ({ data: m }) => { if (m.id === this.id) return; if (m.gone) this.others.delete(m.id); else this.others.set(m.id, { ...m, at: this.now() }); };
  }
  tell(gone = false) { this.channel?.postMessage({ id: this.id, gone, ...this.mine() }); }
  some(what) { const t = this.now(); for (const [id, o] of this.others) { if (t - o.at > ALIVE) this.others.delete(id); else if (o[what]) return true; } return false; }
  get playing() { return this.some('playing'); }
  get preparing() { return this.some('preparing'); }
}
