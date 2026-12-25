# Runs the python blocks of docs/pseudocode against cases read from stdin and
# prints what they produce. The parts the pseudocode only names are stubs here.
import json
import math
import re
import sys
from collections import namedtuple
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent


class Stop(Exception):
    pass


def constants():
    result = {}
    source = (ROOT / "src/micron.asm").read_text()
    for name, value in re.findall(
        r"^((?:tk|prec|err|key)_\w+) +equ (\w+)", source, re.MULTILINE
    ):
        result[name] = (
            int(value[:-1], 16) if value.endswith("h") else int(value)
        )
    return result


def blocks():
    for name in ("README", "statements", "eval"):
        text = (ROOT / f"docs/pseudocode/{name}.md").read_text()
        yield from re.findall(r"```python\n(.*?)```", text, re.DOTALL)


def play(memory, start):
    mem = memory
    g = constants()
    messages = {
        value: name for name, value in g.items() if name.startswith("err_")
    }
    out = []
    variables = {}
    stack = []
    word = lambda a: mem[a] | mem[a + 1] << 8
    is_string = lambda value: isinstance(value, str)
    state = SimpleNamespace(
        cur_line=0xFFFF,
        brk_ptr=0,
        stmt_count=0,
        cont_ptr=0,
        stop_line=0,
        next_opr=0,
        for_flag=0,
        prog_start=word(0x2143),
    )

    def error(code):
        place = (
            f" {state.cur_line}:{state.stmt_count + 1}"
            if state.cur_line != 0xFFFF
            else ""
        )
        out.append(messages[code] + place)
        raise Stop

    def ready():
        raise Stop

    def print_msg_in_line(message):
        out.append(f"{message} {state.cur_line}:{state.stmt_count + 1}")
        raise Stop

    def find_var(p):
        name = ""
        while chr(mem[p]).isalnum() and mem[p] < 128:
            name += chr(mem[p])
            p = g["next_char"](p)
        if not name:
            error(g["err_sn"])
        name = name[:2]
        if mem[p] == ord("$"):
            name += "$"
            p = g["next_char"](p)
        variables.setdefault(name, "" if name.endswith("$") else 0)
        return name, p

    def parse_number(p):
        text = ""
        while g["is_digit"](p) or mem[p] == ord("."):
            text += chr(mem[p])
            p = g["next_char"](p)
        value = float(text)
        return int(value) if value == int(value) else value, p

    def parse_line_num(p):
        number = 0
        while g["is_digit"](p):
            number = number * 10 + mem[p] - 48
            p = g["next_char"](p)
        return number, p

    def string_const(p):
        text = ""
        p += 1
        while mem[p] not in (0, ord('"')):
            text += chr(mem[p])
            p += 1
        return text, g["next_char"](p) if mem[p] else p

    def find_line_from(number, line):
        while word(line):
            if word(line + 2) == number:
                return line
            line = word(line)
        return None

    def to_int(value):
        number = math.floor(value)
        if not -32768 <= number <= 32767:
            error(g["err_fc"])
        return number

    def need(string):
        def check(value):
            if is_string(value) != string:
                error(g["err_tm"])

        return check

    def number_argument(function):
        def call(value):
            need(False)(value)
            return function(value)

        return call

    def string_argument(function):
        def call(value):
            need(True)(value)
            return function(value)

        return call

    def left(string, n, p):
        p = g["expect"](p, ord(")"))
        return string[:n] if n else error(g["err_fc"]), p

    def number_text(value):
        # + 0 drops the sign of -0.0
        return re.sub(r"^(-?)0\.", r"\1.", f"{value + 0:g}")

    def st_print(p):
        while not g["at_end"](p):
            if mem[p] == ord(";"):
                p = g["next_char"](p)
                continue
            value, p = g["evaluate"](p)
            out.append(value if is_string(value) else number_text(value))
        return p

    def clear():
        variables.clear()
        stack.clear()

    For = namedtuple("For", "variable step limit line body")
    Gosub = namedtuple("Gosub", "line text")
    sign = lambda x: (x > 0) - (x < 0)
    g.update(
        mem=mem,
        word=word,
        state=state,
        stack=stack,
        error=error,
        ready=ready,
        print_msg_in_line=print_msg_in_line,
        msg_stop="stop",
        key_pressed=lambda: False,
        find_var=find_var,
        parse_number=parse_number,
        parse_line_num=parse_line_num,
        parse_line_num_next=lambda p: parse_line_num(g["next_char"](p)),
        string_const=string_const,
        find_line_from=find_line_from,
        to_int=to_int,
        is_string=is_string,
        is_string_var=lambda name: name.endswith("$"),
        assign=variables.__setitem__,
        value_of=variables.__getitem__,
        need_number=need(False),
        need_string=need(True),
        check_stack=lambda n: None,
        clear_all=clear,
        clear_vars=clear,
        For=For,
        Gosub=Gosub,
        is_gosub=lambda block: isinstance(block, Gosub),
        sign=sign,
        is_zero=lambda value: value == 0,
        add=lambda a, b: a + b,
        negate=lambda a: -a,
        concat=lambda a, b: a + b,
        special_operands={},
    )
    for block in blocks():
        exec(block, g)  # noqa: S102 - our own docs, running them is the test
    g["operator_table"] = {
        g["tk_plus"]: (g["prec_add"], lambda a, b: a + b),
        g["tk_minus"]: (g["prec_add"], lambda a, b: a - b),
        g["tk_mul"]: (g["prec_mul"], lambda a, b: a * b),
        g["tk_div"]: (
            g["prec_mul"],
            lambda a, b: a / b if b else error(g["err_dz"]),
        ),
        g["tk_and"]: (g["prec_and"], g["op_and"]),
        g["tk_or"]: (g["prec_or"], g["op_or"]),
    }
    g["function_table"] = {
        g["tk_sgn"]: number_argument(sign),
        g["tk_abs"]: number_argument(abs),
        g["tk_int"]: number_argument(math.floor),
        g["tk_len"]: string_argument(len),
        g["tk_left"]: left,
    }
    g["statement_table"] = {
        g["tk_" + name]: g["st_" + name]
        for name in [
            "for",
            "next",
            "goto",
            "run",
            "if",
            "gosub",
            "return",
            "rem",
            "data",
            "stop",
            "on",
            "cont",
        ]
    } | {g["tk_print"]: st_print}
    try:
        g["run"](start)
    except Stop:
        return "".join(out)


if __name__ == "__main__":
    print(
        json.dumps(
            [
                play(
                    bytes(0x2000) + bytes.fromhex(case["memory"]), case["start"]
                )
                for case in json.load(sys.stdin)
            ]
        )
    )
