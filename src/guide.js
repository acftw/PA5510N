// Which deck a deck stays matched to. A and B follow each other, as before. C and the vocal deck D follow whichever of those is leading.
export const EXTRA = 2; // decks from here on are extras: Auto DJ never mixes on them
/** `decks`: [{ id, track, playing, sync }], `cross`: -1 (A) to 1 (B). Always gives a deck, though it may be empty. */
export function guideOf(decks, d, cross = 0) {
  const [a, b, c] = decks, on = (x) => !!x?.track && x.playing;
  if (d.id < EXTRA) { const o = decks[1 - d.id]; return !on(o) && on(c) && !c.sync ? c : o; } // with the other one resting, a playing deck C can lead
  const first = cross <= 0 ? a : b, second = first === a ? b : a;
  return [first, second].find(on) || (d !== c && on(c) ? c : null) || [first, second].find((x) => x.track) || (d !== c && c?.track ? c : first);
}
