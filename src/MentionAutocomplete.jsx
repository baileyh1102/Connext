// MentionAutocomplete shows a small dropdown of matching members while
// someone is typing "@partial-name" in a composer. Positioned to open
// upward from the textarea, same as the other composer popovers.
// "@channel" is always offered at the top when it matches what's typed.
function MentionAutocomplete({ members, query, onSelect }) {
  const q = query.toLowerCase()
  const filtered = members
    .filter((m) => m.display_name?.toLowerCase().includes(q))
    .slice(0, 6)
  const showChannel = 'channel'.startsWith(q)

  if (filtered.length === 0 && !showChannel) return null

  return (
    <div className="absolute bottom-full mb-1 left-0 bg-white border rounded-lg shadow-lg w-56 max-h-48 overflow-y-auto z-30">
      {showChannel && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault()
            onSelect('channel')
          }}
          className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-gray-50 border-b border-gray-100"
        >
          <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold shrink-0">@</div>
          <div className="min-w-0">
            <span className="text-sm font-medium block">channel</span>
            <span className="text-xs text-gray-500 block truncate">Notify everyone here</span>
          </div>
        </button>
      )}
      {filtered.map((m) => (
        <button
          key={m.user_id}
          type="button"
          onMouseDown={(e) => {
            e.preventDefault() // keep focus in the textarea instead of the button
            onSelect(m.display_name)
          }}
          className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-gray-50"
        >
          {m.avatar_url ? (
            <img src={m.avatar_url} alt="" className="w-6 h-6 rounded-full object-cover" />
          ) : (
            <div className="w-6 h-6 rounded-full bg-gray-300" />
          )}
          <span className="text-sm truncate">{m.display_name}</span>
        </button>
      ))}
    </div>
  )
}

export default MentionAutocomplete