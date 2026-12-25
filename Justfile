asm8 := "bun ../asm8/asm8.ts"

default: verify test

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
