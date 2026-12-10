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


---

# Update 2026-12-10: FreeTSA investigation (remediation pass)

Sources read today: <https://freetsa.org/freetsa.html> (usage policy), <https://www.freetsa.org/index_en.php> (services), and the certificates at `https://freetsa.org/files/cacert.pem` and `tsa.crt`. `https://freetsa.org/tsr` is the POST endpoint (a GET answers 403).

## Terms as published

| Question | Answer from the provider's page |
|---|---|
| Automated use for evidence hashes | Allowed in effect: "Projects and applications may incorporate FreeTSA timestamps". Commercial use is allowed without a licence. Attribution is appreciated, not required |
| Rate limit | One request per second per IP address |
| Availability | Best effort. No SLA, no restoration time |
| Logs and privacy | No general logs. Requester IP addresses are recorded for abuse handling, retention varies. Hashes are not stored |
| Certificate changes | Announced only on the website. No mailing list |
| Hosting | RackNerd. Higher rates need a EUR 500 per year dedicated instance (not needed here) |

## Certificates (downloaded 2026-12-10, inspected with OpenSSL 3.2.0)

| | Root CA (`cacert.pem`) | TSA (`tsa.crt`) |
|---|---|---|
| Key | RSA 4096 | EC P-384 (secp384r1) |
| Signature | sha512WithRSAEncryption | sha512WithRSAEncryption (by the root) |
| Valid | 2016-03-13 to 2041-03-07 | 2026-02-15 to 2040-02-02 |
| Usage | CA:TRUE, certSign, CRLSign | CA:FALSE, critical EKU timeStamping only |
| SHA-256 fingerprint of the certificate | `A6:37:9E:7C:EC:C0:5F:AA:3C:BF:07:60:13:D7:45:E3:27:BB:BA:A3:8C:0B:9A:F2:24:69:D4:70:1D:18:AA:BC` | `32:E8:41:A9:5C:C1:16:41:01:FF:DE:41:29:8E:F2:FC:75:C1:C4:37:2E:F0:95:E8:8A:6B:BD:47:DF:B1:91:FC` |
| SHA-256 of the root's public key (DER) | `f37fe349adce96a7c67fe337e16c275ba50a84553b250fd40a4f22f9f77590c0` | |

The verifier already supports P-256 and P-384 signer keys and ecdsa-with-SHA256/384/512, so the algorithms are inside the supported profile on paper.

## Live test: not completed

Three requests on 2026-12-10 (SHA-256, SHA-512, and no-nonce, spaced seconds apart, one hash each, from one IP) all returned `HTTP 500` with an HTML error page, so no genuine token was obtained. The service may have been down or may reject this client; the cause is not known. Consequences:

- Compatibility with the PKI.js verifier and the OpenSSL steps is **unproven**.
- **Decision: FreeTSA is NOT enabled.** `TSA_UPSTREAMS` stays unset and `PRODUCTION_ANCHORS` stays empty. A trust root is not pinned for a provider whose tokens have not been verified end to end.
- The terms are acceptable and the throttle is ready (see below), so this is blocked only on a successful test.

## Ready to enable once a token verifies

1. Obtain a token: `openssl ts -query -data f.txt -sha256 -cert -out req.tsq`, then `curl -H "Content-Type: application/timestamp-query" --data-binary @req.tsq https://freetsa.org/tsr -o resp.tsr`.
2. `openssl ts -verify -data f.txt -in resp.tsr -CAfile cacert.pem -untrusted tsa.crt` must print `Verification: OK`. Save the token as `tests/fixtures/tsr/real/freetsa-*.tsr` (the real-token slot already exists and its tests run when files are present). Confirm our verifier passes it with the root pinned.
3. Add the root to `PRODUCTION_ANCHORS` in `src/lib/trustAnchors.ts` with name, SPKI hash above, source URL and date, and record it in `docs/trust-list.md`.
4. Set `TSA_UPSTREAMS='[{"name":"FreeTSA","url":"https://freetsa.org/tsr","minIntervalMs":1100}]'` for the production environment (needs your approval; it changes production configuration).
5. Throttle: the relay skips an upstream called less than `minIntervalMs` ago, **per process**. The rate limit is per IP and all requests leave from the compute instance's address, so with several concurrent instances the combined rate could exceed one per second; a skipped upstream just means the capture falls back to the hash chain. That is acceptable at this scale (tens of requests per tenant). Only the 32-byte digest is sent.
6. Re-check the certificates on the FreeTSA site monthly (they announce changes only there) and re-run `check-bucket-posture`-style smoke for timestamps.

Because FreeTSA is best effort with no SLA, the hash-chain fallback must stay and must stay labelled.


---

# Update 2026-12-12: retry and alternatives

| Provider | What was tried | Result | Decision |
|---|---|---|---|
| FreeTSA (`https://freetsa.org/tsr`, `http://freetsa.org/tsr`, `https://www.freetsa.org/tsr`) | Three more requests, 3 s apart (within 1 request/second/IP): `openssl ts -query -sha256 -cert` and `-sha512`, `Content-Type: application/timestamp-query`, the documented format | All `HTTP 500`, `text/html` error page, as on 2026-12-10. No token obtained | **Not enabled.** Compatibility unproven |
| Stanford Trusted Timestamping (`timestamp.stanford.edu`, `github.com/bil/timestamping`) | Read the site and repository | It is not itself a time-stamping authority: it relays each hash to DigiCert, IdenTrust, GlobalSign, Sectigo, Microsoft and Apple, and **publishes submitted hashes and timestamps daily**. The underlying providers' permission for evidence use is the same open question as before, and publication of every evidence hash is a privacy change for tenants | **Not suitable** |

Production timestamping stays disabled: `TSA_UPSTREAMS` unset, `PRODUCTION_ANCHORS` empty, `/api/health` reports `timestamping: false`. Captures use the labelled hash chain, manifests export as `UNANCHORED`, and the Verify page says "Intact, but not anchored". Nothing is described as independently timestamped.

Throttling when a provider is enabled: `minIntervalMs` is per process. With more than one compute instance the combined rate can exceed one per second per IP. Before enabling FreeTSA, either pin the deployment to one instance or accept that excess requests are skipped (the capture then falls back to the hash chain; nothing is weakened). A shared limiter was not built (scope).

Next step for a person: contact FreeTSA (the site's contact details) about the HTTP 500, or choose a paid RFC 3161 provider with written terms; then follow "Ready to enable" above.


---

# Update 2026-12-11: release decision (landlord.exe public release)

**Decision: independent timestamping stays disabled.** `TSA_UPSTREAMS` is unset, `PRODUCTION_ANCHORS` is empty, `/api/health` reports `timestamping: false`, and the product keeps its honest unanchored wording: live captures are labelled "SHA-256 + hash chain", exported bundles "Intact, but not anchored", and demonstration tokens are always called simulated.

What was checked:

| Requirement | Finding |
|---|---|
| A provider that explicitly permits automated evidence timestamping | FreeTSA's published usage policy permits it (see the 2026-12-10 update). DigiCert, Sectigo and GlobalSign document their free endpoints for code signing; the pages read do not grant general evidence use. Paid general-purpose and eIDAS-qualified services exist, but each needs an account and a billing commitment, which is not authorized |
| Availability and reliability | FreeTSA is best effort with no SLA. One request on 2026-12-11 with a random synthetic hash (no production evidence) again returned `HTTP 500`, as on 2026-12-10. No genuine token has ever been obtained |
| Trust anchor, PKI.js and OpenSSL interoperability | Unproven without a genuine token. A root is pinned only after a real token verifies with both this verifier and `openssl ts -verify` |
| Privacy | Only a 32-byte SHA-256 would leave the server. The provider records requester IP addresses for abuse handling (that is the server's address, not the tenant's) |
| Rate limits and abuse | The relay's per-user (40/min) and per-address (120/min) limits and the per-provider `minIntervalMs` throttle are in place. FreeTSA asks for at most 1 request/s per IP |
| Revocation and lifecycle | The verifier is offline and does not check revocation (stated in every result). Certificate changes would have to be watched manually |
| Failure handling | Already implemented: when the authority fails, the capture is saved to the labelled hash chain, never shown as timestamped |

Reconsider when one of these holds:
- FreeTSA (or another provider whose terms permit evidence use) returns genuine tokens that pass both verifiers;
- or the maintainer approves a paid provider. In either case record the root's fingerprints here, add it to `PRODUCTION_ANCHORS` with tests over a real token in `tests/fixtures/tsr/real/`, and set `TSA_UPSTREAMS`, which is a configuration change that needs approval.