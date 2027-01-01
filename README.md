<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="logo/name-on-dark.png">
    <img src="logo/name-on-light.png" alt="PA5510N" width="560">
  </picture>
</p>

<h3 align="center">The DJ is software now.</h3>

<p align="center">Give it your library. Press one button. It reads every song, picks what comes next and plays the whole set.</p>

![PA5510N with two demo tracks playing](docs/screenshot.png)

PA5510N is read **"passion"**.

Auto-mix usually means a crossfade. PA5510N waits for the second drop, counts 64 beats, swaps the bass and opens the filter. Like a DJ.

## What it does

**It hears the song.** Tempo, key, first kick, intro, buildups, breakdowns, drops. It knows where it is in a track and what is coming.

**It mixes like it means it.** Bass swaps, slow trades of the lows, filter sweeps, filter passes, echo outs. It switches between them, so the set never runs on one trick.

**It bends tempo.** It can ride a build up into a faster song, or drop from 128 to 85 and climb back in about 11 seconds, with the next intro locked to the beat the whole way.

**It makes mashups.** Flip the switch and it pulls a song apart into vocals, instruments and beats, then lays one song's voice over another when the key, chords and phrases line up.

**It hands you the decks.** Four of them, one just for vocals. Jog wheels you can scratch, EQ, filters, effects, eight pads per deck, loops, a sampler, key lock and key change.

**It stays on your machine.** No cloud, no account, no uploads. Your files are never changed or moved.

## The code it lives by

Every one of these comes from how a DJ actually plays. Counted in beats:

1. **Respect the second drop.** The transition starts 64 beats after it. A drop is never looped.
2. **Arrive early, stay silent.** The next song is already running before you hear it, so its first section lands on time:

   | Intro of the next song | Starts |
   | --- | --- |
   | 64 beats | 32 beats after the second drop |
   | 96 beats | on the second drop |
   | 128 beats or more | 32 beats before the second drop |

3. **Never sing over a drop.** Another song's vocals stay out of it.
4. **Buildups only meet buildups.**
5. **Start on the first kick.** Or, now and then, right where the vocals begin.
6. **Match the beat or don't touch it.** Two songs only play together when their beats lock. 85 and 170 BPM are the same pulse.
7. **Going slow is an event.** The old song echoes out and the 85 BPM one starts right after its intro. On the way back up, the next intro runs in step at 85, ends exactly as the slow song does, then the tempo climbs.

No room for a clean blend? It finds another exit.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer. There is nothing to install with npm.

```sh
git clone https://github.com/acftw/PA5510N.git
cd PA5510N
node serve.mjs
```

Open http://localhost:4455 and choose **Add music**. No music at hand? That menu also has **Add demo tracks**.

**Mac app** (needs Apple's command line tools):

```sh
app/build.sh "/Applications/PA5510N.app"
```

**Splitting vocals** (optional, for a Mac with Apple silicon). It needs [uv](https://docs.astral.sh/uv/) and downloads about 2 GB:

```sh
stems/setup.sh
```

Built and used on an M1 Pro Mac. Other systems are untested, and the file window only works on a Mac.

## Under the hood

**Zero frameworks. Zero npm packages.** A four-deck DJ rig in plain JavaScript: Web Audio for the mixer, an AudioWorklet for playback with independent tempo and pitch, and workers that take songs apart in the background. Stems come from [Demucs](https://github.com/adefossez/demucs) and lyrics from [Whisper](https://github.com/ml-explore/mlx-examples/tree/main/whisper), both running locally.

173 automated checks hold it to its own rules. Run them with `npm test`.

The [guide](docs/GUIDE.md) covers every feature and what each file does.

## Feed it well

Extended mixes of electronic music with two drops are where it shines. Bring your own music: none is included.
