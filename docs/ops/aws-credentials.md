# AWS access for operating landlord.exe

Routine AWS work (deploying, reading status and checking the bucket) uses **IAM Identity Center with short-lived credentials**. Root credentials are never used for routine work, and there are no IAM users or long-lived access keys. The rules for people and coding agents are in [AGENTS.md](../../AGENTS.md).

## Identity

| Item | Setting |
|---|---|
| Identity source | IAM Identity Center directory (organization instance) |
| User | a dedicated deployer user with MFA |
| Permission set | `LandlordExeDeployer`: 1-hour sessions, one inline policy, no managed policies, assigned to the single project account |
| CLI | an SSO profile (`aws configure sso`, `aws sso login`) whose default region is the app's region (`us-east-1`) |

Before every cloud command:
1. Run `aws sts get-caller-identity`. It must show `assumed-role/AWSReservedSSO_LandlordExeDeployer_*`.
2. Confirm the app (`handoverproof`), environment and region.
3. If either check fails, stop. Never fall back to other credentials.

A small local guard script that checks this before running anything is recommended.

## What the deployer role may do (least privilege)

- **Deploy:** create deployments of the `handoverproof` app's **production environment only**.
- **Read:** the app, its environment, deployments, aliases, branches (migration status) and the S3 integration configuration.
- **Roll back:** change routing on the production alias, used only by the documented recovery procedure.
- **Logs:** read the app's own CloudWatch log groups.
- **S3:** read-only bucket settings and `ListBucket` (object names only) on the evidence bucket.

What it may not do:
- any IAM action;
- deleting apps, environments, branches or deployments;
- changing environment variables, access control, domains, integrations, networking or the firewall;
- anything on the preview environment;
- reading, writing or deleting S3 objects;
- the `db` commands;
- direct backend service access (`amplifygen3:Connect`).

Each permission is scoped to resource ARNs where the service supports it (checked against the AWS Service Authorization Reference). The policy is validated with IAM Access Analyzer before it is applied.

## Operations that need more than the routine role

- **Deleting a throwaway test identity after a production test run** needs backend service access (`amplifygen3:Connect`). An administrator does this, or the maintainer approves a temporary grant that is removed afterwards.
- **IAM, identity and infrastructure changes** are proposed in writing and applied by the maintainer.
- Reviewing **CloudTrail** needs an administrator; the deployer role has no CloudTrail access.

## Handling credentials and logs

See [credential-handling.md](credential-handling.md).
