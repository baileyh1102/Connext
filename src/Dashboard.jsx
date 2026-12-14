import { useState, useEffect } from 'react'
import { pushSupported, getPushState, enablePush, disablePush } from './push'

function Dashboard({ profile, session, onEditProfile, onLogout, onContactSupport, onVersionHistory }) {
  const [pushState, setPushState] = useState('unsupported')
  const [pushBusy, setPushBusy] = useState(false)
  const [pushMessage, setPushMessage] = useState('')

  useEffect(() => {
    let alive = true
    getPushState().then((s) => alive && setPushState(s))
    return () => { alive = false }
  }, [])

  const togglePush = async () => {
    if (pushBusy) return
    setPushBusy(true)
    setPushMessage('')
    if (pushState === 'on') {
      const res = await disablePush()
      if (res.ok) setPushState('off')
      else setPushMessage(res.error)
    } else {
      const res = await enablePush()
      if (res.ok) setPushState('on')
      else {
        setPushMessage(res.error)
        setPushState(await getPushState())
      }
    }
    setPushBusy(false)
  }

  const isOn = pushState === 'on'

  return (
    <div className="absolute top-14 right-4 bg-white rounded-lg shadow-lg w-64 p-4 z-40 border">
      <div className="flex items-center gap-3 mb-4">
        {profile?.avatar_url ? (
          <img src={profile.avatar_url} alt="Avatar" className="w-12 h-12 rounded-full object-cover" />
        ) : (
          <div className="w-12 h-12 rounded-full bg-gray-300" />
        )}
        <div>
          <p className="font-semibold">{profile?.display_name || 'No name set'}</p>
          <p className="text-xs text-gray-500">{session.user.email}</p>
        </div>
      </div>

      {profile?.bio && <p className="text-sm text-gray-600 mb-4">{profile.bio}</p>}

      <button
        onClick={onEditProfile}
        className="w-full text-left text-sm px-3 py-2 rounded hover:bg-gray-100 mb-1"
      >
        Edit Profile
      </button>
      <button
        onClick={onContactSupport}
        className="w-full text-left text-sm px-3 py-2 rounded hover:bg-gray-100 mb-1"
      >
        Contact Support
      </button>
      <button
        onClick={onVersionHistory}
        className="w-full text-left text-sm px-3 py-2 rounded hover:bg-gray-100 mb-1"
      >
        Version History
      </button>

      {pushSupported() && (
        <div className="mb-1">
          <button
            onClick={togglePush}
            disabled={pushBusy}
            className="w-full flex items-center justify-between text-sm px-3 py-2 rounded hover:bg-gray-100 disabled:opacity-60"
          >
            <span>Push notifications</span>
            <span
              className={`relative inline-block w-10 h-6 rounded-full transition-colors ${isOn ? 'bg-green-500' : 'bg-gray-300'}`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${isOn ? 'translate-x-4' : ''}`}
              />
            </span>
          </button>
          {pushState === 'denied' && !pushMessage && (
            <p className="text-xs text-gray-500 px-3 pb-1">Blocked. Turn on Connext in your phone's notification settings.</p>
          )}
          {pushMessage && <p className="text-xs text-gray-500 px-3 pb-1">{pushMessage}</p>}
        </div>
      )}

      <button
        onClick={onLogout}
        className="w-full text-left text-sm px-3 py-2 rounded hover:bg-gray-100 text-red-600"
      >
        Log Out
      </button>
    </div>
  )
}

export default Dashboard