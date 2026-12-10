import { APP_NAME } from '../brand'
import { PROVENANCE_LABELS } from '../provenance'
import type { BundleManifest } from '../verify/manifest'

/** Where the demonstration root is published, for checking the sample bundles. */
export const DEMO_ROOT_URL = '/trust/cleardeposit-demonstration-root.pem'

/**
 * VERIFY.txt: how to check the bundle WITHOUT landlord.exe software. Every command is real; the test suite
 * extracts a bundle and runs the `openssl ts -verify` lines from this text.
 */
export function buildVerifyText(manifest: BundleManifest, options: { demonstration: boolean }): string {
  const stamped = manifest.evidence.filter((e) => e.timestamp.status === 'rfc3161')
  const lines = [
    'HOW TO CHECK THIS EVIDENCE BUNDLE YOURSELF',
    '==========================================',
    '',
    `You do not need ${APP_NAME} for any of this. You need OpenSSL (1.1 or later) and a SHA-256 tool.`,
    'Unzip the bundle into an empty folder and open a terminal in that folder.',
    '',
    '1. GET THE TIME AUTHORITY\'S ROOT CERTIFICATE',
    '',
    'Download the root certificate from the time-stamping authority itself, not from this bundle and not',
    `from ${APP_NAME}. Save it as root.pem. A certificate shipped inside a bundle must never be trusted on its own.`,
    ...(options.demonstration
      ? [
          '',
          'THIS IS A DEMONSTRATION BUNDLE. Its tokens come from a throwaway test authority whose private key is public.',
          `To try the commands, use its root from ${DEMO_ROOT_URL} on the ${APP_NAME} site. A pass shows how`,
          'checking works; it is not evidence of any real time. Every time these commands print is a demonstration',
          'token time. It is simulated and does not show that any file existed at that time.',
        ]
      : []),
    '',
    options.demonstration ? '2. CHECK THE MANIFEST TOKEN AND THAT THE MANIFEST HAS NOT CHANGED' : '2. CHECK THAT THE MANIFEST EXISTED AT THE STATED TIME AND HAS NOT CHANGED',
    '',
    '   openssl ts -verify -data manifest.json -in manifest.tsr -CAfile root.pem',
    '',
    options.demonstration ? 'Expected output: "Verification: OK". To see the demonstration token time, run:' : 'Expected output: "Verification: OK". To see the time, run:',
    '',
    '   openssl ts -reply -in manifest.tsr -text',
    '',
    'and read "Time stamp:". If the authority\'s certificate has expired since, OpenSSL reports an error; add',
    '-attime <seconds since 1970 of that time stamp> to check the certificate as of that moment instead.',
    '',
    '3. CHECK EVERY FILE AGAINST THE MANIFEST',
    '',
    'manifest.json lists each file with its "sha256". Compute the hashes and compare:',
    '',
    '   Linux:    sha256sum evidence/* timestamps/* audit/* report.txt verify.txt',
    '   macOS:    shasum -a 256 evidence/* timestamps/* audit/* report.txt verify.txt',
    '   Windows:  Get-ChildItem -Recurse -File | Get-FileHash -Algorithm SHA256',
    '',
    'Every value must match. Any file not listed in manifest.json (other than manifest.json and manifest.tsr)',
    'was added afterwards.',
    '',
    '4. CHECK EACH PHOTO OR DOCUMENT THAT HAS ITS OWN TIMESTAMP',
    '',
    ...(stamped.length
      ? stamped.flatMap((e) => [`   openssl ts -verify -data ${e.path} -in ${(e.timestamp as { tokenPath: string }).tokenPath} -CAfile root.pem`])
      : ['   (No item in this bundle has its own timestamp token.)']),
    '',
    'WHAT A PASS MEANS, AND WHAT IT DOES NOT',
    '',
    '- A valid timestamp shows that an exact file existed by that time. It does not show when or where a photo',
    '  was taken, who took it, or that it is unedited.',
    `- Items labelled "${PROVENANCE_LABELS.retro_exif}" or "${PROVENANCE_LABELS.retro_manual}" have dates that come from the photo's metadata or the tenant.`,
    '  Items marked "hash chain" are ordered within the tenant\'s own records, with no outside time.',
    '- Certificate revocation is not checked by the commands above.',
    `- The settlement figures in audit/ were produced by calculation rules "${manifest.audit.rulesVersion}". They are`,
    '  arithmetic over the evidence and assumptions listed there, not legal advice.',
    '',
  ]
  return lines.join('\n')
}
