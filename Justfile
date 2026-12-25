asm8080 := "bunx --bun --no-install asm8080"

default: verify lint test

install:
    bun install --frozen-lockfile

# build/micron.bin, .pki, .lst, .sym
build: install
    mkdir -p build
    {{asm8080}} src/micron.asm -l -o build
    {{asm8080}} src/micron.asm --format pki -o build

# byte-for-byte comparison with the published program
verify: build
    cmp build/micron.pki original/BAS_MICR.PKI
    @echo "identical to original/BAS_MICR.PKI"

# behaviour, and the same with every routine moved
test: install
    bun test

# python sources, line width 80 (ruff.toml)
lint:
    uvx ruff check
    uvx ruff format --check

format:
    uvx ruff check --fix --exit-zero --silent
    uvx ruff format
