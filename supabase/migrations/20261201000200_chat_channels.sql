alter table public.conversations
  add column if not exists description text,
  add column if not exists visibility text not null default 'PRIVATE';

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.conversations'::regclass and conname = 'conversations_channel_visibility_check') then
    alter table public.conversations add constraint conversations_channel_visibility_check check (visibility in ('PUBLIC', 'PRIVATE')) not valid;
  end if;
end;
$$;
alter table public.conversations validate constraint conversations_channel_visibility_check;
create index if not exists conversations_company_type_updated_idx on public.conversations(company_id, type, updated_at desc);
