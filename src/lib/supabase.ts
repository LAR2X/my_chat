import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const isSupabaseConfigured = Boolean(url && key && !url.includes('your-project'))
export const supabase = url && key && !url.includes('your-project') ? createClient(url, key) : null

export type Profile = { id: string; email: string; display_name: string | null; avatar_url: string | null }
export type Conversation = { id: string; title: string | null; is_group: boolean; updated_at: string }
export type Message = { id: string; conversation_id: string; sender_id: string; content: string; created_at: string; sender?: Profile }
