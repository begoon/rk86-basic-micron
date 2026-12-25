import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asm } from "../../asm8/asm8.ts";
import { Machine } from "./machine";

const ROOT = join(import.meta.dir, "..");
const source = readFileSync(join(ROOT, "src/micron.asm"), "utf8");
const file = readFileSync(join(ROOT, "original/BAS_MICR.PKI"));
const original = new Uint8Array(file.subarray(5, 5 + 8192));

function assemble(text: string): Uint8Array {
  const sections = asm(text);
  expect(sections.length).toBe(1);
  return new Uint8Array(sections[0].data);
}

// A zero byte goes in front of routines that nothing falls into. Everything
// after it moves, so an address left as a number breaks the program.
function shift(text: string, first: number, step: number) {
  const lines = text.split("\n");
  const result: string[] = [];
  let last = "";
  let started = false;
  let places = 0;
  let pads = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("load_push_tail:")) started = true;
    const header = line.startsWith(";---") && !lines[i - 1]?.startsWith(";");
    if (started && header && /^(jmp .*|ret|pchl)$/.test(last)) {
      if (places >= first && (places - first) % step === 0) {
        result.push("  db 0");
        pads++;
      }
      places++;
      last = "";
    }
    result.push(line);
    const code = line
      .replace(/;.*/, "")
      .replace(/^[@\w]+:/, "")
      .trim();
    if (code) last = code;
  }
  return { text: result.join("\n"), pads };
}

const SESSION = [
  "PRINT 2+3*4,-2^2,7/2,1E10,.001,1/3",
  "PRINT SIN(1);COS(1);TAN(1);ATN(1);EXP(1);LOG(2);SQR(2);LG(1000)",
  "PRINT ASN(1);ASN(-1);ACS(.5);ACS(-1);PI;INT(-1.5);SGN(-3);ABS(-4)",
  "PRINT RND(1);RND(1);RND(0);RND(-1)",
  "PRINT @255;&FF;&8000;1>2;2>1;NOT 0;6 AND 3;6 OR 3",
  'PRINT LEFT$("ABC",2);RIGHT$("ABC",2);MID$("HELLO",2,3);LEN("ABCD")',
  'PRINT "A"+"B";CHR$(65);ASC("B");STR$(5);VAL("12.5");"A"<"B"',
  "PRINT 'TAB(5);1;SPC(3);2,3;AT 5,5;4",
  "PRINT PEEK(1);FRE(0);POS(0);ADDR(Q)",
  "PRINT 1/0",
  "PRINT 1E38*10",
  "PRINT LOG(-1)",
  'PRINT "A"+1',
  "PRINT (1",
  "NEXT",
  "RETURN",
  "CONT",
  "GOTO 5",
  "OUT 1,2",
  "PRINT INP(1)",
  "HIMEM &7000",
  "PRINT FRE(0)",
  "HIMEM &7500",
  "HIMEM &7FFF",
  "POKE &7300,42:PRINT PEEK(&7300)",
  "POKE &7300,&3C:POKE &7301,&C9:PRINT USR(&7300)",
  "10 DIM A(3,2),S$(3)",
  "20 FOR I=0 TO 3:FOR J=0 TO 2:A(I,J)=I*10+J:NEXT J,I",
  "30 PRINT A(3,2);A(1,1)",
  "40 FOR I=3 TO 1 STEP -1:READ S$(I):NEXT",
  "50 FOR I=1 TO 3:PRINT S$(I);:NEXT:PRINT",
  '60 DATA ONE,"TWO",THREE',
  "70 DEF FN F(X)=X*X+1",
  "80 PRINT FN F(3)",
  "90 GOSUB 200:ON 2 GOTO 100,110",
  '100 PRINT "BAD"',
  "110 RESTORE 60:READ B$:PRINT B$",
  "120 IF B$=\"ONE\" THEN 140",
  '130 PRINT "BAD"',
  '140 FOR I=1 TO 300:C$=C$+"X":IF LEN(C$)>20 THEN C$=""',
  "150 NEXT:PRINT LEN(C$)",
  "160 PLOT 10,10,1:LINE 40,5:LINE 0,49:PLOT 10,10,0",
  '170 PRINT AT 3,3;"Z";SCREEN$(3,3)',
  "180 BEEP 0.01,0:PAUSE 0.01:HOME:CLS",
  "190 STOP",
  '200 PRINT "SUB":RETURN',
  "RUN",
  "LIST",
  "CONT",
  "PRINT A(4,0)",
  "RENUM 1000,5",
  "LIST 1040,1070",
  "RUN",
  'CSAVE "ONE"',
  "DELETE 1010,1090",
  "LIST",
  'VERIFY "ONE"',
  'CLOAD "ONE"',
  'VERIFY "ONE"',
  "LIST",
  "NEW",
  "5 REM FIRST",
  'MERGE "ONE"',
  "LIST ,1010",
  "NEW",
  '10 INPUT "N";N:INPUT A$,B',
  "20 PRINT N;A$;B",
  "RUN",
  "2*3",
  "HELLO",
  "7",
  "\x03",
  "RUN",
  "1",
  "HELLO",
  " 7",
  "RUN",
  "5 X",
  "AUTO 30,10",
  "PRINT 1",
  "PRINT 2\r\x03",
  "LIST",
  "LLIST",
  "LPRINT 5",
  "10",
  "LIST",
  "CLEAR 100:PRINT FRE(A$)",
  "PRINT FN Z(1)",
  "X=5:GOTO 20",
  "LET A=5:PRINT A;LE",
  "PRINT &12345;VAL(\"&FF\");-2^2;(-2)^3",
];

function play(image: Uint8Array): string[] {
  const machine = new Machine(image);
  return SESSION.map((line) => {
    machine.rewind();
    return `${line} => ${machine.line(line)}`;
  });
}

test("the source assembles to the published program", () => {
  expect(Buffer.compare(assemble(source), original)).toBe(0);
});

test("a session gives the recorded answers", () => {
  expect(play(original).join("\n")).toMatchSnapshot();
});

// PEEK(1), FRE and ADDR do not depend on the position of the code. The padded
// image grows past 2000h, over the unused part of name_buf.
for (const [first, step] of [[0, 4], [1, 4], [2, 4], [3, 4]])
  test(`works with routines moved: ${first} of ${step}`, () => {
    const { text, pads } = shift(source, first, step);
    const image = assemble(text);
    expect(pads).toBeGreaterThan(20);
    expect(image.length).toBe(8192 + pads);
    expect(play(image)).toEqual(play(original));
  });
