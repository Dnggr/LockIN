import { useLayoutEffect, useRef } from 'react'

export interface TipContent { title: string; value: string; note?: string }

/**
 * One readout over the plot. `leftPct` is the anchor as a share of the chart's width; the box is
 * clamped inside the chart so it can never leave the viewport. Text only, no markup from data.
 */
export function Tooltip({ leftPct, tip, above = false }: { leftPct: number; tip: TipContent; above?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const parent = el?.parentElement
    if (!el || !parent) return
    const anchor = (leftPct / 100) * parent.clientWidth
    el.style.left = `${Math.max(0, Math.min(parent.clientWidth - el.offsetWidth, anchor - el.offsetWidth / 2))}px`
  })
  return (
    <div
      ref={ref}
      role="status"
      className={`pointer-events-none absolute ${above ? 'bottom-full mb-1' : 'top-0'} z-10 max-w-[90%] rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-xs shadow-md dark:border-neutral-700 dark:bg-neutral-900`}
    >
      <div className="text-neutral-500 dark:text-neutral-400">{tip.title}</div>
      <div className="font-semibold text-neutral-900 dark:text-neutral-100">{tip.value}</div>
      {tip.note && <div className="text-neutral-500 dark:text-neutral-400">{tip.note}</div>}
    </div>
  )
}
