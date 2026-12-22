/**
 * Punching a score tape for T746 from the one recording of the CSIRAC music.
 *
 * `docs/csirac-sample-abc.mp3` is four and a bit seconds of Paul Doornbusch's
 * reconstruction. The Melbourne *Age* of 27 July 1960 reports CSIRAC humming
 * *Lucy Long*, and `player.cvt` — Cherry's music programme — is headed with that
 * name, so this is what the fragment is taken to be. It is eight notes, and
 * nothing in `Tune1.mus` matches them, so the tune was not otherwise to hand.
 *
 * This works the recording back into a score tape: measure each note, name the
 * semitone, and choose the duration digit that makes the player hold it for as
 * long as the recording does.
 *
 *   node tools/make-lucy-long.mjs
 *
 * The output goes to `public/tunes`, which is where tapes punched by this
 * project live. `public/tapes` is an archive of CSIRAC tape images and nothing
 * here writes to it.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "tunes");

/** The lowest note the player can sound, and so the whole of its scale. */
const BASE_HERTZ = 62.5;

/**
 * The recording, note by note.
 *
 * `at` and `held` are seconds, read off the amplitude envelope at a
 * millisecond: the speaker is silent between one note and the next, so the
 * boundaries are not in doubt. `hertz` is the strongest component of the note's
 * spectrum.
 *
 * `semitone` is which of the player's 39 tone loops to use, and it is *not*
 * simply the measured pitch rounded. A loop that sends several words a
 * revolution has its energy spread over the harmonics of the revolution rather
 * than sitting on the pitch, so the loop has to be chosen by what it sounds
 * like. Six of the eight are the obvious rounding; the two E4s are not, and
 * `naive` records what rounding would have said so the difference is on the
 * face of it:
 *
 *   The recording's E4 has its components spaced 52 Hz apart, so its tone loop
 *   goes round every 19.2 ms, and the strongest of them are 312, 677 and 989 Hz.
 *   Semitone 28 is a 19 ms loop and gives 316, 684 and 1000. Semitone 29 is a
 *   24 ms loop and sits at 333, 667 and 1000 — the wrong revolution as well as
 *   the wrong pitch. Rounding says 29 because autocorrelating the note reads it
 *   as 326.8 Hz, which is a lag between two of its components and not a pitch
 *   the note has; the strongest component, 312.5 Hz, is what is written here.
 *
 * `beats` is the duration digit, and it is searched for rather than measured:
 * the player is run with each digit in turn and the one whose note comes nearest
 * the recording's own onset-to-onset spacing is kept. The decoder leaves 43 ms
 * between one note and the next whatever the digits say, and that is allowed
 * for. Six notes then land within 20 ms; the two E4s are 37 ms short, because
 * the next digit up overshoots by 39.
 */
const RECORDING = [
    { at: 1.043, held: 0.21, hertz: 195.4, semitone: 20, beats: 3, name: "G3" },
    { at: 1.273, held: 0.611, hertz: 163.6, semitone: 17, beats: 10, name: "E3", restFor: 2 },
    { at: 2.113, held: 0.207, hertz: 163.6, semitone: 17, beats: 3, name: "E3" },
    { at: 2.34, held: 0.205, hertz: 175.1, semitone: 18, beats: 3, name: "F3" },
    { at: 2.567, held: 0.208, hertz: 195.4, semitone: 20, beats: 3, name: "G3" },
    { at: 2.8, held: 0.406, hertz: 312.5, semitone: 28, beats: 6, name: "E4", naive: 29 },
    { at: 3.217, held: 0.395, hertz: 312.4, semitone: 28, beats: 6, name: "E4", naive: 29 },
    { at: 3.63, held: 0.652, hertz: 261.0, semitone: 25, beats: 11, name: "C4" },
];

/**
 * How hard the speaker is driven, as a row.
 *
 * `31 31 Y` sets the word to ten digits and p20, and that is not a guess: of the
 * words T746's own tune tapes use, it is the one whose digit train comes nearest
 * the recording, matching the energy above a kilohertz to within a decibel on
 * every sustained note. See `speaker.ts`.
 */
const LOUD = "31 31 Y";
/** An empty control row sets the word to zero, which is how a rest is made. */
const SILENT = " 0  0 Y";

/** How far a chosen semitone sits from the pitch measured off the recording. */
function centsFrom(hertz, semitone) {
    return 1200 * Math.log2((BASE_HERTZ * 2 ** (semitone / 12)) / hertz);
}

/** A note row: two scale-32 fields, then the X and Y columns. */
function row(pitch, beats, comment = "") {
    const punched = String(pitch).padStart(2) + " " + String(beats).padStart(2) + "  ";
    return comment ? punched + " " + comment : punched;
}

const notes = RECORDING.map((note) => ({ ...note, cents: centsFrom(note.hertz, note.semitone) }));

const rows = [
    "       * Lucy Long, worked back from the one recording of the CSIRAC music",
    "       *",
    "       * Four seconds of Paul Doornbusch's reconstruction survive as",
    "       * docs/csirac-sample-abc.mp3. The Age of 27 July 1960 reports CSIRAC",
    "       * humming Lucy Long, and player.cvt is headed with that name, so this",
    "       * is taken to be it. Punched by tools/make-lucy-long.mjs, not",
    "       * recovered from CSIRAC: it is a transcription, not a tape image.",
    "       *",
    "       * Each note, as measured and as punched:",
    ...notes.map(
        (note) =>
            `       *   ${note.name.padEnd(3)} ${note.hertz.toFixed(1).padStart(6)} Hz` +
            ` -> semitone ${String(note.semitone).padStart(2)}, ${String(note.beats).padStart(2)} beats` +
            ` (${note.cents >= 0 ? "+" : ""}${note.cents.toFixed(0)} cents` +
            `${note.naive ? `; rounding would say ${note.naive}, which is the wrong loop` : ""})`,
    ),
    "       *",
    "       * The player's scale is 62.5 x 2^(n/12) Hz, which comes out about a",
    "       * third of a semitone above the recording. That is a clock difference,",
    "       * not a tuning error: see docs/player.md.",
    " 0  0  ",
    LOUD + "   the speaker word: ten digits and p20",
];

for (const note of notes) {
    rows.push(row(note.semitone, note.beats, note.name));
    if (note.restFor === undefined) continue;
    // A rest is the speaker silenced, a note to use up the time, and the speaker
    // set going again. T746's own tapes separate repeated notes the same way.
    rows.push(SILENT + "   silence");
    rows.push(row(note.semitone, note.restFor, "the rest"));
    rows.push(LOUD + "   and on again");
}

// Blank tape: the player stops at the first row it reads as nothing.
rows.push(" 0  0  ", " 0  0  ", " 0  0  ");

mkdirSync(OUT, { recursive: true });
const path = join(OUT, "LucyLong.mus");
writeFileSync(path, rows.join("\r\n") + "\r\n");

console.log(`LucyLong.mus  ${rows.length} rows`);
for (const note of notes) {
    console.log(
        `   ${note.name.padEnd(3)} ${note.hertz.toFixed(1).padStart(6)} Hz ->`,
        `semitone ${String(note.semitone).padStart(2)}`,
        `(${note.cents >= 0 ? "+" : ""}${note.cents.toFixed(0)} cents),`,
        `${String(note.beats).padStart(2)} beats`,
        note.naive ? `  [rounding would say ${note.naive}]` : "",
    );
}
