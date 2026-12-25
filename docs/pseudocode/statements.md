# Цикл операторов

Программа - цепочка строк: ссылка (2 байта), номер (2), токены, `0`. Нуль в конце
строки служит и точкой входа в следующую: переход к строке - это `p` на нуле
перед ней.

Оператор получает `p` на первом символе после своего слова и возвращает `p` на
своём конце. Лишние символы он не проверяет: это делает `run_next`, потому что
после оператора может стоять только `:` или `0`.

## Главный цикл

```python
def run(p):                             # p - перед первым символом оператора
    p = exec_statement(p)
    while True:
        p = run_next(p)

def run_next(p):
    check_break(p)                      # F4 или СТОП
    state.brk_ptr = p                   # отсюда продолжит CONT
    state.stmt_count += 1               # номер оператора для сообщения об ошибке
    if mem[p] == 0:                     # конец строки
        state.stmt_count = 0
        if word(p + 1) == 0:            # нулевая ссылка - конец программы
            end_program()
        state.cur_line = word(p + 3)
        p += 4                          # на байт раньше текста строки
    elif mem[p] != ord(':'):
        error(err_sn)
    return exec_statement(p)

def exec_statement(p):
    return exec_or_return(next_char(p))

def exec_or_return(p):
    if at_end(p):                       # пустой оператор
        return p
    return exec_token(mem[p], p)

def exec_token(token, p):
    if token < tk_cls:                  # не ключевое слово
        return st_let(p)
    if tk_new < token < tk_beep:        # TAB(, операции, функции
        error(err_sn)
    statement = statement_table[token]  # CLS..NEW и BEEP..LLIST
    return statement(next_char(p))
```

Непосредственный режим - тот же цикл. Строка исполняется в буфере, за ней три нуля,
поэтому `run_next` видит конец программы, а `cur_line` = FFFFh.

`stmt_count` считает исполненные операторы, а не место в строке. После цикла или
`GOSUB` в той же строке номер завышен: `10 FOR I=1 TO 5:NEXT:PRINT 1/0` сообщает
об ошибке в `10:7`.

## Останов и продолжение

```python
def check_break(p):
    if key_pressed():
        key = get_key()                 # F4 уходит к «ЖДУ:» прямо отсюда
        if key == key_stop:
            state.brk_ptr = p
            stop_program()

def st_stop(p):
    if not at_end(p):
        return p                        # run_next сообщит об ошибке
    state.brk_ptr = p
    stop_program()

def end_program():
    save_position()
    ready()

def stop_program():
    save_position()
    print_msg_in_line(msg_stop)         # «СТОП В СТРОКЕ n:m», затем ready()

def save_position():
    if state.cur_line != 0xFFFF:
        state.stop_line = state.cur_line
        state.cont_ptr = state.brk_ptr

def st_cont(p):
    if not at_end(p):
        return p
    if state.cont_ptr == 0:             # обнуляется при ошибке и правке программы
        error(err_cn)
    state.cur_line = state.stop_line
    return state.cont_ptr
```

## Присваивание

```python
def st_let(p):
    variable, p = find_var(p)           # создаёт, если её нет
    p = expect(p, tk_eq)
    value, p = evaluate(p)
    if is_string(value) != is_string_var(variable):
        error(err_tm)
    assign(variable, value)
    return p
```

`assign` для строки сохраняет только описатель (длину и адрес). Текст копируется,
лишь когда он лежит в буфере ввода; из программы и области строк он не копируется.

## Переходы

```python
def st_run(p):
    if at_end(p):
        clear_all()                     # переменные, стек, DATA
        return state.prog_start - 1     # нуль перед первой строкой
    clear_vars()
    return st_goto(p)

def st_goto(p):
    number, p = parse_line_num(p)       # нет цифр - номер 0
    return goto_line(number, p)

def goto_line(number, p):               # метка goto_de
    line = None
    if number > state.cur_line:         # цель впереди - искать отсюда
        line = find_line_from(number, st_rem(p) + 1)
    if line is None:
        line = find_line_from(number, state.prog_start)
    if line is None:
        error(err_us)
    return line - 1

def st_gosub(p):
    check_stack(3)
    stack.append(Gosub(line=state.cur_line, text=p))
    return st_goto(p)

def st_return(p):
    if not at_end(p):
        return p
    drop_for_blocks()                   # незаконченные циклы подпрограммы
    if not stack or not is_gosub(stack[-1]):
        error(err_rg)
    block = stack.pop()
    state.cur_line = block.line
    return st_data(block.text)          # пропустить номер (и список ON) в GOSUB

def st_rem(p):                          # до конца строки
    return skip_to(p, stop_at_colon=False)

def st_data(p):                         # до конца оператора
    return skip_to(p, stop_at_colon=True)

def skip_to(p, stop_at_colon):
    quoted = False
    while mem[p] != 0:
        if mem[p] == ord(':') and stop_at_colon and not quoted:
            break
        if mem[p] == ord('"'):
            quoted = not quoted
        p += 1
    return p
```

После `GOTO n` остаток строки не читается, поэтому `GOTO 20 X` - не ошибка.

## Условия

```python
def st_if(p):
    value, p = evaluate(p)              # тип не проверяется
    if mem[p] != tk_goto:
        p = expect(p, tk_then) - 1
    if is_zero(value):
        return st_rem(p)                # ложь - пропустить всю строку
    p = next_char(p)
    if is_digit(p):
        return st_goto(p)
    return exec_or_return(p)

def st_on(p):
    n, p = eval_byte(p)
    token = mem[p]
    if token != tk_gosub:
        p = expect(p, tk_goto) - 1
        token = tk_goto
    while True:
        n = (n - 1) & 0xFF
        if n == 0:
            return exec_token(token, p) # p - перед нужным номером
        number, p = parse_line_num_next(p)
        if mem[p] != ord(','):
            return p                    # номера нет - следующий оператор
```

## Циклы

Блоки `FOR` и `GOSUB` лежат на одном стеке. `find_for` смотрит от вершины и
останавливается на первом блоке `GOSUB`, поэтому `NEXT` в подпрограмме не видит
циклов вызвавшей программы.

```python
def find_for(variable):                 # None - подойдёт любой
    for i in reversed(range(len(stack))):
        if is_gosub(stack[i]):
            return None
        if variable is None or stack[i].variable == variable:
            return i
    return None

def drop_for_blocks():
    while stack and not is_gosub(stack[-1]):
        stack.pop()

def st_for(p):
    state.for_flag = 0x64               # I(...) здесь не элемент массива
    variable = find_var(p)[0]
    p = st_let(p)                       # начальное значение
    old = find_for(variable)
    if old is not None:
        del stack[old:]                 # прежний цикл с этой переменной и все в нём
    check_stack(8)
    body = st_data(p)                   # конец оператора FOR
    p = expect(p, tk_to)
    limit, p = eval_number(p)
    step = 1
    if mem[p] == tk_step:
        step, p = eval_number(next_char(p))
    stack.append(For(variable, step, limit, state.cur_line, body))
    return p

def st_next(p):
    variable = None
    if not at_end(p):
        variable, p = find_var(p)
    while True:
        state.brk_ptr = p
        i = find_for(variable)
        if i is None:
            error(err_nf)
        del stack[i + 1:]               # вложенные циклы брошены
        loop = stack[i]
        value = add(value_of(loop.variable), loop.step)
        assign(loop.variable, value)
        if sign(value - loop.limit) != sign(loop.step):
            state.cur_line = loop.line
            return loop.body            # ещё раз
        stack.pop()
        if mem[p] != ord(','):
            return p
        variable, p = find_var(next_char(p))
```

Предел проверяется только в `NEXT`, поэтому тело исполняется хотя бы один раз.
При шаге 0 цикл кончается, лишь когда переменная точно равна пределу.
