-- Server-controlled evidence (remediation of the pre-deployment audit).
--
-- 1. Uploads are reserved, then finalized, by the server only. A reservation fixes the exact size, SHA-256 and type
--    of one object and counts against the workspace quota until it expires or becomes evidence. The quota check and
--    the insert happen in one transaction under a lock on the workspace row, so concurrent requests cannot overshoot.
-- 2. Clients can no longer insert or delete evidence rows, insert timestamp tokens or hash-chain rows, or delete a
--    workspace through the Data API. Those go through server routes that check the file, verify any timestamp token
--    and keep storage and database consistent. Clients keep SELECT, and UPDATE of descriptive columns only.
-- 3. Deleting an evidence item keeps its hash-chain row as a tombstone (hash and time only, `deleted_at` set), so the
--    chain stays continuous. The deleted file's object is queued in pending_object_deletions and retried until gone.
-- 4. Share links: expiry bounded by the database (31 days); one acknowledgement per link. Existing duplicate
--    acknowledgements (possible before this migration) are moved, not deleted: the earliest per link stays (ties broken
--    by id), later ones go to share_events_duplicate_acks with their original columns, so the index can be created.
-- 5. Browser uploads go to a staging key (tmp/<workspace>/...). The server validates the staged bytes, then copies them
--    to the permanent key. No client is ever given a URL that can write a permanent evidence key.
-- 6. Timestamp tokens carry how far they were checked: 'legacy_unvalidated' for every row that exists before this
--    migration (never checked by the server), 'server_validated' only when finalize_evidence writes it after the server
--    verified the token against the file and the configured production roots.
--
-- Transactions: the Amplify migration runner applies each file in one transaction (verified on the local stack on
-- 2026-12-12 with a deliberately failing migration: no table and no revoke survived). Do not add BEGIN/COMMIT here.
-- Preflight before production: docs/ops/db-backup-and-rollback.md (mandatory).
--
-- All new functions run only for service_role (the server). They are called with the owner id the server obtained from
-- the verified session and re-check ownership themselves.
--
-- Rollback (manual; only if no data created after this migration must be kept):
--   drop function public.reserve_upload, public.finalize_evidence, public.delete_evidence, public.purge_workspace;
--   drop index public.share_events_one_ack_per_link;
--   alter table public.share_links drop constraint share_links_expiry_bounded;
--   grant insert, delete on public.evidence_items to authenticated;
--   grant update (flags) on public.evidence_items to authenticated;
--   grant insert on public.timestamp_tokens to authenticated;
--   grant insert on public.hash_chain to authenticated;
--   grant delete on public.workspaces to authenticated;
--   delete from public.hash_chain where deleted_at is not null;   -- tombstones cannot exist under the old schema
--   alter table public.hash_chain drop constraint hash_chain_live_or_tombstone, drop column deleted_at;
--   alter table public.hash_chain drop constraint hash_chain_evidence_item_fk;
--   alter table public.hash_chain alter column evidence_item_id set not null;
--   alter table public.hash_chain add foreign key (evidence_item_id, owner_id)
--     references public.evidence_items (id, owner_id) on delete cascade;
--   alter table public.timestamp_tokens drop column validation, drop column validated_at;
--   insert into public.share_events select id, owner_id, share_link_id, kind, at_utc, snapshot_sha256 from public.share_events_duplicate_acks;
--     (only after dropping share_events_one_ack_per_link)
--   drop table public.share_events_duplicate_acks, public.pending_object_deletions, public.upload_reservations;

-- Reservations ---------------------------------------------------------------------------------------
create table public.upload_reservations (
  id           uuid primary key default gen_random_uuid(),
  owner_id     text not null references auth."user"(id) on delete cascade,
  workspace_id uuid not null,
  -- Permanent key, written only by the server when it promotes the staged object.
  storage_key  text not null unique,
  -- The only key the browser may PUT to.
  staging_key  text not null unique,
  kind         text not null check (kind in
                 ('photo', 'agreement', 'receipt', 'invoice', 'deduction_statement', 'correspondence', 'inspection_report', 'other_document')),
  mime         text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf')),
  bytes        bigint not null check (bytes between 1 and 15728640),
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  foreign key (workspace_id, owner_id) references public.workspaces (id, owner_id) on delete cascade,
  check (storage_key like workspace_id::text || '/%'),
  check (staging_key like 'tmp/' || workspace_id::text || '/%')
);
create index upload_reservations_workspace_idx on public.upload_reservations (workspace_id, expires_at);
alter table public.upload_reservations enable row level security;
-- No policy and no grant for authenticated: only the server (service_role) reads or writes reservations.

-- Objects whose rows are already gone but which may still be in storage. The server deletes the object, then the row.
create table public.pending_object_deletions (
  id           uuid primary key default gen_random_uuid(),
  owner_id     text not null,
  workspace_id uuid not null,
  storage_key  text not null unique,
  -- Not before this time: staging keys are deleted again once their upload URL can no longer be replayed.
  not_before   timestamptz not null default now(),
  created_at   timestamptz not null default now()
);
alter table public.pending_object_deletions enable row level security;

-- Timestamp trust level -------------------------------------------------------------------------------
alter table public.timestamp_tokens
  add column validation text not null default 'legacy_unvalidated' check (validation in ('legacy_unvalidated', 'server_validated')),
  add column validated_at timestamptz;

-- Hash chain tombstones ------------------------------------------------------------------------------
alter table public.hash_chain alter column evidence_item_id drop not null;
alter table public.hash_chain add column deleted_at timestamptz;
alter table public.hash_chain drop constraint hash_chain_evidence_item_id_owner_id_fkey;
alter table public.hash_chain
  add constraint hash_chain_evidence_item_fk foreign key (evidence_item_id, owner_id)
  references public.evidence_items (id, owner_id) on delete set null (evidence_item_id);
alter table public.hash_chain
  add constraint hash_chain_live_or_tombstone check (evidence_item_id is not null or deleted_at is not null);

-- Grants: clients read; the server writes ------------------------------------------------------------
revoke insert, delete on public.evidence_items from authenticated;
revoke update (flags) on public.evidence_items from authenticated;
revoke insert, update on public.timestamp_tokens from authenticated;
revoke insert on public.hash_chain from authenticated;
revoke delete on public.workspaces from authenticated;

-- Share links ----------------------------------------------------------------------------------------
-- NOT VALID: applies to new rows; links created before this migration are left as they are.
alter table public.share_links
  add constraint share_links_expiry_bounded check (expires_at > created_at and expires_at <= created_at + interval '31 days') not valid;
create table public.share_events_duplicate_acks (
  id              uuid primary key,
  owner_id        text not null,
  share_link_id   uuid not null,
  kind            text not null,
  at_utc          timestamptz not null,
  snapshot_sha256 text,
  moved_at        timestamptz not null default now()
);
alter table public.share_events_duplicate_acks enable row level security;
with ranked as (
  select id, row_number() over (partition by share_link_id order by at_utc, id) as n
  from public.share_events where kind = 'acknowledged'
), moved as (
  delete from public.share_events e using ranked r where e.id = r.id and r.n > 1
  returning e.id, e.owner_id, e.share_link_id, e.kind, e.at_utc, e.snapshot_sha256
)
insert into public.share_events_duplicate_acks (id, owner_id, share_link_id, kind, at_utc, snapshot_sha256)
select id, owner_id, share_link_id, kind, at_utc, snapshot_sha256 from moved;
create unique index share_events_one_ack_per_link on public.share_events (share_link_id) where kind = 'acknowledged';

-- Functions ------------------------------------------------------------------------------------------
create function public.reserve_upload(
  p_owner text, p_workspace uuid, p_key text, p_staging_key text, p_kind text, p_mime text, p_bytes bigint, p_sha256 text,
  p_ttl_seconds integer, p_max_items integer, p_max_bytes bigint
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_items bigint;
  v_bytes numeric;
  v_id uuid;
begin
  -- Serializes every reservation, finalization and deletion for this workspace.
  perform 1 from public.workspaces where id = p_workspace and owner_id = p_owner for update;
  if not found then raise exception 'workspace_not_found' using errcode = 'P0002'; end if;

  select count(*) + (select count(*) from public.upload_reservations where workspace_id = p_workspace and expires_at > now()),
         coalesce(sum(bytes), 0) + (select coalesce(sum(bytes), 0) from public.upload_reservations where workspace_id = p_workspace and expires_at > now())
    into v_items, v_bytes
    from public.evidence_items where workspace_id = p_workspace;
  if v_items + 1 > p_max_items or v_bytes + p_bytes > p_max_bytes then
    raise exception 'quota_exceeded' using errcode = 'P0001';
  end if;

  insert into public.upload_reservations (owner_id, workspace_id, storage_key, staging_key, kind, mime, bytes, sha256, expires_at)
  values (p_owner, p_workspace, p_key, p_staging_key, p_kind, p_mime, p_bytes, p_sha256, now() + make_interval(secs => p_ttl_seconds))
  returning id into v_id;
  return v_id;
end $$;

-- p_item holds only fields the server decided: it has already checked the object, set provenance and flags, and verified
-- any token. p_token / p_chain are null when absent.
create function public.finalize_evidence(p_owner text, p_reservation uuid, p_item jsonb, p_token jsonb, p_chain jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  r public.upload_reservations%rowtype;
  v_id uuid;
  v_seq integer;
  v_hash text;
begin
  select * into r from public.upload_reservations where id = p_reservation and owner_id = p_owner;
  if not found then raise exception 'reservation_not_found' using errcode = 'P0002'; end if;
  perform 1 from public.workspaces where id = r.workspace_id and owner_id = p_owner for update;
  if not found then raise exception 'workspace_not_found' using errcode = 'P0002'; end if;
  -- Re-read under the lock: a concurrent finalize of the same reservation has already deleted it.
  perform 1 from public.upload_reservations where id = p_reservation;
  if not found then raise exception 'reservation_not_found' using errcode = 'P0002'; end if;
  if r.expires_at <= now() then raise exception 'reservation_expired' using errcode = 'P0001'; end if;

  insert into public.evidence_items (
    owner_id, workspace_id, kind, in_packet, room_id, phase, baseline_item_id, storage_key, sha256, mime, bytes,
    captured_at, provenance, exif_datetime_original, exif_offset, flags, tags, note)
  values (
    p_owner, r.workspace_id, r.kind, coalesce((p_item->>'in_packet')::boolean, true),
    nullif(p_item->>'room_id', '')::uuid, p_item->>'phase', nullif(p_item->>'baseline_item_id', '')::uuid,
    r.storage_key, r.sha256, r.mime, r.bytes,
    (p_item->>'captured_at')::timestamptz, p_item->>'provenance',
    nullif(p_item->>'exif_datetime_original', '')::timestamp, nullif(p_item->>'exif_offset', ''),
    coalesce(array(select jsonb_array_elements_text(p_item->'flags')), '{}'),
    coalesce(array(select jsonb_array_elements_text(p_item->'tags')), '{}'),
    nullif(p_item->>'note', ''))
  returning id into v_id;

  if p_token is not null then
    -- Only the server calls this, and only after it verified the token (server/routes/evidence.ts).
    insert into public.timestamp_tokens (owner_id, evidence_item_id, tsa_name, tsa_url, tsr_base64, gen_time, status, stamped_for, validation, validated_at)
    values (p_owner, v_id, p_token->>'tsa_name', p_token->>'tsa_url', p_token->>'tsr_base64',
            (p_token->>'gen_time')::timestamptz, 'ok', coalesce(p_token->>'stamped_for', 'capture'), 'server_validated', now());
  end if;

  if p_chain is not null then
    select seq, chain_hash into v_seq, v_hash from public.hash_chain where workspace_id = r.workspace_id order by seq desc limit 1;
    if coalesce(v_seq, 0) + 1 <> (p_chain->>'seq')::integer
       or coalesce(v_hash, repeat('0', 64)) <> p_chain->>'prev_hash' then
      raise exception 'chain_conflict' using errcode = 'P0001';
    end if;
    insert into public.hash_chain (owner_id, workspace_id, evidence_item_id, seq, item_sha256, captured_at, prev_hash, chain_hash)
    values (p_owner, r.workspace_id, v_id, (p_chain->>'seq')::integer, r.sha256, (p_item->>'captured_at')::timestamptz,
            p_chain->>'prev_hash', p_chain->>'chain_hash');
  end if;

  delete from public.upload_reservations where id = p_reservation;
  return v_id;
end $$;

-- Removes the row, keeps a hash-chain tombstone, and queues the object for deletion. Returns the storage key, or null if
-- the item does not exist (so a repeated delete is harmless).
create function public.delete_evidence(p_owner text, p_id uuid) returns text language plpgsql set search_path = '' as $$
declare
  e public.evidence_items%rowtype;
begin
  select * into e from public.evidence_items where id = p_id and owner_id = p_owner;
  if not found then return null; end if;
  perform 1 from public.workspaces where id = e.workspace_id and owner_id = p_owner for update;
  update public.hash_chain set deleted_at = now() where evidence_item_id = p_id;
  insert into public.pending_object_deletions (owner_id, workspace_id, storage_key) values (p_owner, e.workspace_id, e.storage_key)
    on conflict do nothing;
  delete from public.evidence_items where id = p_id;
  return e.storage_key;
end $$;

-- Purge: every piece of evidence and everything derived from it, plus claims and saved calculations (which contain the
-- tenant's descriptions). The property record itself (name, dates, deposit) and its rooms stay unless p_delete_property.
-- Objects are deleted by the server BEFORE this runs, so a failed storage call leaves the database untouched and a retry
-- is safe. Writes a receipt with counts and a time only.
create function public.purge_workspace(p_owner text, p_workspace uuid, p_objects_deleted integer, p_delete_property boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  w public.workspaces%rowtype;
  n integer := 0;
  c integer;
  v_at timestamptz;
begin
  select * into w from public.workspaces where id = p_workspace and owner_id = p_owner for update;
  if not found then raise exception 'workspace_not_found' using errcode = 'P0002'; end if;

  select count(*) into c from public.timestamp_tokens where evidence_item_id in (select id from public.evidence_items where workspace_id = p_workspace); n := n + c;
  select count(*) into c from public.share_events where share_link_id in (select id from public.share_links where workspace_id = p_workspace); n := n + c;
  delete from public.share_links where workspace_id = p_workspace; get diagnostics c = row_count; n := n + c;
  delete from public.audit_runs where workspace_id = p_workspace; get diagnostics c = row_count; n := n + c;
  delete from public.claims where workspace_id = p_workspace; get diagnostics c = row_count; n := n + c;
  delete from public.hash_chain where workspace_id = p_workspace; get diagnostics c = row_count; n := n + c;
  delete from public.evidence_items where workspace_id = p_workspace; get diagnostics c = row_count; n := n + c;
  delete from public.upload_reservations where workspace_id = p_workspace;
  -- Queued object deletions stay: they re-delete staged uploads that could still be replayed, and are harmless otherwise.

  insert into public.purge_receipts (owner_id, workspace_id, workspace_label, objects_deleted, rows_deleted)
  values (p_owner, p_workspace, w.name, p_objects_deleted, n) returning at_utc into v_at;
  if p_delete_property then delete from public.workspaces where id = p_workspace; end if;
  return jsonb_build_object('rows_deleted', n, 'at_utc', v_at);
end $$;

revoke all on function public.reserve_upload(text, uuid, text, text, text, text, bigint, text, integer, integer, bigint) from public, anon, authenticated;
revoke all on function public.finalize_evidence(text, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.delete_evidence(text, uuid) from public, anon, authenticated;
revoke all on function public.purge_workspace(text, uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.reserve_upload(text, uuid, text, text, text, text, bigint, text, integer, integer, bigint) to service_role;
grant execute on function public.finalize_evidence(text, uuid, jsonb, jsonb, jsonb) to service_role;
grant execute on function public.delete_evidence(text, uuid) to service_role;
grant execute on function public.purge_workspace(text, uuid, integer, boolean) to service_role;
