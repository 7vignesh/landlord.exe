-- claims, audit_runs, share_links, share_events, purge_receipts
--
-- Landlords never use these tables directly. A server-side route (service role) validates
-- the share token, serves a packet snapshot, and writes the 'opened' event. Tenants cannot
-- write 'opened' events or timestamps: at_utc is set by the database (default now()).

create table public.claims (
  id                      uuid primary key default gen_random_uuid(),
  owner_id                text not null default auth.uid() references auth."user"(id) on delete cascade,
  workspace_id            uuid not null,
  description             text not null check (char_length(description) between 1 and 500),
  category                text not null check (category in
                            ('painting', 'carpet', 'flooring', 'appliance', 'blinds', 'cleaning', 'repair', 'other')),
  amount_cents            bigint not null check (amount_cents > 0),
  -- the pre-existing-defect tag the landlord's claim concerns, matched against move-in item tags
  defect_tag              text check (char_length(defect_tag) <= 100),
  room_id                 uuid,
  baseline_item_id        uuid,
  move_out_item_id        uuid,
  invoice_ref             text check (char_length(invoice_ref) <= 200),
  invoice_total_cents     bigint check (invoice_total_cents >= 0),
  -- age of the replaced item (months) when the tenancy started; 0 if new
  age_at_move_in_months   integer not null default 0 check (age_at_move_in_months >= 0),
  created_at              timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (workspace_id, owner_id) references public.workspaces (id, owner_id) on delete cascade,
  foreign key (room_id, owner_id) references public.rooms (id, owner_id) on delete set null (room_id),
  foreign key (baseline_item_id, owner_id) references public.evidence_items (id, owner_id)
    on delete set null (baseline_item_id),
  foreign key (move_out_item_id, owner_id) references public.evidence_items (id, owner_id)
    on delete set null (move_out_item_id)
);
create index claims_owner_idx on public.claims (owner_id);
create index claims_workspace_idx on public.claims (workspace_id);

-- A saved audit: the exact input and result, so a report can be reproduced later.
create table public.audit_runs (
  id             uuid primary key default gen_random_uuid(),
  owner_id       text not null default auth.uid() references auth."user"(id) on delete cascade,
  workspace_id   uuid not null,
  engine_version text not null,
  input          jsonb not null,
  result         jsonb not null,
  created_at     timestamptz not null default now(),
  foreign key (workspace_id, owner_id) references public.workspaces (id, owner_id) on delete cascade
);
create index audit_runs_owner_idx on public.audit_runs (owner_id);
create index audit_runs_workspace_idx on public.audit_runs (workspace_id, created_at desc);

-- Only a SHA-256 of the random share token is stored, never the token.
create table public.share_links (
  id           uuid primary key default gen_random_uuid(),
  owner_id     text not null default auth.uid() references auth."user"(id) on delete cascade,
  workspace_id uuid not null,
  token_hash   text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (workspace_id, owner_id) references public.workspaces (id, owner_id) on delete cascade
);
create index share_links_owner_idx on public.share_links (owner_id);
create index share_links_workspace_idx on public.share_links (workspace_id);

-- Event log. Status ("Unacknowledged — Notice Sent & Logged (UTC)") is derived from this table.
create table public.share_events (
  id            uuid primary key default gen_random_uuid(),
  owner_id      text not null default auth.uid() references auth."user"(id) on delete cascade,
  share_link_id uuid not null,
  kind          text not null check (kind in ('created', 'notice_sent', 'opened', 'acknowledged', 'revoked')),
  at_utc        timestamptz not null default now(),
  foreign key (share_link_id, owner_id) references public.share_links (id, owner_id) on delete cascade
);
create index share_events_owner_idx on public.share_events (owner_id);
create index share_events_link_idx on public.share_events (share_link_id, at_utc);

-- Receipts hold counts and a time only, never content.
create table public.purge_receipts (
  id              uuid primary key default gen_random_uuid(),
  owner_id        text not null default auth.uid() references auth."user"(id) on delete cascade,
  workspace_id    uuid not null,      -- no FK: the workspace is gone after a purge
  workspace_label text not null check (char_length(workspace_label) <= 200),
  objects_deleted integer not null check (objects_deleted >= 0),
  rows_deleted    integer not null check (rows_deleted >= 0),
  at_utc          timestamptz not null default now()
);
create index purge_receipts_owner_idx on public.purge_receipts (owner_id);

-- Row level security -------------------------------------------------------------------

alter table public.claims         enable row level security;
alter table public.audit_runs     enable row level security;
alter table public.share_links    enable row level security;
alter table public.share_events   enable row level security;
alter table public.purge_receipts enable row level security;

create policy "claims_select_own" on public.claims for select to authenticated using ((select auth.uid()) = owner_id);
create policy "claims_insert_own" on public.claims for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "claims_update_own" on public.claims for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "claims_delete_own" on public.claims for delete to authenticated using ((select auth.uid()) = owner_id);

create policy "audit_runs_select_own" on public.audit_runs for select to authenticated using ((select auth.uid()) = owner_id);
create policy "audit_runs_insert_own" on public.audit_runs for insert to authenticated with check ((select auth.uid()) = owner_id);

create policy "share_links_select_own" on public.share_links for select to authenticated using ((select auth.uid()) = owner_id);
create policy "share_links_insert_own" on public.share_links for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "share_links_delete_own" on public.share_links for delete to authenticated using ((select auth.uid()) = owner_id);

-- Tenants may log what they did. 'opened' and 'acknowledged' come from the landlord's side
-- (server route, service role), so a tenant cannot forge them.
create policy "share_events_select_own" on public.share_events for select to authenticated using ((select auth.uid()) = owner_id);
create policy "share_events_insert_own" on public.share_events for insert to authenticated
  with check ((select auth.uid()) = owner_id and kind in ('created', 'notice_sent', 'revoked'));

create policy "purge_receipts_select_own" on public.purge_receipts for select to authenticated using ((select auth.uid()) = owner_id);
create policy "purge_receipts_insert_own" on public.purge_receipts for insert to authenticated with check ((select auth.uid()) = owner_id);

-- Grants -------------------------------------------------------------------------------

grant select, insert, update, delete on public.claims to authenticated;
grant select, insert on public.audit_runs to authenticated;

grant select, delete on public.share_links to authenticated;
grant insert (workspace_id, token_hash, expires_at) on public.share_links to authenticated;

grant select on public.share_events to authenticated;
grant insert (share_link_id, kind) on public.share_events to authenticated;   -- at_utc is the DB clock

grant select on public.purge_receipts to authenticated;
grant insert (workspace_id, workspace_label, objects_deleted, rows_deleted) on public.purge_receipts to authenticated;
