import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { matchPath, NavLink, useLocation, useNavigate } from 'react-router'
import { buildTree, descendantIds, orderBetween, type Page, type TreeNode } from './pageModel'
import { createPage, restorePage, savePage, trashPage } from './pagesRepo'
import { usePagesStore } from './pagesStore'
import { autosaver } from './autosaverInstance'
import { dropLiveTitles, useLiveTitles } from './liveTitles'
import { requestNoteFocus } from './noteFocus'
import { createRootPage } from './newPage'
import { createTemplate, TEMPLATE_TOO_LARGE } from '../templates/templatesRepo'
import { useTemplatesStore } from '../templates/templatesStore'
import { isOnline } from '../sync/index'
import { showToast } from '../ui/toast'
import { useGlide } from '../ui/useGlide'

export const pageLabel = (p: Page) => p.title || 'Untitled'

/**
 * New order for `activeId` dropped on `overId` within one sibling list, or null when nothing
 * should be written. Only the moved page changes. When the neighbours are too close for a
 * number between them (no rebalance in Phase 1) the move is skipped with a warning.
 */
export function siblingDropOrder(siblings: Page[], activeId: string, overId: string): number | null {
  const from = siblings.findIndex((p) => p.id === activeId)
  const to = siblings.findIndex((p) => p.id === overId)
  if (from < 0 || to < 0 || from === to) return null
  const moved = arrayMove(siblings, from, to)
  const prev = moved[to - 1]
  const next = moved[to + 1]
  const order = orderBetween(prev?.order ?? null, next?.order ?? null)
  if ((prev && order === prev.order) || (next && order === next.order)) {
    console.warn('Page order precision exhausted; move skipped', activeId)
    return null
  }
  return order
}

/** Creates a root page after the last one and opens it. */
export function useNewRootPage(): () => void {
  const navigate = useNavigate()
  return () => {
    const id = createRootPage()
    requestNoteFocus(id, 'title')
    navigate(`/page/${id}`)
  }
}

interface Menu { id: string }

export function PageTree() {
  const storedPages = usePagesStore((s) => s.pages)
  const liveTitles = useLiveTitles((s) => s.titles)
  // A title still being typed shows at once; it is dropped when the saved one catches up.
  const pages = useMemo(
    () => storedPages.map((p) => (liveTitles[p.id] !== undefined && liveTitles[p.id] !== p.title ? { ...p, title: liveTitles[p.id] } : p)),
    [storedPages, liveTitles],
  )
  useEffect(() => {
    dropLiveTitles(storedPages.filter((p) => liveTitles[p.id] === p.title).map((p) => p.id))
  }, [storedPages, liveTitles])
  const pagesReady = usePagesStore((s) => s.loaded && (s.serverSynced || !isOnline()))
  const tree = useMemo(() => buildTree(pages), [pages])
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [menu, setMenu] = useState<Menu | null>(null)
  const navigate = useNavigate()
  const location = useLocation()
  const box = useRef<HTMLDivElement>(null)
  // A note dropped by hand is already where it belongs.
  const dropped = useRef(-Infinity)
  useGlide(box, 'data-page-row', { still: () => performance.now() - dropped.current < 600 })
  const newRootPage = useNewRootPage()

  const sensors = useSensors(
    // A small distance keeps clicks on links and buttons working. MouseSensor, not PointerSensor:
    // PointerSensor also claims touch pointerdowns and would shadow TouchSensor (long-press to drag).
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  // Where focus was when the menu opened: Esc gives it back there.
  const menuOpener = useRef<Element | null>(null)
  const openMenu = (id: string) => {
    // A-3: a right-click inside the open menu comes back here; the opener must stay the row's own control.
    if (menu?.id !== id) menuOpener.current = document.activeElement
    setMenu({ id })
  }
  // A-2: an action that stays on the page gives focus back to the opener once the menu is gone.
  const refocusAfterClose = useRef(false)
  const closeMenuKeepFocus = () => {
    refocusAfterClose.current = true
    setMenu(null)
  }
  useEffect(() => {
    if (menu !== null || !refocusAfterClose.current) return
    refocusAfterClose.current = false
    const el = menuOpener.current
    if (el instanceof HTMLElement && el.isConnected) el.focus()
  }, [menu])
  useEffect(() => {
    if (!menu) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setMenu(null)
      const el = menuOpener.current
      if (el instanceof HTMLElement && el.isConnected) el.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu])

  const toggle = (id: string) =>
    setCollapsed((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const addSubpage = (node: TreeNode) => {
    const last = node.children[node.children.length - 1]?.page
    const id = createPage(usePagesStore.getState().ctx(), {
      parentId: node.page.id,
      order: orderBetween(last?.order ?? null, null),
    })
    setCollapsed((s) => {
      const n = new Set(s)
      n.delete(node.page.id)
      return n
    })
    requestNoteFocus(id, 'title')
    navigate(`/page/${id}`)
  }

  const moveToTrash = (id: string) => {
    setMenu(null)
    const { pages: all, ctx } = usePagesStore.getState()
    const page = all.find((p) => p.id === id)
    if (!page || page.deletedAt !== null) return
    trashPage(ctx(), all, id)
    showToast('Moved to Trash', {
      action: { label: 'Undo', run: () => restorePage(usePagesStore.getState().ctx(), usePagesStore.getState().pages, id) },
    })
    const open = matchPath('/page/:id', location.pathname)?.params.id
    if (open && (open === id || descendantIds(all, id).includes(open))) navigate('/notes')
  }

  const saveAsTemplate = (id: string) => {
    closeMenuKeepFocus()
    const page = usePagesStore.getState().pages.find((p) => p.id === id)
    if (!page) return
    const result = createTemplate(useTemplatesStore.getState().ctx(), { name: pageLabel(page), content: autosaver.pendingContent(id) ?? page.content })
    showToast(result === TEMPLATE_TOO_LARGE ? TEMPLATE_TOO_LARGE : 'Saved as template')
  }

  const setPinned = (id: string, pinned: boolean) => {
    closeMenuKeepFocus()
    savePage(usePagesStore.getState().ctx(), id, { pinned })
  }
  const pinned = useMemo(
    () => pages.filter((p) => p.pinned && p.deletedAt === null).sort((a, b) => Number(a.title === '') - Number(b.title === '') || a.title.localeCompare(b.title)),
    [pages],
  )

  const siblingsOf = (parentId: string | null): Page[] | null => {
    if (parentId === null) return tree.map((n) => n.page)
    const find = (nodes: TreeNode[]): TreeNode | null => {
      for (const n of nodes) {
        if (n.page.id === parentId) return n
        const hit = find(n.children)
        if (hit) return hit
      }
      return null
    }
    return find(tree)?.children.map((n) => n.page) ?? null
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    dropped.current = performance.now()
    if (!over || active.id === over.id) return
    const byId = new Map(pages.map((p) => [p.id, p]))
    const a = byId.get(String(active.id))
    const o = byId.get(String(over.id))
    // Within the same parent only.
    if (!a || !o || a.parentId !== o.parentId) return
    const siblings = siblingsOf(a.parentId)
    if (!siblings) return
    const order = siblingDropOrder(siblings, a.id, o.id)
    if (order === null) return
    savePage(usePagesStore.getState().ctx(), a.id, { order })
  }

  // The keyboard's way to reorder: one step among the siblings.
  const moveBy = (id: string, step: -1 | 1) => {
    closeMenuKeepFocus()
    const page = pages.find((p) => p.id === id)
    const siblings = page && siblingsOf(page.parentId)
    const neighbour = siblings?.[(siblings?.findIndex((p) => p.id === id) ?? 0) + step]
    if (!siblings || !neighbour) return
    const order = siblingDropOrder(siblings, id, neighbour.id)
    if (order !== null) savePage(usePagesStore.getState().ctx(), id, { order })
  }

  const renderList = (nodes: TreeNode[], depth: number) => (
    <SortableContext items={nodes.map((n) => n.page.id)} strategy={verticalListSortingStrategy}>
      <ul role={depth === 0 ? 'tree' : 'group'} aria-label={depth === 0 ? 'Pages' : undefined}>
        {nodes.map((node, i) => (
          <Row
            key={node.page.id}
            node={node}
            depth={depth}
            expanded={!collapsed.has(node.page.id)}
            menuOpen={menu?.id === node.page.id}
            onToggle={() => toggle(node.page.id)}
            onAdd={() => addSubpage(node)}
            canUp={i > 0}
            canDown={i < nodes.length - 1}
            onMove={(step) => moveBy(node.page.id, step)}
            onAddFromMenu={() => { setMenu(null); addSubpage(node) }}
            onMenu={() => openMenu(node.page.id)}
            onCloseMenu={() => setMenu(null)}
            onTrash={() => moveToTrash(node.page.id)}
            onSaveTemplate={() => saveAsTemplate(node.page.id)}
            onPin={() => setPinned(node.page.id, !node.page.pinned)}
            onHistory={() => { setMenu(null); navigate(`/page/${node.page.id}/history`) }}
          >
            {node.children.length > 0 && !collapsed.has(node.page.id) && renderList(node.children, depth + 1)}
          </Row>
        ))}
      </ul>
    </SortableContext>
  )

  return (
    <div className="text-sm">
      {pinned.length > 0 && (
        <section aria-labelledby="pinned-h" className="pb-1">
          <h2 id="pinned-h" className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">Pinned</h2>
          <ul aria-label="Pinned notes">
            {pinned.map((p) => (
              <li key={p.id} className="group relative flex items-center gap-0.5 rounded pr-1 hover:bg-neutral-200 dark:hover:bg-neutral-800">
                {/* The same indent as a tree row, so titles line up with the ones below. */}
                <span className="h-6 w-4 shrink-0" />
                <NavLink
                  to={`/page/${p.id}`}
                  title={pageLabel(p)}
                  className={({ isActive }) =>
                    `min-w-0 flex-1 truncate rounded px-1 py-1 ${
                      isActive ? 'font-medium text-neutral-900 dark:text-white' : 'text-neutral-700 dark:text-neutral-300'
                    } ${p.title ? '' : 'italic text-neutral-500'}`
                  }
                >
                  {pageLabel(p)}
                </NavLink>
                <button type="button" aria-label={`Unpin ${pageLabel(p)}`} title="Unpin" onClick={() => setPinned(p.id, false)} className={`${ICON_BTN} text-xs hoverable:opacity-0 hoverable:group-hover:opacity-100 hoverable:focus-visible:opacity-100`}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="flex items-center justify-between px-3 py-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Notes</h2>
        <button
          type="button"
          aria-label="New page"
          title="New page"
          onClick={newRootPage}
          className="rounded px-1.5 text-lg leading-none text-neutral-500 hover:bg-neutral-200 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
        >
          +
        </button>
      </div>
      {pagesReady && !pages.some((p) => p.deletedAt === null) && (
        <p className="px-3 py-1 text-xs text-neutral-500">No notes yet.</p>
      )}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <div ref={box}>{renderList(tree, 0)}</div>
      </DndContext>
    </div>
  )
}

interface RowProps {
  node: TreeNode
  depth: number
  expanded: boolean
  menuOpen: boolean
  onToggle(): void
  onAdd(): void
  canUp: boolean
  canDown: boolean
  onMove(step: -1 | 1): void
  onAddFromMenu(): void
  onMenu(): void
  onCloseMenu(): void
  onTrash(): void
  onSaveTemplate(): void
  onPin(): void
  onHistory(): void
  children?: ReactNode
}

// On devices that can hover, the row's buttons float over the right end of the row (no width while
// hidden) and appear on hover or keyboard focus. Touch screens have no hover: they stay inline.
const ACTIONS =
  'flex shrink-0 items-center hoverable:absolute hoverable:inset-y-0 hoverable:right-1 hoverable:rounded hoverable:bg-neutral-200 hoverable:opacity-0 hoverable:group-hover:opacity-100 hoverable:focus-within:opacity-100 hoverable:pointer-events-none hoverable:group-hover:pointer-events-auto hoverable:focus-within:pointer-events-auto dark:hoverable:bg-neutral-800'
const ICON_BTN =
  'flex h-6 w-6 shrink-0 items-center justify-center rounded text-neutral-500 hover:bg-neutral-300 hover:text-neutral-900 dark:hover:bg-neutral-700 dark:hover:text-neutral-100'

function Row({ node, depth, expanded, menuOpen, canUp, canDown, onMove, onAddFromMenu, onToggle, onAdd, onMenu, onCloseMenu, onTrash, onSaveTemplate, onPin, onHistory, children }: RowProps) {
  const { page } = node
  const label = pageLabel(page)
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: page.id,
  })
  const style: CSSProperties = {
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    transition,
    opacity: isDragging ? 0.5 : undefined,
  }
  const hasChildren = node.children.length > 0

  // The menu is fixed to the screen, not the sidebar list: the list clips it. Below the row, or above when there is no room.
  const rowRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  // Set before the first paint, so it never shows in the wrong place.
  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menuOpen || !rowRef.current || !menu) return
    const r = rowRef.current.getBoundingClientRect()
    const h = menu.offsetHeight
    const below = r.bottom + 4
    menu.style.top = `${below + h > window.innerHeight - 8 && r.top - 4 - h >= 8 ? r.top - 4 - h : below}px`
    menu.style.right = `${Math.max(8, window.innerWidth - r.right + 4)}px`
  }, [menuOpen])

  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'))
    if (items.length === 0) return
    e.preventDefault()
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[to].focus()
  }

  // One tab stop per row (the link); the rest is reached with the keys below.
  const onLinkKey = (e: React.KeyboardEvent<HTMLAnchorElement>) => {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      return onMenu()
    }
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const links = Array.from(e.currentTarget.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('a[data-tree-link]') ?? [])
      const next = links[links.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]
      e.preventDefault()
      next?.focus()
    } else if (hasChildren && ((e.key === 'ArrowLeft' && expanded) || (e.key === 'ArrowRight' && !expanded))) {
      e.preventDefault()
      onToggle()
    }
  }

  return (
    <li ref={setNodeRef} data-page-row={page.id} style={style} role="treeitem" aria-expanded={hasChildren ? expanded : undefined}>
      <div
        ref={rowRef}
        className="group relative flex items-center gap-0.5 rounded pr-1 hover:bg-neutral-200 dark:hover:bg-neutral-800"
        style={{ paddingLeft: depth * 14 }}
        onContextMenu={(e) => {
          e.preventDefault()
          if (!(e.target as Element).closest('[role="menu"]')) onMenu()
        }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${label}`}
            tabIndex={-1}
            onClick={onToggle}
            className={`${ICON_BTN} w-4!`}
          >
            <span className={`inline-block transition-transform ${expanded ? 'rotate-90' : ''}`}>›</span>
          </button>
        ) : (
          <span className="h-6 w-4 shrink-0" />
        )}
        <NavLink
          to={`/page/${page.id}`}
          title={label}
          data-tree-link=""
          onKeyDown={onLinkKey}
          className={({ isActive }) =>
            `min-w-0 flex-1 truncate rounded px-1 py-1 ${
              isActive ? 'font-medium text-neutral-900 dark:text-white' : 'text-neutral-700 dark:text-neutral-300'
            } ${page.title ? '' : 'italic text-neutral-500'}`
          }
        >
          {label}
        </NavLink>
        <div className={`${ACTIONS} ${menuOpen ? 'hoverable:opacity-100 hoverable:pointer-events-auto' : ''}`}>
          <button
            type="button"
            ref={setActivatorNodeRef}
            aria-label={`Reorder ${label}`}
            className={`${ICON_BTN} cursor-grab`}
            {...attributes}
            {...listeners}
            tabIndex={-1}
          >
            ⋮⋮
          </button>
          <button type="button" aria-label={`Add subpage to ${label}`} title="Add subpage" tabIndex={-1} onClick={onAdd} className={ICON_BTN}>
            +
          </button>
          <button
            type="button"
            aria-label={`More actions for ${label}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            tabIndex={-1}
            onClick={onMenu}
            className={ICON_BTN}
          >
            …
          </button>
        </div>
        {menuOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={onCloseMenu} onContextMenu={(e) => { e.preventDefault(); onCloseMenu() }} />
            <div
              ref={menuRef}
              role="menu"
              onKeyDown={onMenuKey}
              className="fx-menu fixed z-50 min-w-36 rounded-md border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
            >
              <button
                type="button"
                role="menuitem"
                autoFocus
                onClick={onPin}
                className="block w-full px-3 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                {page.pinned ? 'Unpin' : 'Pin to top'}
              </button>
              <button type="button" role="menuitem" onClick={onAddFromMenu} className="block w-full px-3 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800">
                Add subpage
              </button>
              <button type="button" role="menuitem" disabled={!canUp} onClick={() => onMove(-1)} className="block w-full px-3 py-1.5 text-left hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-neutral-800">
                Move up
              </button>
              <button type="button" role="menuitem" disabled={!canDown} onClick={() => onMove(1)} className="block w-full px-3 py-1.5 text-left hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-neutral-800">
                Move down
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={onSaveTemplate}
                className="block w-full px-3 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Save as template
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={onHistory}
                className="block w-full px-3 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Version history
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={onTrash}
                className="block w-full px-3 py-1.5 text-left text-red-600 hover:bg-neutral-100 dark:text-red-400 dark:hover:bg-neutral-800"
              >
                Move to Trash
              </button>
            </div>
          </>
        )}
      </div>
      {children}
    </li>
  )
}
