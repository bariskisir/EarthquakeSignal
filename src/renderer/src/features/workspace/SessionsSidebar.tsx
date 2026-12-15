import { SIDEBAR_WIDTH_LIMITS } from '@shared/constants'
import { filterSessionsByMagnitude } from '@shared/earthquakeFilters'
import type { EarthquakeFilter, SessionSummary } from '@shared/types'
import { ChevronLeft, ChevronRight, FileText, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSessionCommands } from '@renderer/hooks/useSessionCommands'
import { useSettingsCommands } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { FloatingMenu, type MenuItem } from '@renderer/ui/DropdownMenu'
import { Tooltip } from '@renderer/ui/Feedback'
import { TextField } from '@renderer/ui/Fields'
import { ConfirmModal, Modal } from '@renderer/ui/Modal'
import { formatDate } from '@renderer/utils/formatters'
import styles from './SessionsSidebar.module.css'

const FILTER_OPTIONS: EarthquakeFilter[] = ['all', '3', '4', '5']
const PAGE_SIZE = 50

export const SessionsSidebar = (): React.JSX.Element => {
  const sessions = useAppSelector((state) => state.sessions)
  const currentSession = useAppSelector((state) => state.currentSession)
  const earthquakeFilter = useAppSelector((state) => state.earthquakeFilter)
  const timeFormat = useAppSelector((state) => state.settings.timeFormat)
  const fullscreenActive = useAppSelector((state) => state.fullscreenEarthquake !== null)
  const sidebarWidth = useAppSelector((state) => state.sessionsSidebarWidth)
  const actions = useSessionCommands()
  const { saveSettings } = useSettingsCommands()
  const { t } = useTranslation()
  const [renameTarget, setRenameTarget] = useState<SessionSummary | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false)
  const [deletingAll, setDeletingAll] = useState(false)
  const [page, setPage] = useState(1)
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const [menu, setMenu] = useState<{
    anchor: { x: number; y: number }
    items: MenuItem[]
  } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const lastSessionIdRef = useRef<string | null>(null)
  const resizeCleanupRef = useRef<(() => void) | null>(null)

  const filteredSessions = useMemo(
    () => filterSessionsByMagnitude(sessions, earthquakeFilter),
    [sessions, earthquakeFilter],
  )
  const pageCount = Math.max(1, Math.ceil(filteredSessions.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const pageStart = (safePage - 1) * PAGE_SIZE
  const visibleSessions = filteredSessions.slice(pageStart, pageStart + PAGE_SIZE)

  useEffect(() => {
    setPage((current) => Math.min(current, pageCount))
  }, [pageCount])

  useEffect(() => {
    const currentId = currentSession?.id ?? null
    if (currentId === lastSessionIdRef.current) return
    lastSessionIdRef.current = currentId
    if (!currentId) return
    const index = filteredSessions.findIndex((item) => item.id === currentId)
    if (index >= 0) setPage(Math.floor(index / PAGE_SIZE) + 1)
  }, [currentSession, filteredSessions])

  const goToPage = (nextPage: number): void => {
    setPage(nextPage)
    listRef.current?.scrollTo({ top: 0 })
  }

  const applyFilter = (option: EarthquakeFilter): void => {
    actions.clearSession()
    if (option === earthquakeFilter) return
    appStore.setEarthquakeFilter(option)
    setPage(1)
    void saveSettings({ earthquakeFilter: option })
  }

  useEffect(() => () => resizeCleanupRef.current?.(), [])

  useEffect(() => {
    if (fullscreenActive) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      if (filteredSessions.length === 0) return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        target.closest('input, textarea, [contenteditable="true"], [role="dialog"], [role="menu"]')
      ) {
        return
      }
      event.preventDefault()
      const currentIndex = currentSession
        ? filteredSessions.findIndex((item) => item.id === currentSession.id)
        : -1
      const nextIndex =
        event.key === 'ArrowDown'
          ? (currentIndex + 1) % filteredSessions.length
          : (currentIndex - 1 + filteredSessions.length) % filteredSessions.length
      const item = filteredSessions[nextIndex]
      if (item) void actions.openSession(item.id)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [filteredSessions, currentSession, fullscreenActive, actions])

  useEffect(() => {
    if (!currentSession) return
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [currentSession])

  const displayTitle = (item: SessionSummary): string =>
    item.isDefaultTitle ? t('sessions.newSession') : item.title

  const beginRename = (item: SessionSummary): void => {
    setRenameTarget(item)
    setRenameValue(displayTitle(item))
  }

  const commitRename = async (): Promise<void> => {
    if (!renameTarget || !renameValue.trim()) return
    setRenaming(true)
    const renamed = await actions.renameSession(renameTarget.id, renameValue.trim())
    setRenaming(false)
    if (renamed) setRenameTarget(null)
  }

  const handleDeleteAll = async (): Promise<void> => {
    if (deletingAll) return
    setDeletingAll(true)
    try {
      await actions.deleteAllSessions(earthquakeFilter)
      setConfirmDeleteAll(false)
    } finally {
      setDeletingAll(false)
    }
  }

  const openSessionMenu = (event: React.MouseEvent, item: SessionSummary): void => {
    event.preventDefault()
    setMenu({
      anchor: { x: event.clientX, y: event.clientY },
      items: [
        {
          key: 'rename',
          icon: <Pencil size={14} />,
          label: t('common.rename'),
          onSelect: () => beginRename(item),
        },
        {
          key: 'delete',
          icon: <Trash2 size={14} />,
          label: t('common.delete'),
          danger: true,
          dividerBefore: true,
          disabled: deletingAll,
          onSelect: () => void actions.deleteSession(item.id),
        },
      ],
    })
  }

  const displayWidth = dragWidth ?? sidebarWidth

  const clampWidth = (raw: number): number => {
    const viewportMax = Math.max(SIDEBAR_WIDTH_LIMITS.min, window.innerWidth - 260)
    const upper = Math.min(SIDEBAR_WIDTH_LIMITS.max, viewportMax)
    return Math.min(upper, Math.max(SIDEBAR_WIDTH_LIMITS.min, Math.round(raw)))
  }

  const beginResize = (event: React.PointerEvent<HTMLButtonElement>): void => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const startX = event.clientX
    const startWidth = displayWidth
    let latestWidth = startWidth
    setDragWidth(startWidth)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    const move = (pointerEvent: PointerEvent): void => {
      latestWidth = clampWidth(startWidth + (pointerEvent.clientX - startX))
      setDragWidth(latestWidth)
    }

    const cleanup = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      resizeCleanupRef.current = null
    }

    const stop = (): void => {
      cleanup()
      setDragWidth(null)
      appStore.setSessionsSidebarWidth(latestWidth)
    }

    resizeCleanupRef.current = cleanup
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  return (
    <>
      <aside
        className={`${styles.container} ${dragWidth !== null ? styles.resizing : ''}`}
        style={{ width: `${displayWidth}px`, flexBasis: `${displayWidth}px` }}
      >
        <header className={styles.header}>
          <div className={styles.filterGroup}>
            {FILTER_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={`${styles.filterButton} ${earthquakeFilter === option ? styles.filterActive : ''}`}
                onClick={() => applyFilter(option)}
              >
                {option === 'all' ? t('sessions.all') : `${option}+`}
              </button>
            ))}
          </div>
          <div className={styles.headerActions}>
            <Tooltip title={t('sessions.deleteAll')}>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('sessions.deleteAll')}
                disabled={deletingAll || filteredSessions.length === 0}
                icon={<Trash2 size={15} />}
                onClick={() => setConfirmDeleteAll(true)}
              />
            </Tooltip>
          </div>
        </header>

        <div
          className={styles.scrollArea}
          ref={listRef}
          role="listbox"
          aria-label={t('nav.sessions')}
        >
          {filteredSessions.length === 0 ? (
            <div className={styles.emptyWrap}>{t('sessions.emptyTitle')}</div>
          ) : (
            <div className={styles.list}>
              {visibleSessions.map((item) => {
                const active = currentSession?.id === item.id
                return (
                  <div
                    key={item.id}
                    role="option"
                    aria-selected={active}
                    data-active={active}
                    className={`${styles.item} ${active ? styles.active : ''}`}
                    onContextMenu={(event) => openSessionMenu(event, item)}
                  >
                    <button
                      type="button"
                      className={styles.openButton}
                      onClick={() => void actions.openSession(item.id)}
                    >
                      <span className={styles.fileIcon}>
                        <FileText size={14} />
                      </span>
                      <span className={styles.itemBody}>
                        <span className={styles.itemTitle}>{displayTitle(item)}</span>
                        <span className={styles.itemMeta}>
                          {formatDate(item.createdAt, timeFormat)}
                        </span>
                      </span>
                    </button>
                    <Tooltip title={t('common.delete')}>
                      <Button
                        className={styles.deleteButton}
                        variant="ghost"
                        size="sm"
                        aria-label={t('common.delete')}
                        disabled={deletingAll}
                        icon={<Trash2 size={13} />}
                        onClick={() => void actions.deleteSession(item.id)}
                      />
                    </Tooltip>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {pageCount > 1 && (
          <footer className={styles.pagination}>
            <Tooltip title={t('sessions.previousPage')}>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('sessions.previousPage')}
                disabled={safePage <= 1}
                icon={<ChevronLeft size={15} />}
                onClick={() => goToPage(safePage - 1)}
              />
            </Tooltip>
            <span className={styles.pageStatus}>
              {t('sessions.pageStatus', { page: safePage, pages: pageCount })}
            </span>
            <Tooltip title={t('sessions.nextPage')}>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('sessions.nextPage')}
                disabled={safePage >= pageCount}
                icon={<ChevronRight size={15} />}
                onClick={() => goToPage(safePage + 1)}
              />
            </Tooltip>
          </footer>
        )}

        <button
          type="button"
          aria-label={t('sidebar.resize')}
          className={`${styles.resizeHandle} ${dragWidth !== null ? styles.resizeHandleActive : ''}`}
          onPointerDown={beginResize}
          onDoubleClick={() => appStore.setSessionsSidebarWidth(SIDEBAR_WIDTH_LIMITS.default)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault()
              appStore.setSessionsSidebarWidth(displayWidth - 12)
            } else if (event.key === 'ArrowRight') {
              event.preventDefault()
              appStore.setSessionsSidebarWidth(displayWidth + 12)
            }
          }}
        />
      </aside>

      <FloatingMenu
        open={menu !== null}
        anchor={menu?.anchor ?? null}
        items={menu?.items ?? []}
        onClose={() => setMenu(null)}
      />

      <Modal
        open={renameTarget !== null}
        title={t('sessions.renameSession')}
        onClose={() => setRenameTarget(null)}
        footer={
          <>
            <Button onClick={() => setRenameTarget(null)} disabled={renaming}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={renaming}
              disabled={!renameValue.trim()}
              onClick={() => void commitRename()}
            >
              {t('common.rename')}
            </Button>
          </>
        }
      >
        <TextField
          value={renameValue}
          maxLength={200}
          ariaLabel={t('sessions.renameSession')}
          onChange={setRenameValue}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void commitRename()
          }}
        />
      </Modal>

      <ConfirmModal
        open={confirmDeleteAll}
        title={t('sessions.deleteAll')}
        description={t('sessions.deleteAll')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        loading={deletingAll}
        onConfirm={() => void handleDeleteAll()}
        onCancel={() => setConfirmDeleteAll(false)}
      />
    </>
  )
}
