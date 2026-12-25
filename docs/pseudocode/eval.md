# Вычисление выражений

Приоритеты сравниваются рекурсией. `eval_prec(p, left_prec)` вычисляет всё, что
связано сильнее, чем операция слева, и останавливается на первой операции с таким
же или меньшим приоритетом. Равный приоритет останавливает, значит, все операции
левые: `2^3^2` = 64.

| Приоритет | Операции |
| --- | --- |
| 7F | `^` |
| 7D | унарный минус |
| 7B, 79 | `* /`, `+ -` |
| 64 | сравнения |
| 5A | `NOT` |
| 50, 46 | `AND`, `OR` |

В коде рекурсия наполовину скрыта: `push_operand` кладёт на стек адрес операции, и
её запускает `RET` из `eval_prec`.

## Главный цикл

```python
def evaluate(p):                        # метка eval; p - первый символ
    return eval_prec(p - 1, 0)

def eval_prec(p, left_prec):            # p - на байт раньше операнда
    check_stack(1)
    value, p = eval_operand(p)
    state.next_opr = p
    while True:                         # метки eval_continue, eval_operator
        if left_prec >= prec_arith:
            need_number(value)

        signs, last = read_relation(p)
        if signs != 0:
            if left_prec >= prec_rel:
                return value, p
            right, _ = eval_prec(last, prec_rel)
            p = state.next_opr
            value = op_compare(value, signs, right)
            continue

        token = mem[p]
        if not tk_plus <= token <= tk_or:
            return value, p             # не операция - выражение кончилось

        if is_string(value) and token == tk_plus:
            right, p = eval_operand(p)  # сцепление не смотрит на приоритет
            need_string(right)
            value = concat(value, right)
            continue                    # ОШИБКА: next_opr остался на «+»

        prec, operation = operator_table[token]
        if left_prec >= prec:
            return value, p
        need_number(value)
        right, _ = eval_prec(p, prec)
        p = state.next_opr
        value = operation(value, right)

```

`next_opr` - место после последнего операнда. После каждой операции разбор идёт
отсюда, и рекурсия возвращает только значение. Сцепление эту ячейку не обновляет,
поэтому `"BC"="B"+"C"` после сравнения возвращается к тому же `+` и всегда кончается
ошибкой типа. Со скобками, `"BC"=("B"+"C")`, и со сцеплением слева всё верно.

```python
def eval_number(p):
    value, p = evaluate(p)
    need_number(value)
    return value, p

def eval_byte(p):
    value, p = eval_number(p)
    number = to_int(value)
    if not 0 <= number <= 255:
        error(err_fc)
    return number, p
```

## Операнд

```python
def eval_operand(p):                    # p - на байт раньше
    p = next_char(p)
    c = mem[p]
    if is_digit(p) or c == ord('.'):
        return parse_number(p)
    if ord('A') <= c <= ord('Z'):
        variable, p = find_var(p)
        return value_of(variable), p
    if c == tk_plus:
        return eval_operand(p)          # унарный плюс ничего не делает
    if c == tk_minus:
        value, p = eval_prec(p, prec_neg)
        need_number(value)
        return negate(value), p
    if c == ord('"'):
        return string_const(p)
    if c == tk_not:
        value, p = eval_prec(p, prec_not)
        need_number(value)
        return ~to_int(value), p
    if c in special_operands:           # FN ADDR PI ASN ACS LG
        return special_operands[c](p)
    if c == tk_hex:                     # @ допустим только в PRINT
        error(err_sn)
    if c >= tk_sgn:
        return eval_function(c, p)
    return eval_parens(p)               # всё остальное - только скобка

def eval_parens(p):
    p = expect(p, ord('('))
    value, p = evaluate(p)
    return value, expect(p, ord(')'))
```

`NOT` слабее сравнений, поэтому `NOT A=B` - это `NOT (A=B)`. Унарный минус слабее
степени: `-2^2` = -4.

Псевдокод расходится с оригиналом в одном случае: после `строка +` слово `NOT`
ломает стек, а здесь даёт обычную ошибку типа
([DIFFERENCES.md](../DIFFERENCES.md#ошибки)).

## Функции

```python
def eval_function(token, p):
    p = next_char(p)
    if token <= tk_chr:                 # SGN..CHR$: f(x)
        argument, p = eval_parens(p)
        return function_table[token](argument), p
    if token <= tk_mid:                 # LEFT$, RIGHT$, MID$: f(a$, n ...
        p = expect(p, ord('('))
        string, p = evaluate(p)
        p = expect(p, ord(','))
        need_string(string)
        n, p = eval_byte(p)
        return function_table[token](string, n, p)
    if token <= tk_amp:                 # SCREEN$(, INKEY$, AT, &
        return function_table[token](p)
    error(err_sn)                       # операторы BEEP и дальше
```

Последние две группы дочитывают текст сами, вместе с закрывающей скобкой.
Тип аргумента проверяет сама функция. `AT` и `INP` в таблице ведут на
синтаксическую ошибку.

## Сравнения

Знаки складываются в набор: `>` = 1, `=` = 2, `<` = 4. Порядок не важен
(`=>` и `>=` равны), между знаками допустимы пробелы, повтор - ошибка.

```python
def read_relation(p):                   # -> набор и место последнего знака
    signs, last = 0, p
    while tk_gt <= mem[p] <= tk_lt:
        sign_bit = 1 << (mem[p] - tk_gt)
        if signs & sign_bit:
            error(err_sn)
        signs |= sign_bit
        last = p
        p = next_char(p)
    return signs, last

def op_compare(left, signs, right):
    if is_string(left) != is_string(right):
        error(err_tm)
    if is_string(left):
        found = compare_strings(left, right)
    elif left > right:
        found = 1
    elif left == right:
        found = 2
    else:
        found = 4
    return -1 if signs & found else 0   # истина - это -1

def compare_strings(left, right):
    for a, b in zip(left, right):
        if a != b:
            return 1 if a > b else 4
    if len(left) == len(right):
        return 2
    if len(left) < len(right):
        return 4
    return 0                            # ОШИБКА: должно быть 1
```

Если левая строка длиннее, а начало совпало, результат не подходит ни под один
знак: `"AB">"A"` и `"AB"<>"A"` ложны, хотя `"A"<>"AB"` истинно. Подробности - в
[DIFFERENCES.md](../DIFFERENCES.md#ошибки).

## AND и OR

```python
def op_and(left, right):
    need_number(right)                  # для арифметики это делает eval_prec
    right = to_int(right)               # -32768..32767, иначе err_fc
    return to_int(left) & right

def op_or(left, right):
    need_number(right)
    right = to_int(right)
    return to_int(left) | right
```

Операции побитовые; с истиной -1 они работают и как логические.
