# WAL replay reference

The vendored file `vendor/wal.mjs` is byte-for-byte from the sibling atto-poc embedded database repository at commit `0d795c5e31d6ca8a3d8f94a2df0d6045e8aac20e`, path `reference/wal.mjs`, Git blob `e3244b33551096841a504db774c7657da520496d`. It is a pinned host reference, not a new Atto storage runtime. Keep updates explicit and re-run cross-project tests.

One serialized owner prepares a frame, then the storage adapter must durably append it before acknowledging success. Recovering an incomplete tail requires truncation before a new append. The model assumes a non-malicious storage medium and complete-frame atomic replay, not authentication or actual fsync durability. The reference caps the ledger at 128 records and rejects further transfers rather than evicting transaction identities.

The file adapter synchronizes the recovered prefix on every successful open, even if the last frame was complete: process restart alone is not proof that a prior append was durable. External concurrent writes and directory-entry durability are outside this single-owner reference.
