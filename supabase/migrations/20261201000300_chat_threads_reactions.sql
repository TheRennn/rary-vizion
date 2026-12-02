alter table public.chat_messages
  add column if not exists parent_message_id uuid references public.chat_messages(id) on delete set null,
  add column if not exists pinned_at timestamptz,
  add column if not exists pinned_by_id uuid references public.users(id) on delete set null;
create index if not exists chat_messages_thread_idx on public.chat_messages(conversation_id, parent_message_id, created_at);
create index if not exists chat_messages_pinned_idx on public.chat_messages(conversation_id, pinned_at desc) where pinned_at is not null;

create table if not exists public.chat_message_reactions (
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  emoji text not null check (emoji in ('👍','❤️','😂','🎉','👀')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index if not exists chat_reactions_message_idx on public.chat_message_reactions(message_id, created_at);
alter table public.chat_message_reactions enable row level security;
create policy chat_reactions_read_members on public.chat_message_reactions for select using (
  exists (select 1 from public.chat_messages m join public.conversation_participants p on p.conversation_id = m.conversation_id where m.id = message_id and p.user_id = auth.uid())
);
grant select, insert, update, delete on public.chat_message_reactions to service_role;
