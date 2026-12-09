import { base64ToBytes } from './bytes'
import { DEMO_ROOT_DER_BASE64 } from './demo/demoRoot.generated'
import type { TrustAnchor } from './verify/tsr'

/**
 * Time-stamping roots the Verify page trusts. Configured here, independently of any bundle: a certificate inside a
 * bundle is never trusted because it is there.
 *
 * Production roots: none yet. A root is added only for an authority whose terms permit evidence timestamping
 * (docs/ops/tsa-terms.md), with its subject, SPKI SHA-256 and source recorded in docs/trust-list.md.
 * Until then, real tokens are reported as "unverifiable" by this page, and the OpenSSL steps remain available.
 */
export const PRODUCTION_ANCHORS: readonly TrustAnchor[] = []

/** The throwaway authority that signs the sample bundles. Its key is public; results under it say "demonstration". */
export const DEMONSTRATION_ANCHOR: TrustAnchor = {
  name: 'ClearDeposit Demonstration Authority (test only)',
  kind: 'demonstration',
  der: base64ToBytes(DEMO_ROOT_DER_BASE64),
}

export const VERIFIER_ANCHORS: readonly TrustAnchor[] = [...PRODUCTION_ANCHORS, DEMONSTRATION_ANCHOR]

export const SAMPLE_BUNDLES = {
  valid: { url: '/samples/unit-4b-sample-bundle.zip', name: 'unit-4b-sample-bundle.zip' },
  tampered: { url: '/samples/unit-4b-sample-bundle-tampered.zip', name: 'unit-4b-sample-bundle-tampered.zip' },
} as const
