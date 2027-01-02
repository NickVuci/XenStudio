# Using XenStudio

Open it at <https://nickvuci.github.io/XenStudio/>. Nothing has to be installed. To have it as one file that also opens without a connection, run `npm run build` in a copy of this repository and open `dist/xenstudio/index.html`.

The piano roll starts empty: pitch goes up, time goes right, and a note can have any pitch and any start. Add a tuning and a rhythm under **Tuning & rhythm**. Each has an eye that shows its lines and a padlock that makes notes snap to them. The two are independent: a hidden tuning still snaps while it is locked.

Press **Play** and leave the tab open. Playback and loops can continue when you switch tabs, change apps or lock your phone. Where supported, use **Pause** and **Play** on the lock screen. Switching away still stops microphone recording and releases the microphone.

If your browser or phone interrupts audio, return to XenStudio. Tap **Turn on sound** if it appears, then **Play** to continue. Closing the tab or navigating away stops playback.

## The menu

The top bar has seven tabs, and one space under them that the open one fills: the **Tracks**, the tunings and rhythms (**Tuning & rhythm**), or the commands of **Sound**, **File**, **Edit**, **View** or **More**. Press the open tab again to close the space and give it to the notes. Commands with settings open them underneath. *Save* and *File* have a dot when there are changes that aren't in a file yet.

Over the tabs is the project: its title, then the instrument, tuning and rhythm that tracks go by. Click it to change [any of them](#project). The metronome and the microphone are at the upper right, before the focus button, with **Practice** and **HexBoard** on a wider page and the tempo on a phone.

## On a phone

Everything below works the same on a narrow screen. Only the places differ.

- The tabs, the space under them and the title work as on a wider page.
- Tap a tuning, or **Add** beside the tunings, and its [panel](#tuning) lies over the notes. Tap anywhere else to close it.
- Tap the tempo or a track, and a card opens beside it with what is changed most. Each choice works at once. Hold − or + to run on. Tap anywhere else to close the card.
- The **♫** on a track's card opens every sound there is, a kind at a time. Tap one to set it and hear the track's own first notes with it. Tap another track above to choose its sound. The magnifier finds a sound by its name. **This song** has the ones already in the project, with your changes to them.
- The last line of a card opens everything there is: **Rhythm**, **Track** and **Sound**, one sheet under the notes with a tab for each. Its **Tuning** tab opens the tuning's panel.
- Tap a rhythm, or **Add** beside the rhythms, to work with all of them together. **Rows** lays them out over the same stretch of time, and **Wheel** gives each a ring that is its bar; it remembers which you like. **+ Add** fits any number evenly into the first rhythm's bar, such as 3 against 4. **Hear** plays them round and round, each at its own pitch, while you change them.
- In either one, tap a step to accent it, silence it or play it again. **Hits** spreads that many evenly over the steps: 3 over 8 is 3+3+2. **Same bar** keeps a rhythm to the first one's bar, whatever its length, and **Own bar** lets it drift, like 5/4 beside 4/4. The arrows, or a finger around its ring, start it earlier or later. **More settings** has the subdivision and the way to the whole Rhythm panel.
- **Note** does it all by hand. Tap beside the notes to add one, or drag there to draw it longer. Drag a note to move it: the first few steps or grid lines take a longer drag, and a label says how far it has gone. Rest your finger on a note for a moment and it goes right along with the finger, or a new one does beside the notes. The upper right corner then shows what is under your finger larger: the steps with their names and cents, and the bar with its beats. Tap a note to select it, and drag a round grip for its length. Tap beside the notes to let go.
- With notes selected, the keys above the bottom bar make them **Shorter** or **Longer**, **Duplicate** them right after themselves, or **Delete** them. **Copy** waits for you to tap where the copy goes. Dragging still looks around, and you can tap another track first. **Paste** puts it at the playhead instead, and **×** drops it. **Select more** lets you tap others too. **Move** opens keys for a step or an octave up or down and a grid line earlier or later. Hold a key to repeat.
- **Chord**, on the drawing button, adds whole chords. A line above the rhythms names the chosen one: tap beside the notes to add it from there up, drag for a longer one, or rest your finger to carry it. Tap the line for the menu. It has chords by name, written like 4:5:6 or 4:5:6:15/8, and folds away when you pick one. They take the nearest steps while the tuning's lock is on.
- To change a chord that is there, tap **Change** at the one you just added, or tap any chord and then the line, and pick another. **Build** puts notes in or takes them out one at a time: tap an interval, or slide around the circle of steps and let go. It stays open until you tap the line or the notes. With a chord selected, a tap beside it adds the next one.
- The bottom bar has undo, playback, **Erase** and the drawing tool. The drawing button shows the tool in hand: hold it and slide up, or tap it, for **Chord**, for **Curve**, or for **Select**, which draws a box around notes.
- Two fingers pan and zoom. **View → Bars** brings back the bars that do the same, and the exact ends of the view.
- **More → HexBoard** puts a [HexBoard](#hexboard) under the notes. In the full view it is as wide as the screen. With Miracle, the button at the end of the row of tunings opens its [chords](#chords) over the notes. **More → Practice** is for [practising](#practice) with your fingers on the picture. Its **Options** fold away.
- The ruler counts bars while the first rhythm shows its lines, and seconds otherwise.

## Notes

- **Draw.** Hold **Draw**, slide up to **Note**, **Curve** or **Select** and let go, or tap it and tap a choice. The keys are N, C and V. A note is held at one pitch. A curve follows your hand.
- **Select.** Tap notes or drag a box around them. With a mouse, hold Shift to add to the selection. Drag a selected note to move everything selected. Drag either end to stretch it, curve and all. **Select all** (Ctrl or Cmd+A) takes the track you are on, and **Edit → All tracks** (with Shift) takes every track.
- **Erase.** Tap **Erase** (E), then tap notes or sweep across them. Dragging with the right mouse button erases without changing tools. One sweep is one step to undo.
- **Copy**, **Duplicate** and **Delete** appear with a selection, and **Paste** once something is copied. Paste puts the notes at the playhead on the active track and moves the playhead behind them. Duplicate repeats the selection right after itself. With Ctrl or Cmd the keys are C, V and D.
- With something selected, **Edit** has **Note values** (exact numbers for a single note), **Transform pitch** (by an exact ratio, by steps of an equal division, by cents, or to the nearest lines) and **Pitch identity**. A note starts out as a plain pitch. Binding it to a degree of a tuning or to an interval makes it follow when that tuning changes.
- **Moving around.** Two fingers pan and pinch in any tool. With a mouse, scroll, or hold Ctrl or Cmd to zoom. The bars above and beside the roll show where you are: drag one to move, or its ends to zoom. The numbers at both ends of each axis can be typed over. **View** has **Fit all** (F) and more. **Focus piano roll** (Shift+F) hides everything else, and Escape comes back.
- Every key is listed under **More → Shortcuts**.

## Tracks

A track's block shows its name, instrument, tuning and rhythm. Grey means that it has none of its own and goes by the project's. Tap the block to work on that track and open its card, and change any of them right there: type over the name, and choose the **Instrument**, **Tuning** and **Rhythm**. An instrument plays the track's own first notes as you choose it; the **♫** beside it opens the whole browser. **More settings** has the root, the order of the tracks and what to copy between them. **+ Track** adds one, which goes by the project's defaults.

The speaker in the corner mutes a track. The slider under it is its level: drag it up or down, or tap a height. While you hold it, the upper right corner of the screen shows the level large. Neither goes to another track. Level and mute last until you open another project, and they apply to WAV files too.

With more than one track, each has its own colour, on its block and on its notes: blue, green, orange, purple, magenta and gold, in the order of the tracks, then blue again.

A track has its own tuning, root, rhythm and instrument. **Project default** goes by the project's. What you show or lock while you are on a track is still so when you come back to it, until you open another project or give it another tuning. While you work on it, those are the lines you see and snap to. Notes on other tracks are faded and can't be picked. Changing the instrument also changes the notes already on the track. Changing the tuning, root or rhythm doesn't.

## Project

The button over the tabs shows what the whole project goes by: its title, and the instrument, tuning and rhythm of every track that has none of its own. Click it to change them. Change one and all those tracks change with it. A new track starts without any of its own.

The lists of tunings and rhythms have those of the project, and **Add tuning…** or **Add rhythm…** at the end. That goes to **Tuning & rhythm** to choose one, which becomes the default. **No tuning** and **No rhythm** go without: the lines and the lock go too. What is there stays under **Tuning & rhythm**, where any of it can be shown and locked again. Until you choose a default, the first one that is shown counts as it. A saved file is named after the title. A project with a title or a default tuning or rhythm doesn't open in a version of the Studio from before January 2027.

## Tuning

The tunings are in the first row of **Tuning & rhythm**. Each has a name, which opens its panel, an eye that shows or hides its lines, and a lock that snaps notes to them. One that notes snap to is tinted, and the name of a hidden one is grey. **Add** beside the tunings adds one. **T** opens the panel too. In a wide window it stands beside the notes, and stays open while you draw and edit them. In a narrower one it lies over them.

The kinds are on the left, and the notes of one are drawn beside them:

- **Equal** has the steps around a circle: tap the number to type one, and set the period below, as a ratio or in cents.
- **Just** has a lattice, with 3 across and 5 up: tap a ratio to take it out, or a hollow one to add it.
- **MOS** has a horogram: tap a ring, or use − and + beside it, and set the generator with the slider.
- **Tempered** has the temperament at the top, with the commas that it tempers out. Tap it for the others: nine to begin with, and all 47 under them. Below are its [scale and its tuning](#temperaments).

Looking at another kind changes nothing. What you tap does, and you hear it: the song from its start, or the scale and a chord for an added tuning. Notes on the old lines go to the nearest new ones, while the tuning's lock is on, or in another tuning of the same temperament to the same place as before. The next tap takes the place of the last until you tap **Done**, so one undo goes back to where you began.

### Temperaments

A temperament, its scale and its tuning are three choices, and each can be changed without the others.

- **Scale.** − and + go through the sizes that are a MOS. *Miracle* has buttons for its own: 10 or 11 notes, Blackjack, Canasta and StudLoco.
- **Tuning.** Tap one after another to compare them: the piece starts again in each.
  - **Best:** *CWE* weighs all intervals, with pure octaves. *WE* does too, and stretches or squeezes the octave. *Minimax* has the smallest largest error, and *LS*, least squares, the smallest squared ones.
  - **Equal:** the equal divisions up to 99 that have the temperament.
  - **Pure:** one interval exactly in tune. Meantone with a pure 5/4 is quarter-comma. **Own ¢** takes a generator in cents.
- Above them are the size of the generator, and how many cents each simple interval is off.
- **Notes keep their place.** A piece can go from 72 to 31 to CWE and back, and is the same again. In 10-EDO, Blackjack's 21 notes have 10 pitches, and they are still 21 notes when you leave it. From then on they are tied to the tuning, so they also follow its root.
- Going to another temperament moves notes to its nearest lines, since the places there mean something else.

**Your own temperament.** Under the list, type commas, such as `81/80 126/125`, or two equal divisions, such as `12 & 19`.

- If more commas are needed, it says how many and offers some. If the commas leave only one equal division, it offers that.
- **EDO limit** is the highest prime that two equal divisions are compared in. It has no effect on commas.
- One that is in the list of 47 gets its name there. Any other is named for two equal divisions, as in *8 & 19*.

**Hear a comma.** Tap one beside **Commas**. You get a progression whose chords add up to it: for 81/80 in Meantone it is I vi ii V I.

- **▶ Just** plays it three times round with pure intervals, and each time it ends a comma off. **▶ Tempered** plays it in the tuning at hand, and it comes home. In the picture the red line is the just roots and the blue one the tempered ones.
- **Add just** and **Add tempered** put two rounds on the piano roll, from the playhead. The tempered notes go along when you change the tuning. The just ones have pitches of their own.

**When the octave is several periods.** *Pajara* repeats at the tritone, and others at a third, a quarter or a smaller part of the octave. Steps are still numbered through the whole octave, so each number is one interval over the root: 4:5:6:7 in Pajara[12] is 0 4 7 10. The root has the solid line and the gold keys. Where the tuning begins again, the line is dashed and the key has a gold edge.

The name in the row says it all: *Blackjack · 31edo*, or *Orwell[22] · CWE*. A song that uses a tuning which was worked out, or with notes that share a pitch, can't be opened by copies of XenStudio from before January 2027.

Beside the notes, each line is named by its step. Where two tunings meet and there is no room for both names, `0\31+1` means one more.

**More** has the rest:

- **Root note**, **Octave** and **Hz.** Tunings that you add share the root of the first one, and move with it.
- **Exact values:** your own ratios and period for a just tuning, with a few more sets such as Bohlen–Pierce, and the generator, such as `5^(1/4)`, the number of notes and how many are below the root for a tempered one.
- **Notes move with the tuning** says what notes tied to it do when you change something here: go along, or keep their pitch.
- **Scale**, for the first tuning: moment-of-symmetry patterns and their modes, common 12-note scales, or tap degrees on and off.
- **Colour and lines:** its colour, opacity and line style. **Remove tuning** leaves the notes where they are.
- **Scale analysis & tuning files** analyses a scale, makes tonality diamonds, maps scales through 47 temperaments, and writes Scala (`.scl`, `.kbm`), AnaMark (`.tun`) and MIDI tuning (`.syx`) files.
- **Tonal references** is the full list behind the panel, with several independent roots.

A degree can have a name, from a link or from the member list in **Tonal references**. Names stand beside the roll instead of step numbers, and beside each note on that degree. They are saved with the project, and go when you choose another tuning. The font `Secor Signs` supplies the Sagittal signs for 72-EDO and George Secor's signs of 1975 ([licence](../src/SECOR-SIGNS-OFL.txt)).

## Rhythm

The rhythms are in the second row of **Tuning & rhythm**, and **Add** there sets up another. Open the Rhythm panel with a rhythm's name, or press **R**. ♩ is always one beat.

- **The top row** has the tempo, the metre and subdivision of the lane called `main`, and switches for all lanes: **Guides**, **Snap time** and **Metronome**. **Grid lines** adds plain lines for seconds and Hz.
- **Lanes.** Each rhythm is a lane with a time signature (or a number of pulses in a span), a subdivision, and **Show**, **Snap** and **Click**. In its strip, tap a beat to accent or silence it, and drag to shift the lane. **+ Pulses** adds a cross-rhythm such as 3:2. The arrow opens the same choices for bars, beats and subdivisions separately, and the swatch the lane's name and style. Below the lanes it says how often they all line up.
- **Tempo.** One tempo, or a list of points with steps and ramps between them. The **Tempo lane** draws it lined up with the roll: drag a point, Alt+click to add one, Delete to remove it.
- **Editing.** Notes are anchored to seconds, and stay where they are when the tempo changes, or to beats, and move with it. Here you choose which, for new notes and for the selection. **Quantize group onset** moves the selection to the nearest line, as one.
- **Metronome.** The button in the lane turns it on. Here are how clicks that coincide sound, and a click without notes.

Changing a lane never moves a note. Tuning and rhythm snap separately. With **Snap time** on, drawing fills whole cells of the grid.

## Sound

Tap a track to choose its instrument. **Project default** there makes that track follow the project again. The default itself is among the [project's](#project). **Master** changes the volume of the whole mix.

**Sound → Instrument** opens a panel beside the roll. The volume of everything, and **Hear notes while drawing**, are next to it. **Browse** searches the bank of 114 instruments: arrow keys move, Enter chooses, Space plays the highlighted one. **Play** has four main controls, the level and an A/B comparison. **Edit** has the sources, filter, effects and modulation. **Library** keeps your own patches in this browser and moves them in and out as files. **Mix** has buses, effects and expression for a selected note.

**Assign to selection** gives the selected notes the instrument. With nothing selected, the panel is about the track you are on: it opens on that track's instrument, and **Set for** the track changes it, for the notes already there too. **Set project default** gives it to every note without one of its own. A project with one plain track has only that default. If you edit an instrument that several notes share, choose between **Update shared instrument** and **Apply to selection as new instance**. In **Browse**, *light*, *moderate* and *heavy* say how much work an instrument is for your device.

If a project uses a sample that isn't here, **Locate asset…** takes the file and checks that it is the right one.

If playback stutters, choose another profile under **More → Playback profile**, or **Calibrate this device** first. If the line reaches notes before you hear them, pause and raise the delay under **More → Audio sync**. If it arrives late, reduce the delay or use a negative value to move the line ahead. Try 10 ms at a time. Reset returns to the browser’s timing estimate. This browser remembers your setting. A link with `?xen-sync-ms=110` sets it once.

## HexBoard

**HexBoard**, at the right end of the row of tunings, or **B**, shows which keys of a [HexBoard](https://github.com/shapingthesilence/HexBoard) play the tuning of the track you are on, and which play the notes.

- **Keys.** Each has the name of its step, and the tonic is gold. The lightest keys are the scale that the tuning's chain of fifths or generators begins with, and the ones that join it later are darker. In just intonation they are darker with each prime. Steps outside the scale are faded.
- **Notes.** Every note on the screen has its key marked in the colour of its track. The keys to press at the playhead are full, and a line leads from each to its note. Point at any notes to see their keys instead, with a dark ring on the one under the mouse. They stay lit while you go to the board. **Previous** and **Next** move the playhead from notes to notes. Selected notes are burgundy.
- When several keys play a pitch, the marked one is the easiest, and the others have only a ring. Each track is followed along the rows, from key to key, with a few notes at a time under one position of the hand. The lower tracks are for the left hand and the upper ones for the right, when the layout lets them. A pitch keeps its key in a track, and can have another in another track, so it helps to have each voice on a track of its own. A note without a key is drawn with a broken line, and pitches that the board doesn't have are tinted on the roll. Press a key, and the notes that it plays stand out.
- **Place.** Beside the notes, the board is turned so that each key is level with its line. Scroll over it to move both, or press **Level** to turn it the way it lies on a table. **Below** puts it under the notes, with the layouts next to it, and the notes to play say the names of their keys. Drag its upper edge for its height, or double-click that for the usual one. A narrow window has it below.
- **Layouts.** *Compact* has the whole tone and the semitone next to each key, so chords stay close together. *Bosanquet* rises from left to right like a keyboard, with the sharps above. *Wicki–Hayden* has whole tones in a row, the fifth up to the right and the fourth up to the left. *Harmonic table* has the fifth above and its two thirds on either side, so three keys that touch are a triad. *In order* goes up one step to the right. **−** and **+** change how many steps higher the next key is, in the direction of the arrow. **Flip H** mirrors the note assignments left to right and **Flip V** mirrors them top to bottom. The board switches to its physical orientation for a flip. **Fit** moves the layout to cover as many notes of the piece as possible and keeps the layout’s shape. It moves the tonic button when another button reaches more notes. A moved tonic stays in the session and is included in the HexBoard export.
- **A song keeps the layout** that you choose in it, one for each of its tunings, and choosing is a step to undo. Until then it has the one that you chose last for such a tuning. Copies of XenStudio from before this was added can't open a song that keeps one.
- **Miracle** begins with the grid of Erv Wilson, in which the next keys are 1, 10 and 11 secors along the chain. It is turned a quarter, because that way all 21 notes of Blackjack are on the board. *Compact* and *Bosanquet* keep most chords under one hand, and *In order* goes up one step to the right. Above the board it says how far along the chain each direction goes. A piece in 72-EDO with a scale of Miracle chosen, like the files of *What Blackjack can do*, has the same board and the same chords.
- **Playing.** Press keys with the mouse or your fingers, and slide from one to the next. With **Shift** they stay down until you let it go. You hear the instrument of the track. Nothing is written.

### Layout & export

Press **Layout & export** (the sliders beside the layout name). Expand **Advanced layout** to edit the settings. Fold it away to enlarge the preview. Your edits stay in place while you switch views. The picture shows the buttons that play notes. The seven command buttons at the side of a real board are left out. The small arrow points to the top of the board, so you can see which way round it lies. Press a key to hear it and see its number, period and frequency. The preview opens with the same pitches and registers as the board beside the roll. **As on board** uses the quick layout, including a custom step or a shift. To work with the generator chain, choose **Compressed**, **Bosanquet**, **Period and generator** or **Custom musical axes**. Miracle also offers **Wilson** and **Compact**.

- **Scales** filters the available sizes. **Target scale** sets the number of pitches in a period. **Target mode** chooses which of those pitches becomes the tonic. In an equal division the generator is the nearest fifth that reaches every step. A tuning without a generator chain keeps its own steps.
- **Base subset** chooses a smaller scale with two step sizes, large (L) and small (s). **Base subset position** moves that group along the chain. The lightest keys belong to it. Bosanquet uses L and L − s for its axes, Compressed uses L + s and L. For custom axes, enter the periods and generators to the right and up-right. Their determinant must be +1 or −1.
- **Musical rotation** moves the intervals around the keys in 60° steps. **Board orientation** turns the whole picture in 90° steps. **Tonic button** moves the root, and **Register** raises or lowers the layout by whole periods. **Show period labels** adds the signed register under each key name.
- **Period wrapping** repeats the target scale. With it off, the two musical axes continue across the board. Keys outside the target are silent unless you enable them. With wrapping on, **Scale order** keeps consecutive degrees in one register until the scale starts over. When a scale has no single order, the editor reports that it uses copy shifts.
- **Column shift** counts keys to the right and **Row shift** counts rows down-right on the unturned board. Negative numbers go the other way. **Reverse placement** reverses both. Choose **Manual copy shifts** to set how many periods higher or lower each copy sounds, including zero for a unison. Keys marked × have conflicting pitches. Change the shifts or press **Reset / Auto** before using or exporting the map. **Reset layout** restores the starting settings.

**Use on board** applies the preview to the screen, practice and a connected HexBoard for this session. A star marks the edited layout. Pick a quick layout to leave it. Saving the song keeps its quick layout. **Export for HexBoard** downloads the preview independently as a JSON tuning bundle. Open it in the [HexBoard companion app](https://shapingthesilence.github.io/HexBoard/), review the tuning and use **Save to HexBoard** with firmware that supports cents tables and explicit button assignments.

**With a real HexBoard,** plug it in with a USB cable and press **Connect**, in Chrome or Edge, and allow MIDI devices when the browser asks. Its keys then play these notes with the instrument of the track, and its lights show the same picture. The tuning is white and dimmer, and the tonic gold. Notes have the colour of their track, bright for the ones to press and dimmer for the others on the screen, and selected notes and chords from the list are red. Only the keys of the notes change: the rest of the board keeps its light. Turn its knob for the next or previous notes, and press it to play and pause. **Lights** makes the lights dimmer. It stays connected while the picture is closed. **Connected** gives the board back to itself, and so does closing the page or holding the knob for five seconds. One tab of XenStudio has the board at a time: connect in another, and the first lets go of it. If another program or page is using it, close that first.

### Chords

**Chords**, beside **HexBoard**, has every chord of a temperament in which any two notes are an interval of the 15-odd limit within its primes. Miracle has 1,250, of which 939 are in Blackjack, and they open with the HexBoard when you have chosen it and tap **Done**. Every other temperament has its own list, worked out from its commas, and so has one that you make yourself. In *Pajara* and others that divide the octave into equal periods, **Root** goes through all of them.

- **From the list to the board.** Click a chord, and you hear it and see its keys. In a piece that you open, the board shows its notes until you do, and **Previous**, **Next** or the knob go back to them. It opens under its row: **Root** goes through the notes of the scale that it can stand on, each picture is another shape of it, and **Place** is where on the board that shape lies.
- **From the board to the list.** Press keys, on the screen or on a real HexBoard, and the list has the chords with those notes. On the screen they stay lit: press a key again to let go of it, or **Clear keys** for all. A real one goes back to what it showed. Notes that you select on the roll find their chord too.
- **On the roll.** **Add at playhead** puts in the shape that you see, a beat long, and moves the playhead on, so the next chord follows it. **Draw it** hands the chord to the drawing tool.
- **Order.** **Just** chords are ratios of whole numbers, and **Tempered** ones exist only because the temperament leaves out small differences, which are named. **Sort by** groups them by the first interval they have out of 3/2, 5/4, 6/5 and so on, with the chord they grow from, by kind, by number of notes or by the scale they first fit. **More filters** has the number of notes, the grade, and intervals that a chord must have. **All of Miracle** has the ones that need a longer chain too.
- **Fingers.** **L**, **R** and **L+R** grade a chord for the left hand, the right and both: **A** easy, **B** fair, **C** a stretch, **D** awkward, on the layout you have. Choose a hand to see which finger goes where, or **Ratios** for the notes. From six notes up it takes two hands. The grades come from an estimate of a typical adult hand, and nobody has tested them on an instrument, so trust your own hands first.

### Practice

**Practice**, beside **HexBoard**, is for learning a piece on the board. It lights what to play in the colours of the tracks: bright for the keys to press, and dim for the ones after them. A key that you press by mistake is red. It works with a real HexBoard, and with the mouse or fingers on the picture.

- **Step by step** has no clock. The board waits until all the keys of a step are down and no wrong one is, and goes on. **Hear it** plays the step, and **Back** and **Skip** move. At the end it says how many steps were right at the first try, and is ready to go again.
- **In time** plays the piece after about a bar of clicks, from 20 to 150% of its speed, without the notes that are yours. A press within 40 ms of its note is on time, and up to 130 ms off it counts for less. Wrong keys count against you, and the same key twice doesn't.
- **What to play.** Choose the tracks: one is one hand, and the piece plays the others in time. **Whole piece** or **Selected notes** is the part. Select notes on the piano roll before you open it, or while it is open.
- **Click** goes on after the count-in, **Hear my notes** has the piece play yours as well, and **Repeat** begins again after each run. **Lights** can also show only the keys to press now, or none, to play from the notes.
- **How it went.** A grade from **A** to **D**, what you missed, how late or early you are on average, and each hand on its own. The notes on the roll are gold, or red and broken where you missed them. Below is what may help: the weakest bar to practise by itself, another speed, or **Allow for 30 ms** when you are always as late, which may be the sound and not you. This browser remembers your best run of each piece.
- **From the board.** Press its knob to hear the step, or to start and stop. Turn it for another step, or for the speed.

Nothing in the piece changes, and **Done** goes back to it.

## Recording

1. Add a tuning with **Add** beside the tunings, or record free pitch without one.
2. Choose a track and put the playhead where the take begins. Open the microphone, at the upper right. **Turn mic on** shows your pitch without recording. **Record** starts a take.
3. Sing or play one line, with headphones on. The dot is your pitch, the ring is the target, and the reading says how many cents you are above or below. Quiet or unpitched moments leave gaps.
4. Stop, then play it back. **Pitch lock** pulls the take towards one tuning, or towards whatever is locked on the roll (**Locked pitch lanes**). It works on the recording afterwards, so nothing you sing live reaches the speakers. The faint line is what you sang and the strong one is the corrected pitch. **Correction** sets how much, and **Off** brings the original back.
5. **Original WAV** and **Tuned WAV** save the take. **Load audio** brings one back at the playhead, or at its own start time if XenStudio named the file.

Takes stay in this tab. Save them as WAV before you close it: project files, recovery and MIDI don't have them. **File → Download WAV** does include them. Each take gets a track of its own. There is room for eight, up to two minutes each. Closing or hiding the page stops the recording.

It listens for one pitch at a time, from about 55 to 1500 Hz. Chords, noisy attacks and fast slides can confuse it, and large corrections can be heard. Compare with the original before you keep one. The delay of the microphone can shift a take slightly.

## Files

- **Save** downloads the project as a file, and **Load** opens one. The format is described in [XenCore](https://github.com/NickVuci/XenCore/blob/master/docs/PROJECT_FILE.md). It keeps ratios, beats and tunings exact. A file that isn't valid is refused as a whole.
- **Recovery** keeps a working copy in this browser as you go. After a restart, **More → Recovery** offers the last copy or the one before. It isn't a backup: a browser can clear it. Save a file.
- **File → Download WAV** renders the mix in stereo, up to five minutes and 4,096 notes.
- **File → Download MIDI** writes a file for a DAW, and says what MIDI couldn't carry. **MIDI options** chooses MPE, one track per voice, or plain notes with tuning files. Set the synth's pitch-bend range to the one you exported with. [How each works](https://github.com/NickVuci/XenCore/blob/master/docs/MIDI_EXPORT.md).
- The loop button is between **Redo** and **Stop**. The metronome and microphone are at the upper right, and in focus view in the bar at the bottom.
- **L** or the loop button repeats the project from the start. A WAV has it once.

## Generalized Tonnetz

**More → Generalized Tonnetz** opens it in a new tab.

In the [Generalized Tonnetz](https://generalizedtonnetz.nickvuci.com/), select **Progression**, tap triangles in order and choose **XenStudio**. The progression opens here as a **Bass** and a **Chords** track. These sessions have a recovery copy of their own, and the link always opens the original again, so save the project to keep your changes.

Other pages can link the same way. The address is `https://nickvuci.github.io/XenStudio/#tonnetz=` followed by one of these as URI-encoded JSON:

| | Form | Each row, target or note |
| --- | --- | --- |
| 1 | `[1, edo, referenceHz, bpm, rows]` | `[rootDegree, diagonalSteps, rightSteps, bassVertex, eighthNotes]`. The three pitches are the root, root + diagonal and root + right. The bass vertex counts from 0 and sounds two octaves below the reference octave |
| 2 | `[2, kind, equave, referenceHz, bpm, rows]` | With `kind` a number of equal divisions (1–311) or `"ji"`: `[eighthNotes, bassIndex, ...pitchClasses]`, where pitch classes are degrees from 0 or reduced ratios. The first sets the upper voicing, lower ones rise by an equave, and the bass drops a whole number of equaves, about two octaves. With `"hz"`: `[eighthNotes, bassHz, ...upperHz]`, voiced already |
| 3 | `[3, divisions, period, referenceHz, bpm, targets, voices]` | A target is `[step, name]` within one period, and step 0 has to be there. A voice is `[trackName, notes]` and a note `[startEighth, eighthNotes, step]`, in any period, on a target. The targets become the scale, and each voice a track |

Notes are anchored to beats, and in all but the `"hz"` form to degrees. The first two forms take up to 128 steps of 16 upper voices. The third takes 16 voices of 1,024 notes, with names up to 32 characters.

## Lessons

A page on the same site can frame XenStudio with `?xen-lesson=` and `ji-melody`, `ji-chord` or `ji-lab`, and then call `openXenStudioLesson` in it (or `openXenRollLesson`, its older name). IntroToXen's lessons use this. A lesson has its own recovery copy.

## Testing Centre

Open <https://nickvuci.github.io/XenStudio/?xen-tests=1> for the Studio with a list of guided tasks beside it, starting with **Quick smoke**. It watches what you do on a scratch project and asks what you saw and heard. Your own project is left alone. **Report feedback**, under **More**, shows you everything a report contains before you send it. [How it works](TESTING_CENTRE.md).
