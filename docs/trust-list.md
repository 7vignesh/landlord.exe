# Trust list and supported time-stamping profile

## Configured roots

| Version | Date | Production roots | Demonstration roots |
|---|---|---|---|
| 1 | 2026-12-10 | **none** | ClearDeposit Demonstration Authority (test only; its private key is public in `tests/fixtures/tsr/demo-tsa.pk8`) |

A root is added only after a genuine token from that provider verifies with both this verifier and `openssl ts -verify` (see `docs/ops/tsa-terms.md`; FreeTSA is the prepared candidate). Record: subject, SHA-256 of the certificate, SHA-256 of the SPKI, source URL, date downloaded, and the trust-list version bump.

### Demonstration root identity and fingerprint formats

The same certificate has two different SHA-256 values, depending on which bytes are hashed. **The certificate fingerprint (DER) is its identity.**

| What is hashed | SHA-256 | How to reproduce |
|---|---|---|
| The certificate itself (DER), the standard certificate fingerprint | `fda2a6d24abcda8f20e662d236130a99463d4fb6fb2d44992fd271df8e033050` | `openssl x509 -in cleardeposit-demonstration-root.pem -noout -fingerprint -sha256` |
| The PEM text file `public/trust/cleardeposit-demonstration-root.pem` (base64 plus header lines) | `7eb68ae5e607ceffc482c035155f7e86ff68a5e94531aeb495a7cf103b16a62a` | `sha256sum cleardeposit-demonstration-root.pem` (PowerShell: `Get-FileHash -Algorithm SHA256`) |

- Subject `CN=ClearDeposit Demonstration Test Root`, serial `1009`, valid from 2020-01-01 to 2036-01-01.
- The embedded verifier anchor (`src/lib/demo/demoRoot.generated.ts`, DER base64) hashes to the same `fda2a6d2…033050`.
- The file served at `/trust/cleardeposit-demonstration-root.pem` in production on 2026-12-10 hashed to `7eb68ae5…b16a62a` (file) and `fda2a6d2…033050` (certificate), so it is the identical file.
- Unchanged since commit `e916120`. The sample bundle regeneration in `1014843` did not touch it.

A file hash changes if only the line endings or PEM wrapping change. The certificate fingerprint does not. Compare certificate fingerprints when checking identity.

The server uses the same `PRODUCTION_ANCHORS` to decide whether a capture is stored as `live_tsa`. Demonstration roots never count on the server and never produce a green "anchored" result on the Verify page.

## Supported profile (enforced in `src/lib/verify/tsr.ts`)

- Token: one signer, TSTInfo v1, SHA-256 message imprint recomputed from the file, nonce checked at capture.
- Signer certificate: critical EKU `timeStamping` only, not a CA, digitalSignature or nonRepudiation, ESS signing-certificate (v1 or v2) matches, valid at genTime.
- Keys (every certificate in the path): RSA 2048 bits or more, or EC P-256 / P-384.
- Signatures (token and every non-root certificate): SHA-256/384/512 with RSA PKCS#1 v1.5, RSA-PSS or ECDSA. Never SHA-1 or MD5.
- RSA-PSS: explicit parameters, SHA-2 hash, MGF1 with the same hash, salt at least the hash length, trailer field 1.
- Path: at most 5 certificates; each issuer a CA with keyCertSign; `pathLenConstraint` honoured.
- Critical extensions: only basicConstraints, keyUsage, extendedKeyUsage. Anything else critical (name constraints, policy constraints, unknown extensions) is **unsupported**: this verifier does not evaluate them, so it refuses rather than ignores them.
- Signed attributes: each type once, exactly one value.
- Not checked: revocation (offline verifier; stated in every result).

Out-of-profile tokens return `unsupported` or `fail` with a reason code, never `pass`. Adversarial cases: `src/lib/verify/pkiProfile.test.ts`.
## Token trust levels (stored and shown)

| Level | Meaning | Shown as |
|---|---|---|
| `server_validated` | The server verified the token against the file's stored bytes and a configured production root when the item was saved | `SHA-256 + RFC 3161 token`, emerald |
| `legacy_unvalidated` | Recorded before the server checked tokens (every pre-migration-5 row). Kept, never upgraded silently | `SHA-256 + RFC 3161 token (not validated)`, amber, and "Recorded token; not validated by this server" |
| demonstration | Seeded demo token, or a token under the public demonstration root | `SHA-256 + TSA (simulated)` / "Demonstration only" |
| failed / unsupported | A presented token that did not verify | Not stored; the item is saved as hash-chain with flag `timestamp_not_verified` |
| hash chain | No external time | `SHA-256 + hash chain` |

Exported bundles include legacy tokens; the verifier checks them independently and reports them as unverifiable or invalid unless they verify against its own trusted roots.
