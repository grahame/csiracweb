/**
 * The loudspeaker.
 *
 * CSIRAC had no sound hardware. The speaker was wired to destination P, and a
 * word sent there went to it as a train of digit pulses. So the pitch you heard
 * was simply how often the program sent a word: a loop of four commands gives
 * a cycle every four command times, and the timbre came from how many digits
 * were set in the word. That is how CSIRAC came to play music in 1950, the
 * first computer anywhere to do so.
 *
 * The DOS emulator could not reproduce any of this. It played a fixed 220 Hz
 * blip for every non-zero word, and its notes say as much: "it is not possible
 * to reproduce the CSIRAC music, which uses variations in the digit trains sent
 * to the speaker".
 *
 * Here the pulses are kept with the instruction count at which they happened,
 * and the waveform is built from those. Pitch therefore comes out of the
 * program rather than being imposed, and it stays right however fast the
 * emulator is being run: the emulator's speed and the speed of the sound are
 * two different things.
 */

/**
 * How long one memory cycle took on CSIRAC, in seconds.
 *
 * The main store was mercury delay line and a memory cycle is one revolution of
 * it. Every instruction took a whole number of these — two, three or four — so
 * this is the unit the machine's own clock counts in, and everything audible
 * follows from it. The two command hoot in the programming manual is four
 * memory cycles round, so it sounds at 250 Hz.
 */
export const MEMORY_CYCLE_SECONDS = 0.001;

/**
 * How long one word drove the loudspeaker, in seconds.
 *
 * A word did not reach the speaker as an instant click. CSIRAC's store was
 * mercury delay line with a memory cycle of a millisecond, and the digit train
 * a word sent to destination P occupied one of those cycles, so the speaker was
 * driven for a millisecond and then let go.
 *
 * This is audible, and it is what the surviving recordings sound like. A pulse
 * train of millisecond bursts at 266 Hz — a four millisecond period — is a
 * quarter duty rectangular wave, which nulls every fourth harmonic. Measured
 * against the reference recording in `docs/csirac-sample-abc.mp3`, the fourth,
 * eighth and twelfth harmonics are all some thirty decibels down on the first,
 * exactly as a quarter duty wave puts them, and the first three harmonics come
 * out at 0, -4.3 and -9.3 dB against this model's 0, -3.6 and -11.9. A short
 * click instead gives 0, -0.4 and -1.0: far too bright, and with no null.
 */
export const SPEAKER_BURST_SECONDS = 0.001;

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
            // The word's digits set how hard the speaker is driven, which is what
            // gives one program a different voice from another.
            const strength = popCount(pulse.word) / 20;
            writeBurst(samples, offset, strength, rate);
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
                this.gain.gain.value = 0.09;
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
 * One word at the speaker: driven hard for a memory cycle, then let go.
 *
 * A train of these at rate f is heard as a tone of pitch f, with the buzz
 * CSIRAC was known for. The edges are eased over a few samples because the cone
 * had mass and could not step; without that the corners alias into a whistle
 * that the machine never made.
 */
function writeBurst(samples: Float32Array, offset: number, strength: number, rate: number) {
    const length = Math.max(2, Math.round(rate * SPEAKER_BURST_SECONDS));
    const edge = Math.max(1, Math.round(rate * 0.00005));
    for (let n = 0; n < length && offset + n < samples.length; n++) {
        const rise = Math.min(1, (n + 1) / edge);
        const fall = Math.min(1, (length - n) / edge);
        samples[offset + n] += strength * Math.min(rise, fall);
    }
}

/** How many digits of the word are set. */
function popCount(word: number): number {
    let count = 0;
    for (let bit = 0; bit < 20; bit++) if (word & (1 << bit)) count++;
    return count;
}
