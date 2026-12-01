create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  uploaded_by_id uuid references public.users(id) on delete set null,
  object_path text not null unique,
  title text not null check (length(title) between 1 and 160),
  mime_type text not null,
  file_size bigint not null check (file_size between 1 and 20971520),
  created_at timestamptz not null default now()
);
create index if not exists documents_company_created_idx on public.documents(company_id, created_at desc);
alter table public.documents enable row level security;
drop policy if exists documents_read_company on public.documents;
create policy documents_read_company on public.documents
  for select using (company_id = (select company_id from public.users where id = auth.uid() and active));
grant select, insert, update, delete on public.documents to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rary-documents', 'rary-documents', false, 20971520,
  array['application/pdf','image/png','image/jpeg','text/plain','text/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public = false, file_size_limit = 20971520,
  allowed_mime_types = excluded.allowed_mime_types;
