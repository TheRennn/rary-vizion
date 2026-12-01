create table if not exists public.chat_attachments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  message_id uuid references public.chat_messages(id) on delete set null,
  uploaded_by_id uuid references public.users(id) on delete set null,
  object_path text not null unique,
  file_name text not null check (length(file_name) between 1 and 180),
  mime_type text not null,
  file_size bigint not null check (file_size between 1 and 20971520),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists chat_attachments_conversation_idx on public.chat_attachments(conversation_id, created_at desc);
alter table public.chat_attachments enable row level security;
drop policy if exists chat_attachments_read_member on public.chat_attachments;
create policy chat_attachments_read_member on public.chat_attachments for select using (
  company_id = (select company_id from public.users where id = auth.uid() and active)
  and exists (select 1 from public.conversation_participants p where p.conversation_id = chat_attachments.conversation_id and p.user_id = auth.uid())
);
grant select, insert, update, delete on public.chat_attachments to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rary-chat', 'rary-chat', false, 20971520,
  array['application/pdf','image/png','image/jpeg','text/plain','text/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public = false, file_size_limit = 20971520, allowed_mime_types = excluded.allowed_mime_types;
