-- Run this in the Supabase SQL Editor for a new project.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  title text,
  is_group boolean not null default false,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_created_idx on public.messages (conversation_id, created_at);
create index if not exists conversation_members_user_idx on public.conversation_members (user_id);

create or replace function public.create_profile_for_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users
for each row execute procedure public.create_profile_for_user();

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

-- SECURITY DEFINER helpers avoid policy-to-policy recursion between conversations and memberships.
create or replace function public.is_conversation_member(target_conversation_id uuid, target_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = target_conversation_id and cm.user_id = target_user_id
  );
$$;
create or replace function public.is_conversation_creator(target_conversation_id uuid, target_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
    where c.id = target_conversation_id and c.created_by = target_user_id
  );
$$;
revoke all on function public.is_conversation_member(uuid, uuid) from public;
revoke all on function public.is_conversation_creator(uuid, uuid) from public;
grant execute on function public.is_conversation_member(uuid, uuid) to authenticated;
grant execute on function public.is_conversation_creator(uuid, uuid) to authenticated;

create policy "Authenticated users can read profiles" on public.profiles
  for select to authenticated using (true);
create policy "Users can update their profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "Members can read their conversations" on public.conversations;
create policy "Members can read their conversations" on public.conversations
  for select to authenticated using (
    created_by = (select auth.uid()) or (select public.is_conversation_member(id))
  );
create policy "Users can create conversations" on public.conversations
  for insert to authenticated with check (created_by = (select auth.uid()));
create policy "Members can read their own memberships" on public.conversation_members
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users can remove themselves from conversations" on public.conversation_members
  for delete to authenticated using (user_id = (select auth.uid()));
create policy "Creators can add themselves to a conversation" on public.conversation_members
  for insert to authenticated with check (
    user_id = (select auth.uid()) or (select public.is_conversation_creator(conversation_id))
  );
create policy "Members can read conversation messages" on public.messages
  for select to authenticated using (
    (select public.is_conversation_member(conversation_id))
  );
create policy "Members can send as themselves" on public.messages
  for insert to authenticated with check (
    sender_id = (select auth.uid()) and (select public.is_conversation_member(conversation_id))
  );

grant select, update on public.profiles to authenticated;
grant select, insert on public.conversations to authenticated;
grant select, insert, delete on public.conversation_members to authenticated;
grant select, insert on public.messages to authenticated;

-- Required for Postgres Changes subscriptions. Safe to run more than once.
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
end $$;
