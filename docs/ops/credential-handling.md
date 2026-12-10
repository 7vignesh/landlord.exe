# Credential handling and debug output

Lessons from operating this project, kept as permanent practice. The private details of the original review are kept outside this repository.

## What went wrong once, and why it matters

- An unfiltered AWS CLI `--debug` run prints request headers, including the **session token** and **SigV4 `Authorization` headers**.
- A command that exports credentials prints the **complete temporary credential set**.
- Anything printed in an AI-assisted session ends up in the session's logs and in the conversation sent to the model service. Deleting it locally does not remove that copy.

In this project, temporary credentials appeared in local session logs this way. The logs were sanitized. Every affected credential was short-lived and had already expired or was close to expiring. No credential reached the repository, its history or a deployment artifact. A review of the available CloudTrail activity showed no obvious misuse, but its coverage was limited, so the review is not treated as conclusive.

## Rules

- Never run `--debug` unfiltered. Pipe debug output through a redaction filter before it is displayed or stored. The filter must remove:
  - `X-Amz-Security-Token` (in queries and headers), `Authorization` headers, `X-Amz-Signature` and `X-Amz-Credential`;
  - secret keys and session tokens in any format, and STS token blobs;
  - access key IDs, bearer tokens and JWTs.
- Never print `aws configure export-credentials`, files under `~/.aws/`, or environment dumps.
- Never paste presigned URLs. They contain a temporary credential for the bucket.
- Short sessions (1 hour) limit the damage if a token leaks. `aws sso logout` stops new credentials from being issued, but role credentials that were already issued stay valid until they expire.

## If a credential is exposed

1. Stop using the session, and record what was exposed and where. Never copy the values.
2. Decide whether the secret access key was exposed. A session token alone, or a signature, cannot sign new requests.
3. If revocation is needed for an Identity Center permission-set role:
   - remove or disable the user's access so no new credentials are issued;
   - add a temporary deny to the permission set for sessions issued before now (`aws:TokenIssueTime`);
   - re-provision, then remove the deny after the old sessions have expired.
   This is an IAM change, and it needs the maintainer's approval.
4. Sanitize local logs with a same-length in-place redaction that keeps the files valid, and check the repository and build artifacts with a secret scanner.
5. Have an administrator review CloudTrail event history for the affected identity and time window, looking for unexpected operations or source IP addresses.
