# WAL replay reference

The vendored file `vendor/wal.mjs` is byte-for-byte from the sibling atto-poc embedded database repository at commit `0f5fdb717271c08b00e0648707a27af76640fba1`, path `reference/wal.mjs`, Git blob `21eb5580cc303bd31bdd1280aa27bae1f3e7a552`. It is a pinned host reference, not a new Atto storage runtime. Keep updates explicit and re-run cross-project tests.

One serialized owner prepares a frame, then the storage adapter must durably append it before acknowledging success. Recovering an incomplete tail requires truncation before a new append. The model assumes a non-malicious storage medium and complete-frame atomic replay, not authentication or actual fsync durability. The reference caps the ledger at 128 records and rejects further transfers rather than evicting transaction identities.
