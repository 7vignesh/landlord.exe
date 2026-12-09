# Moving routine AWS CLI work off the root user

Finding: the CLI session used for the 2026-12-09 inspection and today's S3 change is the account root user (`arn:aws:iam::<account-id>:root`). Nothing was changed about identities (no IAM edits, no key deletion, no root access change), as instructed. This is the procedure for you to follow.

1. Sign in to the console as root once, enable MFA on root if not already, and **stop using root access keys** for the CLI.
2. In IAM Identity Center (preferred, free) or IAM, create an administrator for yourself, and a narrower role for this project, for example `cleardeposit-deployer`, with permissions limited to:
   - Amplify Gen 3 actions for the `handoverproof` app (`amplifygen3:*` on that app),
   - the S3 evidence bucket `cleardeposit-evidence-<account-id>-us-east-1`: `s3:GetBucket*`, `s3:PutBucketCors`, `s3:PutLifecycleConfiguration`, `s3:ListBucket`, and object read for smoke checks,
   - read-only `iam:GetRole` on the roles the app uses.
3. Configure the CLI with short-lived credentials: `aws configure sso` then `aws sso login --profile cleardeposit`, and set `AWS_PROFILE=cleardeposit` (or use `aws login`, which this machine already has). Verify with `aws sts get-caller-identity`; the ARN must not end in `:root`.
4. Re-run `node scripts/check-bucket-posture.mjs <bucket>` under that profile to prove the role has enough access and no more.
5. When it works, delete any root access keys (console, Security credentials). This step is yours; it was not done here.

Cost: IAM and IAM Identity Center are free.