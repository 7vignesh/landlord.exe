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
## Current configuration (2026-12-10)

Routine AWS work for this project uses IAM Identity Center with short-lived credentials. There are no IAM users and no access keys.

| Item | Value |
|---|---|
| Identity Center instance | `<identity-center-instance>`, organization instance, primary region us-west-2, portal https://<identity-store-id>.awsapps.com/start |
| User | `landlordexe-deployer` (MFA registered by the owner) |
| Permission set | `LandlordExeDeployer`, session `PT1H`, inline policy only, no managed policies, assigned to account <account-id> |
| CLI profile | `landlordexe-deployer` (SSO region us-west-2, CLI region us-east-1, scope `sso:account:access`) |
| Guard | `<home>\landlordexe-deployer\guard.ps1` stops unless the caller is `assumed-role/AWSReservedSSO_LandlordExeDeployer_*` |

What the routine policy (`LandlordExeDeployer-policy-routine.json`, 9 statements) allows:
- deploy to `handoverproof` **production only**;
- read the app, its environment, deployments, aliases, branches (migration status) and the `cleardeposit_evidence` integration;
- roll back on the production alias (`UpdateAliasRouting`, `CancelGradualRollout`);
- read the app's own log groups;
- read-only bucket settings and `ListBucket` (object names only) on `cleardeposit-evidence-<account-id>-us-east-1`.

It does not allow:
- any IAM action;
- deleting apps, environments, branches or deployments;
- environment variables, access control, domains, integrations, networking or the firewall;
- the preview environment;
- S3 object reads, writes or deletes;
- the `db` commands;
- `amplifygen3:Connect` (direct backend service access), which was granted temporarily for the 2026-12-10 synthetic test-account cleanup. Its removal was approved on 2026-12-10 and is waiting for the administrator to apply it; until then the applied policy still has 10 statements.

Test data on production is removed through the app's own purge (`deleteProperty`). Deleting a throwaway sign-in identity needs `amplifygen3:Connect`, which the routine role no longer has. An administrator does it, or the grant is re-added temporarily with the owner's approval.