import { useEffect, useState, useCallback, useMemo } from 'react'
import { supabase } from './supabaseClient'
import RosterBuilder from './RosterBuilder'
import { MySchedule } from './MinistrySchedule'
import pageBg from './assets/mascot_stock_image.png'

const fmtDate = (d) =>
  new Date(d + 'T00:00:00').toLocaleDateString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  })

const fmtTime = (t) => {
  if (!t) return ''
  const [h, m] = t.split(':')
  const hr = Number(h)
  return `${hr % 12 || 12}:${m} ${hr >= 12 ? 'PM' : 'AM'}`
}

const fmtRange = (s, e) => (s && e ? `${fmtTime(s)} – ${fmtTime(e)}` : s ? fmtTime(s) : '')

const todayStr = () => new Date().toLocaleDateString('en-CA')

const inputCls = 'w-full border border-gray-300 rounded-xl px-3 py-3 text-base min-w-0 bg-white'
const primaryBtn = 'px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50'
const card = 'bg-white rounded-2xl border border-gray-200 shadow-sm'

function Avatar({ profile, name }) {
  if (profile?.avatar_url) {
    return <img src={profile.avatar_url} alt="" className="w-11 h-11 rounded-full object-cover shrink-0" />
  }
  return (
    <div className="w-11 h-11 rounded-full bg-blue-50 text-blue-700 font-semibold flex items-center justify-center shrink-0">
      {(name || '?').trim().charAt(0).toUpperCase()}
    </div>
  )
}

function Hint({ children }) {
  return <p className="text-sm text-gray-600 bg-white/80 border border-gray-200 rounded-xl p-3 mb-4">{children}</p>
}

function Empty({ children }) {
  return <div className={`${card} p-5 text-sm text-gray-600 text-center`}>{children}</div>
}

function PositionRow({ pos, isLeader, onSave, onDelete }) {
  const [name, setName] = useState(pos.name)
  const [start, setStart] = useState(pos.start_time?.slice(0, 5) || '')
  const [end, setEnd] = useState(pos.end_time?.slice(0, 5) || '')
  const save = () =>
    onSave(pos.id, { name: name.trim() || pos.name, start_time: start || null, end_time: end || null })

  if (!isLeader) {
    return (
      <div className={`${card} flex items-center justify-between p-4 gap-3`}>
        <span className="font-semibold text-gray-900">{pos.name}</span>
        <span className="text-sm text-gray-500">{fmtRange(pos.start_time, pos.end_time) || 'Any time'}</span>
      </div>
    )
  }
  return (
    <div className={`${card} p-4 space-y-3`}>
      <div>
        <label className="block text-xs font-semibold text-gray-600 mb-1">Position name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} onBlur={save} className={inputCls} />
      </div>
      <div className="flex items-end gap-2">
        <div className="flex-1 min-w-0">
          <label className="block text-xs font-semibold text-gray-600 mb-1">Starts</label>
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} onBlur={save} className={inputCls} />
        </div>
        <div className="flex-1 min-w-0">
          <label className="block text-xs font-semibold text-gray-600 mb-1">Ends</label>
          <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} onBlur={save} className={inputCls} />
        </div>
      </div>
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-500">Changes save when you tap out of a box.</p>
        <button onClick={() => onDelete(pos.id)} className="text-sm font-medium text-red-600 hover:bg-red-50 px-3 py-1.5 rounded-lg">
          Delete position
        </button>
      </div>
    </div>
  )
}

function MinistryView({ ministry, isLeader, currentUserId, serverId, onBack, onDeleted }) {
  const [tab, setTab] = useState('members')
  const [error, setError] = useState('')

  const deleteMinistry = async () => {
    if (!window.confirm(`Delete "${ministry.name}"? This permanently removes its members, positions, events and rosters.`)) return
    const { data, error: err } = await supabase.from('ministries').delete().eq('id', ministry.id).select()
    if (err || !data?.length) {
      setError(err?.message || 'Could not delete this ministry.')
      return
    }
    onDeleted?.()
  }

  // ---------- members ----------
  const [members, setMembers] = useState([])
  const [lastServed, setLastServed] = useState({})
  const [profiles, setProfiles] = useState({})
  const [inviteOpen, setInviteOpen] = useState(false)
  const [candidates, setCandidates] = useState([])
  const [search, setSearch] = useState('')

  const fetchProfiles = useCallback(async (ids) => {
    if (!ids.length) return
    const { data } = await supabase
      .from('profiles').select('user_id, display_name, avatar_url').in('user_id', ids)
    setProfiles((cur) => {
      const next = { ...cur }
      ;(data || []).forEach((p) => { next[p.user_id] = p })
      return next
    })
  }, [])

  const loadMembers = useCallback(async () => {
    const { data: rows } = await supabase
      .from('ministry_members').select('user_id, is_leader, status').eq('ministry_id', ministry.id)
    const { data: ls } = await supabase.rpc('ministry_last_served', { mid: ministry.id })
    const map = {}
    ;(ls || []).forEach((r) => { map[r.user_id] = r.last_served })
    setLastServed(map)
    setMembers(rows || [])
    fetchProfiles((rows || []).map((r) => r.user_id))
  }, [ministry.id, fetchProfiles])

  useEffect(() => {
    loadMembers()
    const channel = supabase
      .channel(`ministry-members-${ministry.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'ministry_members', filter: `ministry_id=eq.${ministry.id}` },
        () => loadMembers())
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [ministry.id, loadMembers])

  const nameOf = (uid) => profiles[uid]?.display_name || 'Member'

  const activeMembers = useMemo(() => {
    return members
      .filter((m) => m.status === 'active')
      .map((m) => ({ ...m, last: lastServed[m.user_id] || null }))
      .sort((a, b) => {
        if (!a.last && !b.last) return nameOf(a.user_id).localeCompare(nameOf(b.user_id))
        if (!a.last) return -1
        if (!b.last) return 1
        return a.last.localeCompare(b.last) || nameOf(a.user_id).localeCompare(nameOf(b.user_id))
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, lastServed, profiles])

  const invitedMembers = members.filter((m) => m.status === 'invited')

  const openInvite = async () => {
    setInviteOpen(true)
    const { data: sm } = await supabase.from('server_members').select('user_id').eq('server_id', serverId)
    const taken = new Set(members.map((m) => m.user_id))
    const ids = [...new Set((sm || []).map((r) => r.user_id))].filter((id) => !taken.has(id))
    setCandidates(ids)
    fetchProfiles(ids)
  }

  const matchingCandidates = candidates.filter((id) =>
    nameOf(id).toLowerCase().includes(search.trim().toLowerCase())
  )
  const visibleCandidates = matchingCandidates.slice(0, 5)

  const invite = async (uid) => {
    setError('')
    const { error: err } = await supabase.from('ministry_members').insert({
      ministry_id: ministry.id, user_id: uid, invited_by: currentUserId, status: 'invited', is_leader: false,
    })
    if (err) return setError(err.message)
    setCandidates((c) => c.filter((id) => id !== uid))
    loadMembers()
  }

  const toggleLeader = async (m) => {
    setError('')
    const { data, error: err } = await supabase
      .from('ministry_members').update({ is_leader: !m.is_leader })
      .eq('ministry_id', ministry.id).eq('user_id', m.user_id).select()
    if (err || !data?.length) return setError(err?.message || 'Could not update leader.')
    loadMembers()
  }

  const removeMember = async (m) => {
    if (!window.confirm(`Remove ${nameOf(m.user_id)} from ${ministry.name}?`)) return
    setError('')
    const { data, error: err } = await supabase
      .from('ministry_members').delete()
      .eq('ministry_id', ministry.id).eq('user_id', m.user_id).select()
    if (err || !data?.length) return setError(err?.message || 'Could not remove.')
    loadMembers()
  }

  // ---------- positions ----------
  const [positions, setPositions] = useState([])
  const [newPos, setNewPos] = useState({ name: '', start: '', end: '' })

  const loadPositions = useCallback(async () => {
    const { data } = await supabase
      .from('ministry_positions').select('*').eq('ministry_id', ministry.id).order('sort_order')
    setPositions(data || [])
  }, [ministry.id])

  useEffect(() => { loadPositions() }, [loadPositions])

  const addPosition = async (e) => {
    e.preventDefault()
    if (!newPos.name.trim()) return
    setError('')
    const nextOrder = positions.length ? Math.max(...positions.map((p) => p.sort_order)) + 1 : 0
    const { error: err } = await supabase.from('ministry_positions').insert({
      ministry_id: ministry.id, name: newPos.name.trim(),
      start_time: newPos.start || null, end_time: newPos.end || null, sort_order: nextOrder,
    })
    if (err) return setError(err.message)
    setNewPos({ name: '', start: '', end: '' })
    loadPositions()
  }

  const savePosition = async (id, patch) => {
    const { error: err } = await supabase.from('ministry_positions').update(patch).eq('id', id)
    if (err) setError(err.message)
    else loadPositions()
  }

  const deletePosition = async (id) => {
    await supabase.from('ministry_positions').delete().eq('id', id)
    loadPositions()
  }

  // ---------- pages (events) ----------
  const [pages, setPages] = useState([])
  const [newDate, setNewDate] = useState('')
  const [newTitle, setNewTitle] = useState('')
  const [openPage, setOpenPage] = useState(null)

  const loadPages = useCallback(async () => {
    const { data } = await supabase
      .from('ministry_pages')
      .select('*, ministry_slots(id, name, start_time, end_time, sort_order, user_id, status)')
      .eq('ministry_id', ministry.id)
      .order('service_date')
    setPages(data || [])
  }, [ministry.id])

  useEffect(() => { loadPages() }, [loadPages])

  const createPage = async (e) => {
    e.preventDefault()
    if (!newDate) return
    setError('')
    const { data: page, error: err } = await supabase
      .from('ministry_pages')
      .insert({ ministry_id: ministry.id, service_date: newDate, title: newTitle.trim() || null, created_by: currentUserId })
      .select().single()
    if (err || !page) return setError(err?.message || 'Could not create event.')
    if (positions.length) {
      const { error: slotErr } = await supabase.from('ministry_slots').insert(
        positions.map((p) => ({
          page_id: page.id, name: p.name, start_time: p.start_time, end_time: p.end_time, sort_order: p.sort_order,
        }))
      )
      if (slotErr) setError(slotErr.message)
    }
    setNewDate('')
    setNewTitle('')
    loadPages()
  }

  const deletePage = async (id) => {
    if (!window.confirm('Delete this event and its roster?')) return
    await supabase.from('ministry_pages').delete().eq('id', id)
    loadPages()
  }

  const today = todayStr()
  const upcoming = pages.filter((p) => p.service_date >= today)
  const past = pages.filter((p) => p.service_date < today).reverse()

  const renderPage = (p) => {
    const slots = [...(p.ministry_slots || [])].sort((a, b) => a.sort_order - b.sort_order)
    const open = openPage === p.id
    const filled = slots.filter((s) => s.user_id).length
    const pct = slots.length ? Math.round((filled / slots.length) * 100) : 0
    return (
      <div key={p.id} className={`${card} overflow-hidden`}>
        <button onClick={() => setOpenPage(open ? null : p.id)} className="w-full text-left p-4 hover:bg-gray-50">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-gray-900">{fmtDate(p.service_date)}</p>
              {p.title && <p className="text-sm text-gray-500 break-words">{p.title}</p>}
            </div>
            <span className="text-sm font-medium text-blue-600 shrink-0">{open ? 'Close ▴' : 'Open ▾'}</span>
          </div>
          <div className="mt-3">
            <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
              <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-xs text-gray-500 mt-1.5">
              {slots.length === 0
                ? 'No positions on this event yet'
                : `${filled} of ${slots.length} spots filled${open ? '' : ' · tap to assign people'}`}
            </p>
          </div>
        </button>
        {open && (
          <div className="border-t border-gray-200">
            <RosterBuilder
              page={p}
              slots={slots}
              members={activeMembers}
              nameOf={nameOf}
              isLeader={isLeader}
              onChanged={loadPages}
              onDeletePage={() => deletePage(p.id)}
            />
          </div>
        )}
      </div>
    )
  }

  const tabs = [
    { id: 'members', label: 'Members', count: activeMembers.length },
    { id: 'positions', label: 'Positions', count: positions.length },
    { id: 'events', label: 'Events', count: upcoming.length },
  ]

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-gray-100"
      style={window.innerWidth >= 768 ? { backgroundImage: `url(${pageBg})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    >
      <div className="max-w-3xl mx-auto p-4 md:p-6 pb-10">
        <button onClick={onBack} className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline mb-3">
          <span aria-hidden>←</span> All ministries
        </button>

        {/* Header */}
        <div className="rounded-3xl bg-gradient-to-br from-indigo-700 to-blue-600 text-white p-5 md:p-7 shadow-md mb-5">
          <h1 className="text-2xl md:text-3xl font-bold break-words">{ministry.name}</h1>
          <p className="mt-2 text-white/90 text-[15px] leading-relaxed max-w-xl">
            {isLeader
              ? "Manage your team here: who's on it, the roles people serve in, and the dates you serve."
              : "See who's on this team, the roles people serve in, and the dates you serve."}
          </p>
        </div>

        <MySchedule currentUserId={currentUserId} serverId={serverId} ministryId={ministry.id} />

        {/* Tabs */}
        <div className="flex gap-1.5 bg-white border border-gray-200 rounded-2xl p-1.5 mb-4 shadow-sm">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex-1 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                tab === t.id ? 'bg-blue-600 text-white shadow' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              {t.label}
              <span className={`ml-1.5 text-xs font-medium ${tab === t.id ? 'text-white/80' : 'text-gray-400'}`}>{t.count}</span>
            </button>
          ))}
        </div>

        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl p-3 mb-4">{error}</p>}

        {/* ---------- MEMBERS ---------- */}
        {tab === 'members' && (
          <div>
            <Hint>
              These are the people on this team. The person who served longest ago is at the top, so it's easy to see whose turn is next.
            </Hint>

            {activeMembers.length === 0 && <Empty>No one is on this team yet.{isLeader ? ' Tap "Invite people" below to add the first person.' : ''}</Empty>}

            <div className="space-y-3 mb-5">
              {activeMembers.map((m) => (
                <div key={m.user_id} className={`${card} p-4`}>
                  <div className="flex items-center gap-3">
                    <Avatar profile={profiles[m.user_id]} name={nameOf(m.user_id)} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-gray-900 truncate">
                        {nameOf(m.user_id)}
                        {m.is_leader && (
                          <span className="ml-2 align-middle text-[11px] font-semibold text-blue-700 bg-blue-50 rounded-full px-2 py-0.5">Leader</span>
                        )}
                      </p>
                      <p className="text-sm text-gray-500">
                        {m.last ? `Last served ${fmtDate(m.last)}` : 'Has not served yet'}
                      </p>
                    </div>
                  </div>
                  {isLeader && m.user_id !== currentUserId && (
                    <div className="flex gap-2 mt-3 pt-3 border-t border-gray-100">
                      <button onClick={() => toggleLeader(m)} className="text-sm font-medium text-blue-600 hover:bg-blue-50 px-3 py-1.5 rounded-lg">
                        {m.is_leader ? 'Remove as leader' : 'Make leader'}
                      </button>
                      <button onClick={() => removeMember(m)} className="text-sm font-medium text-red-600 hover:bg-red-50 px-3 py-1.5 rounded-lg">
                        Remove from team
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {invitedMembers.length > 0 && (
              <div className="mb-5">
                <h3 className="text-sm font-bold text-gray-900 mb-2">Waiting for a reply</h3>
                <div className="space-y-2">
                  {invitedMembers.map((m) => (
                    <div key={m.user_id} className={`${card} flex items-center justify-between p-3 gap-3`}>
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar profile={profiles[m.user_id]} name={nameOf(m.user_id)} />
                        <span className="truncate text-gray-900">{nameOf(m.user_id)}</span>
                      </div>
                      {isLeader && (
                        <button onClick={() => removeMember(m)} className="text-sm font-medium text-red-600 hover:bg-red-50 px-3 py-1.5 rounded-lg shrink-0">
                          Cancel invite
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {isLeader &&
              (inviteOpen ? (
                <div className={`${card} p-4 space-y-3`}>
                  <div>
                    <h3 className="font-bold text-gray-900">Invite people to {ministry.name}</h3>
                    <p className="text-sm text-gray-500 mt-1">Search for someone in this server, then tap Invite. They'll get a message and can accept it.</p>
                  </div>
                  <input
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by name"
                    className={inputCls}
                  />
                  <div className="space-y-2">
                    {visibleCandidates.map((id) => (
                      <div key={id} className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar profile={profiles[id]} name={nameOf(id)} />
                          <span className="truncate text-gray-900">{nameOf(id)}</span>
                        </div>
                        <button onClick={() => invite(id)} className={primaryBtn}>Invite</button>
                      </div>
                    ))}
                  </div>
                  {visibleCandidates.length === 0 && <p className="text-sm text-gray-500">No one found. Try a different name.</p>}
                  {matchingCandidates.length > 5 && (
                    <p className="text-xs text-gray-500">Showing the first 5. Type a name to narrow it down.</p>
                  )}
                  <button onClick={() => { setInviteOpen(false); setSearch('') }} className="text-sm font-medium text-gray-600 hover:underline">
                    Done inviting
                  </button>
                </div>
              ) : (
                <button onClick={openInvite} className={primaryBtn}>+ Invite people</button>
              ))}
          </div>
        )}

        {/* ---------- POSITIONS ---------- */}
        {tab === 'positions' && (
          <div className="space-y-3">
            <Hint>
              Positions are the roles people fill when serving, like Greeter or Drummer. They're copied onto every new event you create. Changing them here doesn't change events that already exist.
            </Hint>

            {positions.length === 0 && (
              <Empty>No positions yet.{isLeader ? ' Add the roles your team fills, like Greeter, Usher or Sound Booth.' : ''}</Empty>
            )}
            {positions.map((p) => (
              <PositionRow key={p.id} pos={p} isLeader={isLeader} onSave={savePosition} onDelete={deletePosition} />
            ))}

            {isLeader && (
              <form onSubmit={addPosition} className="bg-white/90 border-2 border-dashed border-gray-300 rounded-2xl p-4 space-y-3">
                <h3 className="font-bold text-gray-900">Add a position</h3>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Position name</label>
                  <input
                    value={newPos.name}
                    onChange={(e) => setNewPos({ ...newPos, name: e.target.value })}
                    placeholder="e.g. Greeter"
                    className={inputCls}
                  />
                </div>
                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Starts (optional)</label>
                    <input type="time" value={newPos.start} onChange={(e) => setNewPos({ ...newPos, start: e.target.value })} className={inputCls} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Ends (optional)</label>
                    <input type="time" value={newPos.end} onChange={(e) => setNewPos({ ...newPos, end: e.target.value })} className={inputCls} />
                  </div>
                </div>
                <button type="submit" className={primaryBtn}>Add position</button>
              </form>
            )}
          </div>
        )}

        {/* ---------- EVENTS ---------- */}
        {tab === 'events' && (
          <div className="space-y-5">
            <Hint>
              An event is a date your team serves. Create one, then open it to assign people to each position.
            </Hint>

            {isLeader && (
              <form onSubmit={createPage} className="bg-white/90 border-2 border-dashed border-gray-300 rounded-2xl p-4 space-y-3">
                <h3 className="font-bold text-gray-900">Add a serving date</h3>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Date</label>
                  <input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Label (optional)</label>
                  <input
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. 9am Service"
                    className={inputCls}
                  />
                </div>
                <button type="submit" disabled={!newDate} className={primaryBtn}>
                  Create event{positions.length ? ` (with ${positions.length} position${positions.length === 1 ? '' : 's'})` : ''}
                </button>
                {positions.length === 0 && (
                  <p className="text-xs text-gray-500">Tip: add positions first, so each new event comes with its spots ready to fill.</p>
                )}
              </form>
            )}

            <div className="space-y-3">
              <h3 className="text-sm font-bold text-gray-900">Upcoming</h3>
              {upcoming.length === 0 && (
                <Empty>No upcoming events.{isLeader ? ' Create one above, then assign people to each position.' : ''}</Empty>
              )}
              {upcoming.map(renderPage)}
            </div>

            {past.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-gray-900">Past events</h3>
                {past.map(renderPage)}
              </div>
            )}
          </div>
        )}

        {/* Leader tools */}
        {isLeader && (
          <div className="mt-10 bg-white/90 border border-red-200 rounded-2xl p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Leader tools</p>
            <p className="text-sm text-gray-600 mb-3">
              Deleting this ministry permanently removes its members, positions, events and rosters. This can't be undone.
            </p>
            <button onClick={deleteMinistry} className="text-sm font-medium text-red-600 border border-red-300 hover:bg-red-50 px-4 py-2 rounded-xl">
              Delete this ministry
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default MinistryView