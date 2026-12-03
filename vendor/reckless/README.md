# Reckless browser build

Reckless 0.10.0-dev, upstream commit
`a6fa482c7d46fb81831573f10be396f20a5efdb5`:
https://github.com/codedeliveryservice/Reckless/tree/a6fa482c7d46fb81831573f10be396f20a5efdb5

The engine is AGPLv3. No Rust source changes. Its upstream `src/wasm.rs`
exports a wasm-bindgen API with real MultiPV and live search output.
The v60-7f587dfb neural network is embedded in the WASM.

Build: Rust 1.94.0, wasm-bindgen 0.2.123, release, no default features
(Syzygy disabled), target wasm32-unknown-unknown,
`-C target-feature=+simd128`, with source paths remapped to `reckless`.
One thread, fixed 16 MB hash,
no shared memory. The development version is deliberate: this revision
includes the browser API. Do not label this as the stable 0.10 release.

The target/pin was verified against Eastern Kentucky Digital's browser port:
https://github.com/EasternKentuckyDigital/recklesschessweb/tree/a64199fbd26251914120a8fa6d08c89fa3ac50d6
No code from that wrapper is included. Freebase's `public/reckless-worker.js`
implements the UCI bridge, preserving position history and forwarding the
engine's native output. Stop terminates the worker, because the search is
synchronous. Scores arrive in side-to-move perspective; the app converts to
White's perspective. This port exposes MultiPV, not Hash, Threads or Skill Level.

## Bundled artifacts

- `reckless-browser.tar.gz`: bindings, four WASM chunks (under 25 MiB each),
  engine license and wasm-bindgen licenses.
- `reckless-corresponding-source.tar.gz`: exact upstream source, Cargo.lock,
  vendored crate sources/licenses, neural network, Freebase worker, and
  standalone offline build recipe (`build-wasm.sh`). No Rust toolchain binaries.
- `manifest.json`: exact source, network, binary and archive checksums.

These files are part of Freebase, so a normal `npm ci` installs Reckless without
Rust, a network build or a parent-project dependency. `scripts/copy-reckless.mjs`
checks every artifact and installs it under `public/engines/reckless/`.
Keep the source download and licenses with the deployed engine.

## Rebuild in Freebase

Install Rust through rustup, then:

```sh
rustup toolchain install 1.94.0 --profile minimal --target wasm32-unknown-unknown
cargo +1.94.0 install wasm-bindgen-cli --version 0.2.123 --locked
npm run engines:build-reckless
```

The script fetches the pinned source and network, verifies checksums, builds,
bundles dependencies, updates the manifest, and installs the new artifacts.
It requires `tar` and a native linker. `CARGO`, `WASM_BINDGEN` and
`RECKLESS_BUILD_DIR` may override tool paths and the build cache directory.
Normal users need none of these build tools. An extracted source archive can
instead be rebuilt offline with `sh build-wasm.sh` after installing the tools.
