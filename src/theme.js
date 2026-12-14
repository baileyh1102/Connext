// Server color themes. Tailwind v4 reads its colors from CSS variables, so
// overriding --color-blue-*, --color-indigo-* and --color-gray-* recolors the whole app.

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
const GRAY_L = [0.98, 0.96, 0.91, 0.84, 0.66, 0.51, 0.39, 0.28, 0.18, 0.1, 0.05]

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  let h = 0, s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
  }
  return [h, s, l]
}

function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360
  s = Math.max(0, Math.min(1, s))
  l = Math.max(0, Math.min(1, l))
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let r = 0, g = 0, b = 0
  if (h < 60) [r, g, b] = [c, x, 0]
  else if (h < 120) [r, g, b] = [x, c, 0]
  else if (h < 180) [r, g, b] = [0, c, x]
  else if (h < 240) [r, g, b] = [0, x, c]
  else if (h < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  const to = (v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')
  return `#${to(r)}${to(g)}${to(b)}`
}

function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16)
  return rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255)
}

// 11 shades of one color, with `baseHex` sitting at `anchorStep`
function buildScale(baseHex, anchorStep, minL, maxL, minS) {
  let [h, s, l] = hexToHsl(baseHex)
  l = Math.max(minL, Math.min(maxL, l))
  s = Math.max(minS, s)
  const a = STEPS.indexOf(anchorStep)
  return STEPS.map((step, i) => {
    let L
    if (i === a) L = l
    else if (i < a) L = 0.97 + (l - 0.97) * (i / a)
    else L = l + (0.08 - l) * ((i - a) / (STEPS.length - 1 - a))
    return [step, hslToHex(h, s, L)]
  })
}

let applied = []

export function clearTheme() {
  const root = document.documentElement
  applied.forEach((name) => root.style.removeProperty(name))
  root.classList.remove('server-themed')
  applied = []
}

export function applyTheme(theme) {
  clearTheme()
  if (!theme || theme.mode !== 'logo' || !theme.primary || !theme.accent) return
  const root = document.documentElement
  const set = (name, value) => { root.style.setProperty(name, value); applied.push(name) }
  root.classList.add('server-themed')

  // primary replaces the blues (buttons, links), kept dark enough for white text
  buildScale(theme.accent, 600, 0.3, 0.47, 0.45).forEach(([step, hex]) => set(`--color-blue-${step}`, hex))

  // accent replaces the indigos (bottom bar, server rail)
  buildScale(theme.primary, 700, 0.15, 0.42, 0.3).forEach(([step, hex]) => set(`--color-indigo-${step}`, hex))

  // grays pick up a faint tint of the accent hue
  const [ah, as] = hexToHsl(theme.primary)
  const tintDark = Math.max(0.06, Math.min(0.16, as * 0.25))
  const tintLight = Math.max(0.12, Math.min(0.32, as * 0.6))
  STEPS.forEach((step, i) => set(`--color-gray-${step}`, hslToHex(ah, GRAY_L[i] > 0.8 ? tintLight : tintDark, GRAY_L[i])))
}

function hueDist(a, b) {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

function avgHue(list) {
  let x = 0, y = 0
  list.forEach((p) => { x += Math.cos((p.h * Math.PI) / 180); y += Math.sin((p.h * Math.PI) / 180) })
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

function avg(list, key) {
  return list.reduce((sum, p) => sum + p[key], 0) / list.length
}

function dominantHue(list) {
  const BUCKETS = 24
  const counts = Array(BUCKETS).fill(0)
  list.forEach((p) => { counts[Math.floor((p.h / 360) * BUCKETS) % BUCKETS]++ })
  const best = counts.indexOf(Math.max(...counts))
  return ((best + 0.5) / BUCKETS) * 360
}

// Reads a picture and returns { primary, accent } as hex colors, or null if it can't
export function extractPalette(url) {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const size = 96
        const scale = Math.min(size / img.width, size / img.height, 1)
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(img, 0, 0, w, h)
        const { data } = ctx.getImageData(0, 0, w, h)

        const px = []
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue
          const [hh, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2])
          if (l > 0.93 || l < 0.07 || s < 0.18) continue // skip white, black and gray
          px.push({ h: hh, s, l })
        }
        if (px.length < 20) return resolve(null)

        // primary: the BRIGHTEST shades of the biggest color
        const domHue = dominantHue(px)
        const dom = px.filter((p) => hueDist(p.h, domHue) <= 22).sort((a, b) => b.l - a.l)
        const top = dom.slice(0, Math.max(5, Math.floor(dom.length * 0.25)))
        const primary = hslToHex(avgHue(top), avg(top, 's'), avg(top, 'l'))

        // accent: the biggest of the DARKER colors
        const dark = px.filter((p) => p.l < 0.42)
        let accent
        if (dark.length >= px.length * 0.04) {
          const darkHue = dominantHue(dark)
          const group = dark.filter((p) => hueDist(p.h, darkHue) <= 22)
          accent = hslToHex(avgHue(group), avg(group, 's'), avg(group, 'l'))
        } else {
          accent = hslToHex(avgHue(top), avg(top, 's'), 0.28) // no dark color in the logo: darken the primary
        }
        resolve({ primary, accent })
      } catch (err) {
        resolve(null) // e.g. the image host does not allow reading pixels
      }
    }
    img.onerror = () => resolve(null)
    img.src = url + (url.includes('?') ? '&' : '?') + '_=theme' // avoids a cached copy without CORS
  })
}