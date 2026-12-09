-- ClearDeposit V2: dispute-first workspaces, document evidence, import-time timestamps,
-- acknowledgement bound to a snapshot digest, and reproducible audit runs.
--
-- Additive only: new columns have defaults, constraints are widened, nothing is dropped. Code deployed
-- before this migration keeps working against the new schema.
--
-- Rollback (manual, only if no V2 data must be kept):
--   alter table public.claims drop column invoice_item_id;
--   alter table public.share_events drop column snapshot_sha256;
--   alter table public.timestamp_tokens drop column stamped_for;
--   alter table public.audit_runs drop column rules_version, drop column input_sha256, drop column result_sha256, drop column bundle_id;
--   delete from public.evidence_items where kind <> 'photo';
--   alter table public.evidence_items drop constraint evidence_items_photo_has_room, drop column in_packet, drop column kind;
--   restore the original phase/mime checks and NOT NULL on evidence_items.room_id and workspaces.lease_start.

-- Workspaces ------------------------------------------------------------------------------------------
-- A dispute can start from the deduction statement alone, so the move-in date may be unknown.
alter table public.workspaces
  add column mode text not null default 'protect' check (mode in ('protect', 'dispute'));
alter table public.workspaces alter column lease_start drop not null;
alter table public.workspaces
  add constraint workspaces_protect_has_lease_start check (mode = 'dispute' or lease_start is not null);
-- The existing check (lease_end > lease_start) is unknown, so it passes, when lease_start is null.

-- Evidence: photos and documents ---------------------------------------------------------------------
alter table public.evidence_items
  add column kind text not null default 'photo' check (kind in
    ('photo', 'agreement', 'receipt', 'invoice', 'deduction_statement', 'correspondence', 'inspection_report', 'other_document'));
-- Whether the item goes into landlord share links and exported bundles. The client inserts documents with
-- false (private by default); photos keep the old behaviour.
alter table public.evidence_items add column in_packet boolean not null default true;
-- Documents belong to the tenancy, not to a room.
alter table public.evidence_items alter column room_id drop not null;
alter table public.evidence_items
  add constraint evidence_items_photo_has_room check (kind <> 'photo' or room_id is not null);
alter table public.evidence_items drop constraint evidence_items_phase_check;
alter table public.evidence_items
  add constraint evidence_items_phase_check check (phase in ('move_in', 'move_out', 'other'));
alter table public.evidence_items drop constraint evidence_items_mime_check;
alter table public.evidence_items
  add constraint evidence_items_mime_check check (mime in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'));
alter table public.evidence_items
  add constraint evidence_items_document_mime check (kind = 'photo' or mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'));
alter table public.evidence_items
  add constraint evidence_items_photo_mime check (kind <> 'photo' or mime <> 'application/pdf');

-- Still immutable after insert: sha256, storage_key, provenance, captured_at, kind, EXIF fields.
grant update (in_packet) on public.evidence_items to authenticated;

-- Timestamp tokens: when the token was requested -----------------------------------------------------
-- 'capture' (live capture), 'import' (retroactive photo or document, stamped when imported), 'retry'
-- (hash-chain item upgraded later). Only the hash is ever sent to the authority.
alter table public.timestamp_tokens
  add column stamped_for text not null default 'capture' check (stamped_for in ('capture', 'import', 'retry'));
grant insert (stamped_for) on public.timestamp_tokens to authenticated;

-- Claims: the invoice document for a charge ----------------------------------------------------------
alter table public.claims add column invoice_item_id uuid;
alter table public.claims
  add constraint claims_invoice_item_fk foreign key (invoice_item_id, owner_id)
  references public.evidence_items (id, owner_id) on delete set null (invoice_item_id);

-- Acknowledgements are bound to what was on screen ---------------------------------------------------
-- Written only by the server (service role) on 'acknowledged'. Tenants keep their column-level insert grant
-- (share_link_id, kind), so they cannot set it.
alter table public.share_events
  add column snapshot_sha256 text check (snapshot_sha256 ~ '^[0-9a-f]{64}$');

-- Audit runs: what is needed to reproduce an exported result ----------------------------------------
alter table public.audit_runs
  add column rules_version text check (char_length(rules_version) <= 40),
  add column input_sha256 text check (input_sha256 ~ '^[0-9a-f]{64}$'),
  add column result_sha256 text check (result_sha256 ~ '^[0-9a-f]{64}$'),
  add column bundle_id uuid;
