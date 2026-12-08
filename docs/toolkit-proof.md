# Hackathon Requirement #1: Agent Toolkit for AWS proof

Project (working name): handoverproof
Recorded: 2026-12-08 (local machine time), Windows 11, Kiro CLI session.

## Result

| Check | Status |
|---|---|
| `aws-amplify` skill installed through the Agent Toolkit for AWS | **Verified** |
| Skill loaded and followed by the agent while scaffolding this repo | **Verified** |
| `aws amplifygen3` available in AWS CLI v2 | **Verified** |
| Local Amplify Gen 3 stack run with the skill's commands | **Verified** |
| Active AWS credentials / STS identity | **Not configured** (see below) |

## 1. Skill installed (Agent Toolkit)

Command: `aws agent-toolkit list-installed-skills`

```json
{
    "skills": [
        { "agent": "Universal (Codex, Devin, Gemini CLI, OpenCode, Windsurf)", "name": "aws-amplify", "path": "<home>/.agents\\skills\\aws-amplify\\SKILL.md" },
        { "agent": "Claude Code", "name": "aws-amplify", "path": "<home>/.claude/skills\\aws-amplify\\SKILL.md" },
        { "agent": "Cursor",      "name": "aws-amplify", "path": "<home>/.cursor/skills\\aws-amplify\\SKILL.md" },
        { "agent": "Kiro",        "name": "aws-amplify", "path": "<home>/.kiro/skills\\aws-amplify\\SKILL.md" },
        { "agent": "Pi",          "name": "aws-amplify", "path": "<home>/.pi/agent/skills\\aws-amplify\\SKILL.md" }
    ]
}
```

On disk for Kiro: `<home>\.kiro\skills\aws-amplify\` containing `SKILL.md`, `references/` (Gen 3 backend, auth, migrations, deployment guides) and `.aws-skill-metadata` (`{"version": "v3"}`). The toolkit's lock file `<home>\.kiro\skills\.aws-cli-skills.lock` is present.

Not captured: `aws agent-toolkit get-skill-metadata --skill-name aws-amplify` and `check-skill-updates` need an AWS region (and likely credentials) and failed with `NoRegion`. They query the toolkit service and are not needed to show the install.

## 2. Tool versions

| Tool | Result |
|---|---|
| AWS CLI | `aws-cli/2.43.4 Python/3.14.10 Windows/11 exe/AMD64` (v2). Installed at `C:\Program Files\Amazon\AWSCLIV2`, **not on the user PATH** |
| `aws amplifygen3` | Present (`aws amplifygen3 help`, `local help` work) |
| Node.js | v22.21.1 |
| npm | 11.17.0 |
| Git | 2.51.0.windows.2 |
| Docker | Client 29.7.2, Server 29.7.2 (the engine was stopped at first check; Docker Desktop was started, then `docker info` succeeded) |

## 3. AWS credentials

- `aws sts get-caller-identity`: `Unable to locate credentials. You can configure credentials by running "aws login".`
- `aws amplifygen3 app list`: `AWS credentials not found. Configure credentials and try again.`
- `aws configure list`: profile, access key, secret key and region all unset.

Consequence: Amplify Gen 3 **cloud** permissions could not be checked. The local stack (`aws amplifygen3 local ...`) does not use AWS credentials, so local development is unaffected. Before any `deploy`, run `aws login`, then `aws sts get-caller-identity` and `aws amplifygen3 app list`.

## 4. Skill in use (commands run from the skill's references)

- `aws amplifygen3 local init --type fullstack --app handoverproof`: wrote `amplify.jsonc`, `migrations/`, `.secrets/`, `amplify.local.json`, and installed `@aws-amplifygen3/backend-client-js`, `auth-js`, `postgrest-js`, `db-js`.
- `aws amplifygen3 local run`: image `public.ecr.aws/k2e6k2x7/local` v1.2.1 signature verified; gateway, db and auth reported `healthy`; Vite dev server started on port 5173.
- `aws amplifygen3 local db query "select version()"`: PostgreSQL 17.12.
- CORS preflight from `http://localhost:5173` to the local auth endpoint returned `access-control-allow-origin: http://localhost:5173`, as the skill's check requires.

Nothing was deployed, no GitHub remote exists, and no AWS resources were created.
