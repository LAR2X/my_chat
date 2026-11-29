import { useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase, isSupabaseConfigured, type Conversation, type Message, type Profile } from './lib/supabase'
import { ArrowUp, CircleHelp, Inbox, LockKeyhole, MessageCircle, MoreHorizontal, Paperclip, Plus, Search, Settings, Smile, Sparkles, Trash2, Users, X } from 'lucide-react'
function Avatar({ initials, color = 'blue', small = false, avatarUrl }: { initials: string; color?: string; small?: boolean; avatarUrl?: string | null }) { return <div className={`avatar ${color} ${small ? 'avatar-sm' : ''}`}>{initials}{avatarUrl && <img src={avatarUrl} alt="" onError={event => { event.currentTarget.style.display = 'none' }}/>}</div> }

export default function App() {
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const [profileName, setProfileName] = useState('')
  const [profileAvatar, setProfileAvatar] = useState('')
  const [profileBusy, setProfileBusy] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({})
  const [messages, setMessages] = useState<Message[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const [messageSearch, setMessageSearch] = useState('')
  const [messageSearchOpen, setMessageSearchOpen] = useState(false)
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('signup')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authMessage, setAuthMessage] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [newChatEmail, setNewChatEmail] = useState('')
  const [newChatMessage, setNewChatMessage] = useState('')
  const [newChatBusy, setNewChatBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const activeIdRef = useRef<string | null>(activeId)
  activeIdRef.current = activeId
  const active = conversations.find(c => c.id === activeId)

  function playMessageSound() {
    if (typeof window === 'undefined' || !window.AudioContext) return
    try {
      const context = audioContextRef.current ?? new window.AudioContext()
      audioContextRef.current = context
      if (context.state === 'suspended') void context.resume().catch(() => {})
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const now = context.currentTime
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(740, now)
      oscillator.frequency.setValueAtTime(980, now + 0.11)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(now)
      oscillator.stop(now + 0.29)
    } catch {
      // Audio may be unavailable or blocked by the browser's autoplay policy.
    }
  }

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ? { id: data.session.user.id, email: data.session.user.email } : null))
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user ? { id: session.user.id, email: session.user.email } : null))
    return () => listener.subscription.unsubscribe()
  }, [])
  useEffect(() => () => { void audioContextRef.current?.close(); audioContextRef.current = null }, [])
  useEffect(() => { if (!supabase || !user) { setConversations([]); setMessages([]); setActiveId(null); return } void loadConversations() }, [user])
  useEffect(() => {
    if (!supabase || !user) { setProfile(null); return }
    let alive = true
    void supabase.from('profiles').select('*').eq('id', user.id).maybeSingle().then(({ data, error }) => {
      if (error) { setNotice(error.message); return }
      if (alive) setProfile(data as Profile | null)
    })
    return () => { alive = false }
  }, [user])
  useEffect(() => {
    if (!supabase || !activeId || !user) return
    let alive = true
    setMessages([])
    async function loadMessages() {
      const { data, error } = await supabase!.from('messages').select('*').eq('conversation_id', activeId).order('created_at')
      if (error) { setNotice(error.message); return }
      const rows = (data ?? []) as Message[]
      const senderIds = [...new Set(rows.map(message => message.sender_id))]
      const { data: profiles, error: profileError } = senderIds.length
        ? await supabase!.from('profiles').select('*').in('id', senderIds)
        : { data: [], error: null }
      if (profileError) { setNotice(profileError.message); return }
      const profileMap = new Map((profiles ?? []).map(profile => [profile.id, profile as Profile]))
      if (alive) setMessages(previous => {
        const merged = new Map<string, Message>()
        rows.forEach(message => merged.set(message.id, { ...message, sender: profileMap.get(message.sender_id) }))
        previous.forEach(message => merged.set(message.id, message))
        return [...merged.values()].sort((a, b) => a.created_at.localeCompare(b.created_at))
      })
    }
    void loadMessages()
    const channel = supabase.channel(`conversation-${activeId}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${activeId}` }, async payload => {
      const { data } = await supabase!.from('profiles').select('*').eq('id', payload.new.sender_id).maybeSingle()
      if (alive) setMessages(previous => previous.some(m => m.id === payload.new.id) ? previous : [...previous, { ...payload.new, sender: data } as Message])
    }).subscribe((status, error) => {
      if (!alive) return
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setNotice(`Live updates failed (${status}). ${error?.message ?? 'Check the Supabase Realtime settings and messages table publication.'}`)
      }
    })
    return () => { alive = false; void supabase!.removeChannel(channel) }
  }, [activeId, user?.id])
  useEffect(() => {
    if (!supabase || !user || conversations.length === 0) return
    const conversationIds = new Set(conversations.map(conversation => conversation.id))
    const channel = supabase.channel(`user-messages-${user.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, payload => {
      const message = payload.new as Message
      if (!conversationIds.has(message.conversation_id) || message.sender_id === user.id) return
      playMessageSound()
      if (message.conversation_id !== activeIdRef.current) {
        setUnreadCounts(previous => ({ ...previous, [message.conversation_id]: (previous[message.conversation_id] ?? 0) + 1 }))
      }
    }).subscribe((status, error) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setNotice(`Live notifications failed (${status}). ${error?.message ?? 'Check the Supabase Realtime settings and messages table publication.'}`)
      }
    })
    return () => { void supabase!.removeChannel(channel) }
  }, [user?.id, conversations.map(conversation => conversation.id).join(',')])
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }) }, [messages])

  async function loadConversations() {
    if (!supabase || !user) return
    const { data, error } = await supabase.from('conversation_members').select('conversation:conversations(*)').eq('user_id', user.id)
    if (error) { setNotice(error.message); return }
    const rows = (data ?? []).flatMap(row => row.conversation ? [row.conversation as unknown as Conversation] : [])
    setConversations(rows); setUnreadCounts({}); setActiveId(rows[0]?.id ?? null)
  }
  async function createConversation(e: FormEvent) {
    e.preventDefault()
    if (!supabase || !user) return
    setNewChatBusy(true); setNewChatMessage('')
    const recipientEmail = newChatEmail.trim().toLowerCase()
    const { data: recipient, error: lookupError } = await supabase.from('profiles').select('id,email,display_name').eq('email', recipientEmail).maybeSingle()
    if (lookupError || !recipient) {
      setNewChatBusy(false)
      setNewChatMessage(lookupError?.message ?? 'No account found with that email. Ask them to sign up first.')
      return
    }
    if (recipient.id === user.id) { setNewChatBusy(false); setNewChatMessage('Enter someone else’s email to start a chat.'); return }
    const conversationId = crypto.randomUUID()
    const title = recipient.display_name || recipient.email?.split('@')[0] || 'Direct message'
    const { error } = await supabase.from('conversations').insert({ id: conversationId, title, is_group: false, created_by: user.id })
    if (error) { setNewChatBusy(false); setNewChatMessage(error.message); return }
    const membership = await supabase.from('conversation_members').insert([
      { conversation_id: conversationId, user_id: user.id },
      { conversation_id: conversationId, user_id: recipient.id },
    ])
    if (membership.error) { setNewChatBusy(false); setNewChatMessage(membership.error.message); return }
    const conversation: Conversation = { id: conversationId, title, is_group: false, updated_at: new Date().toISOString() }
    setConversations(previous => [conversation, ...previous]); setActiveId(conversationId)
    setNewChatBusy(false); setNewChatOpen(false); setNewChatEmail(''); setNewChatMessage('')
  }
  async function deleteConversation(conversation: Conversation) {
    if (!supabase || !user) return
    const title = conversation.title || 'this conversation'
    if (!window.confirm(`Delete “${title}” from your conversations? Other members will still have their copy.`)) return
    const { error } = await supabase.from('conversation_members').delete().eq('conversation_id', conversation.id).eq('user_id', user.id)
    if (error) { setNotice(error.message); return }
    const remaining = conversations.filter(item => item.id !== conversation.id)
    setConversations(remaining)
    setUnreadCounts(previous => { const next = { ...previous }; delete next[conversation.id]; return next })
    if (activeId === conversation.id) {
      setActiveId(remaining[0]?.id ?? null)
      setMessages([])
    }
  }
  async function handleAuth(e: FormEvent) {
    e.preventDefault(); if (!supabase) return
    setAuthBusy(true); setAuthMessage('')
    const result = authMode === 'signup' ? await supabase.auth.signUp({ email, password }) : await supabase.auth.signInWithPassword({ email, password })
    setAuthBusy(false)
    if (result.error) setAuthMessage(result.error.message)
    else if (authMode === 'signup' && !result.data.session) setAuthMessage('Check your email for a confirmation link, then come back to sign in.')
    else { setAuthOpen(false); setPassword('') }
  }
  function openProfile() {
    setProfileName(profile?.display_name ?? '')
    setProfileAvatar(profile?.avatar_url ?? '')
    setProfileError('')
    setProfileOpen(true)
  }
  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    if (!supabase || !user) return
    setProfileBusy(true); setProfileError('')
    const update = { display_name: profileName.trim() || null, avatar_url: profileAvatar.trim() || null }
    const { data, error } = await supabase.from('profiles').update(update).eq('id', user.id).select('*').single()
    setProfileBusy(false)
    if (error) { setProfileError(error.message); return }
    setProfile(data as Profile)
    setProfileOpen(false)
  }
  async function logOut() {
    if (!supabase) return
    setProfileBusy(true); setProfileError('')
    const { error } = await supabase.auth.signOut()
    setProfileBusy(false)
    if (error) { setProfileError(error.message); return }
    setProfileOpen(false)
  }
  async function sendMessage(e: FormEvent) {
    e.preventDefault(); const content = text.trim()
    if (!content || !supabase || !activeId || !user) return
    setSending(true); setText('')
    const { data, error } = await supabase.from('messages').insert({ conversation_id: activeId, sender_id: user.id, content }).select('*').single()
    if (error) { setText(content); setNotice(error.message) }
    else {
      const { data: sender } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
      setMessages(previous => previous.some(message => message.id === data.id) ? previous : [...previous, { ...data, sender: (sender as Profile | null) ?? undefined } as Message])
    }
    setSending(false)
  }
  const demo = !user
  const normalizedMessageSearch = messageSearch.trim().toLowerCase()
  function insertEmoji(emoji: string) {
    setText(current => `${current}${emoji}`)
    setEmojiPickerOpen(false)
  }
  const visibleMessages = messages.filter(message => message.content.toLowerCase().includes(normalizedMessageSearch))
  const visibleConversations = conversations.filter(c => (c.title ?? 'Direct message').toLowerCase().includes(search.toLowerCase()))
  return <div className="app-shell">
    <aside className="rail"><div className="brand-mark"><MessageCircle size={19} strokeWidth={2.6}/><span className="brand-dot"/></div><button className="rail-button selected" aria-label="Messages"><MessageCircle size={19}/></button><button className="rail-button" aria-label="Mentions"><Inbox size={19}/></button><button className="rail-button" aria-label="People"><Users size={19}/></button><div className="rail-bottom"><button className="rail-button" aria-label="Help"><CircleHelp size={19}/></button><button className="rail-button" aria-label="Profile settings" onClick={() => user ? openProfile() : (setAuthMode('login'), setAuthOpen(true))}><Settings size={19}/></button><button className="avatar-button" aria-label="View profile" onClick={() => user ? openProfile() : (setAuthMode('login'), setAuthOpen(true))}><Avatar initials={(profile?.display_name || user?.email || 'JL').slice(0,2).toUpperCase()} color="dark" small avatarUrl={profile?.avatar_url}/></button></div></aside>
    <aside className="sidebar"><div className="workspace-row"><div className="workspace-icon">s</div><div className="workspace-name">my chat<span>Your conversations</span></div></div><div className="search-box"><Search size={15}/><input aria-label="Search conversations" placeholder="Find a conversation" value={search} onChange={e => setSearch(e.target.value)}/></div><button className="new-message" onClick={() => demo ? (setAuthMode('signup'), setAuthOpen(true)) : setNewChatOpen(true)}><Plus size={16}/> New conversation</button><div className="section-heading dm-heading"><span>CONVERSATIONS</span><button className="tiny-plus" onClick={() => demo ? setAuthOpen(true) : setNewChatOpen(true)}><Plus size={15}/></button></div><div className="conversation-list">{visibleConversations.map(person => {
      const title = person.title || 'Direct message'
      const unread = unreadCounts[person.id] ?? 0
      return <div className="conversation-item" key={person.id}><button className={`conversation ${person.id === activeId ? 'active' : ''}`} onClick={() => { setActiveId(person.id); setUnreadCounts(previous => ({ ...previous, [person.id]: 0 })) }}><div className="avatar-wrap"><Avatar initials={title.slice(0,2).toUpperCase()} color="violet" small/></div><div className="conversation-copy"><div className="conversation-title">{title}</div><div className="conversation-preview">{unread ? `${unread} new message${unread === 1 ? '' : 's'}` : 'Open conversation'}</div></div>{unread > 0 && <span className="unread-badge">{unread > 99 ? '99+' : unread}</span>}</button><button className="conversation-delete" aria-label={`Delete ${title} for me`} title="Delete for me" onClick={() => void deleteConversation(person)}><Trash2 size={15}/></button></div>
    })}{conversations.length === 0 && <div className="empty-sidebar">No conversations yet.<br/>Start one with a teammate.</div>}</div><button className="profile-entry" onClick={() => user ? openProfile() : (setAuthMode('login'), setAuthOpen(true))}><Avatar initials={(profile?.display_name || user?.email || 'JL').slice(0,2).toUpperCase()} color="dark" small avatarUrl={profile?.avatar_url}/><span><b>{profile?.display_name || user?.email || 'Your account'}</b><small>{user ? 'Edit profile' : 'Sign in to edit profile'}</small></span><Settings size={15}/></button><div className="sidebar-footer"><div className="status-pill"><span/> All systems normal</div><span>v1.0.0</span></div></aside>
    <main className="chat-panel"><header className="chat-header"><div className="chat-heading"><div className="header-avatar"><Avatar initials={(active?.title ?? 'DM').slice(0,2).toUpperCase()} color="violet" small/></div><div><h1>{active?.title || 'Your messages'}</h1><p>{active ? 'Private conversation' : 'Choose a conversation or start a new one'}</p></div></div><div className="header-actions">{messageSearchOpen && <input className="message-search-input" aria-label="Search messages" placeholder="Search messages…" value={messageSearch} onChange={e => setMessageSearch(e.target.value)} autoFocus/>}<button className="header-icon" aria-label={messageSearchOpen ? 'Close message search' : 'Search messages'} onClick={() => { setMessageSearchOpen(open => !open); setMessageSearch('') }}>{messageSearchOpen ? <X size={18}/> : <Search size={18}/>}</button></div></header>
      <div className="chat-content" ref={listRef}>{messages.length ? <>{normalizedMessageSearch && <div className="date-divider"><span/><label>{visibleMessages.length} matching message{visibleMessages.length === 1 ? '' : 's'}</label><span/></div>}{visibleMessages.length ? <div className="message-stack">{visibleMessages.map(m => { const mine = m.sender_id === user?.id; const name = m.sender?.display_name || m.sender?.email?.split('@')[0] || (mine ? 'You' : 'Teammate'); return <article className={`message-row ${mine ? 'mine' : ''}`} key={m.id}><Avatar initials={name.slice(0,2).toUpperCase()} color={mine ? 'dark' : 'violet'} small avatarUrl={m.sender?.avatar_url}/><div className="message-body"><div className="message-meta"><strong>{mine ? 'You' : name}</strong><time>{new Date(m.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></div><div className={`bubble ${mine ? 'mine-bubble' : ''}`}>{m.content}</div></div></article> })}</div> : normalizedMessageSearch ? <div className="blank-state"><h2>No matching messages</h2><p>Try another word or name.</p></div> : <div className="blank-state"><div className="blank-icon"><MessageCircle size={25}/></div><h2>Start the conversation</h2><p>Send a message to say hello.</p></div>}</> : <div className="blank-state"><div className="blank-icon"><MessageCircle size={25}/></div><h2>{active ? 'Start the conversation' : 'No conversation selected'}</h2><p>{active ? 'Send a message to say hello.' : 'Start a conversation with a teammate.'}</p></div>}</div>
      <div className="composer-area"><div className="composer"><div className="composer-top"><button aria-label="More options"><Plus size={17}/></button><span className="composer-separator"/><button aria-label="Attach file"><Paperclip size={16}/></button><button aria-label="Emoji" aria-expanded={emojiPickerOpen} onClick={() => setEmojiPickerOpen(open => !open)} type="button"><Smile size={16}/></button><div className="composer-hint">Message <b>{active?.title ?? ''}</b></div><button className="slash-hint">/</button></div>{emojiPickerOpen && <div className="emoji-picker" aria-label="Choose an emoji">{['😀','😂','😍','🥰','😊','😉','🤔','🙌','👏','🎉','❤️','👍','✨','🔥','🥹','😎'].map(emoji => <button key={emoji} type="button" aria-label={`Insert ${emoji}`} onClick={() => insertEmoji(emoji)}>{emoji}</button>)}</div>}<form className="composer-form" onSubmit={sendMessage}><input placeholder="Write something nice…" value={text} onChange={e => setText(e.target.value)} onFocus={() => { if (!user) setAuthOpen(true) }} aria-label="Write a message"/><button className="send-button" disabled={!text.trim() || sending || !activeId} type="submit"><ArrowUp size={17}/></button></form><div className="composer-bottom"><span><kbd>↵</kbd> to send</span><span><kbd>⇧ ↵</kbd> for new line</span><span className="composer-powered"><Sparkles size={12}/> Made for good conversations</span></div></div><div className="bottom-note"><LockKeyhole size={12}/> Your conversations are private and secure</div></div>
    </main>
    <aside className="details-panel"><div className="details-title">Conversation details<button aria-label="More conversation options"><MoreHorizontal size={18}/></button></div>{active ? <div className="detail-section"><p className="about-copy">Details for {active.title || 'this conversation'} will appear here.</p></div> : <div className="detail-section"><p className="about-copy">Choose a conversation to see its details.</p></div>}</aside><div className="mobile-tabs"><MessageCircle/><Users/><Settings/></div>
    {notice && <div className="toast"><span>{notice}</span><button onClick={() => setNotice('')}><X size={15}/></button></div>}{!user && <div className="demo-pill"><span/> Preview mode <button onClick={() => setAuthOpen(true)}>Create your account <ArrowUp size={12}/></button></div>}
    {profileOpen && user && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setProfileOpen(false) }}><div className="auth-modal profile-modal"><button className="modal-close" onClick={() => setProfileOpen(false)} aria-label="Close profile"><X size={18}/></button><div className="profile-modal-heading"><Avatar initials={(profileName || user.email || 'me').slice(0,2).toUpperCase()} color="dark" avatarUrl={profileAvatar}/><div><div className="modal-eyebrow">YOUR PROFILE</div><h2>Edit profile</h2></div></div><p>Update the name and photo other people see in conversations.</p><form onSubmit={saveProfile}><label>Display name<input value={profileName} onChange={e => setProfileName(e.target.value)} placeholder="Your name" maxLength={80}/></label><label>Avatar image URL<input type="url" value={profileAvatar} onChange={e => setProfileAvatar(e.target.value)} placeholder="https://example.com/photo.jpg"/></label><label>Email address<input type="email" value={profile?.email ?? user.email ?? ''} readOnly/></label>{profileError && <div className="auth-message">{profileError}</div>}<div className="profile-actions"><button className="auth-submit" type="submit" disabled={profileBusy}>{profileBusy ? 'Saving…' : 'Save profile'}</button><button className="logout-button" type="button" onClick={() => void logOut()} disabled={profileBusy}>Log out</button></div></form></div></div>}
    {newChatOpen && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setNewChatOpen(false) }}><div className="auth-modal"><button className="modal-close" onClick={() => setNewChatOpen(false)} aria-label="Close"><X size={18}/></button><div className="modal-mark"><MessageCircle size={20}/></div><div className="modal-eyebrow">NEW CONVERSATION</div><h2>Who would you like to chat with?</h2><p>Enter the email address they used to sign up.</p><form onSubmit={createConversation}><label>Their email<input type="email" placeholder="teammate@example.com" value={newChatEmail} onChange={e => setNewChatEmail(e.target.value)} required autoFocus/></label>{newChatMessage && <div className="auth-message">{newChatMessage}</div>}<button className="auth-submit" disabled={newChatBusy || !isSupabaseConfigured}>{newChatBusy ? 'Starting chat…' : 'Start conversation'}<ArrowUp size={15}/></button></form></div></div>}
    {authOpen && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setAuthOpen(false) }}><div className="auth-modal"><button className="modal-close" onClick={() => setAuthOpen(false)}><X size={18}/></button><div className="modal-mark"><MessageCircle size={20}/></div><div className="modal-eyebrow">YOUR SPACE, IN SYNC</div><h2>{authMode === 'signup' ? 'Make room for good chats.' : 'Welcome back.'}</h2><p>{authMode === 'signup' ? 'Create your account and bring your team closer.' : 'Sign in to pick up where the conversation left off.'}</p><form onSubmit={handleAuth}><label>Email address<input type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required/></label><label>Password<input type="password" placeholder="At least 6 characters" value={password} onChange={e => setPassword(e.target.value)} minLength={6} required/></label>{authMessage && <div className="auth-message">{authMessage}</div>}<button className="auth-submit" disabled={authBusy || !isSupabaseConfigured}>{authBusy ? 'One moment…' : authMode === 'signup' ? 'Create account' : 'Sign in'}<ArrowUp size={15}/></button></form>{!isSupabaseConfigured && <div className="config-note">Add your Supabase URL and anon key to <code>.env</code> to enable accounts.</div>}<div className="auth-switch">{authMode === 'signup' ? 'Already have an account?' : 'New to my chat?'} <button onClick={() => { setAuthMode(authMode === 'signup' ? 'login' : 'signup'); setAuthMessage('') }}>{authMode === 'signup' ? 'Sign in' : 'Create account'}</button></div><div className="auth-terms">By continuing, you agree to our <u>Terms</u> and <u>Privacy Policy</u>.</div></div></div>}
  </div>
}
