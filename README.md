<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="logo/name-on-dark.png">
    <img src="logo/name-on-light.png" alt="PA5510N" width="560">
  </picture>
</p>

<p align="center"><b>Software that DJs on its own.</b> It picks songs in matching keys, mixes them on the beat, and sings one song's vocals over another's instrumental.</p>

![PA5510N with two demo tracks playing](docs/screenshot.png)

PA5510N is read "passion".

## What it does

- **Mixes by itself.** It finds the tempo, key, intro, buildups, breakdowns and drops of every song, chooses what fits next, and plays the whole transition: bass swap, filters, volume and tempo.
- **Makes mashups.** It splits songs into vocals, instruments and beats, then puts a voice over another song when the key, chords and phrases agree. Auto DJ only does this by itself if you turn it on.
- **Follows a DJ's rules.** See below.
- **Works by hand too.** Four decks (one for vocals only), jog wheels you can scratch, EQ, filters, effects with faders, eight pads per deck, loops, a sampler, key lock and key change.
- **Keeps your music on your computer.** Nothing is uploaded, and your files are never changed or moved.

## The rules it mixes by

Counted in beats:

1. The transition starts 64 beats after the old song's second drop. A drop is never looped.
2. The new song starts silently before that, depending on its intro, so its first section lines up:

   | Intro of the new song | Starts |
   | --- | --- |
   | 64 beats | 32 beats after the second drop |
   | 96 beats | on the second drop |
   | 128 beats or more | 32 beats before the second drop |

3. Another song's vocals are never played over a drop.
4. A buildup is only mixed with another buildup.
5. A song comes in on its first beat, or sometimes where its vocals start.
6. Two songs only play together when their beats match. 85 and 170 BPM count as the same tempo. If the app misreads a tempo, you can type the right one.
7. Going from 128 down to an 85 BPM song, the old song echoes out and the slow one starts right after its intro. Coming back up, the next song's intro runs in step at 85, ends exactly as the slow song does, and then the tempo climbs in 10 to 12 seconds.

If a song has no place for this, it uses another kind of exit, such as an echo.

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

## How it is built

Plain JavaScript with no frameworks or packages: Web Audio, an AudioWorklet for playback, and workers for the analysis. Splitting uses [Demucs](https://github.com/adefossez/demucs), and lyrics are read with [Whisper](https://github.com/ml-explore/mlx-examples/tree/main/whisper), both on your own computer. The [guide](docs/GUIDE.md) explains every feature and lists what each file does.

Run the tests with `npm test`.

## Good to know

- It is a work in progress. Some transitions dip in volume around the bass swap.
- The mixing rules are tested, but whether a transition sounds good is still judged by ear, one at a time.
- It works best with extended mixes of electronic music that have two drops.
- No music is included.
