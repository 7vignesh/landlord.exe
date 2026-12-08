-- evidence core tables: workspaces, rooms, evidence_items, timestamp_tokens, hash_chain
--
-- Conventions
--  * owner_id is text and defaults to auth.uid(); every policy pins rows to it.
--  * Child tables reference their parent with (parent_id, owner_id), so a row can never
--    point at another user's parent (the composite FK forces the same owner).
--  * Money is integer cents. Times are timestamptz (UTC).
--  * Evidence is tamper-evident: sha256, storage_key and provenance cannot be updated by
--    the client (column-level UPDATE grants), and hash_chain is append-only.

create table public.workspaces (
  id                uuid primary key default gen_random_uuid(),
  owner_id          text not null default auth.uid() references auth."user"(id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 200),
  address_label     text check (char_length(address_label) <= 300),
  lease_start       date not null,
  lease_end         date not null,
  deposit_cents     bigint not null check (deposit_cents >= 0),
  jurisdiction_note text check (char_length(jurisdiction_note) <= 2000),
  created_at        timestamptz not null default now(),
  check (lease_end > lease_start),
  unique (id, owner_id)
);
create index workspaces_owner_idx on public.workspaces (owner_id);

create table public.rooms (
  id           uuid primary key default gen_random_uuid(),
  owner_id     text not null default auth.uid() references auth."user"(id) on delete cascade,
  workspace_id uuid not null,
  name         text not null check (char_length(name) between 1 and 100),
  sort         integer not null default 0,
  created_at   timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (workspace_id, owner_id) references public.workspaces (id, owner_id) on delete cascade
);
create index rooms_owner_idx on public.rooms (owner_id);
create index rooms_workspace_idx on public.rooms (workspace_id);

create table public.evidence_items (
  id                    uuid primary key default gen_random_uuid(),
  owner_id              text not null default auth.uid() references auth."user"(id) on delete cascade,
  workspace_id          uuid not null,
  room_id               uuid not null,
  phase                 text not null check (phase in ('move_in', 'move_out')),
  -- move-out items point at the move-in photo they were matched to
  baseline_item_id      uuid,
  storage_key           text not null unique,
  sha256                text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  mime                  text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  bytes                 bigint not null check (bytes > 0),
  captured_at           timestamptz not null default now(),
  -- Tier 1: live_tsa (RFC 3161 token) or live_chain (hash-chain fallback).
  -- Tier 2: retro_exif (EXIF DateTimeOriginal) or retro_manual (self-reported date).
  provenance            text not null check (provenance in ('live_tsa', 'live_chain', 'retro_exif', 'retro_manual')),
  exif_datetime_original timestamp,          -- wall-clock time as written in EXIF (no zone)
  exif_offset           text check (exif_offset ~ '^[+-][0-9]{2}:[0-9]{2}$'),
  flags                 text[] not null default '{}',
  tags                  text[] not null default '{}',
  note                  text check (char_length(note) <= 2000),
  created_at            timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (workspace_id, owner_id) references public.workspaces (id, owner_id) on delete cascade,
  foreign key (room_id, owner_id) references public.rooms (id, owner_id) on delete cascade,
  foreign key (baseline_item_id, owner_id) references public.evidence_items (id, owner_id)
    on delete set null (baseline_item_id),
  check (phase = 'move_out' or baseline_item_id is null),
  check (provenance <> 'retro_exif' or exif_datetime_original is not null)
);
create index evidence_items_owner_idx on public.evidence_items (owner_id);
create index evidence_items_workspace_idx on public.evidence_items (workspace_id, room_id);
create index evidence_items_baseline_idx on public.evidence_items (baseline_item_id);

create table public.timestamp_tokens (
  id               uuid primary key default gen_random_uuid(),
  owner_id         text not null default auth.uid() references auth."user"(id) on delete cascade,
  evidence_item_id uuid not null unique,
  tsa_name         text not null,
  tsa_url          text not null,
  tsr_base64       text,                    -- the .tsr (DER TimeStampResp), base64
  gen_time         timestamptz,             -- genTime from the token
  status           text not null check (status in ('ok', 'pending', 'failed')),
  attempts         integer not null default 0 check (attempts >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (status <> 'ok' or (tsr_base64 is not null and gen_time is not null)),
  foreign key (evidence_item_id, owner_id) references public.evidence_items (id, owner_id) on delete cascade
);
create index timestamp_tokens_owner_idx on public.timestamp_tokens (owner_id);

create table public.hash_chain (
  id               uuid primary key default gen_random_uuid(),
  owner_id         text not null default auth.uid() references auth."user"(id) on delete cascade,
  workspace_id     uuid not null,
  evidence_item_id uuid not null unique,
  seq              integer not null check (seq >= 1),
  item_sha256      text not null check (item_sha256 ~ '^[0-9a-f]{64}$'),
  captured_at      timestamptz not null,
  -- 64 zeros for seq 1; otherwise the previous row's chain_hash
  prev_hash        text not null check (prev_hash ~ '^[0-9a-f]{64}$'),
  -- sha256(prev_hash || item_sha256 || captured_at as UTC ISO-8601), computed in lib/hash.ts
  chain_hash       text not null check (chain_hash ~ '^[0-9a-f]{64}$'),
  created_at       timestamptz not null default now(),
  unique (workspace_id, seq),
  unique (workspace_id, chain_hash),
  foreign key (workspace_id, owner_id) references public.workspaces (id, owner_id) on delete cascade,
  foreign key (evidence_item_id, owner_id) references public.evidence_items (id, owner_id) on delete cascade
);
create index hash_chain_owner_idx on public.hash_chain (owner_id);

-- Row level security -------------------------------------------------------------------

alter table public.workspaces       enable row level security;
alter table public.rooms            enable row level security;
alter table public.evidence_items   enable row level security;
alter table public.timestamp_tokens enable row level security;
alter table public.hash_chain       enable row level security;

-- Full owner access (select, insert, update, delete)
create policy "workspaces_select_own" on public.workspaces for select to authenticated using ((select auth.uid()) = owner_id);
create policy "workspaces_insert_own" on public.workspaces for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "workspaces_update_own" on public.workspaces for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "workspaces_delete_own" on public.workspaces for delete to authenticated using ((select auth.uid()) = owner_id);

create policy "rooms_select_own" on public.rooms for select to authenticated using ((select auth.uid()) = owner_id);
create policy "rooms_insert_own" on public.rooms for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "rooms_update_own" on public.rooms for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "rooms_delete_own" on public.rooms for delete to authenticated using ((select auth.uid()) = owner_id);

create policy "evidence_items_select_own" on public.evidence_items for select to authenticated using ((select auth.uid()) = owner_id);
create policy "evidence_items_insert_own" on public.evidence_items for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "evidence_items_update_own" on public.evidence_items for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "evidence_items_delete_own" on public.evidence_items for delete to authenticated using ((select auth.uid()) = owner_id);

-- Tokens: a pending token may be upgraded later, so update is allowed; no client delete
create policy "timestamp_tokens_select_own" on public.timestamp_tokens for select to authenticated using ((select auth.uid()) = owner_id);
create policy "timestamp_tokens_insert_own" on public.timestamp_tokens for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "timestamp_tokens_update_own" on public.timestamp_tokens for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

-- Hash chain: append-only (no update or delete policy)
create policy "hash_chain_select_own" on public.hash_chain for select to authenticated using ((select auth.uid()) = owner_id);
create policy "hash_chain_insert_own" on public.hash_chain for insert to authenticated with check ((select auth.uid()) = owner_id);

-- Grants -------------------------------------------------------------------------------

grant select, insert, update, delete on public.workspaces to authenticated;
grant select, insert, update, delete on public.rooms to authenticated;

-- Evidence: after insert only the descriptive fields can change. sha256, storage_key,
-- provenance, captured_at and the EXIF fields are fixed, which keeps the record tamper-evident.
grant select, insert, delete on public.evidence_items to authenticated;
grant update (room_id, note, tags, flags) on public.evidence_items to authenticated;

grant select, insert on public.timestamp_tokens to authenticated;
grant update (tsa_name, tsa_url, tsr_base64, gen_time, status, attempts, updated_at)
  on public.timestamp_tokens to authenticated;

grant select, insert on public.hash_chain to authenticated;
