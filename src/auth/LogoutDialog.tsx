export function LogoutDialog({ onCancel, onDiscard }: { onCancel: () => void; onDiscard: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div
        role="dialog"
        aria-modal="true"
        onKeyDown={(e) => { if (e.key === 'Escape') onCancel() }}
        className="w-80 rounded-lg bg-neutral-900 p-5 text-neutral-100 shadow-xl"
      >
        <p className="mb-4">Not uploaded yet. Stay logged in or discard.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded bg-neutral-700 px-3 py-1.5">
            Stay logged in
          </button>
          <button type="button" onClick={onDiscard} className="rounded bg-red-600 px-3 py-1.5">
            Discard and log out
          </button>
        </div>
      </div>
    </div>
  )
}
