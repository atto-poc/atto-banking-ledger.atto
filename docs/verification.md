# Verification harness

`harness/` is a zero-dependency Rust crate that runs the repository's
verification suite with a single command:

```bash
cargo test --manifest-path harness/Cargo.toml
```

It has no external crates on purpose: the suite must stay fast and hermetic,
so the TOML parser, process handling, and result comparison are all
hand-rolled in `harness/src/`.

## The four arms

Each arm is an independent `#[test]` in `harness/tests/verification.rs`.
Arms that depend on an optional external program report a **skip** (not a
failure) when the program is absent, so the suite is green on a bare
toolchain and complete in CI.

1. **Manifest validation** (`harness/src/manifest.rs`) — parses
   `.atto.pkg.toml` with a minimal TOML subset parser and asserts the
   invariants every POC guest must hold: `schema_version = "1"`, the project
   name, `source.roots` containing `src`, an `entrypoints.main` that exists
   on disk, and `build.library_profile`.

2. **Node models** (`harness/src/models.rs`) — executes the bounded-model
   scripts and reference implementations, asserting each exits 0. This is
   the same pairing as `ledger-model.yml`:
   - `formal/ledger-safety.mjs`
   - `formal/crash-atomic-actor.mjs`
   - `reference/test-ledger-wal.mjs`
   - `reference/test-file-ledger.mjs`

3. **Symbolic proof** (`harness/src/proofs.rs`) — runs
   `z3 formal/transfer-i32.smt2` and compares the per-query results against
   the outcome pinned in `ledger-transfer-proof.yml`
   (`unsat unsat unsat sat sat`). Skipped when z3 is not installed.

4. **Pinned Java guest** (`harness/src/guest.rs`) — drives the real Atto
   guest through `dev.oreslang.launcher.OresMain` from the backend commit
   pinned by `guest-java.yml`
   (`473606254a04518d94efcd1714814ce359619743`). Skipped unless both
   environment variables are set:
   - `ATTO_COMPILER_CLASSES` — absolute path to the backend's `target/classes`
   - `ATTO_CLASSPATH_FILE` — path to the Maven `dependency:build-classpath`
     output file
   - optionally `ATTO_JAVA` — the `java` binary to use (default: `java`)

   When enabled, the arm runs `OresMain --check` on the repository, executes
   the manifest entrypoint expecting exactly `PASS banking-ledger`, and
   executes every scenario under `tests/scenarios/` against its pinned
   stdout line.

## Atto scenarios

`tests/scenarios/idempotent-replay.atto` is a standalone Atto guest that
replays a fixed transfer script into two independent ledgers and asserts
replay determinism, journal parity, and conservation. It is written against
the pinned compiler's syntax (including `rt fail`) and is executed directly
by the guest arm via `OresMain tests/scenarios/idempotent-replay.atto`.

## Relationship to the existing workflows

The harness **adds** verification; it does not replace the per-concern
workflows (`ledger-model.yml`, `ledger-transfer-proof.yml`,
`guest-java.yml`), which remain the source of truth for pinned SHAs and
exact expected outputs. The harness mirrors their expectations and is driven
by the same `COMPILER_SHA`.