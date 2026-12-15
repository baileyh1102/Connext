import phoneBg from './assets/phone-mascot-background.png'
import { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabaseClient'
import MinistryView from './MinistryView'
import pageBg from './assets/mascot_stock_image.png'
import { MySchedule, MasterRoster } from './MinistrySchedule'

function TeamIcon({ className = 'w-6 h-6' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2" />
      <circle cx="9.5" cy="7" r="4" />
      <path d="M21 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  )
}

function MinistryPage({ currentUserId, serverId, canManage, isLeader, onChanged }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('ministry_members')
      .select('ministry_id, status, is_leader, ministries!inner(id, name, description, server_id)')
      .eq('user_id', currentUserId)
      .eq('ministries.server_id', serverId)
    setRows(data || [])
    setLoading(false)
  }, [currentUserId, serverId])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  const invites = rows.filter((r) => r.status === 'invited')
  const mine = rows
    .filter((r) => r.status === 'active')
    .sort((a, b) => a.ministries.name.localeCompare(b.ministries.name, undefined, { sensitivity: 'base' }))
  const led = mine.filter((r) => r.is_leader)

  const accept = async (ministryId) => {
    await supabase
      .from('ministry_members')
      .update({ status: 'active' })
      .eq('ministry_id', ministryId)
      .eq('user_id', currentUserId)
    await load()
    onChanged?.()
  }

  const decline = async (ministryId) => {
    await supabase
      .from('ministry_members')
      .delete()
      .eq('ministry_id', ministryId)
      .eq('user_id', currentUserId)
    await load()
    onChanged?.()
  }

  const create = async (e) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    setError('')
    const { error: err } = await supabase
      .from('ministries')
      .insert({ server_id: serverId, name: trimmed, created_by: currentUserId })
    if (err) {
      setError(err.message)
      return
    }
    setName('')
    setCreating(false)
    await load()
    onChanged?.()
  }

  if (selected) {
    const sel = led.find((r) => r.ministry_id === selected)
    if (sel) {
      return (
        <MinistryView
          ministry={sel.ministries}
          isLeader={true}
          currentUserId={currentUserId}
          serverId={serverId}
          onBack={() => setSelected(null)}
          onDeleted={async () => { setSelected(null); await load(); onChanged?.() }}
        />
      )
    }
  }

  const showInvites = isLeader && invites.length > 0
  const noTeamYet = !loading && mine.length === 0 && !showInvites && !isLeader

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto p-4 md:p-6 md:pt-14 pb-10 w-full bg-gray-100 bg-transparent before:content-[''] before:fixed before:inset-0 before:-z-10 before:bg-cover before:bg-center before:[background-image:var(--pgm)] md:before:[background-image:var(--pg)] [&>*]:max-w-3xl [&>*]:mx-auto [&>*]:w-full"
      style={{ '--pg': `url(${pageBg})`, '--pgm': `url(${phoneBg})` }}
    >
      {/* Warm welcome */}
      <div className="rounded-3xl bg-gradient-to-br from-indigo-700 to-blue-600 text-white p-5 md:p-7 shadow-md mb-5">
        <h1 className="text-2xl md:text-3xl font-bold">Schedule</h1>
        <p className="mt-2 text-white/90 text-[15px] leading-relaxed max-w-xl">
          See when you're serving and who's on your team. Leaders can set up ministries and manage their schedules here.
        </p>
        {canManage && !creating && (
          <button
            onClick={() => setCreating(true)}
            className="mt-4 inline-flex items-center gap-2 bg-white text-gray-900 font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-gray-100"
          >
            <span className="text-lg leading-none" aria-hidden>+</span> New ministry
          </button>
        )}
      </div>

      {/* Create a ministry */}
      {canManage && creating && (
        <form onSubmit={create} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 mb-6 space-y-3">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Create a ministry</h2>
            <p className="text-sm text-gray-500 mt-1">A ministry is a team that serves together, like Worship, childrens ministry, or connextions.</p>
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-800 mb-1">What is it called?</label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Worship Team"
              className="w-full border border-gray-300 rounded-xl px-3 py-3 text-base"
            />
          </div>
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-3">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium">
              Create ministry
            </button>
            <button
              type="button"
              onClick={() => {
                setCreating(false)
                setError('')
              }}
              className="px-5 py-2.5 rounded-xl border border-gray-300 bg-white text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading && (
        <div className="bg-white rounded-2xl border border-gray-200 p-5 animate-pulse mb-6">
          <div className="h-4 bg-gray-200 rounded w-1/3 mb-3" />
          <div className="h-3 bg-gray-200 rounded w-2/3" />
        </div>
      )}

      {/* Invitations */}
      {showInvites && (
        <div className="mb-7">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-1.5 h-5 rounded-full bg-blue-600" />
            <h2 className="text-lg font-bold text-gray-900">You've been invited</h2>
          </div>
          <div className="space-y-3">
            {invites.map((r) => (
              <div key={r.ministry_id} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                <div className="flex items-center gap-3">
                  <div className="shrink-0 w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                    <TeamIcon />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 break-words">{r.ministries.name}</p>
                    <p className="text-sm text-gray-500">Someone invited you to join this team.</p>
                  </div>
                </div>
                <div className="flex gap-2 mt-3">
                  <button onClick={() => accept(r.ministry_id)} className="flex-1 md:flex-none px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium">
                    Join team
                  </button>
                  <button onClick={() => decline(r.ministry_id)} className="flex-1 md:flex-none px-5 py-2.5 rounded-xl border border-gray-300 bg-white text-sm font-medium hover:bg-gray-50">
                    No thanks
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Your serving schedule and the team roster */}
      {mine.length > 0 && (
        <div className="mb-7">
          <p className="text-sm text-gray-600 mb-3">
            Here's when you're scheduled to serve, and who's serving across your teams.
          </p>
          <MySchedule currentUserId={currentUserId} serverId={serverId} />
          <MasterRoster serverId={serverId} />
        </div>
      )}

      {/* Not on a team yet */}
      {noTeamYet && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-8 text-center mb-7">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-4">
            <TeamIcon className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-gray-900">You're not on a team yet</h2>
          <p className="text-sm text-gray-600 mt-2 max-w-sm mx-auto">
            When a ministry leader adds you to a team, your serving schedule will show up here. If someone invites you, look for it under the bell at the top of the screen.
          </p>
        </div>
      )}

      {/* Ministries you lead */}
      {isLeader && (
        <div className="mb-7">
          <div className="flex items-center gap-2 mb-1">
            <span className="w-1.5 h-5 rounded-full bg-blue-600" />
            <h2 className="text-lg font-bold text-gray-900">Ministries you lead</h2>
          </div>
          <p className="text-sm text-gray-500 mb-3">Tap a ministry to manage its members and schedule.</p>

          {!loading && led.length === 0 && (
            <div className="bg-white rounded-2xl border border-gray-200 p-5 text-sm text-gray-600">
              You don't lead a ministry yet. Once you're made a leader, it will show up here.
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            {led.map((r) => (
              <button
                key={r.ministry_id}
                onClick={() => setSelected(r.ministry_id)}
                className="group text-left bg-white rounded-2xl border border-gray-200 shadow-sm p-4 flex gap-3 items-start hover:shadow-md hover:border-blue-300 transition"
              >
                <div className="shrink-0 w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <TeamIcon />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-gray-900 break-words">{r.ministries.name}</p>
                    <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 rounded-full px-2 py-0.5 shrink-0">Leader</span>
                  </div>
                  {r.ministries.description && (
                    <p className="text-sm text-gray-500 mt-0.5 line-clamp-2 break-words">{r.ministries.description}</p>
                  )}
                  <p className="text-sm font-medium text-blue-600 mt-2 group-hover:underline">Manage ›</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default MinistryPage