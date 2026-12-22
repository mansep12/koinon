# Vendored: OpenZeppelin Stellar Contracts, `packages/governance`

- Upstream: https://github.com/OpenZeppelin/stellar-contracts
- Tag: `v0.8.0`, commit `ddc327eb92d63709436da3a8455f641c2d5476c5`
- License: MIT (see `LICENSE` in this directory)

## Why it is vendored

The crates.io release `stellar-governance 0.8.0` depends on `soroban-sdk ^28.0.0`. This
project is pinned to `soroban-sdk 30.0.0`, and a contract cannot link two major versions
of the SDK. The v0.8.0 source builds unchanged against 30.0.0, so it is copied here and
used as a path dependency.

## What was changed

- `Cargo.toml`: workspace-inherited fields written out, `soroban-sdk` set to `=30.0.0`,
  `crate-type` reduced to `lib`.
- Nothing under `src/` was modified. To check:

  ```bash
  git clone --depth 1 --branch v0.8.0 https://github.com/OpenZeppelin/stellar-contracts /tmp/oz
  diff -r /tmp/oz/packages/governance/src contracts/vendor/stellar-governance/src
  ```

## Running the upstream tests against soroban-sdk 30.0.0

```bash
cargo test --manifest-path contracts/vendor/stellar-governance/Cargo.toml
```

Result on 22 Dec 2026 (Rust 1.100.1): `167 passed; 0 failed`.
