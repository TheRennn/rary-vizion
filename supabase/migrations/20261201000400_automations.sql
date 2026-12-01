create table if not exists public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by_id uuid references public.users(id) on delete set null,
  name text not null check (length(name) between 1 and 80),
  rule_type text not null default 'SUMMARY_NOTIFICATION' check (rule_type = 'SUMMARY_NOTIFICATION'),
  frequency text not null check (frequency in ('DAILY', 'WEEKLY')),
  active boolean not null default true,
  next_run_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists automation_rules_due_idx on public.automation_rules(next_run_at) where active;
create index if not exists automation_rules_company_idx on public.automation_rules(company_id, created_at desc);

create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid not null references public.automation_rules(id) on delete cascade,
  scheduled_for timestamptz not null,
  status text not null check (status in ('RUNNING', 'SUCCEEDED', 'FAILED')),
  summary text,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique(rule_id, scheduled_for)
);
create index if not exists automation_runs_rule_started_idx on public.automation_runs(rule_id, started_at desc);
alter table public.automation_rules enable row level security;
alter table public.automation_runs enable row level security;
create policy automation_rules_read_company on public.automation_rules for select using (
  company_id = (select company_id from public.users where id = auth.uid() and active)
);
create policy automation_runs_read_company on public.automation_runs for select using (
  exists (select 1 from public.automation_rules r where r.id = rule_id and r.company_id = (select company_id from public.users where id = auth.uid() and active))
);
grant select, insert, update, delete on public.automation_rules, public.automation_runs to service_role;

create or replace function public.claim_due_automation_runs(p_limit integer default 20)
returns table(run_id uuid, rule_id uuid, company_id uuid, created_by_id uuid, rule_name text, frequency text, scheduled_for timestamptz)
language plpgsql security definer set search_path = public
as $$
declare
  due_rule public.automation_rules%rowtype;
  claimed_run_id uuid;
begin
  for due_rule in
    select r.* from public.automation_rules r
    where r.active and r.next_run_at <= now()
    order by r.next_run_at
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 20), 100))
  loop
    claimed_run_id := null;
    insert into public.automation_runs(rule_id, scheduled_for, status)
      values (due_rule.id, due_rule.next_run_at, 'RUNNING')
      on conflict (rule_id, scheduled_for) do nothing
      returning id into claimed_run_id;
    if claimed_run_id is not null then
      update public.automation_rules r
      set next_run_at = now() + case when due_rule.frequency = 'DAILY' then interval '1 day' else interval '7 days' end,
          updated_at = now()
      where r.id = due_rule.id;
      return query select claimed_run_id, due_rule.id, due_rule.company_id, due_rule.created_by_id, due_rule.name, due_rule.frequency, due_rule.next_run_at;
    end if;
  end loop;
end;
$$;
revoke all on function public.claim_due_automation_runs(integer) from public, anon, authenticated;
grant execute on function public.claim_due_automation_runs(integer) to service_role;
