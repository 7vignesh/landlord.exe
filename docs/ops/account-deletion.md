# Account deletion (operational, purge-first)

There is no self-service account deletion. An operator deletes an account with this procedure. Production use needs the account owner's request and your approval; it was **not** run against production.

Why purge first: deleting the auth identity cascades to every database row, but never to S3. Objects would be orphaned. Upload URLs already issued (5-minute lifetime) can also still be replayed, though only into `tmp/` (staging), never into permanent evidence keys.

## Steps

1. Find the owner id (the auth user id):
   `aws amplifygen3 db query --env production "select id from auth.\"user\" where email = '<email>'"` (local: `aws amplifygen3 local db query ...`).
2. Dry run, with the server's environment (backend URL, bucket, credentials for that environment):
   `npx tsx scripts/purge-account.ts <ownerId>`, which reports workspaces and objects that would be deleted.
3. Purge: `npx tsx scripts/purge-account.ts <ownerId> --apply`. For every workspace it deletes permanent objects (`<ws>/`) and staged objects (`tmp/<ws>/`) first, then all rows through `purge_workspace` (evidence, tokens, chain, claims, calculations, links, reservations, the property itself), writes a purge receipt, and re-lists storage.
4. If it prints `NOT READY: upload URLs may be replayed until <time>`, wait until that time and run step 3 again. Replays in that window can only create `tmp/` objects; the second run (and the server's sweep) removes them.
5. Only when it prints `READY to delete the identity` (no rows, no objects, no replayable URL): delete the identity in the auth service (`aws amplifygen3 local backend user delete --email <email> --yes` locally; the production equivalent with `--env production`, needs approval).
6. Record: the purge receipt time and the script output (counts only, no content).

Retries: every step is idempotent. If S3 fails, nothing in the database has been deleted for that workspace, so re-run. Queued deletions (`pending_object_deletions`) are retried by the server's sweep.

Tested locally in `server/evidence.integration.test.ts` ("purges an account ... before its identity may be deleted"): committed and in-flight uploads, a replay inside the URL window, then zero objects and zero rows.