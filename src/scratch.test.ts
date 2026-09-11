import { it } from "vitest";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { Machine } from "./emulator/machine";
import { runToStop } from "./emulator/run";
import { Tape } from "./emulator/tape";
const OUT = "/tmp/scratch.log"; writeFileSync(OUT, "");
const log = (...a: unknown[]) => appendFileSync(OUT, a.map(String).join(" ") + "\n");
it("gaps", () => {
    for (const name of ["Scale.cvt", "Chime.cvt"]) {
        const m = new Machine();
        m.programTape = new Tape(name, readFileSync(`public/tapes/${name}`, "latin1"));
        m.initialize(); m.readPrimary(); m.s = 0; m.beginExecution();
        const at: number[] = [];
        m.onHoot = (_w, when) => at.push(when);
        runToStop(m, 1_000_000);
        const o = at[0];
        const gaps = at.slice(1).map((p, i) => [at[i] - o, p - at[i]]);
        log("===", name, "pulses", at.length, "last at", at[at.length - 1] - o);
        log(gaps.map(([t, g]) => `${t}:${g}`).join(" "));
    }
});
