import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './supabaseClient'
import { linkify } from './linkify'

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
}

function VersionHistory({ currentUserId, onClose }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [isDev, setIsDev] = useState(false)
  const [editing, setEditing] = useState(null) // null | 'new' | an update
  const [version, setVersion] = useState('')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from('app_updates').select('*').order('created_at', { ascending: false })
      setItems(data || [])
      setLoading(false)
    }
    load()
    supabase.rpc('is_app_developer').then(({ data }) => setIsDev(!!data))
  }, [])

  const openForm = (item) => {
    setEditing(item || 'new')
    setVersion(item?.version || '')
    setTitle(item?.title || '')
    setBody(item?.body || '')
    setError('')
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (saving) return
    if (!title.trim() || !body.trim()) {
      setError('Add a title and some notes.')
      return
    }
    setSaving(true)
    setError('')
    const payload = { version: version.trim() || null, title: title.trim(), body: body.trim() }
    const query = editing === 'new'
      ? supabase.from('app_updates').insert({ ...payload, created_by: currentUserId })
      : supabase.from('app_updates').update(payload).eq('id', editing.id)
    const { data, error: saveErr } = await query.select().single()
    if (saveErr || !data) {
      setError(saveErr?.message || "Couldn't save. You may not have permission.")
      setSaving(false)
      return
    }
    setItems((current) =>
      editing === 'new' ? [data, ...current] : current.map((u) => (u.id === data.id ? data : u))
    )
    setEditing(null)
    setSaving(false)
  }

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete "${item.title}"?`)) return
    const { data } = await supabase.from('app_updates').delete().eq('id', item.id).select()
    if (data && data.length > 0) setItems((current) => current.filter((u) => u.id !== item.id))
    else window.alert("Couldn't delete this.")
  }

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center md:p-4 max-md:pt-[env(safe-area-inset-top)] text-gray-900">
      <div className="bg-white w-full md:max-w-lg h-full md:h-[80vh] md:rounded-lg shadow-lg flex flex-col overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-gray-200 shrink-0">
          <h2 className="font-bold">{editing ? (editing === 'new' ? 'New update' : 'Edit update') : 'Version history'}</h2>
          <div className="flex items-center gap-3">
            {isDev && !editing && (
              <button onClick={() => openForm(null)} className="bg-blue-600 text-white text-sm px-3 py-1.5 rounded hover:bg-blue-700">
                + New update
              </button>
            )}
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600">✕</button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden touch-pan-y p-4">
          {editing ? (
            <form onSubmit={handleSave} className="space-y-4">
              <button type="button" onClick={() => setEditing(null)} className="text-sm text-blue-600 hover:underline">← Cancel</button>
              <div>
                <label className="block text-sm font-medium mb-1">Version (optional)</label>
                <input value={version} onChange={(e) => setVersion(e.target.value)} className="w-full p-2 border rounded" placeholder="e.g. 1.4" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Title</label>
                <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full p-2 border rounded" placeholder="e.g. Voice messages" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">What changed</label>
                <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={10} className="w-full p-2 border rounded resize-y" placeholder={'- Added voice messages\n- Fixed the swipe bounce'} />
              </div>
              {error && <p className="text-sm text-red-600">{error}</p>}
              <button type="submit" disabled={saving} className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50">
                {saving ? 'Saving...' : 'Save'}
              </button>
            </form>
          ) : (
            <>
              {loading && <p className="text-sm text-gray-400">Loading...</p>}
              {!loading && items.length === 0 && <p className="text-sm text-gray-400">No updates yet.</p>}
              <div className="space-y-5">
                {items.map((u) => (
                  <div key={u.id} className="border-b border-gray-100 pb-5 last:border-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      {u.version && <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium">v{u.version}</span>}
                      <span className="text-xs text-gray-400">{formatDate(u.created_at)}</span>
                    </div>
                    <h3 className="font-semibold mb-1">{u.title}</h3>
                    <p className="text-sm text-gray-700 whitespace-pre-wrap break-words">{linkify(u.body)}</p>
                    {isDev && (
                      <div className="flex gap-3 mt-2">
                        <button onClick={() => openForm(u)} className="text-xs text-gray-500 hover:text-gray-700">Edit</button>
                        <button onClick={() => handleDelete(u)} className="text-xs text-red-500 hover:text-red-600">Delete</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

export default VersionHistory