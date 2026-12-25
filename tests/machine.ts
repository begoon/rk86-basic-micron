// Bare 8080 with the monitor calls trapped: a keyboard queue, a text output
// and a tape kept in an array. The CPU and the monitor ROM come from ../rk86-js.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { I8080 } from "../../rk86-js/src/lib/core/i8080.js";

const MONITOR = join(import.meta.dir, "../../rk86-js/static/files/mon32.bin");

export class Machine {
  memory = new Uint8Array(0x10000);
  tape: number[] = [];
  output = "";
  private keys: number[] = [];
  private tapePosition = 0;
  private cpu: I8080;

  constructor(image: Uint8Array) {
    const memory = this.memory;
    memory.set(readFileSync(MONITOR).subarray(0, 2048), 0xf800);
    memory.set(image, 0);
    this.cpu = new I8080({
      memory: {
        read: (address: number) => memory[address & 0xffff],
        write: (address: number, value: number) => {
          // The interpreter is ROM-able: a write into it is an error.
          address &= 0xffff;
          if (address < 0x2000)
            throw new Error(`write to ${address.toString(16)}`);
          if (address < 0xe000) memory[address] = value;
        },
      },
      io: { input: () => 0xff, output: () => {}, interrupt: () => {} },
    } as unknown as ConstructorParameters<typeof I8080>[0]);
    this.cpu.jump(0);
    this.run();
    this.type("Y");
  }

  private print(code: number) {
    if (code === 10) this.output += "\n";
    else if (code >= 32) this.output += String.fromCharCode(code & 127);
  }

  private readTape(): number {
    if (this.cpu.a() === 0xff)
      while (this.tape[this.tapePosition++] !== 0xe6)
        if (this.tapePosition > this.tape.length) throw new Error("no sync");
    if (this.tapePosition >= this.tape.length) throw new Error("end of tape");
    return this.tape[this.tapePosition++];
  }

  rewind() {
    this.tapePosition = 0;
  }

  /** Runs until the program waits for a key. */
  private run() {
    const { cpu, memory } = this;
    for (let count = 0; count < 5e7; count++) {
      switch (cpu.pc) {
        case 0xf803:
          if (!this.keys.length) return;
          cpu.set_a(this.keys.shift()!);
          break;
        case 0xf806:
          cpu.set_a(this.readTape());
          break;
        case 0xf80c:
          this.tape.push(cpu.c());
          break;
        case 0xf80f:
          break;
        case 0xf809:
          this.print(cpu.c());
          break;
        case 0xf812:
          cpu.set_a(0);
          break;
        case 0xf818:
          for (let address = cpu.hl(); memory[address]; address++)
            this.print(memory[address]);
          break;
        case 0xf81b:
          cpu.set_a(0xff);
          break;
        case 0xf82d:
          break;
        default:
          if (cpu.pc >= 0xf800)
            throw new Error(`monitor call ${cpu.pc.toString(16)}`);
          cpu.instruction();
          continue;
      }
      cpu.pc = cpu.ret();
    }
    throw new Error("instruction limit");
  }

  /** Types the text and returns what the program printed. */
  type(text: string): string {
    this.output = "";
    for (const char of text) this.keys.push(char.charCodeAt(0));
    this.run();
    return this.output.replace(/\s+/g, " ").trim();
  }

  /** One line; the echo and the final prompt are cut off. */
  line(text: string): string {
    const printed = this.type(text + "\r");
    // Each key redraws the tail of the line, so the echo is the text itself
    // with a space after every character.
    const echo = [...text].map((c) => c + " ").join("");
    this.output = this.output.startsWith(echo)
      ? this.output.slice(echo.length)
      : printed;
    return this.output
      .replace(/vdu:/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
}
