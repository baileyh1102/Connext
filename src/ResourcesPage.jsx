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
  if (type) return 'File'
  return 'Text'
}

function ResourceEditor({ server, currentUserId, item, sections, onSaved, onCancel }) {
  const [title, setTitle] = useState(item?.title || '')
  const [section, setSection] = useState(item?.section || '')
  const [body, setBody] = useState(item?.body || '')
  const [file, setFile] = useState(null)
  const [removeFile, setRemoveFile] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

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
    <form onSubmit={handleSave} className="space-y-4">
      <button type="button" onClick={onCancel} className="text-sm text-blue-600 hover:underline">← Cancel</button>
      <h2 className="text-lg font-semibold">{item ? 'Edit resource' : 'New resource'}</h2>

      <div>
        <label className="block text-sm font-medium mb-1">Title</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full p-2 border rounded" placeholder="e.g. Server Rules" />
      </div>

      <div>
        <label className="block text-sm font-medium mb-1">Section</label>
        <input
          value={section}
          onChange={(e) => setSection(e.target.value)}
          list="resource-sections"
          className="w-full p-2 border rounded"
          placeholder="Pick one or type a new one"
        />
        <datalist id="resource-sections">
          {[...new Set([...DEFAULT_SECTIONS, ...sections])].map((s) => <option key={s} value={s} />)}
        </datalist>
      </div>

      <div>
        <label className="block text-sm font-medium mb-1">Text (optional if you attach a file)</label>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} className="w-full p-2 border rounded resize-y" placeholder="Write the rules, info, or instructions here..." />
      </div>

      <div>
        <label className="block text-sm font-medium mb-1">File (optional)</label>
        {item?.file_url && !removeFile && !file && (
          <div className="flex items-center justify-between text-sm bg-gray-100 rounded p-2 mb-2">
            <span className="truncate">{item.file_name}</span>
            <button type="button" onClick={() => setRemoveFile(true)} className="text-red-500 hover:text-red-600 ml-3 shrink-0">Remove</button>
          </div>
        )}
        <input
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.txt"
          onChange={(e) => setFile(e.target.files[0] || null)}
          className="block w-full text-sm text-gray-500 file:mr-3 file:px-4 file:py-2 file:rounded file:border-0 file:bg-blue-600 file:text-white file:text-sm file:font-medium file:cursor-pointer hover:file:bg-blue-700"
        />
        <p className="text-xs text-gray-400 mt-1">PDF, image, Word or text file, up to {MAX_FILE_MB} MB. Choosing a new file replaces the old one.</p>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button type="submit" disabled={saving} className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50">
        {saving ? 'Saving...' : 'Save'}
      </button>
    </form>
  )
}

function ResourceDetail({ item, canManage, onBack, onEdit, onDelete }) {
  return (
    <div>
      <button onClick={onBack} className="text-sm text-blue-600 hover:underline mb-3">← All resources</button>
      <p className="text-xs font-semibold text-gray-400 uppercase">{item.section}</p>
      <h2 className="text-xl font-bold mb-1">{item.title}</h2>
      <p className="text-xs text-gray-400 mb-4">Updated {formatDate(item.updated_at)}</p>

      {item.body && (
        <div className="bg-white rounded-lg border p-4 mb-4 whitespace-pre-wrap text-sm leading-relaxed break-words">
          {linkify(item.body)}
        </div>
      )}

      {item.file_url && item.file_type === 'image' && (
        <img src={item.file_url} alt={item.file_name} className="max-w-full rounded-lg border mb-4" />
      )}
      {item.file_url && (
        <a
          href={item.file_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 bg-white border rounded-lg px-3 py-2 text-sm text-blue-600 hover:bg-gray-50 mb-4"
        >
          {item.file_type === 'pdf' ? '📄' : item.file_type === 'image' ? '🖼️' : '📎'} Open {item.file_name}
        </a>
      )}

      {canManage && (
        <div className="flex gap-3 pt-4 mt-2 border-t">
          <button onClick={onEdit} className="text-sm bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded">Edit</button>
          <button onClick={onDelete} className="text-sm text-red-600 hover:bg-red-50 px-3 py-1.5 rounded">Delete</button>
        </div>
      )}
    </div>
  )
}

function ResourcesPage({ server, currentUserId }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [canManage, setCanManage] = useState(false)
  const [openId, setOpenId] = useState(null)
  const [editing, setEditing] = useState(null) // null | 'new' | an item

  useEffect(() => {
    if (!server) return
    setLoading(true)
    setOpenId(null)
    setEditing(null)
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
  const orderedSections = [
    ...DEFAULT_SECTIONS.filter((s) => sections.includes(s)),
    ...sections.filter((s) => !DEFAULT_SECTIONS.includes(s)).sort((a, b) => a.localeCompare(b)),
  ]
  const openItem = items.find((r) => r.id === openId)

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden touch-pan-y bg-gray-100"
      style={window.innerWidth >= 768 ? { backgroundImage: `url(${pageBg})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    >
      <div className="max-w-2xl mx-auto p-4 md:p-6">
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
            <div className="flex items-center justify-between mb-4">
              <div>
                <h1 className="text-xl font-bold">Resources</h1>
                <p className="text-sm text-gray-500">Rules, group info, and important documents.</p>
              </div>
              {canManage && (
                <button onClick={() => setEditing('new')} className="bg-blue-600 text-white text-sm px-3 py-2 rounded hover:bg-blue-700 shrink-0">
                  + New
                </button>
              )}
            </div>

            {loading && <p className="text-sm text-gray-400">Loading...</p>}
            {!loading && items.length === 0 && (
              <p className="text-sm text-gray-400">
                No resources yet.{canManage ? ' Tap + New to add the first one.' : ''}
              </p>
            )}

            {orderedSections.map((sec) => (
              <div key={sec} className="mb-6">
                <p className="text-xs font-semibold text-gray-400 uppercase mb-2">{sec}</p>
                <div className="bg-white rounded-lg border divide-y">
                  {items.filter((r) => r.section === sec).map((r) => (
                    <button key={r.id} onClick={() => setOpenId(r.id)} className="w-full flex items-center justify-between gap-3 p-3 text-left hover:bg-gray-50">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{r.title}</p>
                        <p className="text-xs text-gray-400">
                          {typeLabel(r.file_url ? r.file_type : null)}{r.file_url && r.body ? ' + text' : ''} · Updated {formatDate(r.updated_at)}
                        </p>
                      </div>
                      <span className="text-gray-300">›</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default ResourcesPage