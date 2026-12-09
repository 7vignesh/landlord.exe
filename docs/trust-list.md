# Trust list and supported time-stamping profile

## Configured roots

| Version | Date | Production roots | Demonstration roots |
|---|---|---|---|
| 1 | 2026-12-10 | **none** | ClearDeposit Demonstration Authority (test only; its private key is public in `tests/fixtures/tsr/demo-tsa.pk8`) |

A root is added only after a genuine token from that provider verifies with both this verifier and `openssl ts -verify` (see `docs/ops/tsa-terms.md`; FreeTSA is the prepared candidate). Record: subject, SHA-256 of the certificate, SHA-256 of the SPKI, source URL, date downloaded, and the trust-list version bump.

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