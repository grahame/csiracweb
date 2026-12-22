# player.cvt, and the tune tapes it reads

`player.cvt` is T746, the program that played tunes on CSIRAC's loudspeaker.
Its tape is headed `Lucy Long 1 18 September, 1998. T746 B208`; the date is the
punching of this image during the reconstruction of the CSIRAC music, not the
writing of the program.

It reads its tune from a 12-hole data tape. Two such tapes are bundled,
`Tune1.mus` and `Scale.mus`, recovered from JEmu, another CSIRAC emulator. The
format was worked out from them and is set out below.

## What this program is

Music on CSIRAC began in Sydney with Geoff Hill, who had perfect pitch and came
from a musical family, and who found that the loudspeaker — a Rola 5C on the
console frame, there to let a program say it had got somewhere — would hold a
steady note if the pulses could be made to arrive at a steady rate. He
programmed *Colonel Bogey*, *Bonnie Banks*, *Girl with the Flaxen Hair*; it was
played in public at the inaugural Conference of Automatic Computing Machines in
August 1951. Writing a tune that way meant writing a program, and only the two
best programmers on the machine managed it.

What this tape is comes after that, in Melbourne. From Paul Doornbusch's
account of the CSIRAC music:

> Around 1957, Cherry wrote a music performance program that would allow a
> computer user who understood simple standard music notation to enter it easily
> into CSIRAC for performance, without negotiating all of the timing problems
> such as was normally required.

T746 is that program, and the `.mus` tapes are scores for it. The tape image is
headed `Lucy Long 1 18 September, 1998. T746 B208`, and *Lucy Long* is what the
Melbourne *Age* heard it play on 27 July 1960:

> CSIRAC — the University's giant electronic brain — has LEARNED TO SING! …it
> hums, in bathroom style, the lively ditty, Lucy Long. CSIRAC's song is the
> result of several days' mathematical and musical gymnastics by Professor
> T. M. Cherry. In his spare time Professor Cherry conceived a complicated
> punched-paper programme for the computer, enabling it to hum sweet melodies
> through its speaker…

Doornbusch also records that "the program tapes for a couple of test scales
still exist", which is very likely what `Scale.mus` is: it is a chromatic run
from semitone 0 to 31 and nothing else, which is a test and not a tune.

### What is not known about operating it

Cherry's own notes for the Music Programme survive as an image on the
University of Melbourne's page, captioned:

> Cherry's instructions for the Music Programme. N1, N2 and I are registers that
> are set with console switches.

So the program was meant to be set up from the console — NA, NB and the I
switches — before being started, and none of that has been worked out here. A
tempo and a transposition are the obvious guesses for what two of them do, which
would explain how one score tape could be played more than one way, but they are
guesses. The same page notes that the pitch code in Cherry's instructions is
transposed against the correct list at the foot of his notes, so the mapping
from semitone number to pitch is worth reading off the notes rather than assumed.

Threading the tape is what gets the player going here instead; see below.

## Playing a tune

At the console: choose `player.cvt` and a tune, read the program in, press `U`
to switch the reader to the tune tape, then RETURN.

The player is fussy about one thing. The `I` source gate hands over the value
already in the input register and only then reads the next row, so a program
reads one row behind the tape; the player's first `I C` therefore has to find
the tune's first row already in the register, or it decodes zero, takes the
stop branch and halts at `0 13` without a note. What puts it there is
threading. Both tune tapes begin with blank leader, and feeding leader through
the reading head is what leaves the first punched row under it. See
`Tape.thread`, which is called the first time the machine reads a 12-hole data
tape; a tape with no leader, like `Sqrt.dat`, is already in position and is left
alone.

## What is punched on a tune tape

**A plain row is a note**, and its two scale-32 fields are pitch and duration:

```
17  4      pitch 17, held for 4
```

*Pitch is a semitone number*, 0 to 38, and the scale is equally tempered.
`Tune1.mus` is written in 12, 14, 16, 17, 19, 21, 22, 24 — a major scale.

*Duration is in beats*, 1 to 31, and the note's length is proportional to it
whatever its pitch.

**A `Y` punched row sets how loud the speaker is**, and is not a note. Its own
digits, `X` punch and all, become the word the tone loop sends to destination
P, and how many holes are punched in it is how many digit pulses drive the
cone. So the `Y` rows are a volume control, and `Tune1.mus` uses the whole of
it:

```
 0  0 Y    silence               31  1 Y    7 digits
 3  0 Y    3 digits driven       31  7 Y    9 digits
 7  0 Y    4 digits              31 15 Y   10 digits
15  0 Y    5 digits              31 31 Y   11 digits
31  0 Y    6 digits              31 31XY   12 digits, every hole punched
```

`0 0 Y` is the one that is not its own digits: the decoder adds a one in p20 to
it, which takes it to zero, so an empty control row means silence.

That is how the tune is phrased. **A rest** is `0 0 Y` and then a note to use up
the time: of the 117 rows `Tune1.mus` writes on pitch 0, 97 fall while the
speaker is silenced and are rests, and the other 20 really are the bottom note.
**Repeated notes** are separated the same way, and this pattern runs right
through the tape:

```
19 12      the note
 0  0 Y    silence
19  2      a moment of it
31 31 Y    loud again
19  2      and the note begins again, heard as a second note
```

`X` never appears without `Y` on either tape, so it is the `Y` punch alone that
says a row is not a note: the decoder branches on the sign digit, which is what
`Y` punches.

## How the player decodes a row

Reading the tape in stores 507 words, `0 0` to `15 26`, and stops at `0 13`
(`PS T`) leaving the sequence register at `0 14`.

```
 0 26   I  C     read a row into C
 0 27  SC CS     negative? then it is a Y row: go and set the speaker word
 0 28   C CS     zero? then the tune is over: stop
 0 30   K XB     multiply by 1/32, so A is the pitch and B the duration
 0 31  PS PA
  1 0  CA HL     the pitch into H
  1 1  HU PK
  1 2   M  C     C := rate[pitch], the table at 2 18
  1 3  RB XB     times the duration: how many times round the tone loop
  1 5  RC  A
  1 6  HU PK
  1 7   M PA     plus entry[pitch], the table at 1 11
  1 8   D  C     the word to send to the speaker
  1 9  CA PS     jump into the tone loop, with the count in the low digits
```

The two tables are the whole of the player's tuning, and they are what settles
what the rows mean.

**`1 11` onwards, 39 entries**, each `offset << 10 | 1023`. The offset picks one
of 39 tone loops scattered over `5 6` to `15 26`, and the 1023 is the count
field the note's length is added into: `M PS` in the loop adds a word whose low
digits carry into the address, so the loop runs until the count overflows and
then falls out of the bottom of itself.

**`2 18` onwards, 39 entries**, which are frequencies. Every one is

```
rate[p] = round(240 * 2^(p/12) / k)
```

where `k` is a small integer — how many words that pitch's tone loop sends to
the speaker each time round. It comes out exact for all 39: 240, 254/1, 269/4,
285/2, 302/4, 320/1, ... 960/1 at p = 24, 1920/8 at p = 36. That is an equally
tempered scale of 39 semitones, just over three octaves, and it is why the
pitch digit is a semitone number.

## How fast the notes were meant to go

A tone loop is a few commands round. CSIRAC's store was mercury delay line with
a memory cycle of a millisecond, and *The Last of the First* gives the timing:

> The Mk2 instructions executed in 2, 3 or 4 memory cycles depending on the
> instruction address and the memory address used by the instruction.

So a loop of *n* commands takes between 2*n* and 4*n* milliseconds, and that is
the whole of the pitch control: the player picks a loop whose length in memory
cycles comes nearest the frequency it wants.

That bracket pins the tuning exactly. Requiring every one of the 31 loops the
tune tapes use to come out between 2 and 4 milliseconds a command leaves

```
pitch 0 = 62.5 Hz, and pitch p = 62.5 * 2^(p/12)
```

as the **only** possibility — the intervals from the 31 loops intersect in the
single point 62.5 Hz. Pitch 12, a two command loop, is forced to 4 ms a command
by the low end of it and pitch 24 and 31 to 2 ms a command by the high end. The
player's range is therefore 62.5 Hz to 561 Hz, and a beat is about 58 ms, which
makes the common four beat note about a quarter of a second. `Tune1.mus` runs
for a little under four minutes.

All of that agrees with the reference recording in `docs/csirac-sample-abc.mp3`,
which is 167 Hz to 332 Hz with notes of about 0.21 s.

## Which of 2, 3 or 4 memory cycles a command took

This is the whole difficulty of CSIRAC music, and Doornbusch names it as such:

> A consequence of using mercury acoustic delay time memory was that each memory
> access took a different time. This would prove problematic for any
> time-critical application, such as playing music in real time.

He also says what the time depends on, which is exactly the shape of the rule
below — a position within a tube, measured from the start of the cycle:

> The data address, if it applied to the main (mercury delay line) memory,
> determined the position, or time, of the data in the delay line. … Each memory
> tube was a delay line, so the data in each position in a memory tube required a
> different time to access. It was possible to calculate this time and determine
> how long after the start of a clock or access cycle the data was read.

and what the composer then did with it:

> Numbers were placed in specific memory locations in such a way that when they
> were read out and sent to the speaker, they were pulses with a pre-determined
> period. In this way a predictable pitch was produced and used to create musical
> melodies.

What none of that gives is the number. The book says the time "depends on the
instruction address and the memory address used by the instruction" but not how,
and no source to hand says which positions cost the extra cycle. The rule is
this:

> A command costs **two** memory cycles, plus **one** for each of its two
> addresses — where the command itself sits, and the address it names — that
> falls at position **12, 13 or 14** of the sixteen words in a delay line's
> revolution. A multiply costs four whatever its addresses. A command whose
> source is K names no store address, so only its own position counts.

It was recovered from the music rather than from any document. T746's table at
`2 18` says what frequency it wants for each semitone, the tune tapes between
them use 31 of its tone loops, and each of those loops must therefore come out
at a known number of milliseconds. That is 31 equations. Of the 65536 possible
sets of late positions, **exactly one gets all 31 loops right to the cycle**,
and it is `{12, 13, 14}`. See `instructionCycles` in `src/emulator/machine.ts`.

The two exceptions stand on less. Multiply is the book's own — "except multiply
which needed four cycle times anyhow" — and only one multiply appears in the 31
loops. Source K rests on one instruction as well, though it follows from what
the gate is: K offers the instruction's own address digits, so nothing is asked
of the store and there is nothing to wait for. Without that clause 30 of the 31
loops still come out exact and the last is 4% sharp.

That the three late positions are the last three before a boundary rather than
the last three of the addressing is only where the origin of the addresses sits
against the origin of the timing: the revolution runs 15, 0, 1, ... 14, and a
word in its last three slots is not found in time.

## How well it plays

`Scale.mus` is the test, because a chromatic scale is very easy to hear as
wrong. Semitones 0 to 24 come out within a few cents of 62.5 × 2^(p/12) — the
whole two octaves from B1 to B3, in tune. Across `Tune1.mus` the median note is
3 cents out and 85% are within a quarter tone.

The notes that miss are the player's own limits, not the emulator's:

- **Semitones 6 and 7** are a fourth sharp. Their tone loops send two words a
  revolution where the table's frequency implies one and a half, and 1.5 is the
  only non-integer in the whole table.
- **Semitones 25 to 31** are ragged. Up there a tone loop is a chain of `C P`
  with the jump taking one slot in the chain, so the pulse train is a run at the
  right spacing with one double gap in it, and how that is heard depends on the
  loop. Semitone 29 lands 2 cents out; 31 comes out a fourth sharp.

Both are what you would expect at the ends of a scale quantised to whole
milliseconds, and `Tune1.mus` is mostly written in 12 to 24, which is the part
that is in tune.

## How close this is to the real thing

`docs/csirac-sample-abc.mp3` is 4.3 seconds of the reconstruction: G3 E3, E3 F3
G3, E4 E4, C4. **It is not `Tune1.mus`** — that interval pattern does not occur
anywhere in the tape — so the two cannot be compared note against note. What can
be, and is below, is the transcription of it: see *Lucy Long, worked back from
the recording*. What it
can settle is whether the three things that make a note are right.

**The tuning system: exact.** Fitting an equal-tempered grid to the recording's
ten notes leaves a residual of **6.5 cents**, so the recording is equally
tempered, which is what the player's table says it should be. Against the
player's own table, `Tune1.mus` comes out with a median error of **3 cents** and
85% of notes inside a quarter tone; semitones 0 to 24 of `Scale.mus` are within
a few cents each.

**The tuning itself: 30 cents sharp.** The recording's grid sits about a third of
a semitone below the 62.5 Hz derived here — 1.75% in frequency, a flat scale
factor rather than a tuning error, since the intervals agree. A memory cycle of
1.0175 ms rather than 1.0000 would account for all of it. The thousand cycle
clock is a round number in every source to hand, and the delay lines were tanks
of mercury, in which the speed of sound moves with temperature; what the machine
was actually tuned to on any given day is not a thing this can recover.

**The tempo: within 1.4%.** A four beat note here lasts 0.223 s; the recording's
short notes are 0.220 s.

**The tone: within 1.5 dB.** Measured as the energy above a kilohertz against the
energy below it — which needs no harmonic tracking, so nothing drifts — four
sustained notes of the recording give +0.4, +1.1, +3.9 and +0.1 dB, and this
emulator gives +2.6, +2.3 and +2.9 for the three of them the tune has a matching
sustained note for. What is left is that the recording holds one setting while
`Tune1.mus` changes the speaker word from note to note.

## Lucy Long, worked back from the recording

`public/tunes/LucyLong.mus` is the recording transcribed into a score tape, and
it is offered beside `Tune1.mus` and `Scale.mus` on the tape list. It is punched
by `tools/make-lucy-long.mjs`, and it is a transcription rather than a tape
image, which is why it is kept out of `public/tapes`.

Two things had to be worked out per note. **Which semitone**, from the strongest
component of the note's spectrum — but not by rounding the pitch, because a tone
loop that sends several words a revolution spreads its energy over the harmonics
of the revolution rather than putting it on the pitch. The two E4s are the case
in point: their components sit 52 Hz apart, so their loop goes round every
19.2 ms, and semitone 28 is a 19 ms loop giving 316, 684 and 1000 Hz against the
recording's 312, 677 and 989. Rounding says 29, which is a 24 ms loop at 333,
667 and 1000: the wrong revolution as well as the wrong pitch. **Which duration
digit**, by running the player with each in turn and keeping the one whose note
comes nearest the recording's own onset-to-onset spacing, allowing for the 43 ms
the decoder takes between notes whatever the digits say.

What comes out, against the recording:

| | G3 | E3 | E3 | F3 | G3 | E4 | E4 | C4 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| semitone | 20 | 17 | 17 | 18 | 20 | 28 | 28 | 25 |
| beats | 3 | 10 | 3 | 3 | 3 | 6 | 6 | 11 |
| pitch | +43 | +24 | +23 | +28 | +41 | +18 | +19 | +37 |
| length, ms | −23 | −4 | −21 | −28 | −21 | −56 | −45 | +14 |

The pitch errors average **+29 cents with a spread of 9 cents**, so the melody
is right and the whole of it is a third of a semitone sharp — which is the clock
difference above, not anything about the transcription. The lengths are short by
up to 56 ms because a duration digit steps in 60 ms at the bottom of the tape's
range and 76 ms at the top; the tape ends 136 ms ahead of the recording.

**It is very likely not this program that was recorded.** The recording's E4
sends six words a revolution and no tone loop in T746 does that, and its F3 and
C4 want single-pulse loops at 5.78 and 3.83 ms where the player offers 5, 6 and
4. Cherry's own notes say the programme was set up from the N1, N2 and I
switches before being started, and what those do has not been recovered; a rate
or a transposition set there would explain all of it. So this tape is the nearest
T746 can be brought to the recording, not a recovery of the tape that made it.

## Where this comes from

- *The Last of the First: CSIRAC, Australia's First Computer*, for the control
  unit, the Mk1 and Mk2 instruction cycles, and the 2, 3 or 4 memory cycles.
- Paul Doornbusch on the CSIRAC music, in two places: the University of
  Melbourne's page, <https://cis.unimelb.edu.au/about/history/csirac/music>,
  which is the fuller of the two and carries the press cuttings and the image of
  Cherry's notes; and "CSIRAC: the music computer", Audio Engineering Society
  Melbourne, <https://aesmelbourne.org.au/csirac-music-computer/>. Between them:
  Hill, Cherry's score tapes, the delay line access time, the thousand cycle
  clock, the Rola 5C, and the reconstruction.
- The reconstruction is the standard the sound here is measured against.
  Doornbusch's team "built (valve) hardware to faithfully reconstruct CSIRAC's
  pulse shapes" and sourced "a new speaker made within a few weeks of the
  original"; the pulse shapes came out "well within one percent accuracy of the
  CSIRAC pulse shape", and "the pulse timing is at least 10 times more accurate
  than that". `docs/csirac-sample-abc.mp3` is a recording of it.
- The programs that generated the pulse timing for that reconstruction were
  written by John W. Spencer, from his CSIRAC emulator — the same emulator this
  one is a port of.
- The player's own tables, and the 31 tone loops the tune tapes use, for
  everything in the two sections above. That part is measurement, not reading.

## The tunes that are bundled with the emulator

`Hoot.cvt`, `Scale.cvt` and `Chime.cvt` do not use this player. They are
straight runs of commands generated by `tools/make-tunes.mjs`, punched for this
emulator rather than recovered from CSIRAC. A tape punched in the primary form
is read straight into store from `0 0`, so it cannot run past the 768 words the
sequence register reaches, which at CSIRAC's speed is about a second and a half
of music. They are motifs, not performances.

They are tuned the same way T746 tunes itself. A word can only go to the speaker
on a command boundary and a command is two or three memory cycles, so no note
sits exactly where it should; each word goes at whichever boundary is nearest
its ideal moment and the ideal moments run on by the exact period, so the error
falls back the other way next time instead of piling up. That dither is what
keeps the eight notes of `Scale.cvt` apart — without it the top of the scale
collapses, because rounding to a fixed spacing gives E and F, G and A, and B and
C the same one.
