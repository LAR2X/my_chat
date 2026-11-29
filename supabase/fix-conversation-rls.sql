-- Run this in the Supabase SQL Editor to fix an existing setup.
-- The SECURITY DEFINER helpers bypass RLS while checking the related table,
-- preventing the conversations <-> conversation_members policy recursion.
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

-- Remove older policies too, including policies that may have been created
-- under different names during earlier setup attempts.
do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public' and tablename in ('conversations', 'conversation_members', 'messages')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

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

grant select, insert on public.conversations to authenticated;
grant select, insert, delete on public.conversation_members to authenticated;
grant select, insert on public.messages to authenticated;

-- Enable Postgres Changes for the messages table.
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
end $$;
