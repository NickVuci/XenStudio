# Recording in XenStudio

1. Add a tuning using **+** on the left. You can also record free pitch.
2. Choose a track and position the playhead. Open the microphone next to Stop, including in Focus. **Turn mic on** shows live pitch without recording. **Record** starts a take directly. Allow microphone access in your browser.
3. Sing or play a single line. The dot follows the detected frequency in Hz. A ring shows the target and the cents reading tells you how far above or below it you are. Quiet or unpitched regions leave gaps in the line. Use headphones to keep playback out of the microphone.
4. Press Stop, then Play. Choose **Pitch lock** before or after recording. Select one tuning or follow the locked pitch lanes. The original trace stays blue and the target is orange. Reduce Correction for a lighter effect. Off restores the original. Retuning runs on the recorded audio after capture, with no live microphone sound routed to the speakers.
5. **Original WAV** and **Tuned WAV** download the selected take. **Export audio** includes audible takes alongside the project. **Load audio** reads the first channel and places it at the playhead, or restores the start time in a XenStudio or legacy XenRoll WAV filename.

## Session limits

Audio stays in the tab. Save WAV files before closing it. Project JSON, automatic recovery, MIDI and note history do not include takes. Each new take gets a separate track with the active track’s defaults. Earlier takes play alongside it. Use Tracks to mute individual recordings. Use the selector to unmute or delete them. Removing a track silences its recording. Undo restores the link during the session. There is space for eight takes of up to two minutes each.

If Record switched on the microphone, it switches off after the take. If you turned on pitch tracking separately, use **Turn mic off** when finished. Hiding the page stops capture. The browser must support microphone access and AudioWorklet.

This version is for one pitched source at a time, roughly 55–1500 Hz. It uses a YIN-style detector and pitch-synchronous overlap/add. Noisy attacks, chords, rapid slides and large corrections can cause mistracking or audible artifacts. Compare the original before keeping a correction. Device input latency can affect alignment.
