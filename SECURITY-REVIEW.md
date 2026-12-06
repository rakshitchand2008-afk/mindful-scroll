# Security Review: Extension Device-Token Rotation

## Finding

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | `supabase/migrations/20261206082600_harden_device_credential_rotation.sql` | 54-64 | Reuse of a still-valid previous token can repeatedly replace the current token. Concurrent retries can supersede each other, and a lost response may strand the client after grace expiry. | 9/10 |

The sync endpoint accepts a previous device token during the grace period and generates a new token for each request. The SQL function updates the active token for every accepted use of that previous token, but does not bind the replacement to one rotation operation. A caller holding the previous token can therefore cause multiple rotations within the grace window. Concurrent calls serialize on row locks but can still replace each other's active token; the last response received may contain a token that is no longer active.

The extension only persists the replacement token after a successful response. If the server commits a rotation but the response is lost, the extension retries with its prior token. Recovery currently depends on the time-limited previous-token grace period, while exponential retry delays can exceed that period.

## Recommended protocol

- Give every rotation a stable, client-persisted rotation ID before sending the request.
- Derive the replacement token deterministically from the current token and rotation ID; do not persist a separate plaintext pending token.
- Record the completed rotation ID and replacement-token hash atomically under the existing device/credential row locks.
- Accept retries of a previous token only for that same rotation ID and replacement hash, returning the same result without rotating again or extending a deadline.
- Provide recovery for that exact committed rotation after ordinary sync authentication expires. An expired token must not authorize a new sync or a different rotation.
- Make the sync endpoint acknowledge records only when rotation succeeds or returns an idempotent replay result. Failures must leave the client queue eligible for retry.
- Keep plaintext tokens out of database storage; store only their hashes.

## Required tests

1. A successful rotation followed by a retry with the same old token, rotation ID, and replacement hash returns the same result without changing active credentials or expiry.
2. The old token with a different rotation ID or replacement hash is rejected, including repeated attempts during and after grace expiry.
3. Concurrent identical rotation requests converge on the same active token; concurrent requests with different rotation IDs cannot both rotate.
4. A simulated committed rotation with a lost response can be recovered after the normal grace period, but cannot perform a new sync or choose a different replacement.
5. Rotation rejection and RPC failure do not cause the sync handler to acknowledge the queue or report successful token rotation.
6. Credential storage contains hashes only, with no plaintext current or pending replacement token.

## Scope and limitations

This review covers the device-token rotation and retry flow only. The recommended protocol has not been implemented or tested against a deployed Supabase project. No migration has been applied or deployed.
