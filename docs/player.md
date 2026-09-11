# player.cvt, and the tune tapes it reads

`player.cvt` is T746, the program that played tunes on CSIRAC's loudspeaker.
Its tape is headed `Lucy Long 1 18 September, 1998. T746 B208`, which dates it
to the reconstruction of the CSIRAC music rather than to the machine's working
life.

It reads its tune from a 12-hole data tape. Two such tapes are bundled,
`Tune1.mus` and `Scale.mus`, recovered from JEmu, another CSIRAC emulator. The
format was worked out from them and is set out below.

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

## What is still not known

**Which of 2, 3 or 4 memory cycles a given command took.** The rule depends on
the instruction's own address and on the address it names, both positions in a
rotating delay line, and it has not been recovered. It was searched for against
the 31 loops and the frequencies the tables ask of them: waits of the form
`(operand - instruction) mod M` and `(next - operand) mod M`, for every modulus
up to 130, with and without thresholds, with the operand counted for every
command or only for those that touch store, and as a least squares solve for
each command's time separately. Nothing came under about 2 semitones RMS, which
is not close enough to be worth having.

The evidence that it is real and address-shaped is strong. Pitch 12 and pitch
24 are an octave apart and both are two command loops — `5 12`/`5 13` against
`14 10`/`14 11` — so the same two commands must run at twice the speed at one
address as at the other. The tone loops are also littered with commands that do
nothing but name an address, `0 14 M M` and `C P` written against `0 11` or
`0 8`, which are there to be waited on.

**So the tunes do not come out in tune here.** This emulator gives every command
the same millisecond, so the pulse train has the right shape and the wrong
spacing. The commands per second a tone loop gets through varies over a range
of exactly 2 to 1 across the 31 loops, so the notes rise and fall roughly as
they should and land as much as half an octave from where they belong. Getting them right means giving `Machine.step` a time in memory cycles
rather than a count. `Scale.mus` is the test for it — 32 rising semitones, and
a chromatic scale is very easy to hear as wrong.

## The tunes that are bundled with the emulator

`Hoot.cvt`, `Scale.cvt` and `Chime.cvt` do not use this player. They are
straight runs of commands generated by `tools/make-tunes.mjs`, punched for this
emulator rather than recovered from CSIRAC, and they are limited to about three
quarters of a second for the reasons the README gives.
