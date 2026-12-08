-- evidence storage key prefix
-- An evidence row may only point at an object under its own workspace's prefix
-- (`<workspace_id>/<random>`). Presigned URLs are issued only for keys a user can read through
-- RLS, so this stops a row from ever referencing another workspace's photo.
alter table public.evidence_items
  add constraint evidence_items_storage_key_in_workspace
  check (storage_key like workspace_id::text || '/%');
