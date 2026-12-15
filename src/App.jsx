import LoadingScreen from './LoadingScreen'
import { useState, useEffect, useRef } from 'react'
import { supabase } from './supabaseClient'
import Profile from './Profile'
import HeaderFit from './HeaderFit'
import Dashboard from './Dashboard'
import ServerRail from './ServerRail'
import ChannelSidebar from './ChannelSidebar'
import ServerSettings from './ServerSettings'
import { applyTheme, clearTheme } from './theme'
import ResourcesPage from './ResourcesPage'
import VersionHistory from './VersionHistory'
import ChatView from './ChatView'
import ThreadPanel from './ThreadPanel'
import PageNav from './PageNav'
import MinistryPage from './MinistryPage'
import useMinistryAccess from './useMinistryAccess'
import connextLogo from './assets/connext_logo_with_mascot.png'
import HomePage from './HomePage'
import CalendarPage from './CalendarPage'
import DMSidebar from './DMSidebar'
import DMChatView from './DMChatview'
import NotificationBell from './NotificationBell'
import ContactSupportModal from './ContactSupportModal'
import ChannelViewerCount from './ChannelViewerCount'
import { extractMentionedUserIds } from './mentions'
import StatusDot from './StatusDot'
import { initPresence, teardownPresence } from './presence'
import { usePresence, getEffectiveStatus } from './usePresence'

function App() {
  // ---- AUTH STATE ----
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [isLogin, setIsLogin] = useState(true)
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  // ---- SERVER / CHANNEL STATE ----
  const [servers, setServers] = useState([]) // servers the logged-in user belongs to
  const [selectedServer, setSelectedServer] = useState(null)
  const [selectedChannel, setSelectedChannel] = useState(null)
  const [currentPage, setCurrentPage] = useState('chat') // 'chat' | 'home' | 'calendar' | 'ministry' | 'dm'
  const ministry = useMinistryAccess(session?.user?.id, selectedServer?.id)
  const isServerCreator = !!selectedServer && selectedServer.created_by === session?.user?.id
  const showMinistry = ministry.showMinistry || isServerCreator
  const ministryCanManage = ministry.canManage || isServerCreator
  const ministryIsLeader = ministry.isLeader || ministryCanManage
  const [selectedConversation, setSelectedConversation] = useState(null)
  const [conversationOtherProfile, setConversationOtherProfile] = useState(null)

  // Loads the other participant's profile whenever the selected DM conversation changes
  useEffect(() => {
    if (!selectedConversation) {
      setConversationOtherProfile(null)
      return
    }
    if (selectedConversation.is_group) {
      setConversationOtherProfile(null)
      return
    }
    const otherId = selectedConversation.user_a === session.user.id ? selectedConversation.user_b : selectedConversation.user_a
    const fetchOtherProfile = async () => {
      const { data } = await supabase.from('profiles').select('*').eq('user_id', otherId).single()
      setConversationOtherProfile(data)
    }
    fetchOtherProfile()
  }, [selectedConversation])
  const [showServerSettings, setShowServerSettings] = useState(false)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false) // controls the overlay sidebar on small screens only
  const [mobileServersOpen, setMobileServersOpen] = useState(false)
  const [homeBubblesMode, setHomeBubblesMode] = useState(false)
  const [homeSwipeDir, setHomeSwipeDir] = useState(1) // 1 = wall exits right, -1 = exits left
  const swipeStart = useRef(null)

  // Apply the selected server's color theme (set by its admin)
  useEffect(() => {
    if (!selectedServer?.id) { clearTheme(); return }
    let cancelled = false
    supabase
      .from('servers')
      .select('theme_mode, theme_primary, theme_accent')
      .eq('id', selectedServer.id)
      .single()
      .then(({ data }) => {
        if (cancelled) return
        applyTheme(data ? { mode: data.theme_mode, primary: data.theme_primary, accent: data.theme_accent } : null)
      })
    return () => { cancelled = true }
  }, [selectedServer?.id])

  // ---- CHAT STATE ----
  const [messages, setMessages] = useState([]) // top-level messages only (parent_id is null)
  const [newMessage, setNewMessage] = useState('')

  // ---- THREAD STATE ----
  const [activeThread, setActiveThread] = useState(null) // the parent message currently open in the thread panel
  const [threadReplies, setThreadReplies] = useState([]) // replies to activeThread
  const [replyCounts, setReplyCounts] = useState({}) // { messageId: count } for showing "X replies" in main chat
  const activeThreadRef = useRef(null)
  const locallyDeletedRef = useRef(new Set()) // always holds the CURRENT activeThread, for use inside the realtime callback below

  // ---- REACTIONS STATE ----
  const [reactionsMap, setReactionsMap] = useState({}) // { messageId: [{ emoji, user_id }, ...] }

  
  // Whether the current user can moderate (edit/delete) OTHERS' messages in this server
  const [canManageMessages, setCanManageMessages] = useState(false)
  const [canManageCalendar, setCanManageCalendar] = useState(false)
  const [canEditPosts, setCanEditPosts] = useState(false)
  const [canDeletePosts, setCanDeletePosts] = useState(false)
  const [serverMembers, setServerMembers] = useState([]) // [{ user_id, display_name, avatar_url }], for @mentions

  // Load the current server's members (for @mention autocomplete + notifications)
  useEffect(() => {
    if (!selectedServer) return
    const fetchMembers = async () => {
      const { data: memberRows } = await supabase.from('server_members').select('user_id').eq('server_id', selectedServer.id)
      const ids = [...new Set([...(memberRows || []).map((m) => m.user_id), selectedServer.created_by])]
      const { data: profileRows } = await supabase.from('profiles').select('user_id, display_name, avatar_url').in('user_id', ids)
      setServerMembers(profileRows || [])
    }
    fetchMembers()
  }, [selectedServer])

  useEffect(() => {
    if (!selectedServer || !session) return

    const checkPermission = async () => {
      if (selectedServer.created_by === session.user.id) {
        setCanManageMessages(true)
        setCanManageCalendar(true)
        setCanEditPosts(true)
        setCanDeletePosts(true)
        return
      }
      const { data: memberRow } = await supabase
        .from('server_members')
        .select('can_manage_messages, can_manage_calendar, can_edit_posts, can_delete_posts')
        .eq('server_id', selectedServer.id)
        .eq('user_id', session.user.id)
        .single()

      setCanManageMessages(!!memberRow?.can_manage_messages)
      setCanManageCalendar(!!memberRow?.can_manage_calendar)
      setCanEditPosts(!!memberRow?.can_edit_posts)
      setCanDeletePosts(!!memberRow?.can_delete_posts)
    }
    checkPermission()
  }, [selectedServer, session])

  // ---- PROFILE / DASHBOARD STATE ----
  const [showProfile, setShowProfile] = useState(false)
  const [showContactSupport, setShowContactSupport] = useState(false)
  const [showVersionHistory, setShowVersionHistory] = useState(false)
  const [showDashboard, setShowDashboard] = useState(false)
  const [profile, setProfile] = useState(null)
  const [profilesMap, setProfilesMap] = useState({})

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session); setAuthLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session); setAuthLoading(false)
    })

    return () => subscription.unsubscribe()
  }, [])

  // Join the shared presence channel once logged in, so other people can see
  // this user as genuinely "online" — leave it on logout
  useEffect(() => {
    if (session) {
      initPresence(session.user.id)
    } else {
      teardownPresence()
    }
  }, [session])

  const onlineUserIds = usePresence()

  // Fetches the servers the logged-in user belongs to. Lives here (rather than
  // inside ServerRail) so both ServerRail and ChannelSidebar can read/act on
  // the same server list and selection.
  useEffect(() => {
    if (!session) return

    const fetchServers = async () => {
      const { data: memberships } = await supabase
        .from('server_members')
        .select('server_id')
        .eq('user_id', session.user.id)

      const serverIds = memberships?.map((m) => m.server_id) || []
      if (serverIds.length === 0) return

      const { data: serverData } = await supabase
        .from('servers')
        .select('*')
        .in('id', serverIds)
        .order('id', { ascending: true })

      setServers(serverData || [])
      if (serverData && serverData.length > 0 && !selectedServer) {
        setSelectedServer(serverData[0])
      }
    }
    fetchServers()
  }, [session])

  
  // Reset back to the Chat page whenever the selected server changes,
  // so switching servers doesn't leave you stranded on a page that doesn't apply
  useEffect(() => {
    setCurrentPage('chat')
  }, [selectedServer])

  // Fetches messages for the SELECTED CHANNEL only, and re-runs whenever
  // the selected channel changes. Realtime listener also filters by channel_id
  // so messages from other channels don't leak into this one.
  useEffect(() => {
    if (!selectedChannel) return

    const fetchMessages = async () => {
      // Only top-level messages (no parent) show in the main channel view
      const { data } = await supabase
        .from('messages')
        .select('*')
        .eq('channel_id', selectedChannel.id)
        .is('parent_id', null)
        .order('created_at', { ascending: true })
      setMessages(data || [])

      // Fetch reply counts for all these messages in one go
      const { data: allInChannel } = await supabase
        .from('messages')
        .select('parent_id')
        .eq('channel_id', selectedChannel.id)
        .not('parent_id', 'is', null)

      const counts = {}
      allInChannel?.forEach((m) => {
        counts[m.parent_id] = (counts[m.parent_id] || 0) + 1
      })
      setReplyCounts(counts)
    }
    fetchMessages()

    const channel = supabase
      .channel(`messages-${selectedChannel.id}`)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages', filter: `channel_id=eq.${selectedChannel.id}` }, (payload) => {
        const gone = payload.old
        if (!gone?.id) return
        if (locallyDeletedRef.current.has(gone.id)) {
          locallyDeletedRef.current.delete(gone.id)
          return
        }
        setMessages((current) => current.filter((m) => m.id !== gone.id))
        setThreadReplies((current) => current.filter((m) => m.id !== gone.id))
        if (gone.parent_id) {
          setReplyCounts((current) => {
            const updated = { ...current }
            const n = (updated[gone.parent_id] || 1) - 1
            if (n <= 0) delete updated[gone.parent_id]
            else updated[gone.parent_id] = n
            return updated
          })
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `channel_id=eq.${selectedChannel.id}` }, (payload) => {
        const upd = payload.new
        setMessages((current) => current.map((m) => (m.id === upd.id ? { ...m, ...upd } : m)))
        setThreadReplies((current) => current.map((m) => (m.id === upd.id ? { ...m, ...upd } : m)))
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${selectedChannel.id}` }, (payload) => {
        if (payload.new.parent_id) {
          // It's a reply — bump the count for its parent, and add it to the open thread if that thread is currently active.
          // We use activeThreadRef (not activeThread directly) since this callback is created once
          // and would otherwise always see the OLD value of activeThread (a "stale closure").
          setReplyCounts((current) => ({
            ...current,
            [payload.new.parent_id]: (current[payload.new.parent_id] || 0) + 1,
          }))
          setThreadReplies((current) =>
            activeThreadRef.current?.id === payload.new.parent_id ? [...current, payload.new] : current
          )
        } else {
          // It's a top-level message
          setMessages((current) => [...current, payload.new])
        }
      })
      .subscribe()

    return () => supabase.removeChannel(channel)
  }, [selectedChannel])

  useEffect(() => {
    activeThreadRef.current = activeThread
  }, [activeThread])

  // Loads all replies whenever a thread is opened
  useEffect(() => {
    if (!activeThread) {
      setThreadReplies([])
      return
    }
    const fetchReplies = async () => {
      const { data } = await supabase
        .from('messages')
        .select('*')
        .eq('parent_id', activeThread.id)
        .order('created_at', { ascending: true })
      setThreadReplies(data || [])
    }
    fetchReplies()
  }, [activeThread])

  // Loads reactions for the current channel's messages, and keeps them live via realtime
  useEffect(() => {
    if (!selectedChannel) return

    const fetchReactions = async () => {
      const { data } = await supabase
        .from('reactions')
        .select('message_id, emoji, user_id')
      // Note: this fetches ALL reactions rather than filtering by channel, since reactions
      // don't have a channel_id of their own — fine at this scale, worth optimizing later
      // by joining through messages if the table grows large.

      const map = {}
      data?.forEach((r) => {
        if (!map[r.message_id]) map[r.message_id] = []
        map[r.message_id].push(r)
      })
      setReactionsMap(map)
    }
    fetchReactions()

    const channel = supabase
      .channel(`reactions-${selectedChannel.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reactions' }, () => {
        fetchReactions() // simplest approach: re-fetch on any insert/delete
      })
      .subscribe()

    return () => supabase.removeChannel(channel)
  }, [selectedChannel])

  // Toggles a reaction: adds it if the current user hasn't reacted with this emoji yet,
  // removes it if they have (classic "tap to toggle" behavior)
  const handleToggleReaction = async (messageId, emoji) => {
    const existing = reactionsMap[messageId]?.find(
      (r) => r.emoji === emoji && r.user_id === session.user.id
    )

    if (existing) {
      await supabase
        .from('reactions')
        .delete()
        .eq('message_id', messageId)
        .eq('user_id', session.user.id)
        .eq('emoji', emoji)
    } else {
      await supabase.from('reactions').insert({
        message_id: messageId,
        user_id: session.user.id,
        emoji: emoji,
      })
    }
  }

  useEffect(() => {
    const fetchProfiles = async () => {
      const userIds = [...new Set(messages.map((m) => m.user_id))]
      if (userIds.length === 0) return

      const { data } = await supabase
        .from('profiles')
        .select('user_id, display_name, avatar_url, bio, contact_info')
        .in('user_id', userIds)

      // Merge into the existing map instead of replacing it, so profiles we
      // already know about never disappear while a new fetch is in flight
      setProfilesMap((current) => {
        const next = { ...current }
        data?.forEach((p) => { next[p.user_id] = p })
        return next
      })
    }
    fetchProfiles()
  }, [messages])

  // Seed the map from the server's member list too, so names/avatars show
  // immediately instead of waiting on the per-message fetch above (which
  // still runs afterward and fills in the extra bio/contact fields)
  useEffect(() => {
    if (serverMembers.length === 0) return
    setProfilesMap((current) => {
      const next = { ...current }
      serverMembers.forEach((p) => {
        if (!next[p.user_id]) next[p.user_id] = p
      })
      return next
    })
  }, [serverMembers])

  useEffect(() => {
    const loadProfile = async () => {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('user_id', session.user.id)
        .single()
      setProfile(data)
    }
    if (session) loadProfile()
  }, [session, showProfile])

  const formatTime = (timestamp) => {
    return new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  }

  const formatDateLabel = (timestamp) => {
    const date = new Date(timestamp)
    const today = new Date()
    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)

    if (date.toDateString() === today.toDateString()) return 'Today'
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
    return date.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })
  }

  const isNewDay = (current, previous) => {
    if (!previous) return true
    return new Date(current).toDateString() !== new Date(previous).toDateString()
  }

    // First login after sign-up: copy the birthday they entered into their profile
  useEffect(() => {
    const metaBirth = session?.user?.user_metadata?.birth_date
    if (!metaBirth) return
    ;(async () => {
      const { data } = await supabase
        .from('profiles')
        .select('birth_date')
        .eq('user_id', session.user.id)
        .maybeSingle()
      if (!data?.birth_date) {
        await supabase
          .from('profiles')
          .upsert({ user_id: session.user.id, birth_date: metaBirth }, { onConflict: 'user_id' })
      }
    })()
  }, [session?.user?.id])

  const handleLogout = async () => {
    await supabase.auth.signOut()
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setMessage('')

    if (isLogin) {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMessage(`Error: ${error.message}`)
    } else {
      if (password !== confirmPassword) {
        setMessage("Error: Passwords don't match")
        return
      }
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: {} },
      })
      if (error) setMessage(`Error: ${error.message}`)
      else setMessage('Success! Check your email to confirm your account.')
    }
  }

  // Opens (or creates) a DM conversation with another user, then switches to it
  // ---- Opening a chat from a tapped push notification ----
  const [pendingNav, setPendingNav] = useState(() => {
    try {
      const p = new URLSearchParams(window.location.search)
      if (p.get('c') && p.get('s')) return { serverId: p.get('s'), channelId: p.get('c') }
      if (p.get('dm')) return { dmId: p.get('dm') }
    } catch (e) {}
    return null
  })

  // When the app is already open, the service worker sends the link to it
  useEffect(() => {
    const onMessage = (event) => {
      if (event.data?.type !== 'open-url') return
      try {
        const p = new URL(event.data.url, window.location.origin).searchParams
        if (p.get('c') && p.get('s')) setPendingNav({ serverId: p.get('s'), channelId: p.get('c') })
        else if (p.get('dm')) setPendingNav({ dmId: p.get('dm') })
      } catch (e) {}
    }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage)
  }, [])

  // Once logged in and the server list has loaded, jump to the right chat
  useEffect(() => {
    if (!pendingNav || !session || servers.length === 0) return
    const nav = pendingNav
    setPendingNav(null)
    try { window.history.replaceState({}, '', '/') } catch (e) {}
    ;(async () => {
      if (nav.channelId) {
        const { data: ch } = await supabase.from('channels').select('*').eq('id', nav.channelId).maybeSingle()
        const srv = servers.find((s) => String(s.id) === String(nav.serverId))
        if (!ch || !srv) return
        try { localStorage.setItem(`connext:lastChannel:${srv.id}`, String(ch.id)) } catch (e) {}
        setSelectedServer(srv)
        setSelectedChannel(ch)
        setCurrentPage('chat')
      } else if (nav.dmId) {
        const { data: convo } = await supabase.from('dm_conversations').select('*').eq('id', nav.dmId).maybeSingle()
        if (!convo) return
        setSelectedConversation(convo.is_group ? { ...convo, displayName: convo.name || 'Group chat' } : convo)
        setCurrentPage('dm')
      }
      setMobileSidebarOpen(false)
      setMobileServersOpen(false)
    })()
  }, [pendingNav, session, servers])

  const handleStartDM = async (otherUserId) => {
    // Store the pair in a consistent order so the unique constraint (user_a, user_b)
    // treats "me+them" and "them+me" as the same conversation
    const [userA, userB] = [session.user.id, otherUserId].sort()

    let { data: existing } = await supabase
      .from('dm_conversations')
      .select('*')
      .eq('user_a', userA)
      .eq('user_b', userB)
      .maybeSingle()

    if (!existing) {
      const { data: created, error: createError } = await supabase
        .from('dm_conversations')
        .insert({ user_a: userA, user_b: userB, created_by: session.user.id })
        .select()
        .single()
      if (!created) { console.error('start DM failed', createError); alert("Couldn't start this chat: " + (createError?.message || 'unknown error')); return }
      existing = created
    }

    setSelectedConversation(existing)
      setMobileSidebarOpen(false)
      setMobileServersOpen(false)
    setCurrentPage('dm')
  }

  // Switches to a server AND always jumps to the Chat page, even if that server
  // was already selected (setSelectedServer alone wouldn't re-trigger the
  // currentPage-reset effect below in that case, since the value wouldn't change)
  const handleSelectServer = (srv) => {
    setSelectedServer(srv)
    setCurrentPage('chat')
  }

  // Adds a new server, makes the current user its first member, and switches to it
  const handleAddServer = async (name) => {
    if (!name.trim()) return

    const iconText = name
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 3)

    const { data: newServer, error } = await supabase
      .from('servers')
      .insert({ name: name.trim(), created_by: session.user.id, icon_text: iconText })
      .select()
      .single()

    if (!error && newServer) {
      await supabase.from('server_members').insert({ server_id: newServer.id, user_id: session.user.id })
      setServers((current) => [...current, newServer])
      setSelectedServer(newServer)
    }
  }

  // Redeems an invite code: joins the server it belongs to (applying whatever
  // permissions the invite grants directly), then switches to that server
  const handleJoinServer = async (code) => {
    const trimmedCode = code.trim().toUpperCase()

    const { data: invite, error: inviteError } = await supabase
      .from('invites')
      .select('*')
      .eq('code', trimmedCode)
      .eq('active', true)
      .single()

    if (inviteError || !invite) {
      alert('Invalid or expired invite code.')
      return
    }

    const { data: existingMembership } = await supabase
      .from('server_members')
      .select('*')
      .eq('server_id', invite.server_id)
      .eq('user_id', session.user.id)
      .maybeSingle()

    if (!existingMembership) {
      await supabase.from('server_members').insert({
        server_id: invite.server_id,
        user_id: session.user.id,
        can_manage_server: invite.grant_can_manage_server,
        can_manage_channels: invite.grant_can_manage_channels,
        can_manage_messages: invite.grant_can_manage_messages,
        can_manage_members: invite.grant_can_manage_members,
        can_kick_members: invite.grant_can_kick_members,
        can_manage_calendar: invite.grant_can_manage_calendar,
        can_edit_posts: invite.grant_can_edit_posts,
        can_delete_posts: invite.grant_can_delete_posts,
      })
    }

    const { data: serverRow } = await supabase.from('servers').select('*').eq('id', invite.server_id).single()
    if (serverRow) {
      setServers((current) => (current.some((s) => s.id === serverRow.id) ? current : [...current, serverRow]))
      setSelectedServer(serverRow)
    }
  }

  // Renames a server, and keeps selectedServer in sync so the header updates immediately
  const handleRenameServer = async (serverId, newName) => {
    await supabase.from('servers').update({ name: newName }).eq('id', serverId)
    setServers((current) =>
      current.map((s) => (s.id === serverId ? { ...s, name: newName } : s))
    )
    if (selectedServer?.id === serverId) {
      setSelectedServer((prev) => ({ ...prev, name: newName }))
    }
  }

  // Deletes a server. Channels and server_members cascade-delete automatically
  // via foreign key constraints, so we only need to delete the server row itself.
  const handleDeleteServer = async (serverId) => {
    await supabase.from('servers').delete().eq('id', serverId)
    setServers((current) => current.filter((s) => s.id !== serverId))
    if (selectedServer?.id === serverId) {
      setSelectedServer(null)
      setSelectedChannel(null)
    }
  }

    // Leaves a server: removes only the current user's membership row.
  const handleLeaveServer = async (serverId) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const { error } = await supabase
      .from('server_members')
      .delete()
      .eq('server_id', serverId)
      .eq('user_id', user.id)
    if (error) {
      window.alert("Couldn't leave the server. Try again.")
      return
    }
    setServers((current) => current.filter((s) => s.id !== serverId))
    if (selectedServer?.id === serverId) {
      setSelectedServer(null)
      setSelectedChannel(null)
    }
  }

  // Updates a message's content and marks it as edited.
  // Realtime doesn't broadcast UPDATE events by default (only INSERT is set up),
  // so we also update local state directly for instant feedback.
  const handleEditMessage = async (messageId, newContent) => {
    const { error } = await supabase
      .from('messages')
      .update({ content: newContent, edited: true })
      .eq('id', messageId)

    if (!error) {
      setMessages((current) =>
        current.map((m) => (m.id === messageId ? { ...m, content: newContent, edited: true } : m))
      )
      setThreadReplies((current) =>
        current.map((m) => (m.id === messageId ? { ...m, content: newContent, edited: true } : m))
      )
    }
  }

  // Deletes a message. Realtime doesn't broadcast DELETE events by default
  // (we only set up INSERT), so we also remove it from local state directly.
  // If this was a reply (parentId provided), also decrements its parent's reply count.
  const handleDeleteMessage = async (messageId, parentId) => {
    locallyDeletedRef.current.add(messageId)
    const { error } = await supabase.from('messages').delete().eq('id', messageId)
    if (!error) {
      setMessages((current) => current.filter((m) => m.id !== messageId))
      setThreadReplies((current) => current.filter((m) => m.id !== messageId))

      if (parentId) {
        setReplyCounts((current) => {
          const updated = { ...current }
          const newCount = (updated[parentId] || 1) - 1
          if (newCount <= 0) {
            delete updated[parentId]
          } else {
            updated[parentId] = newCount
          }
          return updated
        })
      }
    }
  }

  // Maps a file's extension to one of our four supported attachment types,
  // so ChatView knows how to render it (image/video/audio player, or a PDF link)
  const getAttachmentType = (filename) => {
    const ext = filename.split('.').pop().toLowerCase()
    if (ext === 'png' || ext === 'jpg' || ext === 'jpeg') return 'image'
    if (ext === 'mp4') return 'video'
    if (['mp3', 'wav', 'm4a', 'webm', 'ogg', 'aac'].includes(ext)) return 'audio'
    if (ext === 'pdf') return 'pdf'
    return null
  }

  // Uploads a file to Storage, then sends a message carrying a reference to it
  const handleSendAttachment = async (file, caption = '') => {
    if (!selectedChannel) return

    // A GIF picked from Giphy is already hosted — just link to it directly,
    // no upload needed
    if (file.isGifUrl) {
      await supabase.from('messages').insert({
        content: caption,
        user_id: session.user.id,
        user_email: session.user.email,
        channel_id: selectedChannel.id,
        attachment_url: file.url,
        attachment_type: 'gif',
        attachment_name: 'GIF',
      })
      return
    }

    const type = getAttachmentType(file.name)
    if (!type) {
      alert('Unsupported file type. Please use PDF, PNG, MP4, MP3, or WAV.')
      return
    }

    const filePath = `${selectedChannel.id}/${Date.now()}-${file.name}`
    const { error: uploadError } = await supabase.storage.from('attachments').upload(filePath, file)
    if (uploadError) {
      console.log('Attachment upload error:', uploadError)
      return
    }

    const { data: publicUrlData } = supabase.storage.from('attachments').getPublicUrl(filePath)

    await supabase.from('messages').insert({
      content: caption,
      user_id: session.user.id,
      user_email: session.user.email,
      channel_id: selectedChannel.id,
      attachment_url: publicUrlData.publicUrl,
      attachment_type: type,
      attachment_name: file.name,
    })
  }

  const handleSendMessage = async (e) => {
       e.preventDefault()
    if (!newMessage.trim() || !selectedChannel) return

    const mentionedIds = extractMentionedUserIds(newMessage, serverMembers).filter((id) => id !== session.user.id)

    const { error } = await supabase.from('messages').insert({
      content: newMessage,
      user_id: session.user.id,
      user_email: session.user.email,
      channel_id: selectedChannel.id,
      mentioned_user_ids: mentionedIds,
    })
    if (error) console.log('Send message error:', error)

    if (mentionedIds.length > 0) {
      await supabase.from('notifications').insert(
        mentionedIds.map((userId) => ({
          recipient_id: userId,
          sender_id: session.user.id,
          type: 'mention',
          content: `${profile?.display_name || 'Someone'} mentioned you in #${selectedChannel.name}: "${newMessage.trim().slice(0, 100)}"`,
        }))
      )
    }

    setNewMessage('')
  }

  // Creates a checklist: first a normal message (carrier), then the
  // checklist row + its starting items linked to that message
  const handleCreateChecklist = async ({ title, items }) => {
    if (!selectedChannel) return

    const { data: messageRow, error: msgError } = await supabase
      .from('messages')
      .insert({
        content: '',
        user_id: session.user.id,
        user_email: session.user.email,
        channel_id: selectedChannel.id,
      })
      .select()
      .single()

    if (msgError || !messageRow) {
      console.log('Checklist message creation error:', msgError)
      return
    }

    const { data: checklistRow, error: checklistError } = await supabase
      .from('checklists')
      .insert({
        message_id: messageRow.id,
        title,
        created_by: session.user.id,
      })
      .select()
      .single()

    if (checklistError || !checklistRow) {
      console.log('Checklist creation error:', checklistError)
      return
    }

    await supabase.from('checklist_items').insert(
      items.map((text, index) => ({ checklist_id: checklistRow.id, item_text: text, position: index }))
    )
  }

  // Creates a poll: first a normal message (as the "carrier" for the poll,
  // same pattern as an attachment), then the poll row + its options linked
  // to that message
  const handleCreatePoll = async ({ question, options, allowMultiple }) => {
    if (!selectedChannel) return

    const { data: messageRow, error: msgError } = await supabase
      .from('messages')
      .insert({
        content: '',
        user_id: session.user.id,
        user_email: session.user.email,
        channel_id: selectedChannel.id,
      })
      .select()
      .single()

    if (msgError || !messageRow) {
      console.log('Poll message creation error:', msgError)
      return
    }

    const { data: pollRow, error: pollError } = await supabase
      .from('polls')
      .insert({
        message_id: messageRow.id,
        question,
        allow_multiple: allowMultiple,
        created_by: session.user.id,
      })
      .select()
      .single()

    if (pollError || !pollRow) {
      console.log('Poll creation error:', pollError)
      return
    }

    await supabase.from('poll_options').insert(
      options.map((text, index) => ({ poll_id: pollRow.id, option_text: text, position: index }))
    )
  }

  // Sends a reply inside the currently open thread
  const handleSendReply = async (replyText) => {
    if (!replyText.trim() || !activeThread) return

    const mentionedIds = extractMentionedUserIds(replyText, serverMembers).filter((id) => id !== session.user.id)

    await supabase.from('messages').insert({
      content: replyText,
      user_id: session.user.id,
      user_email: session.user.email,
      channel_id: selectedChannel.id,
      parent_id: activeThread.id,
      mentioned_user_ids: mentionedIds,
    })

    if (mentionedIds.length > 0) {
      await supabase.from('notifications').insert(
        mentionedIds.map((userId) => ({
          recipient_id: userId,
          sender_id: session.user.id,
          type: 'mention',
          content: `${profile?.display_name || 'Someone'} mentioned you in a thread reply: "${replyText.trim().slice(0, 100)}"`,
        }))
      )
    }
  }

    // ---- Phone swipes ----
  const handleTouchStart = (e) => {
    const t = e.touches[0]
    swipeStart.current = { x: t.clientX, y: t.clientY }
  }

  const handleTouchEnd = (e) => {
    const s = swipeStart.current
    swipeStart.current = null
    if (!s || window.innerWidth >= 768) return
    const t = e.changedTouches[0]
    const dx = t.clientX - s.x
    const dy = t.clientY - s.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return

    // Community Wall: any sideways swipe toggles "bubbles only"
    if (currentPage === 'home') {
      if (!homeBubblesMode) setHomeSwipeDir(dx > 0 ? 1 : -1) // remember which way it left
      setHomeBubblesMode(!homeBubblesMode)
      return
    }

    // Chat / DMs: right opens channels, then servers. Left closes in reverse.
    if (currentPage === 'chat' || currentPage === 'dm') {
      if (dx > 0) {
        if (!mobileSidebarOpen) setMobileSidebarOpen(true)
        else if (!mobileServersOpen) setMobileServersOpen(true)
      } else {
        if (mobileServersOpen) setMobileServersOpen(false)
        else if (mobileSidebarOpen) setMobileSidebarOpen(false)
      }
    }
  }

  // ================= LOGGED-IN VIEW =================
   if (authLoading) return <LoadingScreen full />
    if (session) {
    return (
      <div className={`flex h-dvh w-full overflow-hidden isolate ${['home', 'resources', 'ministry', 'calendar'].includes(currentPage) ? 'bg-gray-100' : 'bg-white'}`} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
               <div
          className={`flex flex-shrink-0 fixed md:static top-0 bottom-[calc(58px_+_max(env(safe-area-inset-bottom)_-_14px,0px))] md:inset-y-0 z-50 md:z-auto pl-2 pt-0 pb-2 md:pl-3 md:pt-3 md:pb-3 transition-[left] duration-300 ease-in-out ${
            mobileServersOpen ? 'left-0' : '-left-[72px]'
          } md:left-auto`}
        >
          <ServerRail
            servers={servers}
            selectedServer={selectedServer}
            setSelectedServer={setSelectedServer}
            onSelectServer={(srv) => {
              handleSelectServer(srv)
              setMobileServersOpen(false)
            }}
            onAddServer={handleAddServer}
            onDeleteServer={handleDeleteServer}
            onJoinServer={handleJoinServer}
            onOpenDMs={() => {
              setCurrentPage('dm')
              setMobileServersOpen(false)
              setMobileSidebarOpen(true)
            }}
            isDMActive={currentPage === 'dm'}
            onLeaveServer={handleLeaveServer}
            currentUserId={session.user.id}
          />
        </div>
        {/* Channel sidebar only makes sense on the Chat page — other pages (Prayer Wall, Calendar) aren't organized by channel */}
        {/* On mobile: a backdrop appears behind the open sidebar so tapping outside closes it */}
        {mobileSidebarOpen && (currentPage === 'chat' || currentPage === 'dm') && (
          <div
            className="fixed inset-0 bg-transparent z-30 md:hidden"
            onClick={() => {
              setMobileSidebarOpen(false)
              setMobileServersOpen(false)
            }}
          />
        )}

        {/* Mobile: fixed overlay that slides over the chat area, toggled by the hamburger button.
            Desktop (md+): unchanged from before — pushes/slides inline based on currentPage. */}
        <div
          className={`fixed md:static top-0 bottom-[calc(58px_+_max(env(safe-area-inset-bottom)_-_14px,0px))] md:inset-y-0 ${mobileServersOpen ? 'left-[72px]' : 'left-0'} md:left-auto z-40 md:z-auto md:h-full overflow-hidden transition-all duration-300 ease-in-out flex-shrink-0 ${
            mobileSidebarOpen && currentPage === 'chat' ? 'w-[232px]' : 'w-0'
          } ${currentPage === 'chat' ? 'md:w-[236px]' : 'md:w-0'}`}
        >
          <div
            className={`w-[232px] md:w-[236px] h-full pl-2 pt-0 pb-2 md:pl-3 md:pt-3 md:pb-3 *:rounded-3xl transition-transform duration-300 ease-in-out ${
              mobileSidebarOpen && currentPage === 'chat' ? 'translate-x-0' : '-translate-x-full'
            } ${currentPage === 'chat' ? 'md:translate-x-0' : 'md:-translate-x-full'}`}
          >
            <ChannelSidebar
              selectedChannel={selectedChannel}
              setSelectedChannel={setSelectedChannel}
              selectedServer={selectedServer}
              onOpenServerSettings={() => setShowServerSettings(true)}
              onChannelPicked={() => { setMobileSidebarOpen(false); setMobileServersOpen(false) }}
              currentUserId={session.user.id}
            />
          </div>
        </div>

        {/* Same slide pattern, but for the DM sidebar — active when currentPage is 'dm' */}
        <div
          className={`fixed md:static top-0 bottom-[calc(58px_+_max(env(safe-area-inset-bottom)_-_14px,0px))] md:inset-y-0 ${mobileServersOpen ? 'left-[72px]' : 'left-0'} md:left-auto z-40 md:z-auto md:h-full overflow-hidden transition-all duration-300 ease-in-out flex-shrink-0 ${
            mobileSidebarOpen && currentPage === 'dm' ? 'w-[232px]' : 'w-0'
          } ${currentPage === 'dm' ? 'md:w-[236px]' : 'md:w-0'}`}
        >
          <div
              className={`w-[232px] md:w-[236px] h-full pl-2 pt-0 pb-2 md:pl-3 md:pt-3 md:pb-3 *:rounded-3xl transition-transform duration-300 ease-in-out ${
              currentPage === 'dm' ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            <DMSidebar
              currentUserId={session.user.id}
              selectedConversation={selectedConversation}
              onSelectConversation={(c) => {
                setSelectedConversation(c)
                setMobileSidebarOpen(false)
                setMobileServersOpen(false)
              }}
              onStartDM={handleStartDM}
            />
          </div>
        </div>
      <div className={`relative flex flex-col flex-1 min-w-0 ${['home', 'calendar', 'resources', 'ministry'].includes(currentPage) ? 'bg-transparent' : ['resources', 'ministry'].includes(currentPage) ? 'bg-gray-100' : 'bg-white'}`}>
          {/* ---- HEADER: page switcher (Chat/Prayer Wall/Calendar) + avatar button that opens the dashboard dropdown ---- */}
          <div className="h-[88px] pt-5 md:h-[65px] md:pt-0 bg-white border-b border-gray-200 md:border md:rounded-3xl md:mx-3 md:mt-3 md:-mb-8 md:z-20 md:shadow-sm px-2 md:px-4 flex justify-between items-center relative">
            <img
              src={connextLogo}
              alt="Connext"
              data-header-logo className="hidden md:block absolute left-1/2 -translate-x-1/2 h-15"
            />
            <HeaderFit>
  <div className="hidden md:block" data-fit-group>
    <PageNav currentPage={currentPage} setCurrentPage={setCurrentPage} showMinistry={showMinistry} />
  </div>
  {currentPage === 'dm' && (
    <span className="md:hidden font-heading font-semibold text-gray-900 truncate max-w-[9rem]">
      {selectedConversation?.is_group ? selectedConversation.displayName : (conversationOtherProfile?.display_name || 'Messages')}
    </span>
  )}
  {currentPage === 'chat' && selectedChannel && selectedServer && (
    <ChannelViewerCount channel={selectedChannel} server={selectedServer} />
  )}
  {currentPage === 'dm' && (
    <span className="hidden md:inline text-gray-400 text-sm">{selectedConversation?.is_group ? selectedConversation.displayName : (conversationOtherProfile?.display_name || '...')}</span>
  )}
          </HeaderFit>
            <div className="flex items-center gap-3">
              <NotificationBell currentUserId={session.user.id} />
            <button onClick={() => setShowDashboard(!showDashboard)} className="relative flex items-center gap-2">
              {profile?.avatar_url ? (
                <img src={profile.avatar_url} alt="Avatar" className="w-8 h-8 rounded-full object-cover" />
              ) : (
                <div className="w-8 h-8 rounded-full bg-gray-300" />
              )}
              <StatusDot status={getEffectiveStatus(session.user.id, profile?.status, onlineUserIds)} />
            </button>
            </div>

            {showDashboard && (
              <Dashboard
                profile={profile}
                session={session}
                onEditProfile={() => { setShowDashboard(false); setShowProfile(true) }}
                onLogout={() => { setShowDashboard(false); handleLogout() }}
                onClose={() => setShowDashboard(false)}
                onlineUserIds={onlineUserIds}
                onContactSupport={() => { setShowDashboard(false); setShowContactSupport(true) }}
                onVersionHistory={() => { setShowDashboard(false); setShowVersionHistory(true) }}
              />
            )}
          </div>

          {currentPage === 'chat' && selectedChannel && (
          <ChatView
            messages={messages}
            profilesMap={profilesMap}
            newMessage={newMessage}
            setNewMessage={setNewMessage}
            handleSendMessage={handleSendMessage}
            handleSendAttachment={handleSendAttachment}
            handleCreatePoll={handleCreatePoll}
            handleCreateChecklist={handleCreateChecklist}
            handleEditMessage={handleEditMessage}
            handleDeleteMessage={handleDeleteMessage}
            formatTime={formatTime}
            formatDateLabel={formatDateLabel}
            isNewDay={isNewDay}
            currentUserId={session.user.id}
            currentUserEmail={session.user.email}
            selectedChannelId={selectedChannel?.id}
            replyCounts={replyCounts}
            onOpenThread={setActiveThread}
            reactionsMap={reactionsMap}
            onToggleReaction={handleToggleReaction}
            canManageMessages={canManageMessages}
            serverMembers={serverMembers}
          />
          )}
          {currentPage === 'chat' && !selectedChannel && (
            <div className="flex-1 flex items-center justify-center bg-gray-100 text-gray-400 text-center px-6">
              <p className="text-lg font-medium">Add a channel to your new epic server!</p>
            </div>
          )}

          {currentPage === 'home' && (
            <HomePage
              bubblesOnly={homeBubblesMode} swipeDir={homeSwipeDir}
              selectedServer={selectedServer}
              session={session}
              isAdmin={profile?.is_admin || false}
              canEditPosts={canEditPosts}
              canDeletePosts={canDeletePosts}
            />
          )}
          {currentPage === 'ministry' && selectedServer && (
            <MinistryPage
              currentUserId={session.user.id}
              serverId={selectedServer.id}
              canManage={ministryCanManage}
              isLeader={ministryIsLeader}
              onChanged={ministry.refresh}
            />
          )}
          {currentPage === 'resources' && selectedServer && (
            <ResourcesPage server={selectedServer} currentUserId={session.user.id} />
          )}
          {currentPage === 'calendar' && (
            <CalendarPage selectedServer={selectedServer} isAdmin={canManageCalendar} />
          )}

          {currentPage === 'dm' && selectedConversation && (
            <DMChatView
              conversation={selectedConversation}
              currentUserId={session.user.id}
              currentUserEmail={session.user.email}
              otherProfile={conversationOtherProfile}
              onGroupChanged={(patch) => setSelectedConversation((c) => (c ? { ...c, ...patch } : c))}
              onLeftGroup={() => setSelectedConversation(null)}
              myProfile={profile}
            />
          )}
          {currentPage === 'dm' && !selectedConversation && (
            <div className="flex-1 flex items-center justify-center bg-gray-100 text-gray-400">
              Select a conversation or start a new one
            </div>
          )}

          {/* ---- PHONE BOTTOM BAR: Home / Chat / Calendar ---- */}
          <div
            className="md:hidden flex-shrink-0 bg-indigo-900 border-t border-indigo-800 flex items-stretch"
            style={{ paddingBottom: 'max(env(safe-area-inset-bottom) - 14px, 0px)' }}
          >
            {[
              {
                id: 'home',
                label: 'Home',
                icon: (
                  <>
                    <path d="M3 11l9-8 9 8" />
                    <path d="M5 10v10h5v-6h4v6h5V10" />
                  </>
                ),
              },
              {
                id: 'chat',
                label: 'Chat',
                icon: <path d="M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.5A8 8 0 1 1 21 12z" />,
              },
              {
                id: 'calendar',
                label: 'Calendar',
                icon: (
                  <>
                    <rect x="3" y="5" width="18" height="16" rx="2" />
                    <path d="M3 10h18M8 3v4M16 3v4" />
                  </>
                ),
              },
            {
                id: 'resources',
                label: 'Resources',
                icon: (
                  <>
                    <path d="M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2z" />
                    <path d="M8 3v18M12 8h4M12 12h4" />
                  </>
                ),
              },
            ...(showMinistry
                ? [
                    {
                      id: 'ministry',
                      label: 'Schedule',
                      icon: (
                        <>
                          <circle cx="9" cy="8" r="3" />
                          <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
                          <path d="M17 11a3 3 0 1 0 0-6M21 20c0-2.5-1.5-4.5-4-5" />
                        </>
                      ),
                    },
                  ]
                : []),
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setCurrentPage(tab.id)
                  setMobileSidebarOpen(false)
                  setMobileServersOpen(false)
                }}
                className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-2 ${
                  currentPage === tab.id ? 'text-white' : 'text-indigo-300'
                }`}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {tab.icon}
                </svg>
                <span className="text-[11px] font-medium">{tab.label}</span>
              </button>
            ))}
          </div>
        </div>

        {currentPage === 'chat' && activeThread && (
          <ThreadPanel
            serverMembers={serverMembers}
            parentMessage={activeThread}
            replies={threadReplies}
            profilesMap={profilesMap}
            onClose={() => setActiveThread(null)}
            onSendReply={handleSendReply}
            formatTime={formatTime}
            currentUserId={session.user.id}
            handleEditMessage={handleEditMessage}
            handleDeleteMessage={handleDeleteMessage}
            reactionsMap={reactionsMap}
            onToggleReaction={handleToggleReaction}
            canManageMessages={canManageMessages}
          />
        )}

        {showProfile && <Profile session={session} onClose={() => setShowProfile(false)} />}
        {showVersionHistory && <VersionHistory currentUserId={session.user.id} onClose={() => setShowVersionHistory(false)} />}
          
        {showContactSupport && (
          <ContactSupportModal
            session={session}
            senderName={profile?.display_name}
            onClose={() => setShowContactSupport(false)}
          />
        )}

        {showServerSettings && selectedServer && (
          <ServerSettings
            server={selectedServer}
            currentUserId={session.user.id}
            onClose={() => setShowServerSettings(false)}
            onThemeChanged={applyTheme}
            onTemplateCreated={(ch) => {
              setShowServerSettings(false)
              if (ch) setSelectedChannel(ch)
              setMobileSidebarOpen(false)
            }}
  
            onDeleteServer={handleDeleteServer}
            onLeaveServer={handleLeaveServer}
            onServerUpdated={(updates) => {
              setServers((current) => current.map((s) => (s.id === selectedServer.id ? { ...s, ...updates } : s)))
              setSelectedServer((prev) => ({ ...prev, ...updates }))
            }}
          />
        )}
      </div>
    )
  }

  // ================= LOGGED-OUT VIEW: login/signup form =================
  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-100">
      <form onSubmit={handleSubmit} className="bg-white p-8 rounded-lg shadow-md w-80">
        <h1 className="text-2xl font-bold mb-6 text-center">
          {isLogin ? 'Log In to Connext' : 'Join Connext'}
        </h1>
        <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full p-2 mb-4 border rounded" required />

        <div className="relative mb-4">
          <input
            type={showPassword ? 'text' : 'password'}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full p-2 pr-10 border rounded"
            required
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            tabIndex={-1}
          >
            {showPassword ? (
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        </div>

        {!isLogin && (
          <div className="relative mb-4">
            <input
              type={showPassword ? 'text' : 'password'}
              placeholder="Confirm Password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full p-2 pr-10 border rounded"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              tabIndex={-1}
            >
              {showPassword ? (
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              )}
            </button>
          </div>
        )}

        <button type="submit" className="w-full bg-blue-600 text-white p-2 rounded hover:bg-blue-600/90">
          {isLogin ? 'Log In' : 'Sign Up'}
        </button>
        {message && <p className="mt-4 text-sm text-center">{message}</p>}
        <p className="mt-4 text-sm text-center text-gray-500">
          {isLogin ? "Don't have an account? " : "Already have an account? "}
          <button type="button" onClick={() => { setIsLogin(!isLogin); setMessage('') }} className="text-blue-600 underline">
            {isLogin ? 'Sign Up' : 'Log In'}
          </button>
        </p>
      </form>
    </div>
  )
}
  export default App