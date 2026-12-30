import { useState } from 'react'
import { btn, Dialog, main } from './Dialog'
import type { Scope } from './eventEdits'

const TEXT: Record<Scope, string> = { one: 'This event', later: 'This and later events', all: 'All events' }

/** For a repeating event: which of them. */
export function ScopeDialog({ verb, scopes, onPick, onClose }: { verb: 'Change' | 'Delete'; scopes: Scope[]; onPick(scope: Scope): void; onClose(): void }) {
  const [scope, setScope] = useState<Scope>(scopes[0])
  return (
    <Dialog label={`${verb} repeating event`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onPick(scope) }}>
        <div role="radiogroup" aria-label="Which ones" className="space-y-1">
          {scopes.map((s, i) => (
            <label key={s} className="flex items-center gap-2 py-1 text-sm">
              <input type="radio" name="scope" checked={scope === s} onChange={() => setScope(s)} {...(i === 0 ? { 'data-autofocus': '' } : {})} />
              {TEXT[s]}
            </label>
          ))}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn}>Cancel</button>
          <button type="submit" className={main}>{verb}</button>
        </div>
      </form>
    </Dialog>
  )
}
