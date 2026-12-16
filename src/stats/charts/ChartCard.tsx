import { useState, type ReactNode } from 'react'
import { H, W } from './chartKit'

export interface TableData { head: string[]; rows: string[][] }

export type CardStatus = 'loading' | 'empty' | 'ready'

/**
 * The frame every chart shares: title, the Show table twin, and the three states. Loading and empty keep
 * the chart's own aspect ratio, so nothing shifts when the data arrives.
 */
export function ChartCard({ title, status, table, aspect = W / H, children, className = '' }: {
  title: string
  status: CardStatus
  table: TableData
  aspect?: number
  children: ReactNode
  className?: string
}) {
  const [showTable, setShowTable] = useState(false)
  const ready = status === 'ready'
  const box = 'flex w-full items-center justify-center rounded bg-neutral-50 text-sm dark:bg-neutral-900/50'
  return (
    <figure className={`min-w-0 space-y-2 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <figcaption className="text-sm font-medium">{title}</figcaption>
        <button
          type="button"
          aria-pressed={ready && showTable}
          disabled={!ready}
          onClick={() => setShowTable((v) => !v)}
          className={`rounded px-2 py-0.5 text-xs text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 ${ready ? '' : 'invisible'}`}
        >
          {showTable ? 'Hide table' : 'Show table'}
        </button>
      </div>
      {status === 'loading' && <div aria-hidden="true" className={box} style={{ aspectRatio: String(aspect) }} />}
      {status === 'empty' && <div className={`${box} text-neutral-500`} style={{ aspectRatio: String(aspect) }}>No data yet</div>}
      {ready && !showTable && children}
      {ready && showTable && (
        <div className="max-h-64 overflow-auto rounded border border-neutral-200 dark:border-neutral-800">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">{title}</caption>
            <thead className="sticky top-0 bg-neutral-50 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
              <tr>{table.head.map((h) => <th key={h} scope="col" className="whitespace-nowrap px-2 py-1 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="tabular-nums">
              {table.rows.map((r) => (
                <tr key={r[0]} className="border-t border-neutral-100 dark:border-neutral-800">
                  {r.map((c, i) => (i === 0
                    ? <th key={i} scope="row" className="whitespace-nowrap px-2 py-1 font-normal text-neutral-600 dark:text-neutral-400">{c}</th>
                    : <td key={i} className="whitespace-nowrap px-2 py-1">{c}</td>))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  )
}
