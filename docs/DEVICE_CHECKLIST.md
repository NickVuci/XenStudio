# Checks that need a person

**No results are written down yet.** Automated tests run in Chromium, Firefox and WebKit on a computer, and touch is imitated. That says nothing certain about a real iPhone, a real speaker or a real hand, so everything here stays open until someone has tried it.

For each device, note the model, system, browser, what the sound came out of, and the version: [version.txt](https://nickvuci.github.io/XenStudio/version.txt) names it. Write **pass**, **fail** or **not tried** beside each line, with what you noticed.

Wanted: an iPhone in Safari, an Android phone in Chrome, a Mac in Safari, and a Windows or Linux computer in Chrome or Firefox.

## 1. Listen

Open the [Listening Lab](https://nickvuci.github.io/XenStudio/listening/). It has ten short pieces and nothing to edit. In each one play, pause, seek and stop, once through speakers and once with headphones. Then save two or three of the files with **Save original XenStudio project** and open them in the Studio.

| Piece | What should be heard or seen |
| --- | --- |
| 1 Freeform | Three notes that overlap, slides without steps, and ends that hold |
| 2 12edo | A major scale and a triad on 240 Hz |
| 3 22edo | The same kind of phrase with thirds of 7 steps and fifths of 13, against 54.55¢ a step |
| 4 Just intonation | The chord 240, 300, 360 Hz, then the same with 420 Hz on top. It should sound still, without beats |
| 5 MOS | 5L 2s in 22edo with steps 4 4 4 1 4 4 1 |
| 6 13edt | From 240 to 720 Hz: the period is 3/1, not an octave |
| 7 Concurrent tunings | Three roots, two of them both at 240 Hz and one at 200 Hz |
| 8 Bound notes | Notes bound to degrees and intervals, some in beats and some in seconds |
| 9 Rhythm | 2+2+3 against 3:4, with the tempo speeding up and slowing down. Notes in seconds don't move with it |
| 10 Large project | 200 notes with 2,000 curve points. Plays without gaps, and still scrolls smoothly in the Studio |

## 2. Make something

In the Studio, write a phrase of 30 to 60 seconds. Nothing should get stuck, change by itself or be lost.

- [ ] Notes, curves and overlaps, with snapping on and off. Select, move, stretch, undo and redo.
- [ ] Two tunings at once. Hide one, lock the other. Bind a note to a degree, change the root, and try both answers to the question it asks.
- [ ] Two rhythms at once with the metronome. Change the tempo while there are notes in beats and in seconds. Listen for clicks or gaps.
- [ ] Copy, paste, a second track, mute, loop.
- [ ] On a phone: one finger draws, two fingers move and zoom. Turn the phone. Switch to another app and back while it plays.
- [ ] Record a line with the microphone and lock it to a tuning.
- [ ] With a HexBoard: connect it, play chords, and compare its lights with the picture in two layouts. Play along with a piece, turn the lights down, and pull the cable while a key is held.

## 3. Keep it

- [ ] Save with one tap, open the file again, and compare.
- [ ] Close the tab without saving, come back, and restore the working copy.
- [ ] Open the Studio in two tabs and edit in both. It should say so and lose neither.
- [ ] Open a file that isn't a project. It should refuse and leave your work alone.
- [ ] Export a WAV and play it somewhere else. Export MIDI in each of the three ways and import it into Reaper, Live and Bitwig.

## 4. Speed, on the slowest device

With piece 10 open: it should load within 2 seconds, scroll and zoom without visible steps, and finish an edit without a noticeable wait. The task PERF-CAPACITY in the [Testing Centre](TESTING_CENTRE.md) measures it. The aims are 50 ms for an edit and 16.7 ms for a movement, 95 times out of 100.
