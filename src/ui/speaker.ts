/**
 * The loudspeaker.
 *
 * CSIRAC had no sound hardware. The speaker was a Rola 5C on the console frame,
 * wired as a destination on the digit trunk, so a word sent to P went to it as
 * the train of digit pulses the word is. Both halves of a note follow from that
 * and from nothing else: the pitch is how often the program sends a word, and
 * the tone and the loudness are which digits the word has set.
 *
 * The DOS emulator could not reproduce any of this. It played a fixed 220 Hz
 * blip for every non-zero word, and its notes say as much: "it is not possible
 * to reproduce the CSIRAC music, which uses variations in the digit trains sent
 * to the speaker".
 *
 * Here each word is kept with the reading of the machine's clock at which it was
 * sent, and the waveform is built from those. Pitch therefore comes out of the
 * program rather than being imposed, and it stays right however fast the
 * emulator is being run: the emulator's speed and the speed of the sound are two
 * different things. The clock is counted in memory cycles rather than in
 * commands because a command was not always the same length; that is what set
 * the pitch, and `instructionCycles` in the machine is where it lives.
 */

/**
 * How many digits a word is, and so how the speaker was driven by one.
 *
 * A word did not reach the speaker as a click, or as a level. CSIRAC was a
 * serial machine and the speaker was simply a destination on the digit trunk,
 * so what it got was the word itself: twenty digits, one after another, filling
 * the memory cycle the word was sent in. A digit that is set drives the cone, a
 * digit that is clear does not. That is the whole of it, and it is why the
 * programming manual's phrase for the volume control is "variations in the
 * digit trains": the word is the waveform, and its loudness, its length and its
 * tone are all the same fact.
 *
 * The tune tapes make this plain. T746's control rows set words like
 *
 *     787455   ##########........##      525280   .....#####.........#
 *     524384   .....##............#      525311   ##########.........#
 *
 * which are not levels but pulse shapes: a run of digits whose length is how
 * long the cone is pushed for.
 *
 * Measured against `docs/csirac-sample-abc.mp3`, on the energy above a kilohertz
 * against the energy below it — a measure that needs no harmonic tracking, so
 * nothing drifts — four sustained notes of the recording come out at +0.4, +1.1,
 * +3.9 and +0.1 dB. This model, with the widest of the words above, gives +0.3,
 * +0.3, +3.0 and +0.3. Driving the cone flat for the whole memory cycle instead
 * gives -3.4, -3.0, -2.3 and -1.9: dull by two to six decibels, because a
 * rectangle a millisecond long has far less above a kilohertz than a train of
 * fifty microsecond digits does.
 */
export const DIGITS_PER_WORD = 20;

/** How long one memory cycle took, and so how long a word's digit train lasts. */
export const MEMORY_CYCLE_SECONDS = 0.001;

/** A word sent to the speaker, and the machine's clock in memory cycles. */
interface Pulse {
    word: number;
    at: number;
}

export class Speaker {
    private context: AudioContext | null = null;
    private gain: GainNode | null = null;
    /** Where the next rendered buffer starts, in the audio context's clock. */
    private nextStart = 0;
    /** The machine's clock, in memory cycles, that the last buffer reached. */
    private renderedTo = 0;
    private pending: Pulse[] = [];
    /** State of the direct current block, carried across buffers. */
    private dcIn = 0;
    private dcOut = 0;

    /** Record a word going to the speaker. */
    push(word: number, at: number): void {
        this.pending.push({ word, at });
    }

    /** True if anything is waiting to be heard. */
    get hasPulses(): boolean {
        return this.pending.length > 0;
    }

    /**
     * Turn everything collected so far into sound.
     *
     * Called once per batch of instructions. The buffer covers the emulated time
     * from where the last one ended up to the last pulse, so the pieces join
     * without a seam.
     */
    flush(now: number): void {
        if (this.pending.length === 0) return;
        const pulses = this.pending;
        this.pending = [];

        const context = this.open();
        if (!context || !this.gain) return;

        // A batch that arrives after a long silence starts a fresh span, so that
        // silence is not rendered as an enormous empty buffer.
        const first = pulses[0].at;
        if (this.renderedTo === 0 || first - this.renderedTo > 2000) this.renderedTo = first;

        const spanCycles = Math.max(now, pulses[pulses.length - 1].at + 1) - this.renderedTo;
        const seconds = spanCycles * MEMORY_CYCLE_SECONDS;
        if (seconds <= 0) return;

        const rate = context.sampleRate;
        const frames = Math.ceil(seconds * rate);
        if (frames <= 0 || frames > rate * 5) {
            // More than a few seconds in one go means the emulator has run far ahead
            // of the sound; drop it rather than queue a backlog.
            this.renderedTo = now;
            return;
        }

        const buffer = context.createBuffer(1, frames, rate);
        const samples = buffer.getChannelData(0);

        for (const pulse of pulses) {
            const offset = Math.floor((pulse.at - this.renderedTo) * MEMORY_CYCLE_SECONDS * rate);
            if (offset < 0 || offset >= frames) continue;
            writeDigitTrain(samples, offset, pulse.word, rate);
        }

        // The speaker and its amplifier passed no direct current, so a train of
        // one-sided bursts came out centred on zero. The filter state is kept
        // between buffers, or every join would be heard as a click of its own.
        this.blockDirectCurrent(samples, rate);

        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(this.gain);

        // Keep the pieces butted together, catching up if the sound has fallen
        // behind the clock.
        const startAt = Math.max(this.nextStart, context.currentTime + 0.02);
        source.start(startAt);
        this.nextStart = startAt + seconds;
        this.renderedTo += spanCycles;
    }

    /**
     * Centre the waveform on zero, as the speaker's own coupling did.
     *
     * A one pole high pass at a few tens of hertz, which is well below anything
     * CSIRAC could play, so it takes the offset out and leaves the tone alone.
     * The state carries over from the last buffer because these are rendered a
     * batch at a time and butted together.
     */
    private blockDirectCurrent(samples: Float32Array, rate: number): void {
        const decay = Math.exp((-2 * Math.PI * 30) / rate);
        for (let n = 0; n < samples.length; n++) {
            const input = samples[n];
            this.dcOut = input - this.dcIn + decay * this.dcOut;
            this.dcIn = input;
            // The cone could not be driven past its stops, however many words
            // arrived at once.
            samples[n] = Math.max(-1, Math.min(1, this.dcOut));
        }
    }

    /** Forget anything queued, for when a program is stopped or restarted. */
    reset(): void {
        this.pending = [];
        this.renderedTo = 0;
        this.nextStart = 0;
        this.dcIn = 0;
        this.dcOut = 0;
    }

    close(): void {
        this.reset();
        void this.context?.close();
        this.context = null;
        this.gain = null;
    }

    private open(): AudioContext | null {
        try {
            if (!this.context) {
                this.context = new AudioContext();
                this.gain = this.context.createGain();
                this.gain.gain.value = 0.063;
                this.gain.connect(this.context.destination);
            }
            if (this.context.state === "suspended") void this.context.resume();
            return this.context;
        } catch {
            // No audio available; the emulator carries on in silence.
            return null;
        }
    }
}

/**
 * One word at the speaker, digit by digit.
 *
 * The twenty digits divide the memory cycle between them, so each is fifty
 * microseconds — a couple of samples at any ordinary rate, which is coarse, but
 * the digit rate is above hearing anyway and what is audible is the shape the
 * set digits make. The least significant digit goes first, as it must on a
 * machine whose adder works serially; on a repeating pulse train the order only
 * moves the phase, so nothing here turns on it.
 */
function writeDigitTrain(samples: Float32Array, offset: number, word: number, rate: number) {
    const digit = (rate * MEMORY_CYCLE_SECONDS) / DIGITS_PER_WORD;
    for (let n = 0; n < DIGITS_PER_WORD; n++) {
        if (!(word & (1 << n))) continue;
        const from = offset + Math.round(n * digit);
        const to = Math.min(offset + Math.round((n + 1) * digit), samples.length);
        for (let at = Math.max(from, 0); at < to; at++) samples[at] += 1;
    }
}
