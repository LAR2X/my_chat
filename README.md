# Orbit Chat

A simple React chat app using Supabase for accounts, messages, and realtime updates.

## Tech stack

- React and TypeScript
- Vite
- Tailwind CSS
- Supabase Auth, Postgres, and Realtime
- Lucide icons

## Run the app

1. Install the packages:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and add your Supabase project URL and anon key.

3. Start the app:

   ```bash
   npm run dev
   ```

4. Open the local URL shown in your terminal.

## Set up Supabase

1. Open your Supabase project's **SQL Editor**.
2. For a new database, run `supabase/schema.sql`.
3. If you already set up the database, run `supabase/fix-conversation-rls.sql` to update the chat permissions.

## Start a chat

Create an account, then ask the other person to create an account in the same Supabase project. Choose **New conversation** and enter their registered email address.

Messages appear in realtime while both people are online.
