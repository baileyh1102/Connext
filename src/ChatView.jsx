import { useState, useRef, useEffect } from 'react'
import ReactionPicker from './ReactionPicker'
import attachIcon from './assets/icons8-add-file-50.png'
import UserProfileCard from './UserProfileCard'
import { linkify } from './linkify'
import ImageLightbox from './ImageLightbox'
import GifPicker from './GifPicker'
import MessageMenu from './MessageMenu'
import PollCreator from './PollCreator'
import PollMessage from './PollMessage'
import ChecklistCreator from './ChecklistCreator'
import ChecklistMessage from './ChecklistMessage'
import ScheduleMessagePicker from './ScheduleMessagePicker'
import MentionAutocomplete from './MentionAutocomplete'
import { detectMentionQuery, insertMention, mentionify } from './mentions'
import ReactorList from './ReactorList'
const chatBg = '' // background picture turned off (the chat is plain white now)
import { useCatchUpCutoff } from './catchUp'
import VoiceRecorder from './VoiceRecorder'
import { useTyping, TypingIndicator } from './useTyping'
import VoiceMessage from './VoiceMessage'

// Renders a message's attachment according to its type — an image, a video/audio
// player, or a document link for PDFs. Images and videos open in a full-screen
// lightbox when clicked.
function Attachment({ url, type, name, onExpand }) {
  if (type === 'image' || type === 'gif') {
    return (
      <img
        src={url}
        alt={name}
        onClick={() => onExpand(url, type)}
        className="max-w-xs rounded mt-1 cursor-pointer hover:opacity-90 transition-opacity"
      />
    )
  }
  if (type === 'video') {
    return (
      <video
        src={url}
        controls
        onClick={() => onExpand(url, type)}
        className="max-w-xs rounded mt-1 cursor-pointer"
      />
    )
  }
  if (type === 'audio') {
    return name?.startsWith('voice_') ? <VoiceMessage url={url} name={name} /> : <audio src={url} controls className="mt-1" />
  }
  if (type === 'pdf') {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-2 bg-gray-100 hover:bg-gray-200 rounded p-2 mt-1 text-sm text-blue-600 w-fit"
      >
        📄 {name}
      </a>
    )
  }
  return null
}

// ChatView displays the message list for the currently selected channel,
// plus the input bar for sending new messages (text or file attachments).
// Editing a message populates this same input bar (Discord-style) instead
// of turning the message bubble itself into a textarea in place.
function ChatView({ messages, profilesMap, newMessage, setNewMessage, handleSendMessage, handleSendAttachment, handleCreatePoll, handleCreateChecklist, handleEditMessage, handleDeleteMessage, formatTime, formatDateLabel, isNewDay, currentUserId, currentUserEmail, selectedChannelId, replyCounts, onOpenThread, reactionsMap, onToggleReaction, canManageMessages, serverMembers = [] }) {
  const [actionMsg, setActionMsg] = useState(null)
  const [actionPos, setActionPos] = useState({ x: 0, y: 0 })
  const [reactionViewer, setReactionViewer] = useState(null) // { emoji, userIds } for the "who reacted" sheet
  const reactionTimer = useRef(null)
  const reactionLongPressed = useRef(false)
  const sheetOpenedAt = useRef(0) // message whose long-press menu is open
  const pressTimer = useRef(null)
  const pressStart = useRef(null)
  const [editingMessage, setEditingMessage] = useState(null) // the message object currently being edited, or null
  const bottomRef = useRef(null) // an invisible marker at the end of the message list we scroll to
  const scrollContainerRef = useRef(null) // the scrollable message list itself, used to measure scroll position
  const fileInputRef = useRef(null)
  const textareaRef = useRef(null)
  const prevMessageCountRef = useRef(messages.length) // tracks the last known count, to detect real additions vs. edits/deletes
  const lastChannelIdRef = useRef(selectedChannelId) // tracks which channel we were last viewing
  const pendingChannelScrollRef = useRef(true) // set true the moment we switch channels, cleared once we've scrolled for it
  const [pendingFile, setPendingFile] = useState(null) // a file selected but not yet sent
  const [previewUrl, setPreviewUrl] = useState(null) // an object URL for showing an image/video preview
  const [viewingProfile, setViewingProfile] = useState(null) // the profile object currently shown in the popup
  const [showActions, setShowActions] = useState(false) // whether the expandable "+" action row is open
  const [copiedId, setCopiedId] = useState(null) // id of the message whose "Copied!" tooltip is currently showing
  const [expandedAttachment, setExpandedAttachment] = useState(null) // { url, type } currently shown in the lightbox
  const [showGifPicker, setShowGifPicker] = useState(false)
  const [showPollCreator, setShowPollCreator] = useState(false)
  const [showChecklistCreator, setShowChecklistCreator] = useState(false)
  const [showSchedulePicker, setShowSchedulePicker] = useState(false)
  const [sending, setSending] = useState(false) // true while an attachment is uploading
  const sendingRef = useRef(false) // instant lock so extra taps in the same moment are ignored
  const catchUp = useCatchUpCutoff(selectedChannelId) // { cutoff, capturedAt } saved by the sidebar when the channel was opened
  const [dismissedKey, setDismissedKey] = useState(null)
  const catchUpKey = catchUp?.cutoff ? `${selectedChannelId}|${catchUp.cutoff}` : null
  const firstNewId = catchUpKey && dismissedKey !== catchUpKey
    ? messages.find((m) => m.user_id !== currentUserId && new Date(m.created_at) > new Date(catchUp.cutoff) && new Date(m.created_at).getTime() <= catchUp.capturedAt)?.id
    : null
  const dismissTimer = useRef(null)
  const handleChatScroll = (e) => {
    if (!firstNewId || dismissTimer.current) return
    const el = e.currentTarget
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 40) {
      const key = catchUpKey
      dismissTimer.current = setTimeout(() => { dismissTimer.current = null; setDismissedKey(key) }, 1200)
    }
  }
  // if the whole chat fits on screen there is nothing to scroll, so fade the line out on its own
  useEffect(() => {
    const el = scrollContainerRef.current
    if (!firstNewId || !el) return
    const t = setTimeout(() => {
      if (el.scrollHeight <= el.clientHeight + 4) setDismissedKey(catchUpKey)
    }, 1500)
    return () => clearTimeout(t)
  }, [firstNewId, catchUpKey])
  const [mentionQuery, setMentionQuery] = useState(null) // the partial name being typed after "@", or null
  const [openReactorList, setOpenReactorList] = useState(null) // { emoji, names, anchorPosition } for the right-clicked pill

  // Jumps straight to the bottom whenever you switch to a DIFFERENT channel —
  // the smart auto-scroll below only handles genuinely new messages arriving,
  // so opening a channel fresh needs this separate, unconditional scroll.
  // Step 1: the moment the selected channel changes, just flag that we owe
  // this channel a scroll-to-bottom once its real messages show up
  useEffect(() => {
    if (selectedChannelId !== lastChannelIdRef.current) {
      lastChannelIdRef.current = selectedChannelId
      pendingChannelScrollRef.current = true
    }
  }, [selectedChannelId])

  // Step 2: whenever messages actually change, if we're still owed a scroll
  // from a recent channel switch AND there's now something to scroll to,
  // do it and clear the flag — this naturally waits out whatever async
  // delay exists between "channel selected" and "its messages arrived"
  useEffect(() => {
    if (pendingChannelScrollRef.current && messages.length > 0) {
      pendingChannelScrollRef.current = false
      prevMessageCountRef.current = messages.length

      // Snap the container's scroll position straight to its max, on the
      // next two animation frames (double rAF gives layout an extra beat to
      // settle — e.g. attachment images finishing their intrinsic sizing —
      // before we measure scrollHeight) rather than relying on
      // scrollIntoView, which can under-scroll if layout shifts afterward.
      const scrollToBottom = () => {
        const container = scrollContainerRef.current
        if (container) {
          const line = document.getElementById('catch-up-line')
          if (line) line.scrollIntoView({ behavior: 'smooth', block: 'start' })
          else container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' })
        }
        window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
      }

      // Wait for everything (including any images/GIFs) to actually finish
      // rendering before scrolling, rather than racing it and correcting
      // afterward — a clean half-second pause, then one final scroll.
      setTimeout(scrollToBottom, 500)
    }
  }, [messages])

  // Smart auto-scroll: only scrolls down when a message is genuinely ADDED
  // (not edited or deleted — those don't change the message count), and only
  // if the user was already close to the bottom (roughly within 10 messages'
  // worth of scroll distance) — so scrolling up to read history isn't
  // interrupted by new messages arriving elsewhere in the channel.
  useEffect(() => {
    const previousCount = prevMessageCountRef.current
    const currentCount = messages.length
    prevMessageCountRef.current = currentCount

    const wasMessageAdded = currentCount > previousCount
    if (!wasMessageAdded) return // an edit or delete changes content/length differently — never auto-scroll for those

    const container = scrollContainerRef.current
    if (!container) return

    // Roughly estimate "10 messages" as a pixel distance (average bubble height ~70-80px)
    const NEAR_BOTTOM_THRESHOLD_PX = 800
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight
    const wasNearBottom = distanceFromBottom < NEAR_BOTTOM_THRESHOLD_PX

    if (wasNearBottom || messages[messages.length - 1]?.user_id === currentUserId) {
      // scrollIntoView on the marker just after the last message ensures the
      // newest message scrolls fully into view rather than being clipped at the edge
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' })
      setTimeout(() => container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' }), 350)
    }
  }, [messages])

  // Builds (and cleans up) a temporary local preview URL whenever a file is staged
  useEffect(() => {
    if (!pendingFile) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(pendingFile)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [pendingFile])

  // Populates the composer with the message's text and focuses it —
  // this is the entry point into "edit mode"
  const startEditing = (msg) => {
    setEditingMessage(msg)
    setNewMessage(msg.content)
    textareaRef.current?.focus()
  }

  const cancelEditing = () => {
    setEditingMessage(null)
    setNewMessage('')
  }


  const cancelReactionPress = () => clearTimeout(reactionTimer.current)
  const startReactionPress = (userIds, emoji) => {
    reactionLongPressed.current = false
    clearTimeout(reactionTimer.current)
    reactionTimer.current = setTimeout(() => {
      reactionLongPressed.current = true
      if (navigator.vibrate) navigator.vibrate(15)
      sheetOpenedAt.current = Date.now()
      setReactionViewer({ emoji, userIds })
    }, 450)
  }
  const endReactionPress = () => {
    clearTimeout(reactionTimer.current)
    // clear the flag shortly after, so a normal tap later still toggles the reaction
    setTimeout(() => { reactionLongPressed.current = false }, 400)
  }

  const openMenu = (msg, x, y) => {
    sheetOpenedAt.current = Date.now()
    setActionPos({ x, y })
    setActionMsg(msg)
  }

  const cancelPress = () => {
    clearTimeout(pressTimer.current)
    pressStart.current = null
  }
  const startPress = (e, msg) => {
    if (window.innerWidth >= 768) return
    const t = e.touches[0]
    pressStart.current = { x: t.clientX, y: t.clientY }
    clearTimeout(pressTimer.current)
    pressTimer.current = setTimeout(() => {
      if (navigator.vibrate) navigator.vibrate(15)
      sheetOpenedAt.current = Date.now()
      setActionMsg(msg)
    }, 450)
  }
  const movePress = (e) => {
    if (!pressStart.current) return
    const t = e.touches[0]
    if (Math.abs(t.clientX - pressStart.current.x) > 10 || Math.abs(t.clientY - pressStart.current.y) > 10) cancelPress()
  }

  const handleCopy = (id, content) => {
    navigator.clipboard.writeText(content)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 1500)
  }

  // A GIF is sent as an attachment, same as any image — Giphy's URL is just
  // used directly rather than uploading a file to our own storage
  const { names: typingNames, notifyTyping, stopTyping } = useTyping(selectedChannelId ? `ch-${selectedChannelId}` : null, currentUserId, profilesMap?.[currentUserId]?.display_name || 'Someone')

  useEffect(() => {
    if (newMessage && newMessage.trim()) notifyTyping()
    else stopTyping()
  }, [newMessage])

  const handleSendVoice = async (file) => {
    if (sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      await handleSendAttachment(file, '')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  const handleSendGif = async (gifUrl) => {
    setShowGifPicker(false)
    setShowActions(false)
    if (sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      await handleSendAttachment({ isGifUrl: true, url: gifUrl }, '')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  const handleFileChange = (e) => {
    const file = e.target.files[0]
    if (file) {
      setPendingFile(file)
    }
    e.target.value = '' // reset so selecting the same file again still triggers onChange
  }

  // Handles the composer's Send button / Enter key. Three cases:
  // 1. Editing an existing message -> save the edit, exit edit mode
  // 2. A file is staged -> upload + send it (with any typed caption)
  // 3. Otherwise -> send a plain text message
    const handleFormSubmit = async (e) => {
    e.preventDefault()
    if (sendingRef.current) return // already sending something, ignore extra taps/Enter

    if (editingMessage) {
      if (newMessage.trim()) {
        handleEditMessage(editingMessage.id, newMessage.trim())
      }
      setEditingMessage(null)
      setNewMessage('')
      return
    }

    if (pendingFile) {
      sendingRef.current = true
      setSending(true)
      try {
        await handleSendAttachment(pendingFile, newMessage.trim())
        setPendingFile(null)
        setNewMessage('')
      } finally {
        sendingRef.current = false
        setSending(false)
      }
    } else {
      handleSendMessage(e)
    }
  }

  // Enter alone submits (send or save-edit); Shift+Enter inserts a newline;
  // Escape exits edit mode without saving
  const handleInputKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && mentionQuery === null) {
      e.preventDefault()
      handleFormSubmit(e)
    }
    if (e.key === 'Escape') {
      if (mentionQuery !== null) setMentionQuery(null)
      else if (editingMessage) cancelEditing()
    }
  }

  const handleInputChange = (e) => {
    const value = e.target.value
    setNewMessage(value)
    setMentionQuery(detectMentionQuery(value, e.target.selectionStart))
  }

  const handleSelectMention = (displayName) => {
    const cursorPos = textareaRef.current.selectionStart
    const { newText, newCursorPos } = insertMention(newMessage, cursorPos, displayName)
    setNewMessage(newText)
    setMentionQuery(null)
    // Restore focus + cursor position after React re-renders the textarea
    requestAnimationFrame(() => {
      textareaRef.current.focus()
      textareaRef.current.setSelectionRange(newCursorPos, newCursorPos)
    })
  }

  // Groups a message's raw reaction rows into { emoji: { count, reactedByMe } }
  // so we can render one pill per distinct emoji instead of one per reaction row
  const getGroupedReactions = (messageId) => {
    const reactions = reactionsMap[messageId] || []
    const grouped = {}
    reactions.forEach((r) => {
      if (!grouped[r.emoji]) grouped[r.emoji] = { count: 0, reactedByMe: false, userIds: [] }
      grouped[r.emoji].count += 1
      grouped[r.emoji].userIds.push(r.user_id)
      if (r.user_id === currentUserId) grouped[r.emoji].reactedByMe = true
    })
    return grouped
  }

  // Turns a list of user ids into a readable "Alex, Jordan, and 3 others" string,
  // using names from profilesMap where we have them
  const getReactorNames = (userIds) => {
    const names = userIds.map((id) =>
      id === currentUserId ? 'You' : (profilesMap[id]?.display_name || 'Someone')
    )
    if (names.length <= 3) return names.join(', ')
    return `${names.slice(0, 3).join(', ')}, and ${names.length - 3} more`
  }

  return (
    <div
      className="flex flex-col flex-1 min-h-0 min-w-0 w-full overflow-x-hidden bg-white"
      style={{
        backgroundImage: `url(${chatBg})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    > 
      {/* ---- CHAT MESSAGE LIST ---- */}
            <div
        ref={scrollContainerRef}
        onScroll={handleChatScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden touch-pan-y px-4 pt-4 md:pt-12 pb-14 space-y-3"
        style={{
          backgroundImage: `url(${chatBg})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
        }}
      >
        {messages.map((msg, index) => {
          const senderProfile = profilesMap[msg.user_id]
          const showDateStamp = isNewDay(msg.created_at, messages[index - 1]?.created_at)
          const isOwnMessage = msg.user_id === currentUserId
          const isBeingEdited = editingMessage?.id === msg.id
          const groupedReactions = getGroupedReactions(msg.id)

          return (
            <div key={msg.id}>
              {msg.id === firstNewId && (
                <div id="catch-up-line" className="flex items-center my-3 scroll-mt-4">
                  <div className="flex-1 h-[2px] bg-red-500" />
                  <span className="ml-2 text-[10px] font-bold tracking-wide text-white bg-red-500 rounded px-1.5 py-0.5">NEW</span>
                </div>
              )}
              {showDateStamp && (
                <div className="flex justify-center my-4">
                  <span className="text-xs bg-gray-200 text-gray-600 px-3 py-1 rounded-full">
                    {formatDateLabel(msg.created_at)}
                  </span>
                </div>
              )}
              <div
                className="flex items-start gap-3 max-md:select-none"
                style={{ WebkitTouchCallout: 'none' }}
                onTouchStart={(e) => startPress(e, msg)}
                onTouchMove={movePress}
                onTouchEnd={cancelPress}
                onTouchCancel={cancelPress}
                onContextMenu={(e) => {
                  if (e.nativeEvent.defaultPrevented) return // a reaction chip already handled this right-click
                  e.preventDefault()
                  openMenu(msg, e.clientX, e.clientY)
                }}
              >
                <button onClick={() => setViewingProfile({ profile: senderProfile, email: msg.user_email })} className="flex-shrink-0">
                  {senderProfile?.avatar_url ? (
                    <img src={senderProfile.avatar_url} alt="Avatar" className="w-9 h-9 rounded-full object-cover" />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-gray-300" />
                  )}
                </button>
                <div className="max-w-md flex-1">
                  <div className="flex items-baseline gap-2">
                    <button
                      onClick={() => setViewingProfile({ profile: senderProfile, email: msg.user_email })}
                      className="text-sm font-semibold hover:underline"
                    >
                      {senderProfile?.display_name || msg.user_email}
                    </button>
                    <span className="text-xs text-gray-400">{formatTime(msg.created_at)}</span>
                    {msg.edited && <span className="text-xs text-gray-400">(edited)</span>}
                    {isBeingEdited && <span className="text-xs text-blue-500">(editing...)</span>}
                  </div>

                  <div className="flex flex-col items-start mt-1">
                    <div className="relative inline-block group">
                      {msg.content && (
                        <div className={`bg-gray-100 p-2 rounded ${isBeingEdited ? 'ring-2 ring-blue-400' : ''}`}>
                          <span className="whitespace-pre-wrap">
                            {mentionify(msg.content, serverMembers).map((part, i) =>
                              typeof part === 'string' ? <span key={i}>{linkify(part)}</span> : part
                            )}
                          </span>
                        </div>
                      )}
                      {msg.attachment_url && (
                        <Attachment
                          url={msg.attachment_url}
                          type={msg.attachment_type}
                          name={msg.attachment_name}
                          onExpand={(url, type) => setExpandedAttachment({ url, type })}
                        />
                      )}

                       <PollMessage messageId={msg.id} currentUserId={currentUserId} />
                       <ChecklistMessage messageId={msg.id} currentUserId={currentUserId} profilesMap={profilesMap} />

                      {/* ---- HOVER ACTIONS: React / Reply / Edit / Delete — positioned to the RIGHT of the bubble ---- */}
                      <div className="hidden">
                        <ReactionPicker onSelect={(emoji) => onToggleReaction(msg.id, emoji)} />
                        <button
                          onClick={() => onOpenThread(msg)}
                          className="text-gray-400 hover:text-gray-600"
                          title="Reply"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="9 14 4 9 9 4" />
                            <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
                          </svg>
                        </button>
                        <div className="relative">
                          <button
                            onClick={() => handleCopy(msg.id, msg.content)}
                            className="text-gray-400 hover:text-gray-600"
                            title="Copy"
                          >
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="15"
                              height="15"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="translate-y-0.5"
                            >
                              <rect x="9" y="9" width="13" height="13" rx="2" />
                              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                            </svg>
                          </button>
                          {copiedId === msg.id && (
                            <span className="absolute -top-7 left-1/2 -translate-x-1/2 bg-gray-900 text-white text-xs px-2 py-1 rounded whitespace-nowrap">
                              Copied!
                            </span>
                          )}
                        </div>
                        {(isOwnMessage || canManageMessages) && (
                          <>
                            <button
                              onClick={() => startEditing(msg)}
                              className="text-gray-400 hover:text-gray-600"
                              title="Edit"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                              </svg>
                            </button>
                            <button
                              onClick={() => {
                                if (window.confirm('Delete this message?')) {
                                  handleDeleteMessage(msg.id)
                                }
                              }}
                              className="text-red-400 hover:text-red-600"
                              title="Delete"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                <line x1="10" y1="11" x2="10" y2="17" />
                                <line x1="14" y1="11" x2="14" y2="17" />
                              </svg>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {Object.keys(groupedReactions).length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {Object.entries(groupedReactions).map(([emoji, { count, reactedByMe, userIds }]) => (
                          <button
                            key={emoji}
                            onClick={() => {
                              if (reactionLongPressed.current) { reactionLongPressed.current = false; return }
                              onToggleReaction(msg.id, emoji)
                            }}
                            onTouchStart={(e) => { e.stopPropagation(); startReactionPress(userIds, emoji) }}
                            onTouchMove={cancelReactionPress}
                            onTouchEnd={endReactionPress}
                            onTouchCancel={endReactionPress}
                            onContextMenu={(e) => {
                              e.preventDefault()
                              setOpenReactorList({
                                emoji,
                                names: userIds.map((id) => (id === currentUserId ? 'You' : (profilesMap[id]?.display_name || 'Someone'))),
                                anchorPosition: { x: e.clientX, y: e.clientY },
                              })
                            }}
                            title={getReactorNames(userIds)}
                            className={`text-xs px-2 py-0.5 rounded-full border flex items-center gap-1 ${
                              reactedByMe
                                ? 'bg-blue-100 border-blue-400 text-blue-700'
                                : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'
                            }`}
                          >
                            <span>{emoji}</span>
                            <span>{count}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {replyCounts[msg.id] > 0 && (
                      <button
                        onClick={() => onOpenThread(msg)}
                        className="text-xs text-blue-600 hover:underline mt-1"
                      >
                        {replyCounts[msg.id]} {replyCounts[msg.id] === 1 ? 'reply' : 'replies'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      {openReactorList && (
        <ReactorList
          emoji={openReactorList.emoji}
          names={openReactorList.names}
          anchorPosition={openReactorList.anchorPosition}
          onClose={() => setOpenReactorList(null)}
        />
      )}

      {viewingProfile && (
        <UserProfileCard
          profile={viewingProfile.profile}
          email={viewingProfile.email}
          onClose={() => setViewingProfile(null)}
        />
      )}

      
      {expandedAttachment && (
        <ImageLightbox
          url={expandedAttachment.url}
          type={expandedAttachment.type}
          onClose={() => setExpandedAttachment(null)}
        />
      )}

      {/* ---- MESSAGE INPUT BAR ---- */}
      <div className="bg-transparent relative -mt-[26px]">
        {/* ---- Who reacted ---- */}
        {reactionViewer && (
          <div className="fixed inset-0 z-50 md:hidden" onClick={() => { if (Date.now() - sheetOpenedAt.current < 500) return; setActionMsg(null); setReactionViewer(null) }}>
            <div className="absolute inset-0 bg-black/40" />
            <div
              className="absolute bottom-0 left-0 right-0 bg-white rounded-t-2xl p-4 pb-[max(env(safe-area-inset-bottom),16px)] shadow-2xl max-h-[60vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mx-auto w-10 h-1 bg-gray-300 rounded-full mb-3" />
              <h3 className="text-base font-semibold mb-3">
                <span className="text-2xl mr-2">{reactionViewer.emoji}</span>
                {reactionViewer.userIds.length} {reactionViewer.userIds.length === 1 ? 'reaction' : 'reactions'}
              </h3>
              <ul className="space-y-2">
                {reactionViewer.userIds.map((uid) => {
                  const p = profilesMap[uid]
                  return (
                    <li key={uid} className="flex items-center gap-3">
                      {p?.avatar_url ? (
                        <img src={p.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-gray-300" />
                      )}
                      <span className="text-sm">
                        {p?.display_name || 'Member'}{uid === currentUserId ? ' (you)' : ''}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
        )}

        {/* ---- Message menu (right-click on computer, long-press on phone) ---- */}
        {actionMsg && (
          <MessageMenu
            x={actionPos.x}
            y={actionPos.y}
            openedAt={sheetOpenedAt.current}
            preview={actionMsg.content}
            onClose={() => setActionMsg(null)}
            onReact={(emoji) => onToggleReaction(actionMsg.id, emoji)}
            onReply={() => onOpenThread(actionMsg)}
            onCopy={actionMsg.content ? () => handleCopy(actionMsg.id, actionMsg.content) : undefined}
            onEdit={actionMsg.user_id === currentUserId && actionMsg.content ? () => startEditing(actionMsg) : undefined}
            onDelete={
              actionMsg.user_id === currentUserId || canManageMessages
                ? () => { if (window.confirm('Delete this message?')) handleDeleteMessage(actionMsg.id) }
                : undefined
            }
          />
        )}

        {/* ---- EDITING INDICATOR ---- */}
        {editingMessage && (
          <div className="px-4 pt-3 flex items-center justify-between text-sm text-blue-600 bg-blue-50">
            <span>Editing message</span>
            <button onClick={cancelEditing} className="text-blue-400 hover:text-blue-600" title="Cancel edit">
              ✕
            </button>
          </div>
        )}

        {/* ---- STAGED FILE PREVIEW (shown above the input row once a file is selected) ---- */}
        {pendingFile && (
          <div className="px-4 pt-3 flex items-center gap-2">
            <div className={`relative bg-gray-100 rounded-lg p-2 flex items-center gap-2 w-fit ${sending ? 'opacity-60' : ''}`}>
              {pendingFile.type.startsWith('image/') ? (
                <img src={previewUrl} alt={pendingFile.name} className="w-12 h-12 object-cover rounded" />
              ) : pendingFile.type.startsWith('video/') ? (
                <video src={previewUrl} className="w-12 h-12 object-cover rounded" />
              ) : (
                <div className="w-12 h-12 flex items-center justify-center bg-gray-200 rounded text-xl">
                  {pendingFile.type.startsWith('audio/') ? '🎵' : '📄'}
                </div>
              )}
              <span className="text-sm text-gray-600 max-w-[10rem] truncate">{pendingFile.name}</span>
              {sending && (
                <span className="flex items-center gap-1 text-xs text-blue-600">
                  <span className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                  Sending…
                </span>
              )}
              <button
                onClick={() => { if (!sending) setPendingFile(null) }}
                className="text-gray-400 hover:text-red-500 text-sm ml-1"
                title="Remove"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        <TypingIndicator names={typingNames} />
        <form onSubmit={handleFormSubmit} className="pl-2 pr-2 md:pl-3 md:pr-6 pb-3 md:pb-4 pt-1">
        <div className="flex gap-2 items-end rounded-2xl bg-gray-200 px-3 py-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.png,.mp4,.mp3,.wav"
            onChange={handleFileChange}
            className="hidden"
          />

          {/* ---- EXPANDABLE ACTIONS: a plus-in-circle that rotates into an X, revealing more buttons.
               Wrapped in "relative" so every popover below anchors to THIS one stable spot, rather
               than trying to align under whichever icon was clicked (not possible once popovers
               must render outside the sliding row's clipping container). ---- */}
          <div className="relative">
          <button
            type="button"
            onClick={() => setShowActions(!showActions)}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-gray-300 text-gray-600 hover:bg-gray-400/70 hover:text-gray-800 transition-colors flex-shrink-0"
            title={showActions ? 'Close' : 'More options'}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`transition-transform duration-200 ${showActions ? 'rotate-45' : 'rotate-0'}`}
            >
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>

          {showGifPicker && (
            <GifPicker onSelect={handleSendGif} onClose={() => setShowGifPicker(false)} />
          )}
          {showPollCreator && (
            <PollCreator
              onCreate={(pollData) => {
                handleCreatePoll(pollData)
                setShowPollCreator(false)
                setShowActions(false)
              }}
              onClose={() => setShowPollCreator(false)}
            />
          )}
          {showChecklistCreator && (
            <ChecklistCreator
              onCreate={(checklistData) => {
                handleCreateChecklist(checklistData)
                setShowChecklistCreator(false)
                setShowActions(false)
              }}
              onClose={() => setShowChecklistCreator(false)}
            />
          )}
          {showSchedulePicker && (
            <ScheduleMessagePicker
              messageText={newMessage}
              channelId={selectedChannelId}
              currentUserId={currentUserId}
              currentUserEmail={currentUserEmail}
              onScheduled={() => {
                setNewMessage('')
                setShowActions(false)
              }}
              onClose={() => setShowSchedulePicker(false)}
            />
          )}
          </div>

          <div
            className={`flex items-center gap-2 overflow-hidden transition-all duration-300 ease-in-out ${
              showActions ? 'max-w-[240px] opacity-100' : 'max-w-0 opacity-0'
            }`}
          >
              <button
                type="button"
                onClick={() => {
                  fileInputRef.current.click()
                  setShowActions(false)
                }}
                className="mb-1 opacity-60 hover:opacity-100 transition-opacity flex-shrink-0"
                title="Attach a file"
              >
                <img src={attachIcon} alt="Attach file" className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={() => setShowGifPicker(!showGifPicker)}
                className="mb-1 text-xs font-bold border border-gray-300 rounded px-1.5 py-1 text-gray-500 hover:border-gray-400 hover:text-gray-700 transition-colors flex-shrink-0"
                title="Send a GIF"
              >
                GIF
              </button>
              <button
                type="button"
                onClick={() => setShowPollCreator(!showPollCreator)}
                className="mb-1 text-gray-500 hover:text-gray-700 transition-colors flex-shrink-0"
                title="Create a poll"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="20" x2="18" y2="10" />
                  <line x1="12" y1="20" x2="12" y2="4" />
                  <line x1="6" y1="20" x2="6" y2="14" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setShowChecklistCreator(!showChecklistCreator)}
                className="mb-1 text-gray-500 hover:text-gray-700 transition-colors flex-shrink-0"
                title="Create a checklist"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 11l3 3L22 4" />
                  <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setShowSchedulePicker(!showSchedulePicker)}
                className="mb-1 text-gray-500 hover:text-gray-700 transition-colors flex-shrink-0"
                title="Schedule a message"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
              </button>
                   </div>

          <VoiceRecorder
            onSend={handleSendVoice}
            hidden={!!newMessage.trim() || !!pendingFile || !!editingMessage}
            busy={sending}
            className="order-last"
          />
          <div className="relative flex-1">
            {mentionQuery !== null && (
              <MentionAutocomplete members={serverMembers} query={mentionQuery} onSelect={handleSelectMention} />
            )}
            <textarea
              ref={textareaRef}
              value={newMessage}
              onChange={handleInputChange}
              onKeyDown={handleInputKeyDown}
              placeholder={pendingFile ? 'Add a caption...' : 'Type a message...'}
              rows={Math.min(newMessage.split('\n').length, 6)}
              className="block w-full bg-transparent border-0 outline-none focus:outline-none focus:ring-0 rounded px-1 py-1 text-base resize-none placeholder-gray-500"
            />
          </div>
          <button
            type="submit"
            aria-label="Send"
            disabled={sending}
            className={`md:hidden flex-shrink-0 w-8 h-8 rounded-full bg-blue-600 text-white items-center justify-center ${
              newMessage.trim() || pendingFile ? 'flex' : 'hidden'
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="19" x2="12" y2="5" />
              <polyline points="5 12 12 5 19 12" />
            </svg>
            </button>
        </div>
        </form>
      </div>
    </div>
  )
}

export default ChatView