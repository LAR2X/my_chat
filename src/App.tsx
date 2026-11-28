import { useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase, isSupabaseConfigured, type Conversation, type Message, type Profile } from './lib/supabase'
import { ArrowUp, CheckCheck, CircleHelp, Hash, Inbox, LockKeyhole, MessageCircle, MoreHorizontal, Paperclip, Plus, Search, Settings, Smile, Sparkles, Users, X } from 'lucide-react'

const demoPeople = [
  { name: 'Product team', initials: 'PT', color: 'violet', message: 'Maya: The new flow is looking so good ✨', time: '10:42', unread: 3, group: true },
  { name: 'Maya Chen', initials: 'MC', color: 'peach', message: 'I’ll send over the final files today', time: '9:18', group: false },
  { name: 'Design pals', initials: 'DP', color: 'mint', message: 'You: Sounds perfect!', time: 'Yesterday', unread: 0, group: true },
  { name: 'Leo Martinez', initials: 'LM', color: 'blue', message: 'Thanks for the thoughtful feedback', time: 'Yesterday', unread: 0, group: false },
  { name: 'Weekend plans', initials: 'WP', color: 'pink', message: 'Nina: Saturday works for me 🥐', time: 'Tue', unread: 0, group: true },
  { name: 'Nina Park', initials: 'NP', color: 'yellow', message: 'Are we still on for coffee?', time: 'Mon', unread: 0, group: false },
]
const demoMessages = [
  { by: 'Maya Chen', initials: 'MC', color: 'peach', time: '10:36 AM', text: 'Morning team! Just pulled together the latest onboarding explorations. Would love your eyes on the welcome screen 👀', mine: false },
  { by: 'Jordan Lee', initials: 'JL', color: 'dark', time: '10:38 AM', text: 'These are feeling really thoughtful. The softer color direction is a nice shift.', mine: true },
  { by: 'Alex Rivera', initials: 'AR', color: 'blue', time: '10:39 AM', text: 'Agreed. The first-time experience feels a lot more human now.', mine: false },
  { by: 'Maya Chen', initials: 'MC', color: 'peach', time: '10:42 AM', text: 'That was the goal! ✨ I’ll polish the empty states next and share an update this afternoon.', mine: false },
]
function Avatar({ initials, color = 'blue', small = false }: { initials: string; color?: string; small?: boolean }) { return <div className={`avatar ${color} ${small ? 'avatar-sm' : ''}`}>{initials}</div> }

export default function App() {
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const [messageSearch, setMessageSearch] = useState('')
  const [messageSearchOpen, setMessageSearchOpen] = useState(false)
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
  const active = conversations.find(c => c.id === activeId)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ? { id: data.session.user.id, email: data.session.user.email } : null))
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user ? { id: session.user.id, email: session.user.email } : null))
    return () => listener.subscription.unsubscribe()
  }, [])
  useEffect(() => { if (!supabase || !user) { setConversations([]); setMessages([]); setActiveId(null); return } void loadConversations() }, [user])
  useEffect(() => {
    if (!supabase || !activeId) return
    let alive = true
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
      if (alive) setMessages(rows.map(message => ({ ...message, sender: profileMap.get(message.sender_id) })))
    }
    void loadMessages()
    const channel = supabase.channel(`conversation-${activeId}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${activeId}` }, async payload => {
      const { data } = await supabase!.from('profiles').select('*').eq('id', payload.new.sender_id).maybeSingle()
      if (alive) setMessages(previous => previous.some(m => m.id === payload.new.id) ? previous : [...previous, { ...payload.new, sender: data } as Message])
    }).subscribe()
    return () => { alive = false; void supabase!.removeChannel(channel) }
  }, [activeId])
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }) }, [messages])

  async function loadConversations() {
    if (!supabase || !user) return
    const { data, error } = await supabase.from('conversation_members').select('conversation:conversations(*)').eq('user_id', user.id)
    if (error) { setNotice(error.message); return }
    const rows = (data ?? []).flatMap(row => row.conversation ? [row.conversation as unknown as Conversation] : [])
    setConversations(rows); setActiveId(rows[0]?.id ?? null)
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
  async function handleAuth(e: FormEvent) {
    e.preventDefault(); if (!supabase) return
    setAuthBusy(true); setAuthMessage('')
    const result = authMode === 'signup' ? await supabase.auth.signUp({ email, password }) : await supabase.auth.signInWithPassword({ email, password })
    setAuthBusy(false)
    if (result.error) setAuthMessage(result.error.message)
    else if (authMode === 'signup' && !result.data.session) setAuthMessage('Check your email for a confirmation link, then come back to sign in.')
    else { setAuthOpen(false); setPassword('') }
  }
  async function sendMessage(e: FormEvent) {
    e.preventDefault(); const content = text.trim()
    if (!content || !supabase || !activeId || !user) return
    setSending(true); setText('')
    const { error } = await supabase.from('messages').insert({ conversation_id: activeId, sender_id: user.id, content })
    if (error) { setText(content); setNotice(error.message) }
    setSending(false)
  }
  const demo = !user
  const normalizedMessageSearch = messageSearch.trim().toLowerCase()
  const visibleMessages = messages.filter(message => message.content.toLowerCase().includes(normalizedMessageSearch))
  const visibleDemoMessages = demoMessages.filter(message => message.text.toLowerCase().includes(normalizedMessageSearch) || message.by.toLowerCase().includes(normalizedMessageSearch))
  const visibleDemo = demoPeople.filter(p => p.name.toLowerCase().includes(search.toLowerCase()))
  const visibleConversations = conversations.filter(c => (c.title ?? 'Direct message').toLowerCase().includes(search.toLowerCase()))
  const sidebarItems = demo
    ? visibleDemo.map(person => ({ type: 'demo' as const, person }))
    : visibleConversations.map(person => ({ type: 'conversation' as const, person }))
  return <div className="app-shell">
    <aside className="rail"><div className="brand-mark"><MessageCircle size={19} strokeWidth={2.6}/><span className="brand-dot"/></div><button className="rail-button selected" aria-label="Messages"><MessageCircle size={19}/></button><button className="rail-button" aria-label="Mentions"><Inbox size={19}/></button><button className="rail-button" aria-label="People"><Users size={19}/></button><div className="rail-bottom"><button className="rail-button" aria-label="Help"><CircleHelp size={19}/></button><button className="rail-button" aria-label="Settings"><Settings size={19}/></button><Avatar initials={user?.email?.slice(0,2).toUpperCase() ?? 'JL'} color="dark" small/></div></aside>
    <aside className="sidebar"><div className="workspace-row"><div className="workspace-icon">s</div><div className="workspace-name">Orbit<span>Your conversations</span></div></div><div className="search-box"><Search size={15}/><input aria-label="Search conversations" placeholder="Find a conversation" value={search} onChange={e => setSearch(e.target.value)}/></div><button className="new-message" onClick={() => demo ? (setAuthMode('signup'), setAuthOpen(true)) : setNewChatOpen(true)}><Plus size={16}/> New conversation</button><div className="section-heading dm-heading"><span>CONVERSATIONS</span><button className="tiny-plus" onClick={() => demo ? setAuthOpen(true) : setNewChatOpen(true)}><Plus size={15}/></button></div><div className="conversation-list">{sidebarItems.map((entry, i) => {
      if (entry.type === 'demo') {
        const person = entry.person
        return <button className={`conversation ${i === 0 ? 'active' : ''}`} key={person.name} onClick={() => { if (i !== 0) { setAuthMode('signup'); setAuthOpen(true) } }}><div className="avatar-wrap"><Avatar initials={person.initials} color={person.color} small/>{!person.group && <i className="online-dot"/>}</div><div className="conversation-copy"><div className="conversation-title">{person.name}</div><div className="conversation-preview">{person.message}</div></div><div className="conversation-meta"><span>{person.time}</span>{(person.unread ?? 0) > 0 && <b>{person.unread}</b>}</div></button>
      }
      const person = entry.person
      const title = person.title || 'Direct message'
      return <button className={`conversation ${person.id === activeId ? 'active' : ''}`} key={person.id} onClick={() => setActiveId(person.id)}><div className="avatar-wrap"><Avatar initials={title.slice(0,2).toUpperCase()} color="violet" small/></div><div className="conversation-copy"><div className="conversation-title">{title}</div><div className="conversation-preview">Open conversation</div></div></button>
    })}{!demo && conversations.length === 0 && <div className="empty-sidebar">No conversations yet.<br/>Start one with a teammate.</div>}</div><div className="sidebar-footer"><div className="status-pill"><span/> All systems normal</div><span>v1.0.0</span></div></aside>
    <main className="chat-panel"><header className="chat-header"><div className="chat-heading"><div className="header-avatar"><Avatar initials={demo ? 'PT' : (active?.title ?? 'DM').slice(0,2).toUpperCase()} color="violet" small/></div><div><h1>{demo ? 'Product team' : active?.title || 'Your messages'}</h1><p>{demo ? 'A friendly team conversation' : active ? 'Private conversation' : 'Choose a conversation or start a new one'}</p></div></div><div className="header-actions">{messageSearchOpen && <input className="message-search-input" aria-label="Search messages" placeholder="Search messages…" value={messageSearch} onChange={e => setMessageSearch(e.target.value)} autoFocus/>}<button className="header-icon" aria-label={messageSearchOpen ? 'Close message search' : 'Search messages'} onClick={() => { setMessageSearchOpen(open => !open); setMessageSearch('') }}>{messageSearchOpen ? <X size={18}/> : <Search size={18}/>}</button></div></header>
      <div className="chat-content" ref={listRef}>{demo ? <>{!normalizedMessageSearch && <><div className="date-divider"><span/><label>Today, October 24</label><span/></div><div className="welcome-card"><div className="welcome-icon"><Sparkles size={18}/></div><div><strong>Good morning, team ☀️</strong><p>This is the beginning of your conversation. Say hello!</p></div><button aria-label="Dismiss"><X size={15}/></button></div></>}{visibleDemoMessages.length ? <div className="message-stack">{visibleDemoMessages.map((m, i) => <article className={`message-row ${m.mine ? 'mine' : ''}`} key={i}><Avatar initials={m.initials} color={m.color} small/><div className="message-body"><div className="message-meta"><strong>{m.by}</strong><time>{m.time}</time></div><div className={`bubble ${m.mine ? 'mine-bubble' : ''}`}>{m.text}</div>{m.mine && <div className="read-receipt"><CheckCheck size={13}/> Seen by Maya, Alex + 2</div>}</div></article>)}</div> : normalizedMessageSearch ? <div className="blank-state"><h2>No matching messages</h2><p>Try another word or name.</p></div> : null}{!normalizedMessageSearch && <div className="typing-row"><div className="typing-avatars"><Avatar initials="MC" color="peach" small/><Avatar initials="AR" color="blue" small/></div><div className="typing-bubble"><i/><i/><i/></div><span>Maya and Alex are typing</span></div>}</> : messages.length ? <>{normalizedMessageSearch && <div className="date-divider"><span/><label>{visibleMessages.length} matching message{visibleMessages.length === 1 ? '' : 's'}</label><span/></div>}{visibleMessages.length ? <div className="message-stack">{visibleMessages.map(m => { const mine = m.sender_id === user?.id; const name = m.sender?.display_name || m.sender?.email?.split('@')[0] || (mine ? 'You' : 'Teammate'); return <article className={`message-row ${mine ? 'mine' : ''}`} key={m.id}><Avatar initials={name.slice(0,2).toUpperCase()} color={mine ? 'dark' : 'violet'} small/><div className="message-body"><div className="message-meta"><strong>{mine ? 'You' : name}</strong><time>{new Date(m.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></div><div className={`bubble ${mine ? 'mine-bubble' : ''}`}>{m.content}</div></div></article> })}</div> : normalizedMessageSearch ? <div className="blank-state"><h2>No matching messages</h2><p>Try another word or name.</p></div> : <div className="blank-state"><div className="blank-icon"><MessageCircle size={25}/></div><h2>Start the conversation</h2><p>Send a message to say hello.</p></div>}</> : <div className="blank-state"><div className="blank-icon"><MessageCircle size={25}/></div><h2>Start the conversation</h2><p>Send a message to say hello.</p></div>}</div>
      <div className="composer-area"><div className="composer"><div className="composer-top"><button aria-label="More options"><Plus size={17}/></button><span className="composer-separator"/><button aria-label="Attach file"><Paperclip size={16}/></button><button aria-label="Emoji"><Smile size={16}/></button><div className="composer-hint">Message <b>{demo ? 'Product team' : active?.title ?? ''}</b></div><button className="slash-hint">/</button></div><form className="composer-form" onSubmit={demo ? (e => { e.preventDefault(); setAuthOpen(true) }) : sendMessage}><input placeholder="Write something nice…" value={text} onChange={e => setText(e.target.value)} onFocus={() => { if (demo) setAuthOpen(true) }} aria-label="Write a message"/><button className="send-button" disabled={!demo && (!text.trim() || sending || !activeId)} type="submit"><ArrowUp size={17}/></button></form><div className="composer-bottom"><span><kbd>↵</kbd> to send</span><span><kbd>⇧ ↵</kbd> for new line</span><span className="composer-powered"><Sparkles size={12}/> Made for good conversations</span></div></div><div className="bottom-note"><LockKeyhole size={12}/> Your conversations are private and secure</div></div>
    </main>
    <aside className="details-panel"><div className="details-title">Conversation details<button><MoreHorizontal size={18}/></button></div><div className="group-profile"><div className="group-art"><div className="art-orb orb-one"/><div className="art-orb orb-two"/><div className="art-letters">PT</div><div className="art-spark">✳</div></div><h2>Product team</h2><p>Where good ideas become<br/>great experiences.</p><div className="profile-buttons"><button aria-label="Search"><Search size={15}/></button><button aria-label="Notifications">♧</button><button aria-label="Favorite">☆</button></div></div><div className="detail-divider"/><div className="detail-section"><div className="detail-section-title">About <MoreHorizontal size={16}/></div><p className="about-copy">A little corner of the internet for the people making things happen. 💜</p><div className="about-line"><span>Created</span><b>September 12, 2024</b></div><div className="about-line"><span>Members</span><b>6 people <span className="member-faces"><i>M</i><i>A</i><i>J</i><i>+3</i></span></b></div></div><div className="detail-divider"/><div className="detail-section"><div className="detail-section-title">Pinned messages <span className="pin-count">2</span><MoreHorizontal size={16}/></div><div className="pin-card"><div className="pin-icon"><Sparkles size={15}/></div><div><b>Brand refresh kickoff</b><span>Maya Chen · Oct 18</span></div></div><div className="pin-card"><div className="pin-icon pin-yellow"><Hash size={15}/></div><div><b>Project resources</b><span>Jordan Lee · Oct 16</span></div></div></div><div className="detail-divider"/><div className="detail-section files-section"><div className="detail-section-title">Shared files <span className="pin-count">4</span><MoreHorizontal size={16}/></div><div className="file-card"><div className="file-icon figma">F</div><div><b>Onboarding_v3.fig</b><span>24.8 MB · Oct 24</span></div></div><div className="file-card"><div className="file-icon pdf">PDF</div><div><b>Brand-guidelines.pdf</b><span>8.2 MB · Oct 21</span></div></div><button className="all-files">View all files <ArrowUp className="arrow-down" size={13}/></button></div><div className="details-bottom"><span><i/> 3 members online</span><button>View members <ArrowUp className="arrow-down" size={12}/></button></div></aside><div className="mobile-tabs"><MessageCircle/><Users/><Settings/></div>
    {notice && <div className="toast"><span>{notice}</span><button onClick={() => setNotice('')}><X size={15}/></button></div>}{demo && <div className="demo-pill"><span/> Preview mode <button onClick={() => setAuthOpen(true)}>Create your account <ArrowUp size={12}/></button></div>}
    {newChatOpen && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setNewChatOpen(false) }}><div className="auth-modal"><button className="modal-close" onClick={() => setNewChatOpen(false)} aria-label="Close"><X size={18}/></button><div className="modal-mark"><MessageCircle size={20}/></div><div className="modal-eyebrow">NEW CONVERSATION</div><h2>Who would you like to chat with?</h2><p>Enter the email address they used to sign up.</p><form onSubmit={createConversation}><label>Their email<input type="email" placeholder="teammate@example.com" value={newChatEmail} onChange={e => setNewChatEmail(e.target.value)} required autoFocus/></label>{newChatMessage && <div className="auth-message">{newChatMessage}</div>}<button className="auth-submit" disabled={newChatBusy || !isSupabaseConfigured}>{newChatBusy ? 'Starting chat…' : 'Start conversation'}<ArrowUp size={15}/></button></form></div></div>}
    {authOpen && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setAuthOpen(false) }}><div className="auth-modal"><button className="modal-close" onClick={() => setAuthOpen(false)}><X size={18}/></button><div className="modal-mark"><MessageCircle size={20}/></div><div className="modal-eyebrow">YOUR SPACE, IN SYNC</div><h2>{authMode === 'signup' ? 'Make room for good chats.' : 'Welcome back.'}</h2><p>{authMode === 'signup' ? 'Create your account and bring your team closer.' : 'Sign in to pick up where the conversation left off.'}</p><form onSubmit={handleAuth}><label>Email address<input type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required/></label><label>Password<input type="password" placeholder="At least 6 characters" value={password} onChange={e => setPassword(e.target.value)} minLength={6} required/></label>{authMessage && <div className="auth-message">{authMessage}</div>}<button className="auth-submit" disabled={authBusy || !isSupabaseConfigured}>{authBusy ? 'One moment…' : authMode === 'signup' ? 'Create account' : 'Sign in'}<ArrowUp size={15}/></button></form>{!isSupabaseConfigured && <div className="config-note">Add your Supabase URL and anon key to <code>.env</code> to enable accounts.</div>}<div className="auth-switch">{authMode === 'signup' ? 'Already have an account?' : 'New to Orbit?'} <button onClick={() => { setAuthMode(authMode === 'signup' ? 'login' : 'signup'); setAuthMessage('') }}>{authMode === 'signup' ? 'Sign in' : 'Create account'}</button></div><div className="auth-terms">By continuing, you agree to our <u>Terms</u> and <u>Privacy Policy</u>.</div></div></div>}
  </div>
}
