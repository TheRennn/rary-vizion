create table if not exists public.time_adjustment_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  request_date date not null,
  timezone_offset_minutes smallint not null default 0 check (timezone_offset_minutes between -840 and 840),
  reason text not null check (length(reason) between 5 and 1000),
  proposed_entries jsonb not null check (jsonb_typeof(proposed_entries) = 'array' and jsonb_array_length(proposed_entries) between 1 and 8),
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  decision_by_id uuid references public.users(id) on delete set null,
  decision_note text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists time_adjustments_company_status_created_idx on public.time_adjustment_requests(company_id, status, created_at desc);
create index if not exists time_adjustments_user_date_idx on public.time_adjustment_requests(user_id, request_date desc);
create unique index if not exists time_adjustments_one_pending_per_day_idx on public.time_adjustment_requests(user_id, request_date) where status = 'PENDING';
alter table public.time_adjustment_requests enable row level security;
create policy time_adjustment_requests_read_company on public.time_adjustment_requests for select using (
  company_id = (select company_id from public.users where id = auth.uid() and active)
);
grant select, insert, update, delete on public.time_adjustment_requests to service_role;

create table if not exists public.time_adjustment_entries (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.time_adjustment_requests(id) on delete restrict,
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  type text not null check (type in ('CLOCK_IN', 'BREAK_START', 'BREAK_END', 'CLOCK_OUT')),
  recorded_at timestamptz not null,
  note text,
  replaces_entry_id uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists time_adjustment_replaces_once_idx on public.time_adjustment_entries(replaces_entry_id) where replaces_entry_id is not null;
create index if not exists time_adjustment_entries_user_time_idx on public.time_adjustment_entries(user_id, recorded_at);
alter table public.time_adjustment_entries enable row level security;
grant select, insert, update, delete on public.time_adjustment_entries to service_role;

create or replace function public.reject_time_adjustment_entry_mutation()
returns trigger language plpgsql set search_path = public
as $$ begin raise exception 'Approved time adjustment entries are immutable'; end; $$;
create trigger time_adjustment_entries_immutable before update or delete on public.time_adjustment_entries
for each row execute function public.reject_time_adjustment_entry_mutation();

create or replace function public.decide_time_adjustment(p_request_id uuid, p_decider_id uuid, p_status text, p_decision_note text default null)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  request_row public.time_adjustment_requests%rowtype;
  item jsonb;
  replacement_id uuid;
begin
  if p_status not in ('APPROVED', 'REJECTED') then raise exception 'Invalid decision'; end if;
  select * into request_row from public.time_adjustment_requests where id = p_request_id for update;
  if not found or request_row.status <> 'PENDING' then raise exception 'Request is no longer pending'; end if;
  if p_status = 'APPROVED' then
    for item in select value from jsonb_array_elements(request_row.proposed_entries)
    loop
      replacement_id := nullif(item->>'replacesEntryId', '')::uuid;
      if replacement_id is not null and not exists (
        select 1 from public.effective_time_entries t
        where t.id = replacement_id and t.company_id = request_row.company_id and t.user_id = request_row.user_id
      ) then raise exception 'An original entry is invalid or already replaced'; end if;
      insert into public.time_adjustment_entries(request_id, company_id, user_id, type, recorded_at, note, replaces_entry_id)
      values (request_row.id, request_row.company_id, request_row.user_id, item->>'type', (item->>'recordedAt')::timestamptz,
        coalesce(item->>'note', request_row.reason), replacement_id);
    end loop;
  end if;
  update public.time_adjustment_requests set status = p_status, decision_by_id = p_decider_id,
    decision_note = nullif(btrim(p_decision_note), ''), decided_at = now() where id = request_row.id;
  return jsonb_build_object('id', request_row.id, 'status', p_status, 'decidedAt', now());
end;
$$;
revoke all on function public.decide_time_adjustment(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_time_adjustment(uuid, uuid, text, text) to service_role;

create or replace view public.effective_time_entries with (security_invoker = true) as
  select t.id, t.company_id, t.user_id, t.type, t.recorded_at, t.note, null::uuid as adjustment_request_id
  from public.time_entries t
  where not exists (select 1 from public.time_adjustment_entries a where a.replaces_entry_id = t.id)
  union all
  select a.id, a.company_id, a.user_id, a.type, a.recorded_at, a.note, a.request_id as adjustment_request_id
  from public.time_adjustment_entries a;
grant select on public.effective_time_entries to service_role;

create or replace function public.record_time_entry(p_company_id uuid, p_user_id uuid, p_type text, p_note text default null)
returns public.time_entries language plpgsql security definer set search_path = public
as $$
declare last_type text; entry public.time_entries;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  if not exists (select 1 from public.users where id = p_user_id and company_id = p_company_id and active) then raise exception 'Usuário inválido ou inativo'; end if;
  select type into last_type from public.effective_time_entries where user_id = p_user_id and company_id = p_company_id order by recorded_at desc, id desc limit 1;
  if not (
    (last_type is null and p_type = 'CLOCK_IN') or
    (last_type = 'CLOCK_IN' and p_type = 'BREAK_START') or
    (last_type = 'BREAK_START' and p_type in ('BREAK_END','CLOCK_OUT')) or
    (last_type = 'BREAK_END' and p_type in ('BREAK_START','CLOCK_OUT')) or
    (last_type = 'CLOCK_OUT' and p_type = 'CLOCK_IN')
  ) then raise exception 'Registro não permitido no estado atual'; end if;
  insert into public.time_entries(company_id, user_id, type, note) values (p_company_id, p_user_id, p_type, p_note) returning * into entry;
  return entry;
end;
$$;
grant execute on function public.record_time_entry(uuid, uuid, text, text) to service_role;
