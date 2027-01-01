# Guide

Four decks (one for vocals only), a mixer, effects, and an Auto DJ that picks, beat-matches and mixes from your library.

**Start:** open `PA5510N` from Applications (or double-click `start.command`, which builds it first if it is missing). For a browser instead, run `node serve.mjs` (Node 18+) and open http://localhost:4455; the browser keeps its own library.

**Your music** stays where it is. **Add music** opens the Mac's file window and links the files or folder you pick; nothing is copied or uploaded. Files dragged in, or added without the local server, may be copied into the browser's storage, and you are asked first when that is more than 500 MB. Removing a track never touches the original file. The linked folders are listed in `.folders.json`.

**Decks:** drag the wheel or the waveform to scratch, or its rim to nudge. Eight pads per deck switch between hot cues, loops, loop rolls, beat jumps, tricks and the sampler. The KEY controls change the key or matches the other deck. Each effect has its own fader. Loading a track while music is playing asks first. The screen is laid out like a classic DJ program: FX, STEMS, PADS and LOOP blocks beside each wheel, with a strip on each block that opens its full menu. EDIT fixes the beat grid and TAP sets the BPM. MT holds the key when the tempo changes. VINYL off makes the wheel nudge instead of scratch. SLIP picks the track up where it would have been after a scratch or loop. Hold − or + under the pitch fader to bend the tempo.

**Browser:** the folders, sideview (Automix, Sampler, Played) and info panels fold away with their side tabs. Use the arrow keys to choose a track and Enter to load it. Cover art is read from MP3, FLAC, AIFF, WAV and M4A files. Narrow windows shrink the whole screen.

**How a song is built:** once a song is split, the app finds its intro, verses, choruses, builds, drops, breaks and outro from the kick, bass, music and voice, and reads the words on this computer (Whisper, 20-60 seconds a song) to find where singing starts and which lines come back as a chorus. Coloured strips on the waveforms show the sections; the track details list them, and clicking one jumps there. Cues are set from them on songs that have none (Settings turns this off). Cues you set, move or clear are left alone. Auto DJ mixes from the real outro into the real intro.

**Analysing the whole library:** press Analyse library under the folders. It works through every song in the background and remembers where it was, also after a restart. PA5510N has to stay open, with the lid up; the Mac is kept from idling to sleep while it works. It stands still while you use the app or play music, and below 25% battery when not charging. The split files are deleted after each song (the results are kept), so it needs little disk space.

**What mashes well:** open the Matches tab next to Automix. For the song you pick it lists partners with a score out of 100 and the reasons: how the sung notes sit on the other song's chords, which parts to use, tempo, key change and energy. Best pairs ranks your whole analysed library. Hear it plays a mashup from just before the voice comes in; Check analyses a song that hasn't been listened to yet. The scores are a calculation, so trust your ears over them.

**Tempo lift:** when the next song is 9 to 22% faster, Auto DJ speeds both songs up together through the last 8 bars of the old song's build. The new song creeps in quietly under it over the last 12 beats or so, then the old one is cut at once, one bar before the drops, which line up, so the new song's own pickup leads in. If the keys clash, the new song stays unheard until the cut. Slower songs, or ones without enough room, get an echo exit. You can also pick it as the Mix style for smaller steps up.

**Mashups:** in Auto DJ settings, set Mix style to Mashup. Auto DJ then lays one song's vocals over the other's instrumental, for up to the chosen mix length, before the new song takes over. It only pairs songs whose tempos are within 8% and whose keys fit after a shift of at most 2 semitones, prefers a chorus over a drop that ends where the new song's own drop hits, and never plays two singers at once. If no mashup fits it tries up to 3 other songs, then mixes normally and says why. Both songs must be split first.

**Verse mashup:** when both songs have been split and heard for words, a mashup can follow the shape of the user's Under Control over Bring The House Down. The new song's verse is sung over the old song (its own singer removed, the music at full level) and ends exactly as the old drop lands. The old song plays on alone, then the new song's next verse comes back over its last 16 bars, voice first; its instruments and beats grow in under the voice, and about 8 bars later it takes over with the bass changing hands over two bars. The old singer stays out for the first 4 bars of the old drop. If the songs have no such places you get an ordinary mashup. Not used when a mix is started by hand, with "Play each track" set, or with your own mix points.

**Blend:** the normal mix, copied from yours. The new song comes up under the old one, which stays at full level. The bass changes hands as the new song gets going and the old one reaches its outro, then the old one fades away. When both songs are split, two singers never overlap.

**Vocal first:** when both songs are split and the places exist, Auto DJ can bring the new song's verse in, voice at full volume, right where the old song's drop ends. The new instruments and beats grow in over 4 bars, the old song sinks away, and the new drop lands alone. "Choose for me" uses it whenever it fits; you can also pick it as the Mix style.

**Vocals from a third song:** while a song plays, Auto DJ can sing another song's vocals over its instrumental on deck D, then let the song carry on, as in your Virus over Turn Up The Speakers. It looks once per song, only at songs that have been analysed, and prefers a passage that ends as the drop lands. Switch it off in Auto DJ settings.

**What counts as a song:** acapellas and single stems are recognised by name and by how little low end they have. Auto DJ never picks them, but you can still queue them. They have their own folder, Acapellas.

**Second drop (hard rule):** a drop is where kick and bass come in together after a real breakdown and keep going. The transition starts 64 beats (16 bars) into the second drop, at most 96 beats. The drop is never looped. How the next song starts, silently, depends on its intro: 64 beats of intro start 32 beats into the drop, 96 as the drop lands, 128 or more 32 beats before it. At 64 its low-pass filter opens and its volume comes up. With an intro too short for that, it starts at 64. "Mix now", your own mix-out marker, or jumping past the mix point go before this. Songs without a second drop, or that end too soon after it, and the demo tracks, only play when you queue them.

Jump about in a song and the mix is planned again from there, by the same rule. A song whose beat stops too soon after its last drop plays 64 beats of it, then echoes out.

**Songs it knows first:** drops and voices are only certain once a song has been analysed (see Analysing the whole library); before that they are estimated from the waveform. Auto DJ picks analysed songs as long as 15 of them have rested.

**Cue points (hard rule):** a song comes in on its first beat (the first kick of its intro), or now and then where its vocals start. Nowhere else.

The first kick and the end of the intro come from the kick itself (`kickRuns` in `src/settle.js`): every stretch where a loud thump lands on the beat. The intro runs from the first kick until the kick stops, a voice comes in, a buildup starts or the drop lands.

**How songs change over:** always at the same moment, but not always the same way (`touched` in `src/automix.js`, chosen in `src/vary.js`):
- **Bass swap:** the basses change hands at once, then the old song fades.
- **Slow trade of the lows:** the two basses trade places over four bars.
- **Filter sweep:** the old song thins out through its filter.
- **Filter pass:** the new song plays muffled under the old one and is fully open as it takes over the bass.
- **Bass swap and echo tail:** the old song fades into its own echo. Only when somebody sings during the transition.
- **Echo out:** the new song comes in as ever, the old one keeps its fader and filter where they are, and at the end it is cut and only its echo rings on. Half the time when somebody sings during the transition, and never otherwise; not when the new song doesn't come in at 64.

**Same beat only (hard rule):** Auto DJ goes to a song whose beats it can match (within 9%; 85 and 170 BPM count as the same), or by a tempo lift. Another tempo only comes when no such song is left, and then the two don't overlap: the old one sweeps away over two bars, then the new one starts.

**85 BPM songs in a faster set** (`planClimb` and `afterIntro` in `src/automix.js`): songs counted at 160-190. Down: the old song goes out on an echo, and the slow song starts right after its own intro. Auto DJ goes there by itself only for songs in `always.json`, plays one or two slow songs, then goes back up. Up: the next song's intro runs in step at 85, one of its beats to two of the slow song's, and ends exactly as the slow song does; then the tempo climbs to the new song's own in 10 to 12 seconds. The intro is heard for its last 8 bars, or 4 when the slow song has little left. A set that began at 85 stays there while it has songs.

**Tempo:** no tempo range is favoured. Half and double are one pulse, counted between 95 and 190, so an 85 BPM song shows as 170: that is how such songs are built, and the 64-beat rules count in those beats. A song whose tempo the app isn't sure of is never run together with another. Wrong tempo? Press EDIT on a deck, or choose the song and look at its details, and type the right one: the song is read again by it and it stays. Songs read by an older version are checked once in the background.

**No mashing by itself:** when the style is left to Auto DJ, songs come in on their intro. Turn on "Mash songs by itself" in Settings to let it lay one song's vocals over another. "Mix now" waits for the next 8-bar line (up to about 15 seconds) and starts the new song on its first kick.

**No vocals over a drop (hard rule):** another song's voice is never heard over a drop, on the vocals deck, in a mashup or in a blend.

Every transition is written to `library/health.log`.

**Changes to the code** load when nothing is playing, or when you click "Update ready", never in the middle of a song.

**Other songs' vocals:** once a song has been split, its voice is kept as a small file (3.5 MB), so it can be sung over another song at once. Up to two per song. On the vocal deck the Instr. and Beats faders are at 0.

**Songs you asked for:** `always.json` holds songs named by you that Auto DJ would skip (one drop). One comes up after every four or so others, when its beats can be matched. It is read when the app loads.

**Songs you never want:** right-click, "Never play this". `SONGS.md` has the numbered list, `library/songs.json` says which number is which song, `library/never.json` holds what is left out; the app looks at it every 5 seconds.

**Cues without the full analysis:** drops, breaks, builds, intro and outro are cued from the waveform straight away. Verses, choruses and the first vocal are added once a song has been analysed.

**Vocals, instruments and beats:** each deck has a button and a fader for each part, and quick choices such as Vocals only and Instrumental (also on the Stems pads). Songs are split when loaded, which takes roughly 6 seconds per minute of music on an M1 Pro; the number at the end of the row counts up. Turn automatic splitting off in Settings. Results are kept in `stems/cache` (up to 3 GB, oldest removed first), so the next load is quick. Songs over 16 minutes are not split. Splitting uses [Demucs](https://github.com/adefossez/demucs) on this computer; `stems/setup.sh` installs it. Check the model's licence terms before commercial use.

**Shortcuts:** Space plays/pauses the live deck, Z deck A, M deck B. Double-click a knob to reset it. Right-click a cue to clear it, or a track for more options.

**Big libraries:** only the visible rows are drawn. Tracks are analysed in the background, the ones on screen first, and more slowly while music is playing. Anything under 45 seconds goes in "Samples and loops", and Auto DJ never picks it.

**Tests:** `npm test`

**Response time:** `test/latency.js` measures it in the browser (how to run it is at the top of the file). Measured 2026-12-29: 24-34 ms from press to sound, including the Mac's own output. Bluetooth headphones add their own delay on top, so use wired ones or speakers for scratching and live pads.


| File | What it does |
| --- | --- |
| `src/analysis.js` | BPM, beat grid, key, energy, intro/outro |
| `src/deck-core.js` | Playback with independent tempo and pitch (audio thread) |
| `src/engine.js` | Decks, EQ, filter, effects, sync, crossfader |
| `src/structure.js` | Finding a song's sections, where singing starts, and cue points |
| `src/mashup.js` | Choosing and performing mashups |
| `src/match.js` | Scoring pairs, with reasons, and finding the best ones |
| `src/harmony.js`, `src/tone.js` | Which notes are sung and played, and whether they fit |
| `src/parts.worker.js` | Heavy work after splitting, kept off the page |
| `src/study.js` | Analysing the whole library in the background |
| `src/automix.js` | Auto DJ: choosing tracks, planning and performing mixes |
| `src/library.js`, `src/formats.js` | Linking and storing music, background analysis, AIFF decoding, tags |
| `src/sampler.js` | Built-in one-shot sounds |
| `src/stems.js`, `stems/` | Splitting tracks into parts: page side, local queue and cache, Demucs helper |
| `serve.mjs` | Local server: serves the app and reads linked folders |
| `src/main.js`, `src/widgets.js`, `src/popup.js` | Interface |

## Skip and repeats
**Skip** (top bar, and beside the next song under Automix) drops the song Auto DJ has lined up and picks another. A skipped song stays out until everything else has been used or you reopen the window. If you have a queue, Skip moves to the next song in it.
Auto DJ also leaves out anything it played in the last six hours, and other copies of it. Copies are recognised by name, by lyrics and by comparing the sound (`src/alike.js`), so different file names don't matter. Songs you queue yourself always play.

## Where songs start and break down
When PA5510N opens it checks each song's grid once (`src/settle.js`): that bar one is the first bar you hear, that beat one is the real beat one, and where the song breaks down. Grids you changed yourself are left alone.
In a blend, if the new song breaks down after its intro, the bass changes hands there. Over the four bars before it the old song thins out: bass down, filter up, then highs and volume down, and it is silent as the breakdown hits. Otherwise the old song fades out.

## Four decks
A and B are the pair Auto DJ mixes on. C is an extra deck under A. D, under B, plays **only the vocals** of what you load on it: it stays silent until they are split, waits at the first sung words, moves into key and locks to the beat of the deck that leads. The button at the top switches between two and four decks. Under the C and D faders you choose whether the crossfader affects them.

In a mashup Auto DJ sings on deck D: D plays the voice in step with the deck the song is on, with the same knobs, and hands it back in a gap between two lines (`src/guest.js`). It leaves D alone when you have your own song there, or when only two decks are shown.

RESET under each tempo slider goes back to the song's own BPM. It is lit when the tempo is changed, and turns sync off if the deck was following another tempo.

## Rules for blends
- A buildup is only ever mixed with a buildup (a voice on its own is fine). If no place fits, the old song goes out on an echo before the new one starts. The approved tempo lift is the one exception.
- When the genre changes, the new song comes in on its intro. The old low goes fully left as the new low comes to the centre, and the new bass gets its own bars before the breakdown. The genre is an estimate from the groove (`src/feel.js`), right for about 85 of 100 songs checked.

## Repeats in the library
Songs you have more than once are found by their sound and marked; see **Repeated tracks**. Auto DJ plays only the best copy. Nothing is deleted. Remixes, radio edits, instrumentals and vocal-only files count as different tracks.

## Long sessions
Auto DJ is built to run all evening:
- **Memory:** a song's sound is let go as soon as it leaves its deck, and Auto DJ takes its own song off deck D when the singing is over. The splitter keeps only the parts it needs and is restarted after every 8 jobs.
- **No backlog:** splitting and word reading for songs that have left their deck is dropped, so the next song is ready in time.
- **Drawing:** waveforms are painted once and then moved along. Knobs Auto DJ turns are shown 20 times a second, and only on the deck they belong to.
- **Several windows:** they tell each other when music plays, so the song analysis in one window waits for the music in another (`src/windows.js`). One window is still best: every window uses memory of its own.

After changing anything in `stems/server.mjs`, close the Terminal window and start PA5510N again.

## Variety
Auto DJ opens with a different calm song each time, favours songs you haven't heard for a while, and changes how it mixes: length, filter or bass swap, after an earlier drop or at the outro, and which section the new song comes in on (`src/vary.js`). It remembers the last mixes, so it doesn't repeat itself. Switch it off in Settings: "Keep it varied".

## The Mac app

`PA5510N` in Applications (built by `app/build.sh "/Applications/PA5510N.app"`) starts its own server and runs the code in this folder. Change a file in `src/` or `style.css` while it plays and it moves over to the new version by itself, between mixes; a version that doesn't start is left alone. Cmd+R does it by hand. If the sound hangs, `awake()` in `src/engine.js` restarts it. Its library is its own: it was copied from Chrome once.
