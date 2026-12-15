import phoneBg from './assets/phone-mascot-background.png'
import { useState, useEffect } from 'react'
import { supabase } from './supabaseClient'
import { linkify } from './linkify'
import pageBg from './assets/mascot_stock_image.png'

const DEFAULT_SECTIONS = ['Rules', 'Group Info', 'Forms']
const MAX_FILE_MB = 25

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function typeLabel(type) {
  if (type === 'image') return 'Image'
  if (type === 'pdf') return 'PDF'
  if (type === 'file') return 'File'
  return 'Written info'
}

const KIND_STYLES = {
  text: 'bg-blue-50 text-blue-600',
  pdf: 'bg-red-50 text-red-600',
  image: 'bg-emerald-50 text-emerald-600',
  file: 'bg-amber-50 text-amber-600',
}

function KindIcon({ kind, className = 'w-6 h-6' }) {
  const common = {
    className,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }
  if (kind === 'image') {
    return (
      <svg {...common}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <circle cx="9" cy="10" r="1.5" />
        <path d="M21 16l-5-5-9 9" />
      </svg>
    )
  }
  if (kind === 'file') {
    return (
      <svg {...common}>
        <path d="M21 11.5l-8.5 8.5a5 5 0 0 1-7-7L14 4.5a3.5 3.5 0 0 1 5 5l-8.6 8.6a2 2 0 0 1-3-3L15 7" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h6" />
    </svg>
  )
}

function ResourceEditor({ server, currentUserId, item, sections, onSaved, onCancel }) {
  const [title, setTitle] = useState(item?.title || '')
  const [section, setSection] = useState(item?.section || '')
  const [body, setBody] = useState(item?.body || '')
  const [file, setFile] = useState(null)
  const [removeFile, setRemoveFile] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const allSections = [...new Set([...DEFAULT_SECTIONS, ...sections])]

  const handleSave = async (e) => {
    e.preventDefault()
    if (saving) return
    setError('')

    if (!title.trim()) return setError('Give it a title.')
    const keepsFile = item?.file_url && !removeFile && !file
    if (!body.trim() && !file && !keepsFile) return setError('Add some text, a file, or both.')
    if (file && file.size > MAX_FILE_MB * 1024 * 1024) return setError(`That file is over ${MAX_FILE_MB} MB.`)

    setSaving(true)
    let fileFields = {
      file_url: item?.file_url ?? null,
      file_path: item?.file_path ?? null,
      file_name: item?.file_name ?? null,
      file_type: item?.file_type ?? null,
    }

    // remove the old file if it is being replaced or removed
    if ((removeFile || file) && item?.file_path) {
      await supabase.storage.from('resources').remove([item.file_path])
      fileFields = { file_url: null, file_path: null, file_name: null, file_type: null }
    }

    if (file) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
      const path = `${server.id}/${Date.now()}-${safeName}`
      const { error: upErr } = await supabase.storage.from('resources').upload(path, file)
      if (upErr) {
        setError(`Upload failed: ${upErr.message}`)
        setSaving(false)
        return
      }
      const { data: pub } = supabase.storage.from('resources').getPublicUrl(path)
      fileFields = {
        file_url: pub.publicUrl,
        file_path: path,
        file_name: file.name,
        file_type: file.type.startsWith('image/') ? 'image' : file.type === 'application/pdf' ? 'pdf' : 'file',
      }
    }

    const payload = {
      title: title.trim(),
      section: section.trim() || 'General',
      body: body.trim() || null,
      ...fileFields,
      updated_at: new Date().toISOString(),
    }

    const query = item
      ? supabase.from('resources').update(payload).eq('id', item.id)
      : supabase.from('resources').insert({ ...payload, server_id: server.id, created_by: currentUserId })
    const { data, error: saveErr } = await query.select().single()

    if (saveErr || !data) {
      setError(saveErr?.message || "Couldn't save. You may not have permission.")
      setSaving(false)
      return
    }
    setSaving(false)
    onSaved(data)
  }

  return (
    <form onSubmit={handleSave} className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 md:p-6 space-y-5">
      <button type="button" onClick={onCancel} className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline">
        <span aria-hidden>←</span> Cancel and go back
      </button>

      <div>
        <h2 className="text-xl font-bold text-gray-900">{item ? 'Edit this resource' : 'Add a resource'}</h2>
        <p className="text-sm text-gray-500 mt-1">
          Write something, attach a file, or both. Everyone in your group will be able to read it.
        </p>
      </div>

      <div>
        <label className="block text-sm font-semibold text-gray-800 mb-1">1. What is it called?</label>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full p-3 border border-gray-300 rounded-xl text-base"
          placeholder="e.g. Welcome Team Guidelines"
        />
      </div>

      <div>
        <label className="block text-sm font-semibold text-gray-800 mb-1">2. Which section does it go in?</label>
        <p className="text-xs text-gray-500 mb-2">Sections are like folders. Tap one, or type a new name.</p>
        <div className="flex flex-wrap gap-2 mb-2">
          {allSections.map((s) => (
            <button
              type="button"
              key={s}
              onClick={() => setSection(s)}
              className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${
                section.trim() === s
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <input
          value={section}
          onChange={(e) => setSection(e.target.value)}
          className="w-full p-3 border border-gray-300 rounded-xl text-base"
          placeholder="Or type a new section name"
        />
      </div>

      <div>
        <label className="block text-sm font-semibold text-gray-800 mb-1">3. Write it here (optional if you attach a file)</label>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={8}
          className="w-full p-3 border border-gray-300 rounded-xl text-base resize-y"
          placeholder="Write the rules, info, or instructions here..."
        />
      </div>

      <div>
        <label className="block text-sm font-semibold text-gray-800 mb-1">4. Attach a file (optional)</label>
        {item?.file_url && !removeFile && !file && (
          <div className="flex items-center justify-between text-sm bg-gray-100 rounded-xl p-3 mb-2">
            <span className="truncate">{item.file_name}</span>
            <button type="button" onClick={() => setRemoveFile(true)} className="text-red-500 hover:text-red-600 ml-3 shrink-0 font-medium">
              Remove file
            </button>
          </div>
        )}
        <input
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.txt"
          onChange={(e) => setFile(e.target.files[0] || null)}
          className="block w-full text-sm text-gray-500 file:mr-3 file:px-4 file:py-2.5 file:rounded-lg file:border-0 file:bg-blue-600 file:text-white file:text-sm file:font-medium file:cursor-pointer hover:file:bg-blue-700"
        />
        <p className="text-xs text-gray-500 mt-2">
          PDF, image, Word or text file, up to {MAX_FILE_MB} MB. Choosing a new file replaces the old one.
        </p>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-3">{error}</p>}

      <button
        type="submit"
        disabled={saving}
        className="w-full md:w-auto bg-blue-600 text-white font-medium px-6 py-3 rounded-xl hover:bg-blue-700 disabled:opacity-50"
      >
        {saving ? 'Saving...' : 'Save resource'}
      </button>
    </form>
  )
}

function ResourceDetail({ item, canManage, onBack, onEdit, onDelete }) {
  const kind = item.file_url ? item.file_type || 'file' : 'text'
  return (
    <div>
      <button onClick={onBack} className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline mb-4">
        <span aria-hidden>←</span> Back to all resources
      </button>

      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 md:p-6">
        <div className="flex items-start gap-4 mb-4">
          <div className={`shrink-0 w-12 h-12 rounded-xl flex items-center justify-center ${KIND_STYLES[kind] || KIND_STYLES.text}`}>
            <KindIcon kind={kind} />
          </div>
          <div className="min-w-0">
            <span className="inline-block text-xs font-semibold text-blue-700 bg-blue-50 rounded-full px-2.5 py-0.5 mb-1">{item.section}</span>
            <h2 className="text-xl font-bold text-gray-900 break-words">{item.title}</h2>
            <p className="text-xs text-gray-500 mt-1">Last updated {formatDate(item.updated_at)}</p>
          </div>
        </div>

        {item.body && (
          <div className="bg-gray-50 rounded-xl border border-gray-200 p-4 mb-4 whitespace-pre-wrap text-[15px] leading-relaxed break-words text-gray-900">
            {linkify(item.body)}
          </div>
        )}

        {item.file_url && item.file_type === 'image' && (
          <img src={item.file_url} alt={item.file_name} className="max-w-full rounded-xl border border-gray-200 mb-4" />
        )}

        {item.file_url && (
          <div className="mb-2">
            <a
              href={item.file_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full md:w-auto md:inline-flex bg-blue-600 text-white font-medium rounded-xl px-5 py-3 hover:bg-blue-700"
            >
              <KindIcon kind={kind} className="w-5 h-5" />
              <span className="truncate">Open {item.file_name}</span>
            </a>
            <p className="text-xs text-gray-500 mt-2">Opens in a new tab. You can save it to your phone or computer from there.</p>
          </div>
        )}

        {canManage && (
          <div className="pt-4 mt-4 border-t border-gray-200">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Leader tools</p>
            <div className="flex gap-3">
              <button onClick={onEdit} className="text-sm font-medium bg-gray-100 hover:bg-gray-200 px-4 py-2 rounded-lg">
                Edit this resource
              </button>
              <button onClick={onDelete} className="text-sm font-medium text-red-600 hover:bg-red-50 px-4 py-2 rounded-lg">
                Delete
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function ResourceCard({ r, onOpen }) {
  const kind = r.file_url ? r.file_type || 'file' : 'text'
  const preview = r.body ? r.body.replace(/\s+/g, ' ').slice(0, 110) : r.file_name
  return (
    <button
      onClick={onOpen}
      className="group w-full text-left bg-white rounded-2xl border border-gray-200 shadow-sm p-4 flex gap-3 items-start hover:shadow-md hover:border-blue-300 transition"
    >
      <div className={`shrink-0 w-12 h-12 rounded-xl flex items-center justify-center ${KIND_STYLES[kind] || KIND_STYLES.text}`}>
        <KindIcon kind={kind} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-gray-900 leading-snug break-words">{r.title}</p>
        {preview && <p className="text-sm text-gray-500 mt-0.5 line-clamp-2 break-words">{preview}</p>}
        <div className="flex items-center justify-between mt-2 gap-2">
          <p className="text-xs text-gray-400 truncate">
            {typeLabel(r.file_url ? r.file_type || 'file' : null)}
            {r.file_url && r.body ? ' + written info' : ''} · {formatDate(r.updated_at)}
          </p>
          <span className="text-sm font-medium text-blue-600 shrink-0 group-hover:underline">Open ›</span>
        </div>
      </div>
    </button>
  )
}

function ResourcesPage({ server, currentUserId }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [canManage, setCanManage] = useState(false)
  const [openId, setOpenId] = useState(null)
  const [editing, setEditing] = useState(null) // null | 'new' | an item
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (!server) return
    setLoading(true)
    setOpenId(null)
    setEditing(null)
    setQuery('')
    const load = async () => {
      const { data } = await supabase
        .from('resources')
        .select('*')
        .eq('server_id', server.id)
        .order('created_at', { ascending: false })
      setItems(data || [])
      setLoading(false)
    }
    load()
    supabase.rpc('can_manage_resources', { p_server_id: server.id }).then(({ data }) => setCanManage(!!data))
  }, [server?.id])

  const handleSaved = (saved) => {
    setItems((current) => {
      const exists = current.some((r) => r.id === saved.id)
      return exists ? current.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...current]
    })
    setEditing(null)
    setOpenId(saved.id)
  }

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete "${item.title}"? This cannot be undone.`)) return
    if (item.file_path) await supabase.storage.from('resources').remove([item.file_path])
    const { data } = await supabase.from('resources').delete().eq('id', item.id).select()
    if (data && data.length > 0) {
      setItems((current) => current.filter((r) => r.id !== item.id))
      setOpenId(null)
    } else {
      window.alert("Couldn't delete this. You may not have permission.")
    }
  }

  const sections = [...new Set(items.map((r) => r.section))]
  const q = query.trim().toLowerCase()
  const visible = q
    ? items.filter((r) => [r.title, r.section, r.body, r.file_name].some((v) => v && v.toLowerCase().includes(q)))
    : items
  const visibleSections = [...new Set(visible.map((r) => r.section))]
  const orderedSections = [
    ...DEFAULT_SECTIONS.filter((s) => visibleSections.includes(s)),
    ...visibleSections.filter((s) => !DEFAULT_SECTIONS.includes(s)).sort((a, b) => a.localeCompare(b)),
  ]
  const openItem = items.find((r) => r.id === openId)

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden touch-pan-y bg-gray-100 bg-transparent before:content-[''] before:fixed before:inset-0 before:-z-10 before:bg-cover before:bg-center before:[background-image:var(--pgm)] md:before:[background-image:var(--pg)] md:pt-8"
      style={{ '--pg': `url(${pageBg})`, '--pgm': `url(${phoneBg})` }}
    >
      <div className="max-w-3xl mx-auto p-4 md:p-6 pb-10">
        {editing ? (
          <ResourceEditor
            server={server}
            currentUserId={currentUserId}
            item={editing === 'new' ? null : editing}
            sections={sections}
            onSaved={handleSaved}
            onCancel={() => setEditing(null)}
          />
        ) : openItem ? (
          <ResourceDetail
            item={openItem}
            canManage={canManage}
            onBack={() => setOpenId(null)}
            onEdit={() => setEditing(openItem)}
            onDelete={() => handleDelete(openItem)}
          />
        ) : (
          <div>
            {/* Warm welcome */}
            <div className="rounded-3xl bg-gradient-to-br from-indigo-700 to-blue-600 text-white p-5 md:p-7 shadow-md mb-5">
              <h1 className="text-2xl md:text-3xl font-bold">Resources</h1>
              <p className="mt-2 text-white/90 text-[15px] leading-relaxed max-w-xl">
                Everything your team needs, all in one place: documents, forms and helpful info.
                Pick a card below to read it or open the file.
              </p>
              {canManage && (
                <button
                  onClick={() => setEditing('new')}
                  className="mt-4 inline-flex items-center gap-2 bg-white text-gray-900 font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-gray-100"
                >
                  <span className="text-lg leading-none" aria-hidden>+</span> Add a resource
                </button>
              )}
            </div>

            {/* Search */}
            {items.length > 0 && (
              <div className="relative mb-6">
                <svg
                  className="w-5 h-5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3.5-3.5" />
                </svg>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search resources"
                  placeholder="Search by name or topic..."
                  className="w-full bg-white border border-gray-200 rounded-2xl pl-11 pr-4 py-3 text-base shadow-sm"
                />
              </div>
            )}

            {/* Loading */}
            {loading && (
              <div className="grid gap-3 md:grid-cols-2">
                {[0, 1, 2, 3].map((n) => (
                  <div key={n} className="bg-white rounded-2xl border border-gray-200 p-4 flex gap-3 animate-pulse">
                    <div className="w-12 h-12 rounded-xl bg-gray-200" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 bg-gray-200 rounded w-2/3" />
                      <div className="h-3 bg-gray-200 rounded w-full" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Nothing here yet */}
            {!loading && items.length === 0 && (
              <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-8 text-center">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-4">
                  <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2V5z" />
                    <path d="M6 18h13v3H6a2 2 0 0 1-2-2" />
                  </svg>
                </div>
                <h2 className="text-lg font-bold text-gray-900">Nothing here yet</h2>
                {canManage ? (
                  <>
                    <p className="text-sm text-gray-600 mt-2 max-w-sm mx-auto">
                      This is where your team will find documents. Add the first one to get started.
                    </p>
                    <button
                      onClick={() => setEditing('new')}
                      className="mt-5 bg-blue-600 text-white font-medium px-5 py-2.5 rounded-xl hover:bg-blue-700"
                    >
                      Add your first resource
                    </button>
                  </>
                ) : (
                  <p className="text-sm text-gray-600 mt-2 max-w-sm mx-auto">
                    Your leaders haven't added anything yet. When they do, documents will show up right here. Check back soon!
                  </p>
                )}
              </div>
            )}

            {/* Searched, but nothing matched */}
            {!loading && items.length > 0 && visible.length === 0 && (
              <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-8 text-center">
                <p className="font-semibold text-gray-900">No matches for "{query.trim()}"</p>
                <p className="text-sm text-gray-600 mt-1">Try a different word, or clear the search to see everything.</p>
                <button onClick={() => setQuery('')} className="mt-4 text-sm font-medium text-blue-600 hover:underline">
                  Clear search
                </button>
              </div>
            )}

            {/* The cards, grouped by section */}
            {!loading &&
              orderedSections.map((sec) => {
                const secItems = visible.filter((r) => r.section === sec)
                return (
                  <div key={sec} className="mb-7">
                    <div className="flex items-center gap-2 mb-3">
                      <span className="w-1.5 h-5 rounded-full bg-blue-600" />
                      <h2 className="text-lg font-bold text-gray-900">{sec}</h2>
                      <span className="text-xs font-medium text-gray-500 bg-white border border-gray-200 rounded-full px-2 py-0.5">
                        {secItems.length}
                      </span>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      {secItems.map((r) => (
                        <ResourceCard key={r.id} r={r} onOpen={() => setOpenId(r.id)} />
                      ))}
                    </div>
                  </div>
                )
              })}

            {/* Who to ask */}
            {!loading && items.length > 0 && !canManage && (
              <p className="text-sm text-gray-600 text-center bg-white/80 rounded-2xl border border-gray-200 p-4">
                Can't find what you need? Ask one of the leaders in {server?.name || 'your group'} and they can add it here.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default ResourcesPage