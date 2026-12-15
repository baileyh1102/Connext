import phoneBg from './assets/phone-mascot-background.png'
import { useState, useEffect } from 'react'
import { supabase } from './supabaseClient'
import calendarBg from './assets/mascot_stock_image.png'

// ---------- date helpers ----------
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

const parseDate = (v) => {
  if (v instanceof Date) return v
  if (typeof v === 'string' && DATE_ONLY.test(v)) {
    const [y, m, d] = v.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  return new Date(v)
}

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const midnight = (d) => d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0

const isAllDay = (e) => {
  if (typeof e.start === 'string' && DATE_ONLY.test(e.start)) return true
  if (!e.end) return false
  const s = parseDate(e.start)
  const en = parseDate(e.end)
  return midnight(s) && midnight(en) && en - s >= 86400000
}

// When the event is fully over
const eventEnd = (e) => {
  const s = parseDate(e.start)
  if (e.end) return parseDate(e.end)
  return isAllDay(e) ? addDays(s, 1) : s
}

// The last moment to SHOW for the event (all-day end dates are exclusive)
const displayEnd = (e) => {
  if (!e.end) return null
  const en = parseDate(e.end)
  return isAllDay(e) ? new Date(en.getTime() - 1) : en
}

const fmtDay = (d) => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
const fmtLongDay = (d) => d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
const fmtTime = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const sameDay = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime()

const timeText = (e) => {
  const s = parseDate(e.start)
  const en = displayEnd(e)
  if (isAllDay(e)) {
    return en && !sameDay(s, en) ? `All day, ${fmtDay(s)} to ${fmtDay(en)}` : 'All day'
  }
  if (!en) return fmtTime(s)
  if (sameDay(s, en)) return `${fmtTime(s)} – ${fmtTime(en)}`
  return `${fmtDay(s)}, ${fmtTime(s)} – ${fmtDay(en)}, ${fmtTime(en)}`
}

// Which group an event belongs under
const sectionFor = (e, now) => {
  const s = parseDate(e.start)
  const today = startOfDay(now)
  const sDay = startOfDay(s)
  const diff = Math.round((sDay - today) / 86400000)
  const allDay = isAllDay(e)
  if (diff < 0) return 'Happening now'
  if (diff === 0) {
    if (!allDay && s <= now && eventEnd(e) >= now) return 'Happening now'
    return 'Today'
  }
  if (diff === 1) return 'Tomorrow'
  if (diff <= 7) return 'This week'
  const opts = s.getFullYear() === now.getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' }
  return s.toLocaleDateString([], opts)
}

const RANK = { 'Happening now': 0, Today: 1, Tomorrow: 2, 'This week': 3 }
const rankOf = (label) => (label in RANK ? RANK[label] : 4)
const BADGES = {
  'Happening now': 'bg-green-100 text-green-700',
  Today: 'bg-blue-100 text-blue-700',
  Tomorrow: 'bg-indigo-100 text-indigo-700',
}

// ---------- "Add to my calendar" file ----------
const pad = (n) => String(n).padStart(2, '0')
const icsUtc = (d) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
const icsDate = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
const icsEscape = (s) =>
  String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')

function downloadIcs(event) {
  const s = parseDate(event.start)
  const allDay = isAllDay(event)
  const e = event.end ? parseDate(event.end) : allDay ? addDays(s, 1) : new Date(s.getTime() + 3600000)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Connext//Calendar//EN',
    'BEGIN:VEVENT',
    `UID:${Date.now()}-${Math.random().toString(36).slice(2)}@connext`,
    `DTSTAMP:${icsUtc(new Date())}`,
    allDay ? `DTSTART;VALUE=DATE:${icsDate(s)}` : `DTSTART:${icsUtc(s)}`,
    allDay ? `DTEND;VALUE=DATE:${icsDate(e)}` : `DTEND:${icsUtc(e)}`,
    `SUMMARY:${icsEscape(event.summary)}`,
  ]
  if (event.location) lines.push(`LOCATION:${icsEscape(event.location)}`)
  if (event.description) lines.push(`DESCRIPTION:${icsEscape(event.description)}`)
  lines.push('END:VEVENT', 'END:VCALENDAR')

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${(event.summary || 'event').replace(/[^\w-]+/g, '-').slice(0, 40)}.ics`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

const mapsUrl = (loc) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc)}`

// ---------- small icons ----------
const Svg = ({ children, className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    {children}
  </svg>
)
const ClockIcon = (p) => (
  <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>
)
const PinIcon = (p) => (
  <Svg {...p}><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></Svg>
)
const CalendarPlusIcon = (p) => (
  <Svg {...p}><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18M12 13v5M9.5 15.5h5" /></Svg>
)
const ChevronIcon = (p) => (
  <Svg {...p}><path d="M9 6l6 6-6 6" /></Svg>
)
const TextIcon = (p) => (
  <Svg {...p}><path d="M4 6h16M4 12h16M4 18h10" /></Svg>
)

// CalendarPage shows the church's Google Calendar (connected by an admin through
// its secret iCal link) as a friendly, soonest-first list.
function CalendarPage({ selectedServer, isAdmin }) {
  const [isConnected, setIsConnected] = useState(null) // null = not checked yet
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [icalInput, setIcalInput] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selectedEvent, setSelectedEvent] = useState(null)
  const [connectedUrlPreview, setConnectedUrlPreview] = useState('')
  const [isDesktop, setIsDesktop] = useState(typeof window !== 'undefined' && window.innerWidth >= 768)

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const onChange = () => setIsDesktop(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const fetchEvents = async () => {
    if (!selectedServer) return
    setLoading(true)
    setError('')

    const { data, error: fnError } = await supabase.functions.invoke('get-calendar-events', {
      body: { server_id: selectedServer.id },
    })

    if (fnError) {
      setError(fnError.message)
    } else {
      setIsConnected(data.connected)
      const now = new Date()
      // Keep an event until it is fully over, so one that is still happening doesn't vanish
      const upcoming = (data.events || []).filter((event) => eventEnd(event) >= now)
      upcoming.sort((a, b) => parseDate(a.start) - parseDate(b.start))
      setEvents(upcoming)
    }
    setLoading(false)
  }

  useEffect(() => {
    fetchEvents()
  }, [selectedServer])

  // Admins can see a masked preview of the connected link (never shown to anyone else)
  useEffect(() => {
    if (!isAdmin || !isConnected || !selectedServer) {
      setConnectedUrlPreview('')
      return
    }
    const fetchLinkPreview = async () => {
      const { data } = await supabase
        .from('server_calendars')
        .select('ical_url')
        .eq('server_id', selectedServer.id)
        .single()
      if (data?.ical_url) {
        setConnectedUrlPreview(`${'•'.repeat(20)}${data.ical_url.slice(-16)}`)
      }
    }
    fetchLinkPreview()
  }, [isAdmin, isConnected, selectedServer])

  // Close the event pop-up with the Escape key
  useEffect(() => {
    if (!selectedEvent) return
    const onKey = (e) => { if (e.key === 'Escape') setSelectedEvent(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selectedEvent])

  const handleConnect = async (e) => {
    e.preventDefault()
    if (!icalInput.trim()) return

    const { error: upsertError } = await supabase
      .from('server_calendars')
      .upsert({ server_id: selectedServer.id, ical_url: icalInput.trim() }, { onConflict: 'server_id' })

    if (upsertError) {
      setError(upsertError.message)
      return
    }

    setIcalInput('')
    setShowSettings(false)
    setNotice('Calendar link saved.')
    setTimeout(() => setNotice(''), 4000)
    fetchEvents()
  }

  // Group events under Happening now / Today / Tomorrow / This week / month
  const now = new Date()
  const sectioned = events
    .map((ev) => ({ ev, label: sectionFor(ev, now) }))
    .sort((a, b) => rankOf(a.label) - rankOf(b.label) || parseDate(a.ev.start) - parseDate(b.ev.start))
  const groups = []
  sectioned.forEach(({ ev, label }) => {
    const last = groups[groups.length - 1]
    if (last && last.label === label) last.items.push(ev)
    else groups.push({ label, items: [ev] })
  })

  return (
    <div
      className="flex-1 overflow-y-auto bg-transparent md:pt-8 themed-scroll"

    >
      <div className="hidden md:block fixed inset-0 -z-10 bg-cover bg-center" style={{ backgroundImage: `url(${calendarBg})` }} />
        <div className="md:hidden fixed inset-0 -z-10 bg-cover bg-center" style={{ backgroundImage: `url(${phoneBg})` }} />
      <div className="max-w-3xl mx-auto w-full p-4 md:p-6 pb-10">
        {/* ---- HERO ---- */}
        <div className="bg-gradient-to-br from-indigo-700 to-blue-600 text-white rounded-3xl shadow-md p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold">Calendar</h1>
              <p className="text-white/80 text-sm mt-1">
                Everything coming up at church, in one place.
              </p>
            </div>
            {isAdmin && (
              <button
                onClick={() => setShowSettings((v) => !v)}
                className="shrink-0 bg-white/15 hover:bg-white/25 text-white text-sm font-medium px-3 py-1.5 rounded-xl transition-colors"
              >
                {showSettings ? 'Close' : 'Calendar settings'}
              </button>
            )}
          </div>
          {isConnected && !loading && (
            <p className="mt-4 text-sm text-white/90">
              {events.length === 0
                ? 'Nothing is scheduled right now.'
                : `${events.length} upcoming ${events.length === 1 ? 'event' : 'events'}`}
            </p>
          )}
        </div>

        {/* ---- ADMIN SETTINGS ---- */}
        {isAdmin && showSettings && (
          <div className="mt-4 bg-white border border-gray-200 rounded-2xl shadow-sm p-5">
            <div className="flex items-center gap-2 mb-1">
              <h2 className="font-semibold text-gray-900">
                {isConnected ? 'Update the church calendar link' : 'Connect the church calendar'}
              </h2>
              {isConnected && (
                <span className="text-xs font-medium bg-green-100 text-green-700 rounded-full px-2 py-0.5">Connected</span>
              )}
            </div>
            {isConnected && connectedUrlPreview && (
              <p className="text-xs text-gray-400 mb-2 font-mono break-all">{connectedUrlPreview}</p>
            )}
            <ol className="text-sm text-gray-600 list-decimal pl-5 space-y-0.5 mb-3">
              <li>Open Google Calendar and go to Settings and sharing for your church calendar.</li>
              <li>Scroll to Integrate calendar.</li>
              <li>Copy the Secret address in iCal format and paste it below.</li>
            </ol>
            <form onSubmit={handleConnect} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={icalInput}
                onChange={(e) => setIcalInput(e.target.value)}
                placeholder={isConnected ? 'Paste a new link to replace the current one' : 'https://calendar.google.com/.../basic.ics'}
                className="flex-1 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium">
                Save link
              </button>
            </form>
          </div>
        )}

        {notice && (
          <p className="mt-4 text-sm bg-green-50 border border-green-200 text-green-700 rounded-xl px-4 py-2">{notice}</p>
        )}
        {error && (
          <p className="mt-4 text-sm bg-red-50 border border-red-200 text-red-600 rounded-xl px-4 py-2">{error}</p>
        )}

        {/* ---- CONTENT ---- */}
        <div className="mt-4 md:bg-white/85 md:backdrop-blur-sm md:rounded-3xl md:p-5 md:shadow-sm">
          {loading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="bg-white border border-gray-200 rounded-2xl p-4 flex gap-4 animate-pulse">
                  <div className="w-14 h-16 rounded-xl bg-gray-200" />
                  <div className="flex-1 space-y-2 py-1">
                    <div className="h-4 bg-gray-200 rounded w-2/3" />
                    <div className="h-3 bg-gray-100 rounded w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : isConnected === false ? (
            <div className="bg-white border border-gray-200 rounded-2xl shadow-sm p-8 text-center">
              <div className="mx-auto w-12 h-12 rounded-full bg-indigo-50 text-indigo-700 flex items-center justify-center mb-3">
                <CalendarPlusIcon className="w-6 h-6" />
              </div>
              <p className="text-lg font-semibold text-gray-900">No calendar connected yet</p>
              <p className="text-sm text-gray-500 mt-1">
                {isAdmin
                  ? 'Tap "Calendar settings" above to connect your church\'s Google Calendar.'
                  : 'Ask a leader to connect the church calendar and events will show up here.'}
              </p>
            </div>
          ) : events.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-2xl shadow-sm p-8 text-center">
              <div className="mx-auto w-12 h-12 rounded-full bg-indigo-50 text-indigo-700 flex items-center justify-center mb-3">
                <CalendarPlusIcon className="w-6 h-6" />
              </div>
              <p className="text-lg font-semibold text-gray-900">Nothing on the calendar</p>
              <p className="text-sm text-gray-500 mt-1">When new events are added, they will show up here.</p>
            </div>
          ) : (
            <div className="space-y-6">
              {groups.map((group) => (
                <section key={group.label}>
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2 px-1">{group.label}</h2>
                  <div className="space-y-3">
                    {group.items.map((event, index) => {
                      const s = parseDate(event.start)
                      const badge = BADGES[group.label]
                      return (
                        <button
                          key={`${event.start}-${index}`}
                          onClick={() => setSelectedEvent(event)}
                          className="w-full text-left bg-white border border-gray-200 rounded-2xl shadow-sm p-4 flex items-center gap-4 hover:shadow-md hover:border-gray-300 transition"
                        >
                          <div className="shrink-0 w-14 h-16 rounded-xl bg-indigo-50 text-indigo-700 flex flex-col items-center justify-center">
                            <span className="text-[11px] font-semibold uppercase tracking-wide">
                              {s.toLocaleDateString([], { month: 'short' })}
                            </span>
                            <span className="text-2xl font-bold leading-none">{s.getDate()}</span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-gray-900">{event.summary}</p>
                              {badge && (
                                <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${badge}`}>{group.label}</span>
                              )}
                            </div>
                            <p className="mt-1 flex items-center gap-1.5 text-sm text-gray-500">
                              <ClockIcon className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{fmtDay(s)} · {timeText(event)}</span>
                            </p>
                            {event.location && (
                              <p className="mt-0.5 flex items-center gap-1.5 text-sm text-gray-500">
                                <PinIcon className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{event.location}</span>
                              </p>
                            )}
                          </div>
                          <ChevronIcon className="w-5 h-5 shrink-0 text-gray-300" />
                        </button>
                      )
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ---- EVENT DETAILS ---- */}
      {selectedEvent && (
        <div
          className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-50"
          onClick={() => setSelectedEvent(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl shadow-xl max-h-[88vh] overflow-y-auto"
          >
            <div className="bg-gradient-to-br from-indigo-700 to-blue-600 text-white rounded-t-3xl md:rounded-t-3xl p-5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-xl font-bold">{selectedEvent.summary}</h2>
                <button
                  onClick={() => setSelectedEvent(null)}
                  className="shrink-0 text-white/80 hover:text-white text-sm font-medium bg-white/15 rounded-xl px-3 py-1"
                >
                  Close
                </button>
              </div>
              <p className="text-white/85 text-sm mt-1">{fmtLongDay(parseDate(selectedEvent.start))}</p>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex gap-3">
                <div className="shrink-0 w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                  <ClockIcon className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">When</p>
                  <p className="text-gray-900">{timeText(selectedEvent)}</p>
                </div>
              </div>

              {selectedEvent.location && (
                <div className="flex gap-3">
                  <div className="shrink-0 w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                    <PinIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Where</p>
                    <p className="text-gray-900 break-words">{selectedEvent.location}</p>
                  </div>
                </div>
              )}

              {selectedEvent.description && (
                <div className="flex gap-3">
                  <div className="shrink-0 w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                    <TextIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Details</p>
                    <p className="text-gray-700 text-sm whitespace-pre-wrap break-words">{selectedEvent.description}</p>
                  </div>
                </div>
              )}

              <div className="pt-1 flex flex-col sm:flex-row gap-2">
                <button
                  onClick={() => downloadIcs(selectedEvent)}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
                >
                  <CalendarPlusIcon className="w-4 h-4" />
                  Add to my calendar
                </button>
                {selectedEvent.location && (
                  <a
                    href={mapsUrl(selectedEvent.location)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-300 hover:bg-gray-50 text-gray-700 text-sm font-medium"
                  >
                    <PinIcon className="w-4 h-4" />
                    Open in Maps
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default CalendarPage