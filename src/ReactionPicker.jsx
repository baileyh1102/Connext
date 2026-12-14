import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'

const COMMON_EMOJI = ['💪', '👑', '❤️', '😂', '🙏', '🎉', '😮', '😢', '🤔', '🔥', '🏀', '🏈', '🥎', '👻', '🎃', '❄️', '🎅', '🤶', '🎄', '🎁']

const PICKER_WIDTH = 224 // matches w-56

// A small button that opens a popover of common emoji to react with.
// The popover is drawn at the top level of the page so no post card or
// scrolling area can cut it off.
function ReactionPicker({ onSelect }) {
  const [pos, setPos] = useState(null) // null = closed, otherwise { left, top?, bottom? }
  const buttonRef = useRef(null)
  const pickerRef = useRef(null)

  const open = () => {
    const r = buttonRef.current?.getBoundingClientRect()
    if (!r) return
    const left = Math.min(Math.max(8, r.left), window.innerWidth - PICKER_WIDTH - 8)
    if (r.top > 230) {
      setPos({ left, bottom: window.innerHeight - r.top + 6 })
    } else {
      setPos({ left, top: r.bottom + 6 })
    }
  }

  useEffect(() => {
    if (!pos) return
    const close = () => setPos(null)
    const handleClickOutside = (e) => {
      if (pickerRef.current?.contains(e.target)) return
      if (buttonRef.current?.contains(e.target)) return
      close()
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('touchstart', handleClickOutside)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('touchstart', handleClickOutside)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [pos])

  return (
    <div className="relative inline-block">
      <button
        ref={buttonRef}
        onClick={() => (pos ? setPos(null) : open())}
        className="text-gray-400 hover:text-gray-600"
        title="React"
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
          className="translate-y-0.5"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M8 14s1.5 2 4 2 4-2 4-2" />
          <line x1="9" y1="9" x2="9.01" y2="9" />
          <line x1="15" y1="9" x2="15.01" y2="9" />
        </svg>
      </button>

      {pos &&
        createPortal(
          <div
            ref={pickerRef}
            style={{ position: 'fixed', left: pos.left, top: pos.top, bottom: pos.bottom }}
            className="bg-white border rounded-lg shadow-lg p-2 grid grid-cols-5 gap-1 z-[70] w-56 max-w-[90vw] max-h-64 overflow-y-auto"
          >
            {COMMON_EMOJI.map((emoji) => (
              <button
                key={emoji}
                onClick={() => {
                  onSelect(emoji)
                  setPos(null)
                }}
                className="text-lg hover:bg-gray-100 rounded p-1"
              >
                {emoji}
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  )
}

export default ReactionPicker