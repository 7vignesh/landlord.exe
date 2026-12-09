# Time-stamping authorities: terms investigation (2026-12-09)

Question: may ClearDeposit use a public RFC 3161 endpoint to timestamp tenants' evidence hashes automatically?

## What the providers say (official pages read on 2026-12-09)

| Provider | Endpoint | What the provider documents | Rate limits | Evidence use permitted? |
|---|---|---|---|---|
| DigiCert | `http://timestamp.digicert.com` | [RFC 3161 TSA knowledge-base page](https://knowledge.digicert.com/general-information/rfc3161-compliant-time-stamp-authority-server): offered so files can be signed with Authenticode-style RFC 3161 timestamping. States TSA certificates are replaced at least every 15 months, and that three timestamping certificates were replaced on 2026-09-03. The linked DigiCert pages describe it as a code-signing timestamp service | None published on the pages read | **Not established.** No statement that general document or evidence timestamping is allowed |
| Sectigo | `http://timestamp.sectigo.com` | [Sectigo time-stamping page](https://www.sectigo.com/resource-library/time-stamping-server): described for code signing. Scripts should wait 15 seconds or more between requests. A separate eIDAS-qualified endpoint exists (`/qualified`) | One request per 15 s for scripted use | **Not established** |
| FreeTSA | `https://freetsa.org` | Public site with certificates and OCSP/CRL information. No terms page was read; earlier testing returned a rejection | Unknown | **Not established** |

Content was summarised from those pages. I did not find a statement on any of them that grants or forbids using the service for general evidence timestamping, and public availability is not permission.

## Decision

1. The relay has **no built-in authority**. `TSA_UPSTREAMS` (JSON array of `{ name, url, minIntervalMs? }`) must be set by the operator. With it unset, `/api/timestamp` answers 503 `tsa_not_configured`, capture falls back to the labelled hash chain, and `/api/health` reports `timestamping: false`.
2. The production deployment made on 2026-12-08 used DigiCert and Sectigo as built-in defaults. Redeploying this change stops that until a provider with established permission is configured. Existing tokens in the database are unaffected.
3. No further real tokens were requested from DigiCert or Sectigo for testing. One request was made earlier by `scripts/verify-adapter-boot.mjs` (a single hash, to check the relay). That script now needs `TSA_UPSTREAMS` set to run its timestamp step.
4. Verifier tests use a local OpenSSL test PKI (valid and adversarial tokens). A slot for real tokens exists at `tests/fixtures/tsr/real/`; tests over it run only when files are present.
5. A provider with `minIntervalMs` set is skipped, not delayed, when it was called too recently.

## To establish permission (needs a person, not code)

- Ask DigiCert and Sectigo support in writing whether automated timestamping of document or evidence hashes (one hash per uploaded file, plus one per exported bundle) is allowed, and at what rate.
- Alternatively subscribe to a provider that sells general RFC 3161 timestamping, or an eIDAS-qualified service, and record its terms here.
- Until then, "RFC 3161 timestamped" in the product only appears for tokens that really came from a configured authority.

## Volume (for the conversation with a provider)

One request per live capture, one per import (D2), one per exported bundle. Only a 32-byte SHA-256 leaves the server. Per-user limit 40 per minute, per-address 120 per minute. A tenant documenting a four-room flat makes roughly 20 to 60 requests in total.
