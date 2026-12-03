#!/bin/sh
# Run from the extracted corresponding-source directory, with Rust 1.94.0,
# its wasm32-unknown-unknown target, and wasm-bindgen-cli 0.2.123 installed.
set -eu
cd "$(dirname "$0")"
unset EVALFILE RUSTFLAGS
export CARGO_ENCODED_RUSTFLAGS="$(printf '%s\037%s\037%s' '-C' 'target-feature=+simd128' "--remap-path-prefix=$(pwd)=reckless")"
cargo +1.94.0 build --offline --locked --lib --target wasm32-unknown-unknown --release --no-default-features
wasm-bindgen target/wasm32-unknown-unknown/release/reckless.wasm --target web --out-dir browser
