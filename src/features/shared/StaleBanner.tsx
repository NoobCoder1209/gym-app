/** Shown when the record being edited changed on another device; saving is blocked until reload. */
export function StaleBanner({ onReload }: { onReload: () => void }) {
  return (
    <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-2">
      <span className="text-[14px]">Updated on another device. Reload?</span>
      <button type="button" onClick={onReload} className="min-h-11 shrink-0 rounded-lg px-3 font-bold text-accent">
        Reload
      </button>
    </div>
  )
}
