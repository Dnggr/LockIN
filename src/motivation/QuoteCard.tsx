import { useMemo } from 'react'
import type { DateStr } from '../tasks/dates'
import { quoteOfDay } from './motivationModel'
import { useMotivationStore } from './motivationStore'

export function QuoteCard({ date }: { date: DateStr }) {
  const quotes = useMotivationStore((s) => s.quotes)
  const q = useMemo(() => quoteOfDay(date, quotes.filter((x) => x.deletedAt == null)), [date, quotes])
  return (
    <figure className="rounded border border-neutral-200 p-4 dark:border-neutral-800">
      <blockquote className="italic">“{q.text}”</blockquote>
      {q.author && <figcaption className="mt-1 text-sm text-neutral-500">{q.author}</figcaption>}
    </figure>
  )
}
