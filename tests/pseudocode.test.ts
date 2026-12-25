import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Machine } from "./machine";

const original = new Uint8Array(
  readFileSync(join(import.meta.dir, "../original/micron.bin")),
);
const INBUF = 0x2090;
// Work area, input buffer and a short program.
const [FIRST, LAST] = [0x2000, 0x2800];

const ERRORS: Record<string, string> = {
  "sintaksi~eskaq": "err_sn",
  "nesootw.dannyh": "err_tm",
  "delenie na 0": "err_dz",
  "newernyj argument": "err_fc",
  "net stroki": "err_us",
  "NEXT bez FOR": "err_nf",
  "RETURN bez GOSUB": "err_rg",
  nelxzq: "err_cn",
};

// The answer without spaces, with the messages replaced by the error names.
function normalize(answer: string): string {
  const at = answer.indexOf("o{ibka");
  if (at >= 0) {
    const place = /w stroke (\d+:\d+)/.exec(answer.slice(at))?.[1] ?? "";
    let head = answer.slice(0, at).trim();
    for (const [message, name] of Object.entries(ERRORS))
      if (head.endsWith(message))
        head = head.slice(0, -message.length) + name;
    answer = head + place;
  }
  return answer.replace("stop w stroke", "stop").replace(/\s+/g, "");
}

type Case = { source: string; memory: string; start: number; answer: string };

// Runs the lines on the original; the last one is the direct line under test.
// Its tokens stay in the input buffer.
function record(lines: string[]): Case {
  const machine = new Machine(original);
  for (const line of lines.slice(0, -1)) machine.line(line);
  const program = machine.memory.slice(0, 0x10000);
  const answer = normalize(machine.line(lines.at(-1)!));
  // An error in a program opens the line in the editor, over the buffer.
  const probe = new Machine(original);
  // The next prompt clears its first byte, hence the extra colon.
  probe.line(":" + lines.at(-1)!);
  program.set(probe.memory.slice(INBUF - 1, INBUF + 128), INBUF - 1);
  return {
    source: lines.join("\n"),
    memory: Buffer.from(program.slice(FIRST, LAST)).toString("hex"),
    start: INBUF,
    answer,
  };
}

function check(cases: Case[]) {
  const run = Bun.spawnSync(
    ["python3", join(import.meta.dir, "pseudocode.py")],
    { stdin: Buffer.from(JSON.stringify(cases)) },
  );
  expect(run.stderr.toString()).toBe("");
  const answers: (string | null)[] = JSON.parse(run.stdout.toString());
  const show = (answer: string | null, i: number) =>
    `${cases[i].source} => ${answer?.replace(/\s+/g, "")}`;
  expect(answers.map(show)).toEqual(cases.map((c, i) => show(c.answer, i)));
}

let seed = Number(process.env.SEED ?? 1988);
function random(n: number): number {
  // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
}
const pick = (items: string[]) => items[random(items.length)];

const RELATIONS = [">", "=", "<", ">=", "=<", "<>", "> <"];

// Expressions with the right types, so that the priorities show in the value.
function numeric(depth: number): string {
  if (depth === 0) return pick(["0", "1", "2", "3", "5", "7", "2.5", "Q"]);
  const next = () => numeric(depth - 1 - random(2) * +(depth > 1));
  switch (random(12)) {
    case 0:
      return `-${next()}`;
    case 1:
      return `NOT ${next()}`;
    case 2:
      return `(${next()})`;
    case 3:
      return `INT(${next()})`;
    case 4:
      return `LEN(${text(depth - 1)})`;
    case 5:
      return text(depth - 1) + pick(RELATIONS) + text(depth - 1);
    case 6:
      return next() + pick(RELATIONS) + next();
    default:
      return next() + pick(["+", "-", "-", "*", " AND ", " OR "]) + next();
  }
}

function text(depth: number): string {
  if (depth <= 0) return pick(['"A"', '"AB"', '"B"', '""', "Q$"]);
  return pick([text(0), `${text(depth - 1)}+${text(0)}`, `(${text(depth - 1)})`]);
}

// Any types: mostly errors, and their order.
function expression(depth: number): string {
  if (depth === 0 || random(5) === 0)
    return pick(["0", "1", "2", "3", "7", "2.5", '"A"', '"AB"', '"B"', '""', "Q", "Q$"]);
  const next = () => expression(depth - 1);
  switch (random(9)) {
    case 0:
      return `-${next()}`;
    case 1:
      return `NOT ${next()}`;
    case 2:
      return `(${next()})`;
    case 3:
      return pick(["SGN", "ABS", "INT", "LEN"]) + `(${next()})`;
    case 4:
      return `LEFT$(${next()},${next()})`;
    case 5:
    case 6:
      return next() + pick([...RELATIONS, "=="]) + next();
    default:
      return next() + pick(["+", "+", "-", "*", " AND ", " OR "]) + next();
  }
}

test("random expressions", () => {
  const sources = new Set<string>();
  while (sources.size < 1500) {
    const source =
      "PRINT " +
      (sources.size % 2 ? numeric(2 + random(3)) : expression(1 + random(4)));
    // "A"+NOT 1 sends the original to a random address (docs/DIFFERENCES.md).
    if (source.length < 70 && !/["$)]\+NOT/.test(source)) sources.add(source);
  }
  // The limit of three temporary strings is not in the pseudocode.
  const cases = [...sources]
    .map((source) => record([source]))
    .filter((c) => !c.answer.includes("slovno"));
  const failed = cases.filter((c) => c.answer.includes("err_")).length;
  expect(cases.length - failed).toBeGreaterThan(700);
  check(cases);
}, 60_000);

const PROGRAMS = [
  ["10 A=1:B$=\"X\":PRINT A;B$", "RUN"],
  ["10 A=1::PRINT A", "RUN"],
  ["10 A=\"X\"", "RUN"],
  ["10 B$=1", "RUN"],
  ["10 FOR I=1 TO 3:PRINT I:NEXT", "RUN"],
  ["10 FOR I=5 TO 1:PRINT I:NEXT I:PRINT I", "RUN"],
  ["10 FOR I=3 TO 1 STEP -1:PRINT I:NEXT:PRINT I", "RUN"],
  ["10 FOR I=1 TO 2 STEP 0:PRINT I:I=2:NEXT", "RUN"],
  ["10 FOR I=1 TO 2:FOR J=1 TO 2:PRINT I;J:NEXT J,I", "RUN"],
  ["10 FOR I=1 TO 2:FOR J=1 TO 2:PRINT I;J:NEXT I", "20 NEXT J", "RUN"],
  ["10 FOR I=1 TO 2:FOR J=1 TO 2:FOR I=8 TO 9:PRINT I;J:NEXT:NEXT", "RUN"],
  ["10 FOR I=1 TO 1:FOR J=1 TO 2:NEXT I:PRINT 1:NEXT I", "RUN"],
  ["10 FOR I=1 TO 1:FOR J=1 TO 2:NEXT I:PRINT 1:NEXT J", "RUN"],
  ["10 FOR I=1 TO 2:GOSUB 30:NEXT", "20 STOP", "30 PRINT I:NEXT", "RUN"],
  ["10 FOR I=1 TO 5:NEXT:PRINT 1/0", "RUN"],
  ["10 FOR I$=1 TO 2", "RUN"],
  ["10 FOR I=1 TO \"A\"", "RUN"],
  ["10 FOR I=1", "RUN"],
  ["10 GOSUB 100:PRINT 2:STOP", "100 FOR I=1 TO 9:PRINT 1:RETURN", "RUN"],
  ["10 GOSUB 100:PRINT 1/0", "100 A=1:B=2:C=3:RETURN", "RUN"],
  ["10 RETURN", "RUN"],
  ["10 NEXT", "RUN"],
  ["10 GOTO 30 X", "20 PRINT 2:STOP", "30 PRINT 3:GOTO 20", "RUN"],
  ["10 GOTO 25", "20 PRINT 2", "RUN"],
  ["10 PRINT 1", "20 PRINT 2", "RUN 20"],
  ["10 PRINT 1", "20 PRINT 2", "GOTO 20"],
  ["10 IF 0 THEN PRINT 1:PRINT 2", "20 IF 1 THEN PRINT 3:PRINT 4", "RUN"],
  ["10 IF 1 THEN 30", "20 PRINT 2", "30 IF 1 GOTO 50", "40 PRINT 4", "50 IF 1 THEN", "RUN"],
  ["10 IF 1 PRINT 5", "RUN"],
  ["10 IF 1 THEN IF 0 THEN PRINT 1", "20 IF 2>1 THEN A=5:PRINT A", "RUN"],
  ["10 ON 2 GOTO 20,30", "20 PRINT 2:STOP", "30 PRINT 3", "RUN"],
  ["10 ON 2 GOSUB 20,30:PRINT 9:STOP", "20 PRINT 2:RETURN", "30 PRINT 3:RETURN", "RUN"],
  ["10 ON 3 GOTO 20,30", "15 PRINT 1", "20 ON 0 GOTO 30", "25 PRINT 2:STOP", "30 PRINT 3", "RUN"],
  ["10 ON 1 PRINT", "RUN"],
  ["10 ON -1 GOTO 10", "RUN"],
  ["10 REM A:PRINT 1", "20 DATA \"A:B\",C:PRINT 2", "RUN"],
  ["10 STOP 5", "RUN"],
  ["10 PRINT 1:STOP:PRINT 2", "RUN"],
  ["10 TO", "RUN"],
  ["10 SGN(1)=2", "RUN"],
  ["PRINT 1::PRINT 2"],
  ["CONT"],
];

test("programs", () => check(PROGRAMS.map(record)));
