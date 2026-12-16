import { useEffect, useState } from 'react'
import { blanks, EMAIL_DRAFTS, fill } from './emailDrafts'

const field = 'w-full rounded border border-neutral-300 bg-transparent px-2 py-1 text-sm dark:border-neutral-700'
const btn = 'rounded border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'

export function EmailDrafts() {
  const [index, setIndex] = useState(0)
  const [values, setValues] = useState<Record<string, string>>({})
  // The textarea is editable; changing a blank or the draft rebuilds it from the draft.
  const [edited, setEdited] = useState<string | null>(null)
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null)
  const draft = EMAIL_DRAFTS[index]
  const names = blanks(`${draft.subject}\n${draft.body}`)
  const generated = fill(`Subject: ${draft.subject}\n\n${draft.body}`, values)
  const text = edited ?? generated

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 2000)
    return () => clearTimeout(t)
  }, [copied])

  function copy() {
    try {
      void navigator.clipboard.writeText(text).then(() => setCopied('ok'), () => setCopied('failed'))
    } catch {
      setCopied('failed')
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Draft">
        {EMAIL_DRAFTS.map((d, i) => (
          <button
            key={d.name}
            type="button"
            aria-pressed={i === index}
            onClick={() => { setIndex(i); setValues({}); setEdited(null) }}
            className={`${btn} ${i === index ? 'bg-neutral-200 font-medium dark:bg-neutral-800' : ''}`}
          >
            {d.name}
          </button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {names.map((n) => (
          <label key={n} className="text-sm">
            <span className="mb-0.5 block text-neutral-500">{n}</span>
            <input
              className={field}
              value={values[n] ?? ''}
              onChange={(e) => { setValues({ ...values, [n]: e.target.value }); setEdited(null) }}
            />
          </label>
        ))}
      </div>
      <textarea aria-label="Preview" rows={14} className={`${field} font-mono`} value={text} onChange={(e) => setEdited(e.target.value)} />
      <button type="button" onClick={copy} className={btn}>{copied === 'ok' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy'}</button>
    </div>
  )
}
