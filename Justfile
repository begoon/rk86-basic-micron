asm8 := "bun ../asm8/asm8.ts"

default: verify lint test

# build/micron.bin, .pki, .lst, .sym
build:
    mkdir -p build
    {{asm8}} src/micron.asm -l -o build
    {{asm8}} src/micron.asm --format pki -o build

# byte-for-byte comparison with the published program
verify: build
    cmp build/micron.pki original/BAS_MICR.PKI
    @echo "identical to original/BAS_MICR.PKI"

# behaviour, and the same with every routine moved
test:
    bun test

# python sources, line width 80 (ruff.toml)
lint:
    uvx ruff check
    uvx ruff format --check

format:
    uvx ruff check --fix --exit-zero --silent
    uvx ruff format
