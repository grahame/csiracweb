/**
 * Punching tune tapes for CSIRAC.
 *
 * CSIRAC had no sound hardware. The loudspeaker was wired to destination P,
 * and the pitch you heard was simply how often a program sent a word there.
 * So a tune is written as a straight run of commands: send a word to the
 * speaker, mark time for a few commands, send another. The note is the
 * spacing.
 *
 * Rows at the head of a tape are read into store by the machine itself, one
 * row to one word, and run from 0 0, so nothing else is needed around them:
 * no primary to write and no control statements. That does cap a tape at the
 * 768 words the sequence register reaches before it turns over, which at four
 * or five hundred commands a second is about a second and a half of music.
 * These are motifs, not performances.
 *
 * `public/tapes` holds tape images, and a tape image is an archive: nothing
 * should rewrite one by accident. So this checks by default and reports what
 * it finds, and only punches fresh tapes when told to.
 *
 *   node tools/make-tunes.mjs            check the bundled tapes still match
 *   node tools/make-tunes.mjs --write    punch them again
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TAPES = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "tapes");

/**
 * How long one memory cycle took, and so what a given spacing sounds like.
 *
 * CSIRAC's commands did not all take the same time. The store was mercury
 * delay line, a memory cycle is one revolution of it and lasted a millisecond,
 * and a command took two, three or four of them depending on where it and the
 * address it names sat in the revolution. Every row punched here names address
 * 0 0, which is never late, so a row costs two memory cycles unless the row
 * itself lands late in the revolution, which three addresses in every sixteen
 * do. See `instructionCycles` in src/emulator/machine.ts.
 */
const MEMORY_CYCLE_SECONDS = 0.001;

/** The three positions in a delay line's revolution that cost an extra cycle. */
const LATE_IN_THE_MEMORY_CYCLE = new Set([12, 13, 14]);

/** What a row costs, given the address it will be stored at. */
function cyclesAt(address) {
    return LATE_IN_THE_MEMORY_CYCLE.has(address % 16) ? 3 : 2;
}
/** The sequence register turns over at 24 0, so a tape cannot run past it. */
const MAX_COMMANDS = 768;

/** Mark time for one command. Z Z moves zero to nowhere. */
const REST = "20 20";
/** PL T sends a one to the stop gate, which halts the machine. */
const STOP = "25 31";

/**
 * How loud a note is.
 *
 * The speaker was driven by the digits of the word sent to it, so a word with
 * more digits set drives it harder. That is what "variations in the digit
 * trains" means, and it is the only volume control CSIRAC had.
 *
 * `PL P` sends a one, a single digit out of twenty, which is as quiet as it
 * gets. Building a word of n ones in the accumulator first and sending that
 * with `A P` is n times louder.
 */
function loudness(digits) {
    if (digits <= 1) return { prelude: [], pulse: "25 10" }; // PL P, a single digit

    // A = 1, then double and add one for each further digit wanted, which walks
    // A through 1, 3, 7, 15 and so on: a word of n ones.
    const prelude = ["25  4"]; // PL A
    for (let n = 1; n < digits; n++) {
        prelude.push(" 7  4"); // TA A, twice the accumulator back into it
        prelude.push("25  5"); // PL PA, add a one
    }
    return { prelude, pulse: " 4 10" }; // A P, the accumulator to the loudspeaker
}

/** The period a wanted pitch asks for, in memory cycles. */
function periodFor(hertz) {
    return 1 / (hertz * MEMORY_CYCLE_SECONDS);
}

/** Equal temperament, so the wanted pitch can be named in the usual way. */
const SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function pitchOf(name) {
    const [, letter, accidental, octave] = /^([A-G])([#b]?)(\d)$/.exec(name);
    const semitone =
        SEMITONES[letter] + (accidental === "#" ? 1 : accidental === "b" ? -1 : 0) + 12 * (Number(octave) - 4);
    return 440 * 2 ** ((semitone - 9) / 12);
}

/**
 * Turn notes into rows. A note is [name, milliseconds], and a rest is
 * [null, milliseconds].
 *
 * A note can also be given as a bare number of commands, `[{ every: n }, ms]`,
 * for the things the manuals specify as a loop rather than as a pitch. The
 * hoot stop is one: section 4 gives it as the two command loop `31 31 K P` /
 * `31 30 K PS`, and calling that "B4" would be putting a name on it that
 * CSIRAC's own paperwork never did.
 */
function punch(notes, digits) {
    const { prelude, pulse } = loudness(digits);
    const rows = [];
    const tuning = [];
    let clock = 0;

    /** Punch a row, and charge the clock for what it will cost where it lands. */
    const emit = (row) => {
        clock += cyclesAt(rows.length);
        rows.push(row);
    };
    for (const row of prelude) emit(row);

    for (const [name, ms] of notes) {
        const end = clock + ms;
        if (name === null) {
            while (clock < end) emit(REST);
            continue;
        }

        const period = typeof name === "object" ? null : periodFor(pitchOf(name));
        const label = typeof name === "object" ? `every ${name.every}` : name;
        const sent = [];
        if (period === null) {
            // A loop given as a number of commands rather than as a pitch: punch
            // it as written and report whatever pitch it comes to.
            while (clock + name.every * 2 <= end) {
                sent.push(clock);
                emit(pulse);
                for (let pad = 1; pad < name.every; pad++) emit(REST);
            }
        } else {
            // Whole commands are all there is, so a word can only go to the
            // speaker on a command boundary and the gap between two of them
            // lands either side of the period wanted. Each word goes at whichever
            // boundary is nearest its ideal moment, and the ideal moments keep
            // running on by the exact period, so the error falls back the other
            // way next time instead of piling up. That dither is what keeps a
            // note in tune, and it is the trick T746's own tone loops use.
            let target = clock;
            while (clock < end) {
                const cost = cyclesAt(rows.length);
                if (clock + cost / 2 >= target) {
                    sent.push(clock);
                    target += period;
                    emit(pulse);
                } else {
                    emit(REST);
                }
            }
        }
        if (sent.length > 1) {
            const actual = 1000 / ((sent[sent.length - 1] - sent[0]) / (sent.length - 1));
            const wanted = period === null ? actual : 1000 / period;
            tuning.push({
                name: label,
                spacing: period === null ? name.every : Number((1000 / actual).toFixed(2)),
                actual,
                cents: 1200 * Math.log2(actual / wanted),
                named: typeof name !== "object",
            });
        }
    }

    rows.push(STOP);
    return { rows, tuning, cycles: clock };
}

function tape(title, notes, extraComments = [], digits = 1) {
    const { rows, tuning, cycles } = punch(notes, digits);
    if (rows.length > MAX_COMMANDS) {
        throw new Error(`${title}: ${rows.length} rows, past the ${MAX_COMMANDS} the machine reaches`);
    }

    const seen = new Map();
    for (const note of tuning) if (!seen.has(note.name)) seen.set(note.name, note);

    const heading = [
        `       * ${title}`,
        "       * A tune is the spacing between words sent to the loudspeaker:",
        "       * 25 10 is PL P, a one to destination P; 20 20 is Z Z, a command",
        "       * of marking time. The machine runs at the speed CSIRAC ran at,",
        "       * so this is the pitch and the pace the loudspeaker really had.",
        ...extraComments.map((line) => `       * ${line}`),
        digits > 1
            ? `       * Played at ${digits} digits of twenty, so ${digits} times as loud as a`
            : "       * Played at one digit of twenty, the quietest the speaker goes.",
        ...(digits > 1 ? ["       * single digit would be: the digit train is the volume."] : []),
        tuning.every((note) => !note.named)
            ? "       * The spacing used, and the pitch it comes to:"
            : "       * Notes used, and how near the tape gets to them:",
        ...[...seen.values()].map((note) =>
            note.named
                ? `       *   ${note.name.padEnd(3)} a word every ${note.spacing.toFixed(1).padStart(5)} ms` +
                  ` = ${note.actual.toFixed(1).padStart(6)} Hz (${note.cents >= 0 ? "+" : ""}${note.cents.toFixed(0)} cents)`
                : `       *   a loop of ${note.spacing} commands = ${note.actual.toFixed(1)} Hz`,
        ),
        " 0  0  ",
    ];

    return { text: [...heading, ...rows, "       ", ""].join("\r\n"), rows: rows.length, tuning, cycles };
}

/**
 * Only pitches from about 125 Hz up to 500 Hz are usable. Below that a note
 * eats the whole tape; above it the period is down to the length of a single
 * command, so there is no room left to put a word anywhere but on every one of
 * them. That is CSIRAC's range, not a choice made here.
 */
const TUNES = {
    "Scale.cvt": {
        title: "A scale, to hear what CSIRAC could and could not play",
        // A moment of silence between the notes, so the eight are heard as
        // eight. Running them together leaves one pitch sliding into the next,
        // which is also why T746's tune tapes silence the speaker between two
        // notes of the same pitch.
        notes: [
            ["C3", 80],
            [null, 15],
            ["D3", 80],
            [null, 15],
            ["E3", 80],
            [null, 15],
            ["F3", 80],
            [null, 15],
            ["G3", 80],
            [null, 15],
            ["A3", 80],
            [null, 15],
            ["B3", 80],
            [null, 15],
            ["C4", 120],
        ],
        comments: [
            "A word can only go to the speaker on a command boundary, and a",
            "command is two or three memory cycles, so no note sits exactly",
            "where it should. Each one is punched at whichever boundary is",
            "nearest, which leaves the gaps falling either side of the pitch",
            "wanted, and the ear hears the average. That dither is how the",
            "CSIRAC music was tuned, and it is what T746's own tone loops do.",
        ],
    },
    "Chime.cvt": {
        title: "A four note chime",
        notes: [
            ["E3", 150],
            [null, 20],
            ["C3", 150],
            [null, 20],
            ["D3", 150],
            [null, 20],
            ["G3", 220],
        ],
        comments: ["The four notes of a doorbell, which the tuning is kind to."],
        // Twice the digits of the others, and so twice as loud.
        digits: 2,
    },
    "Hoot.cvt": {
        title: "The hoot, as the programming manual gives it",
        // The manual's hoot stop is a loop of two commands, not a note. Two
        // commands is four or five memory cycles, so it sounds at about 230 Hz.
        // Writing it as a pitch would put a name on it that CSIRAC's own
        // paperwork never did.
        notes: [[{ every: 2 }, 700]],
        comments: [
            "The manual gives the hoot stop as the two command loop",
            "31 31 K P / 31 30 K PS, a tone at one cycle per two commands.",
            "This is that loop written straight out: a word to the speaker,",
            "one command of marking time, and round again. A command is two",
            "or three memory cycles of a millisecond each, so it sounds at",
            "about 230 Hz rather than the 500 a millisecond a command implies.",
        ],
    },
};

const writing = process.argv.includes("--write");
let differ = 0;

for (const [name, spec] of Object.entries(TUNES)) {
    const built = tape(spec.title, spec.notes, spec.comments, spec.digits);
    const path = join(TAPES, name);

    let state;
    if (writing) {
        writeFileSync(path, built.text);
        state = "punched";
    } else {
        // Read as latin1 and compare as text: these are punched CRLF and must
        // come back byte for byte, so nothing here may normalise line endings.
        let bundled = null;
        try {
            bundled = readFileSync(path, "latin1");
        } catch {
            bundled = null;
        }
        if (bundled === built.text) state = "matches the bundled tape";
        else {
            state = bundled === null ? "NOT BUNDLED" : "DIFFERS from the bundled tape";
            differ++;
        }
    }

    console.log(
        `${name.padEnd(14)} ${String(built.rows).padStart(3)} rows,`,
        `${(built.cycles * MEMORY_CYCLE_SECONDS).toFixed(2)}s  ${state}`,
    );
    for (const note of built.tuning.filter((n, i, a) => a.findIndex((m) => m.name === n.name) === i)) {
        if (note.named) {
            console.log(
                `   ${note.name.padEnd(3)} a word every ${note.spacing.toFixed(1).padStart(5)} ms =`,
                `${note.actual.toFixed(1).padStart(6)} Hz (${note.cents >= 0 ? "+" : ""}${note.cents.toFixed(0)} cents)`,
            );
        } else {
            console.log(`   a loop of ${note.spacing} commands =`, `${note.actual.toFixed(1)} Hz`);
        }
    }
}

if (differ) {
    console.error(
        `\n${differ} tape${differ === 1 ? "" : "s"} would be changed. ` +
            "Run with --write only if that is meant: these are archives.",
    );
    process.exit(1);
}
