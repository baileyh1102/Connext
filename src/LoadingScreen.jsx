import mascot from './assets/Mascot.png'

// Mascot with three bouncing dots on its right.
// full = covers the whole screen (app startup). Without it, it fills the space it is placed in.
export default function LoadingScreen({ full = false }) {
  return (
    <div
      className={`flex items-center justify-center gap-3 ${
        full ? 'fixed inset-0 z-[100] bg-gray-100' : 'w-full py-16'
      }`}
    >
      <img src={mascot} alt="" className="h-16 w-auto loader-mascot select-none" draggable="false" />
      <div className="flex items-end gap-1.5 pb-3">
        <span className="loader-dot" style={{ animationDelay: '0s' }} />
        <span className="loader-dot" style={{ animationDelay: '0.15s' }} />
        <span className="loader-dot" style={{ animationDelay: '0.3s' }} />
      </div>
    </div>
  )
}