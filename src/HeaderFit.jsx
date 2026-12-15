import { useEffect, useRef, useState } from 'react'

const DOTS_W = 24

// Splits the page nav into its individual buttons so they can hide one at a time
function getItems(inner) {
  const out = []
  Array.from(inner.children).forEach((el) => {
    if (el.hasAttribute('data-fit-group')) {
      let g = el.firstElementChild
      while (g && g.children.length === 1) g = g.firstElementChild
      if (g && g.children.length > 1) {
        out.push(...g.children)
        return
      }
    }
    out.push(el)
  })
  return out
}

export default function HeaderFit({ children }) {
  const outerRef = useRef(null)
  const innerRef = useRef(null)
  const [clipW, setClipW] = useState(null)
  const [clipped, setClipped] = useState(false)

  useEffect(() => {
    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return
    const header = outer.parentElement
    const logo = header.querySelector('[data-header-logo]')

    const measure = () => {
      const items = getItems(inner)
      items.forEach((el) => { el.style.visibility = '' })
      if (!logo || getComputedStyle(logo).display === 'none') {
        setClipW(null)
        setClipped(false)
        return
      }
      const avail = Math.max(0, logo.getBoundingClientRect().left - outer.getBoundingClientRect().left - 12)
      const innerLeft = inner.getBoundingClientRect().left
      const visible = items.filter((el) => el.getBoundingClientRect().width > 0)
      const natural = visible.length
        ? Math.max(...visible.map((el) => el.getBoundingClientRect().right)) - innerLeft
        : 0
      if (natural <= avail) {
        setClipW(null)
        setClipped(false)
        return
      }
      const limit = Math.max(0, avail - DOTS_W)
      let cut = false
      visible.forEach((el) => {
        if (cut || el.getBoundingClientRect().right - innerLeft > limit) {
          cut = true
          el.style.visibility = 'hidden'
        }
      })
      setClipW(limit)
      setClipped(true)
    }

    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(header)
    ro.observe(inner)
    if (logo) ro.observe(logo)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  return (
    <div ref={outerRef} className="flex items-center min-w-0">
      <div className="overflow-hidden" style={clipW == null ? undefined : { width: clipW }}>
        <div ref={innerRef} className="flex items-center gap-2 md:gap-4 w-max">
          {children}
        </div>
      </div>
      {clipped && (
        <span aria-hidden="true" className="w-6 text-center text-gray-400 font-bold select-none">...</span>
      )}
    </div>
  )
}