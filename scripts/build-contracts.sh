#!/usr/bin/env bash
# Builds the four contracts with the Stellar CLI and copies the WebAssembly
# files to deployments/wasm/, which is what `pnpm demo` uploads when it has to
# deploy. Needs: Rust with the wasm32v1-none target, Stellar CLI 30.0.1.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/contracts"
stellar contract build

mkdir -p "$root/deployments/wasm"
for name in membership governor treasury factory; do
  cp "target/wasm32v1-none/release/assembly_${name}.wasm" "$root/deployments/wasm/"
done
sha256sum "$root"/deployments/wasm/*.wasm
