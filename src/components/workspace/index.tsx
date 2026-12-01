'use client'

import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import type { PayloadCMSDocument, SubmitAnnotation, DeleteAnnotationTicket } from '../../types.js'

import { documentKey } from '../../utils/field-target.js'
import { workspaceMemory } from '../../utils/workspace-memory.js'
import { annotationTicketClient } from '../../annotations/client.js'
import { SharedContentEditor } from '../shared-content/index.js'
import type { SharedTarget } from '../../utils/shared-content.js'
import { PreviewRefreshContext, usePreviewRefresh } from '../../hooks/use-preview-refresh.js'
import { EditorIcon, OakMark } from './icons.js'
import { VisualEditorToolbar } from '../toolbar/index.js'
import styles from './styles.module.scss'
import { useDotPosition } from './use-dot-position.js'
import { useDotDrag } from './use-dot-drag.js'
import { useStatusCollapse } from './use-status-collapse.js'
import { useWorkspaceLayout } from './use-workspace-layout.js'

export type WorkspaceSource = {
  /** Show a native collection creation link with this label. */
  createLabel?: string
  /** Enable configured page settings and locale discovery. */
  pageSettings?: boolean
  global?: boolean
  editable?: boolean
  label: string
  /** Sources without a preview resolver or shared editing open in the native admin. */
  previewURL?: (document: Record<string, unknown>, locale?: string) => string | undefined
  slug: string
  titleField?: string
}
type Entry = { id: string; label: string; url?: string; locale?: string }
type Language = { code: string; label: string; url: string; status: string }
type Mode = 'annotate' | 'browse' | 'edit'
const frameName = 'oak-visual-editor-canvas'

function isCanvas() {
  try {
    return (
      window.frameElement?.getAttribute('name') === frameName ||
      new URLSearchParams(window.location.search).get('visual-editor-canvas') === '1'
    )
  } catch {
    return false
  }
}

export function VisualEditorWorkspace({
  adminRoute = '/admin',
  apiRoute = '/api',
  documentInfo,
  sources,
  annotationTickets = false,
  preparePreview,
  submitAnnotation,
  deleteAnnotationTicket,
}: {
  adminRoute?: string
  apiRoute?: string
  documentInfo: PayloadCMSDocument
  sources: WorkspaceSource[]
  annotationTickets?: boolean
  submitAnnotation?: SubmitAnnotation
  deleteAnnotationTicket?: DeleteAnnotationTicket
  /** Renew the host's authenticated preview session before a route refresh. */
  preparePreview?: (signal: AbortSignal) => Promise<void>
}) {
  const ticketClient = useMemo(
    () => (annotationTickets ? annotationTicketClient(apiRoute) : undefined),
    [annotationTickets, apiRoute],
  )
  const [canvas] = useState(isCanvas)
  return (
    <PreviewRefreshContext.Provider value={preparePreview}>
      {canvas ? (
        <WorkspaceCanvas
          submitAnnotation={submitAnnotation ?? ticketClient?.submit}
          deleteAnnotationTicket={deleteAnnotationTicket ?? ticketClient?.delete}
          adminRoute={adminRoute}
          apiRoute={apiRoute}
          documentInfo={documentInfo}
        />
      ) : (
        <WorkspaceShell
          adminRoute={adminRoute}
          apiRoute={apiRoute}
          documentInfo={documentInfo}
          sources={sources}
        />
      )}
    </PreviewRefreshContext.Provider>
  )
}

function WorkspaceCanvas({
  submitAnnotation,
  deleteAnnotationTicket,
  adminRoute,
  apiRoute,
  documentInfo,
}: {
  submitAnnotation?: SubmitAnnotation
  deleteAnnotationTicket?: DeleteAnnotationTicket
  adminRoute: string
  apiRoute: string
  documentInfo: PayloadCMSDocument
}) {
  const refresh = usePreviewRefresh()
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.source === window.parent &&
        event.origin === window.location.origin &&
        event.data?.type === 'visual-editor:refresh-shared'
      )
        void refresh().catch((error) => console.error('Unable to refresh shared preview', error))
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [refresh])
  const [containers] = useState(() => {
    if (window.parent === window) {
      return undefined
    }
    try {
      const panelContainer = window.parent.document.getElementById('visual-editor-panel')
      const actionsContainer = window.parent.document.getElementById('visual-editor-actions')
      const headerContainer = window.parent.document.getElementById('visual-editor-heading')
      const annotationContainer = window.parent.document.getElementById('visual-editor-annotations')
      const historyContainer = window.parent.document.getElementById(
        'visual-editor-history-actions',
      )
      return panelContainer &&
        actionsContainer &&
        headerContainer &&
        annotationContainer &&
        historyContainer
        ? {
            actionsContainer,
            panelContainer,
            headerContainer,
            annotationContainer,
            historyContainer,
          }
        : undefined
    } catch {
      return undefined
    }
  })
  useEffect(() => {
    if (!containers) {
      return
    }
    window.parent.postMessage(
      { type: 'visual-editor:document', documentInfo },
      window.location.origin,
    )
    let mode: Mode = 'browse'
    const receive = (event: MessageEvent) => {
      if (
        event.source === window.parent &&
        event.origin === window.location.origin &&
        event.data?.type === 'visual-editor:set-mode'
      ) {
        mode = event.data.mode
      }
    }
    const follow = (event: MouseEvent) => {
      if (
        mode !== 'browse' ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return
      }
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.target === '_blank' ||
        link.hasAttribute('download')
      ) {
        return
      }
      const url = new URL(link.href)
      if (url.origin !== window.location.origin || !['http:', 'https:'].includes(url.protocol)) {
        return
      }
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search &&
        url.hash
      ) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      window.parent.postMessage(
        { type: 'visual-editor:navigate', label: link.textContent || 'Page', url: url.href },
        window.location.origin,
      )
    }
    window.addEventListener('message', receive)
    document.addEventListener('click', follow, true)
    const clear = () => {
      containers.panelContainer.replaceChildren()
      containers.actionsContainer.replaceChildren()
      containers.headerContainer.replaceChildren()
      containers.annotationContainer.replaceChildren()
      containers.historyContainer.replaceChildren()
    }
    window.addEventListener('pagehide', clear)
    return () => {
      window.removeEventListener('pagehide', clear)
      window.removeEventListener('message', receive)
      document.removeEventListener('click', follow, true)
    }
  }, [containers, documentInfo])
  const workspace = useMemo(
    () =>
      containers
        ? {
            ...containers,
            onModeChange: (mode: Mode) =>
              window.parent.postMessage(
                { type: 'visual-editor:mode', mode },
                window.location.origin,
              ),
            onPendingChange: (
              pending: boolean,
              busy: boolean,
              count: number,
              status: string,
              blocks: number,
              badge: string,
              error: string,
            ) =>
              window.parent.postMessage(
                {
                  type: 'visual-editor:pending',
                  busy,
                  pending,
                  count,
                  status,
                  blocks,
                  badge,
                  error,
                },
                window.location.origin,
              ),
          }
        : undefined,
    [containers],
  )
  return (
    <VisualEditorToolbar
      submitAnnotation={submitAnnotation}
      deleteAnnotationTicket={deleteAnnotationTicket}
      adminRoute={adminRoute}
      apiRoute={apiRoute}
      documentInfo={documentInfo}
      key={`${documentInfo.collection}:${documentInfo.id}:${documentInfo.locale}`}
      workspace={workspace}
    />
  )
}

function WorkspaceShell({
  adminRoute,
  apiRoute,
  documentInfo,
  sources,
}: {
  adminRoute: string
  apiRoute: string
  documentInfo: PayloadCMSDocument
  sources: WorkspaceSource[]
}) {
  const [sharedTarget, setSharedTarget] = useState<SharedTarget>()
  const [sharedVisible, setSharedVisible] = useState(false)
  const [sharedTrail, setSharedTrail] = useState<SharedTarget[]>([])
  const sharedPreviews = useRef(
    new Map<string, { target: SharedTarget; document: Record<string, any>; focusPath?: string }>(),
  )
  const openShared = (target: SharedTarget) => {
    setSharedTrail((trail) => (sharedVisible && sharedTarget ? [...trail, sharedTarget] : []))
    setSharedTarget(target)
    setSharedVisible(true)
  }
  const iframe = useRef<HTMLIFrameElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [src, setSrc] = useState(() => {
    const url = new URL(window.location.href)
    url.searchParams.set('visual-editor-canvas', '1')
    url.searchParams.set('visual-editor-document', String(documentInfo.id))
    return url.href
  })
  useEffect(() => {
    const url = new URL(window.location.href)
    url.searchParams.set('visual-editor-document', String(documentInfo.id))
    window.history.replaceState(window.history.state, '', url.href)
  }, [documentInfo.id])
  const [current, setCurrent] = useState(documentInfo)
  const preparePreview = useContext(PreviewRefreshContext)
  const pageSettingsEnabled = sources.some(
    (item) => item.slug === current.collection && item.pageSettings,
  )
  const [languages, setLanguages] = useState<Language[]>([])
  const [languageOpen, setLanguageOpen] = useState(false)
  const languageId = useId()
  const languageButton = useRef<HTMLButtonElement>(null)
  const activeLanguage = useRef<HTMLButtonElement>(null)
  const [languageError, setLanguageError] = useState('')
  const [languageRetry, setLanguageRetry] = useState(0)
  const [currentLabel, setCurrentLabel] = useState('Current page')
  const [sourceSlug, setSourceSlug] = useState(documentInfo.collection)
  const source = sources.find((item) => item.slug === sourceSlug) ?? sources[0]
  const [entries, setEntries] = useState<Entry[]>([])
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [hasNext, setHasNext] = useState(false)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const navigationActions = useRef<{ save: () => Promise<boolean>; discard: () => boolean } | null>(
    null,
  )
  const [switching, setSwitching] = useState(false)
  const [navigationError, setNavigationError] = useState('')
  const [pagePending, setPending] = useState(false)
  const [pageBusy, setBusy] = useState(false)
  const [sharedPending, setSharedPending] = useState(false)
  const [sharedBusy, setSharedBusy] = useState(false)
  const [sharedEpoch, setSharedEpoch] = useState(0)
  const pending = pagePending || sharedPending
  const busy = pageBusy || sharedBusy || switching
  const [mode, setMode] = useState<Mode>('browse')
  const [viewport, setViewport] = useState('desktop')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [navigation, setNavigation] = useState<Entry>()
  const [ready, setReady] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<
    'home' | 'content' | 'shared' | 'editor' | 'annotations' | 'settings'
  >('home')
  const [dotPosition, setDotPosition] = useDotPosition()
  const [{ layout, framed }, setWorkspaceLayout] = useWorkspaceLayout()
  const [size, setSize] = useState('standard')
  const [fullHeight, setFullHeight] = useState(false)
  const [reduceMotion, setReduceMotion] = useState(false)
  const [blockCount, setBlockCount] = useState(0)
  const [annotationCount, setAnnotationCount] = useState(0)
  const [annotationEditing, setAnnotationEditing] = useState(false)
  const [statusBadge, setStatusBadge] = useState('Loading…')
  const [statusError, setStatusError] = useState('')
  const statusCollapseBlocked =
    busy || !ready || !!statusError || sharedPending || statusBadge === 'Restore edits'
  const statusPanel = useStatusCollapse({
    active: open,
    blocked: statusCollapseBlocked,
    status: `${src}:${statusBadge}:${statusError}:${sharedPending}`,
    preview: iframe,
  })
  const launcher = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const floating = useRef<HTMLElement>(null)
  const dotDrag = useDotDrag(setDotPosition, floating, reduceMotion, open)

  useEffect(() => {
    const container = floating.current
    if (!container) return
    const content = sharedVisible
      ? container.querySelector<HTMLElement>('[aria-label="Shared content editor"]')
      : container.querySelector<HTMLElement>('#visual-editor-shell')
    if (!content) return

    const resize = () => {
      container.style.setProperty(
        '--editor-height',
        `${Math.ceil(content.getBoundingClientRect().height)}px`,
      )
    }
    const observer = new ResizeObserver(resize)
    observer.observe(content)
    resize()
    return () => observer.disconnect()
  }, [sharedVisible, sharedTarget, open])

  const send = useCallback((type: string, values: Record<string, unknown> = {}) => {
    iframe.current?.contentWindow?.postMessage({ type, ...values }, window.location.origin)
  }, [])
  useEffect(() => {
    const ready = (event: MessageEvent) => {
      if (
        event.source === iframe.current?.contentWindow &&
        event.origin === window.location.origin &&
        event.data?.type === 'visual-editor:shared-ready'
      )
        for (const value of sharedPreviews.current.values())
          send('visual-editor:shared-preview', value)
    }
    window.addEventListener('message', ready)
    return () => window.removeEventListener('message', ready)
  }, [send])
  const collapse = useCallback(() => {
    setOpen(false)
    launcher.current?.focus({ preventScroll: true })
  }, [])
  const changeMode = useCallback(
    (next: Mode) => {
      setMode(next)
      send('visual-editor:set-mode', { mode: next })
    },
    [send],
  )
  const reveal = useCallback(() => {
    changeMode('browse')
    setView('home')
    setPickerOpen(false)
    setSharedVisible(false)
    setOpen(true)
  }, [changeMode])
  useEffect(() => {
    if (!open) return
    const next = requestAnimationFrame(() => {
      const title =
        view === 'editor'
          ? document.querySelector<HTMLElement>('#visual-editor-heading h2')
          : heading.current
      if (!iframe.current?.contentDocument?.activeElement?.hasAttribute('data-arrange-inline')) {
        title?.focus({ preventScroll: true })
      }
    })
    return () => cancelAnimationFrame(next)
  }, [open, src, view])
  useEffect(() => setLanguageOpen(false), [open, src, view])
  useEffect(() => {
    if (languageOpen) activeLanguage.current?.focus({ preventScroll: true })
  }, [languageOpen])
  const dismissLanguages = useCallback(() => {
    setLanguageOpen(false)
    languageButton.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (dialog.current?.open) return
      const target = event.target as HTMLElement
      const typing = target.closest('input, textarea, select, [contenteditable="true"]')
      if (event.key === 'Escape' && open && !event.defaultPrevented) {
        event.preventDefault()
        if (languageOpen) dismissLanguages()
        else if (view === 'editor') send('visual-editor:back')
        else if (view === 'annotations' && annotationEditing)
          send('visual-editor:cancel-annotation')
        else if (view !== 'home') {
          setView('home')
          setPickerOpen(false)
        } else collapse()
      } else if (
        !typing &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'e'
      ) {
        event.preventDefault()
        if (open) collapse()
        else reveal()
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [
    open,
    view,
    annotationEditing,
    send,
    collapse,
    reveal,
    sharedVisible,
    languageOpen,
    dismissLanguages,
  ])

  async function finishNavigation(action: 'save' | 'discard') {
    if (!navigation || busy) return
    setSwitching(true)
    setNavigationError('')
    try {
      const shared = navigationActions.current
      if (shared && !(action === 'save' ? await shared.save() : shared.discard())) {
        throw new Error(
          'Shared edits could not be saved or discarded. Review them before switching.',
        )
      }
      const success = await new Promise<boolean>((resolve) => {
        const requestId = crypto.randomUUID()
        const receive = (event: MessageEvent) => {
          if (
            event.origin !== window.location.origin ||
            event.source !== iframe.current?.contentWindow ||
            event.data?.type !== 'visual-editor:navigation-result' ||
            event.data.requestId !== requestId
          )
            return
          clearTimeout(timer)
          window.removeEventListener('message', receive)
          resolve(event.data.success === true)
        }
        const timer = setTimeout(() => {
          window.removeEventListener('message', receive)
          resolve(false)
        }, 30000)
        window.addEventListener('message', receive)
        send('visual-editor:navigation-action', { action, requestId })
      })
      if (!success)
        throw new Error('Page edits could not be saved or discarded. Review them before switching.')
      navigate(navigation)
    } catch (cause) {
      setNavigationError(cause instanceof Error ? cause.message : 'Unable to switch pages.')
    } finally {
      setSwitching(false)
    }
  }

  const navigate = useCallback(
    (entry: Entry) => {
      if (!entry.url) {
        return
      }
      if (entry.id === current.id && (!entry.locale || entry.locale === current.locale)) {
        setView('home')
        setPickerOpen(false)
        setNavigation(undefined)
        return
      }
      const url = new URL(entry.url, window.location.origin)
      if (url.origin !== window.location.origin) {
        setError('Preview must be on this site.')
        return
      }
      url.searchParams.set('visual-editor-canvas', '1')
      url.searchParams.set('visual-editor-document', entry.id)
      const outerURL = new URL(url)
      outerURL.searchParams.delete('visual-editor-canvas')
      window.history.replaceState(window.history.state, '', outerURL.href)
      setSharedVisible(false)
      setSharedTarget(undefined)
      setSharedPending(false)
      setSharedBusy(false)
      setSharedEpoch((e) => e + 1)
      sharedPreviews.current.clear()
      setPending(false)
      setBusy(false)
      setReady(false)
      setLoadFailed(false)
      setMode('browse')
      setBlockCount(0)
      setAnnotationCount(0)
      setAnnotationEditing(false)
      setStatusBadge('Loading…')
      setStatusError('')
      setSrc(url.href)
      if (entry.locale) setCurrent((current) => ({ ...current, locale: entry.locale }))
      setPickerOpen(false)
      setView('home')
      setNavigation(undefined)
    },
    [current.id, current.locale],
  )

  useEffect(() => {
    if (navigation) {
      dialog.current?.showModal()
    }
  }, [navigation])

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ depth: '0', draft: 'true' })
    if (current.locale) {
      query.set('locale', current.locale)
    }
    void fetch(
      `${apiRoute}/${encodeURIComponent(current.collection)}/${encodeURIComponent(current.id)}?${query}`,
      { credentials: 'same-origin', signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) {
          return
        }
        const doc = await response.json()
        if (!controller.signal.aborted) {
          setCurrentLabel(String(doc.name || doc.title || doc.slug || 'Current page'))
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [apiRoute, current.collection, current.id, current.locale])

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const originals = new Map<Element, { inert: string | null; hidden: string | null }>()
    const isolate = () => {
      for (const element of document.body.children) {
        if (
          element === root.current ||
          ['LINK', 'SCRIPT', 'STYLE'].includes(element.tagName) ||
          originals.has(element)
        )
          continue
        originals.set(element, {
          inert: element.getAttribute('inert'),
          hidden: element.getAttribute('aria-hidden'),
        })
        element.setAttribute('inert', '')
        element.setAttribute('aria-hidden', 'true')
      }
    }
    isolate()
    const observer = new MutationObserver(isolate)
    observer.observe(document.body, { childList: true })
    return () => {
      observer.disconnect()
      document.body.style.overflow = previous
      for (const [element, attributes] of originals) {
        for (const [name, value] of [
          ['inert', attributes.inert],
          ['aria-hidden', attributes.hidden],
        ] as const) {
          if (value === null) element.removeAttribute(name)
          else element.setAttribute(name, value)
        }
      }
    }
  }, [])

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== iframe.current?.contentWindow
      ) {
        return
      }
      if (event.data?.type === 'visual-editor:navigate' && typeof event.data.url === 'string') {
        if (busy) {
          return
        }
        const entry = { id: '', label: String(event.data.label), url: event.data.url }
        if (pending) {
          setNavigation(entry)
        } else {
          navigate(entry)
        }
      }
      if (event.data?.type === 'visual-editor:pending') {
        setPending(Boolean(event.data.pending))
        setBusy(Boolean(event.data.busy))
        setBlockCount(Number(event.data.blocks) || 0)
        setStatusBadge(String(event.data.badge || 'Loading…'))
        setStatusError(String(event.data.error || ''))
      }
      if (
        event.data?.type === 'visual-editor:mode' &&
        ['annotate', 'browse', 'edit'].includes(event.data.mode)
      ) {
        setMode(event.data.mode)
      }
      if (event.data?.type === 'visual-editor:reveal') {
        setSharedVisible(false)
        setOpen(true)
        setView('editor')
        setPickerOpen(false)
      }
      if (event.data?.type === 'visual-editor:home') {
        setView('home')
        setPickerOpen(false)
      }
      if (event.data?.type === 'visual-editor:escape') {
        if (languageOpen) dismissLanguages()
        else if (view === 'editor') send('visual-editor:back')
        else if (view === 'annotations' && annotationEditing)
          send('visual-editor:cancel-annotation')
        else if (view !== 'home') {
          setView('home')
          setPickerOpen(false)
        } else collapse()
      }
      if (event.data?.type === 'visual-editor:collapse') collapse()
      if (event.data?.type === 'visual-editor:toggle') {
        if (open) collapse()
        else reveal()
      }
      if (event.data?.type === 'visual-editor:annotation-selection') {
        setAnnotationEditing(Boolean(event.data.selected))
        if (event.data.selected) {
          setOpen(true)
          setView('annotations')
        }
      }
      if (event.data?.type === 'visual-editor:annotations')
        setAnnotationCount(Number(event.data.count) || 0)
      if (event.data?.type === 'visual-editor:document') {
        setCurrent(event.data.documentInfo)
        setReady(true)
        setLoadFailed(false)
      }
    }
    window.addEventListener('message', receive)
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (
        pending ||
        busy ||
        [...workspaceMemory().values()].some((entry) =>
          Object.values(entry.sessions ?? {}).some(
            (session: any) =>
              Object.keys(session.changes ?? {}).length ||
              Object.keys(session.orders ?? {}).length ||
              session.operations?.length,
          ),
        )
      ) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.removeEventListener('message', receive)
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [
    pending,
    busy,
    navigate,
    collapse,
    reveal,
    open,
    view,
    annotationEditing,
    send,
    languageOpen,
    dismissLanguages,
  ])

  useEffect(() => {
    if (ready) {
      return
    }
    const timer = setTimeout(() => setLoadFailed(true), 20000)
    return () => clearTimeout(timer)
  }, [ready, src])

  useEffect(() => {
    if (!pickerOpen || !source || source.global) {
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setError('')
    const timer = setTimeout(async () => {
      try {
        const query = new URLSearchParams({
          depth: '0',
          draft: 'true',
          limit: '20',
          page: String(page),
          sort: source.titleField ?? 'title',
        })
        if (current.locale) {
          query.set('locale', current.locale)
        }
        if (search.trim()) {
          query.set(`where[${source.titleField ?? 'title'}][like]`, search.trim())
        }
        const response = await fetch(`${apiRoute}/${encodeURIComponent(source.slug)}?${query}`, {
          credentials: 'same-origin',
          signal: controller.signal,
        })
        if (!response.ok) {
          throw new Error('Unable to load content. Check your access and try again.')
        }
        const result = await response.json()
        if (!Array.isArray(result.docs)) {
          throw new Error('Unable to load content.')
        }
        setEntries(
          result.docs.map((doc: Record<string, unknown>) => ({
            id: String(doc.id),
            label: String(doc[source.titleField ?? 'title'] || doc.name || doc.slug || 'Untitled'),
            url: source.previewURL?.(doc, current.locale),
          })),
        )
        setHasNext(Boolean(result.hasNextPage))
        setTotalPages(Math.max(1, result.totalPages))
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Unable to load content.')
          setEntries([])
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }, 200)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [source, search, page, pickerOpen, apiRoute, current.locale])

  useEffect(() => {
    if (!pageSettingsEnabled) {
      setLanguages([])
      setLanguageError('')
      return
    }
    const controller = new AbortController()
    void fetch(`${apiRoute}/payload-visual-editor/workspace`, {
      method: 'POST',
      credentials: 'same-origin',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ collection: current.collection, id: current.id }),
    })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error)
        setLanguages(result.languages)
        setLanguageError('')
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setLanguageError(error.message || 'Unable to load languages')
      })
    return () => controller.abort()
  }, [apiRoute, current.id, current.collection, statusBadge, languageRetry, pageSettingsEnabled])
  async function switchLanguage(code: string) {
    const language = languages.find((item) => item.code === code)
    if (!language || code === current.locale || busy || !ready) return
    setSwitching(true)
    setLanguageError('')
    try {
      const url = new URL(language.url, window.location.origin)
      if (url.origin !== window.location.origin) throw new Error('Preview must be on this site.')
      url.searchParams.set('visual-editor-document', String(current.id))
      url.searchParams.set('visual-editor-canvas', '1')
      const signal = AbortSignal.timeout(20000)
      await preparePreview?.(signal)
      const response = await fetch(url, { credentials: 'same-origin', signal })
      if (!response.ok)
        throw new Error('Unable to load this language. Your current edits are kept.')
      const memory = workspaceMemory()
      const previous = memory.get(`page:${apiRoute}:${documentKey(current)}`)
      const nextKey = `page:${apiRoute}:${documentKey({ ...current, locale: code })}`
      memory.set(nextKey, {
        ...memory.get(nextKey),
        navigationTab: previous?.tab === 'settings' ? 'settings' : undefined,
      })
      setLanguageOpen(false)
      navigate({ id: String(current.id), label: currentLabel, url: url.href, locale: code })
    } catch (error) {
      setLanguageError(error instanceof Error ? error.message : 'Unable to switch language')
    } finally {
      setSwitching(false)
    }
  }
  const languageAvailable = pageSettingsEnabled && (languages.length > 0 || Boolean(languageError))
  const languageCode = current.locale?.toUpperCase()
  const languageTrigger = languageAvailable && (
    <button
      aria-controls={languageId}
      aria-expanded={languageOpen}
      aria-label={languageCode ? `Page language: ${languageCode}` : 'Page language'}
      className={`${styles.iconButton} ${styles.languageTrigger}`}
      disabled={busy || !ready}
      onClick={() => setLanguageOpen((value) => !value)}
      ref={languageButton}
      type="button"
    >
      {languageCode || 'Language'}
    </button>
  )
  const languagePanel = languageAvailable && (view === 'home' || view === 'editor') && (
    <div
      aria-hidden={!languageOpen}
      aria-label="Page languages"
      className={styles.languagePanel}
      data-expanded={languageOpen}
      id={languageId}
      inert={!languageOpen}
      role="region"
    >
      <div className={styles.languageClip}>
        <div className={styles.languageChoices} aria-busy={switching}>
          {languageError && (
            <div className={styles.languageError}>
              <p role="alert">{languageError}</p>
              {!languages.length && (
                <button type="button" onClick={() => setLanguageRetry((value) => value + 1)}>
                  Retry languages
                </button>
              )}
            </div>
          )}
          {languages.length > 0 && (
            <ul>
              {languages.map((language) => {
                const selected = language.code === current.locale
                const unsaved = selected
                  ? pending
                  : [...workspaceMemory().values()].some((entry) =>
                      Object.values(entry.sessions ?? {}).some(
                        (session: any) =>
                          session.owner?.collection === current.collection &&
                          String(session.owner?.id) === String(current.id) &&
                          session.owner?.locale === language.code &&
                          (Object.keys(session.changes ?? {}).length ||
                            Object.keys(session.orders ?? {}).length),
                      ),
                    )
                return (
                  <li key={language.code}>
                    <button
                      aria-current={selected || undefined}
                      disabled={busy || !ready}
                      onClick={() =>
                        selected ? dismissLanguages() : void switchLanguage(language.code)
                      }
                      ref={selected ? activeLanguage : undefined}
                      type="button"
                    >
                      <span>{language.label}</span>
                      <small>{unsaved ? 'Unsaved changes' : language.status}</small>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
  const adminURL = `${adminRoute}/collections/${encodeURIComponent(current.collection)}/${encodeURIComponent(current.id)}`
  function editorView(destination: 'blocks' | 'revisions' | 'changes' | 'settings' = 'blocks') {
    changeMode('edit')
    setView('editor')
    setPickerOpen(false)
    send('visual-editor:show', { view: destination })
  }
  function contentView(slug = current.collection) {
    setSourceSlug(slug)
    setSearch('')
    setPage(1)
    setEntries([])
    setPickerOpen(true)
    setView('content')
  }
  const titles = {
    home: 'Workspace',
    content: 'Content',
    shared: 'Shared content',
    editor: 'Edit content',
    annotations: 'Annotations',
    settings: 'Workspace settings',
  }
  return createPortal(
    <div
      className={styles.workspace}
      data-mode={mode}
      data-view={view}
      data-layout={layout}
      data-framed={framed}
      data-open={open}
      data-size={size}
      data-reduce-motion={reduceMotion}
      data-visual-editor-workspace
      ref={root}
    >
      <main className={styles.stage}>
        <div className={styles.canvas} data-viewport={viewport}>
          {/* Trusted same-origin preview: the editor portals controls into this document. */}
          {/* eslint-disable-next-line @eslint-react/dom/no-missing-iframe-sandbox */}
          <iframe key={src} name={frameName} ref={iframe} src={src} title="Website preview" />
        </div>
        {!ready && (
          <div className={styles.loading} role="status">
            {loadFailed ? (
              <>
                The editor could not connect. <a href={adminURL}>Open in Payload</a>
              </>
            ) : (
              'Opening preview…'
            )}
          </div>
        )}
      </main>
      <aside
        aria-label={
          layout === 'sidebar' && open ? 'Sidebar visual editor' : 'Floating visual editor'
        }
        ref={floating}
        className={styles.floating}
        data-dot-position={dotPosition}
        data-dragging={Boolean(dotDrag.offset)}
        data-settling={dotDrag.settling}
        style={
          dotDrag.offset
            ? { transform: `translate(${dotDrag.offset.x}px, ${dotDrag.offset.y}px)` }
            : undefined
        }
        data-open={open}
        data-size={size}
        data-full-height={fullHeight}
        data-reduce-motion={reduceMotion}
      >
        <button
          aria-label="Open visual editor"
          title="Open visual editor · Drag to a corner"
          aria-expanded={open}
          aria-controls="visual-editor-shell"
          className={styles.launcher}
          ref={launcher}
          onClick={() => {
            if (!dotDrag.consumeClick()) reveal()
          }}
          {...dotDrag.handlers}
          tabIndex={open ? -1 : 0}
          aria-hidden={open || undefined}
          type="button"
        >
          <span className={styles.orb}>
            <OakMark />
          </span>
          {pending && <span className={styles.dotBadge} />}
        </button>
        <div className={styles.shell} id="visual-editor-shell" inert={!open || sharedVisible}>
          <div className={styles.headerGroup}>
            <header className={styles.header} hidden={view === 'editor'}>
              {view === 'home' ? (
                <a
                  aria-label="Return to Payload"
                  className={styles.identity}
                  href={adminURL}
                  title="Return to Payload"
                >
                  <OakMark />
                </a>
              ) : (
                <button
                  className={styles.iconButton}
                  aria-label="Back"
                  onClick={() => {
                    if (view === 'annotations' && annotationEditing) {
                      send('visual-editor:cancel-annotation')
                    } else {
                      setView('home')
                      setPickerOpen(false)
                    }
                  }}
                  type="button"
                >
                  <EditorIcon name={view === 'content' ? 'contentBack' : 'back'} />
                </button>
              )}
              <div className={styles.headerCopy}>
                <h2 ref={heading} tabIndex={-1}>
                  {titles[view]}
                </h2>
              </div>
              {view === 'home' && languageTrigger}
              {view === 'home' && (
                <button
                  className={styles.iconButton}
                  aria-label="Workspace settings"
                  onClick={() => setView('settings')}
                  type="button"
                >
                  <EditorIcon name="settings" />
                </button>
              )}
              <button
                className={styles.iconButton}
                aria-label="Collapse editor"
                onClick={collapse}
                type="button"
              >
                <EditorIcon name={view === 'content' ? 'contentMinus' : 'minus'} />
              </button>
            </header>
            <div className={styles.editorBar} hidden={view !== 'editor'}>
              <div
                className={styles.editorHeading}
                id="visual-editor-heading"
                key={`heading:${src}`}
              />
              {view === 'editor' && languageTrigger}
              <button
                className={styles.iconButton}
                aria-label="Collapse editor"
                onClick={collapse}
                type="button"
              >
                <EditorIcon name="minus" />
              </button>
            </div>
            {languagePanel}
          </div>
          <div className={styles.views}>
            {view === 'home' && (
              <section className={styles.view} key="home">
                <div className={styles.pageContext}>
                  <button className={styles.pageSelect} onClick={() => contentView()} type="button">
                    <strong title={currentLabel}>{currentLabel}</strong>
                    <EditorIcon name="chevron" />
                  </button>
                  <div className={styles.pageMetadata}>
                    <span>
                      {sources.find((item) => item.slug === current.collection)?.label ||
                        current.collection}
                    </span>
                    <span className={styles.tag}>Draft preview</span>
                  </div>
                </div>
                <div className={styles.tools}>
                  <nav
                    aria-label="Editor tools"
                    className={`${styles.segmented} ${styles.slidingSegmented}`}
                    data-mode={mode}
                  >
                    {(['browse', 'edit', 'annotate'] as const).map((value) => (
                      <button
                        type="button"
                        key={value}
                        aria-pressed={mode === value}
                        onClick={() => {
                          changeMode(value)
                          if (value === 'annotate') setView('annotations')
                        }}
                      >
                        {value === 'browse'
                          ? 'Browse'
                          : value === 'edit'
                            ? 'Edit content'
                            : 'Annotate'}
                      </button>
                    ))}
                  </nav>
                  <div className={styles.cards}>
                    <button
                      className={styles.card}
                      title="Page blocks"
                      disabled={!ready}
                      onClick={() => editorView()}
                      type="button"
                    >
                      <EditorIcon name="layers" />
                      <strong>Page blocks</strong>
                      <small>
                        {blockCount} {blockCount === 1 ? 'section' : 'sections'}
                      </small>
                    </button>
                    <button
                      className={styles.card}
                      title="Edit content"
                      disabled={!ready}
                      onClick={() => editorView()}
                      type="button"
                    >
                      <EditorIcon name="edit" />
                      <strong>Edit content</strong>
                      <small>Select a field</small>
                    </button>
                    <button
                      className={styles.card}
                      title="Annotations"
                      disabled={!ready}
                      onClick={() => {
                        changeMode('annotate')
                        setView('annotations')
                      }}
                      type="button"
                    >
                      <EditorIcon name="comment" />
                      <strong>Annotations</strong>
                      <small>{annotationCount} notes</small>
                    </button>
                    <button
                      className={styles.card}
                      title="Revisions"
                      disabled={!ready}
                      onClick={() => editorView('revisions')}
                      type="button"
                    >
                      <EditorIcon name="history" />
                      <strong>Revisions</strong>
                      <small>Changes & saved versions</small>
                    </button>
                  </div>
                </div>
                {pageSettingsEnabled && (
                  <button
                    className={styles.sharedLink}
                    type="button"
                    disabled={!ready || busy}
                    onClick={() => editorView('settings')}
                  >
                    <span className={styles.grow}>
                      <strong>Page settings</strong>
                      <small>Title, URL, SEO & publication</small>
                    </span>
                    <EditorIcon name="chevron" />
                  </button>
                )}
                <button
                  className={styles.sharedLink}
                  onClick={() => setView('shared')}
                  type="button"
                >
                  <span className={styles.grow}>
                    <strong>Menus & globals</strong>
                    <small>Navigation, footer, site settings</small>
                  </span>
                  <EditorIcon name="chevron" />
                </button>
                <div className={styles.previewControls}>
                  <div aria-label="Device preview" role="group" className={styles.segmented}>
                    {(['desktop', 'mobile'] as const).map((value) => (
                      <button
                        aria-label={`${value === 'desktop' ? 'Desktop' : 'Mobile'} preview`}
                        aria-pressed={viewport === value}
                        key={value}
                        onClick={() => setViewport(value)}
                        type="button"
                      >
                        <EditorIcon name={value} />
                        {value === 'desktop' ? 'Desktop' : 'Mobile'}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            )}
            {view === 'content' && (
              <section
                aria-label="Content navigation"
                className={`${styles.view} ${styles.contentView}`}
                id="visual-editor-navigation"
                key="content"
              >
                <div className={styles.contentControls}>
                  <label
                    className={styles.contentSourceLabel}
                    htmlFor="visual-editor-content-source"
                  >
                    Content source
                  </label>
                  <div className={styles.contentToolbar}>
                    <div className={styles.contentSelect}>
                      <select
                        aria-label="Content source"
                        id="visual-editor-content-source"
                        onChange={(event) => contentView(event.target.value)}
                        value={sourceSlug}
                      >
                        {sources.map((item) => (
                          <option key={item.slug} value={item.slug}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                      <EditorIcon name="contentDown" />
                    </div>
                    {!source?.global && source?.createLabel && (
                      <a
                        className={styles.createContent}
                        href={`${adminRoute}/collections/${encodeURIComponent(source.slug)}/create${
                          current.locale
                            ? `?${new URLSearchParams({ locale: current.locale })}`
                            : ''
                        }`}
                        rel="noreferrer"
                        target="_blank"
                        title={`${source.createLabel} in Payload (opens in a new tab)`}
                      >
                        <span aria-hidden="true">+</span>
                        <span>{source.createLabel}</span>
                        <EditorIcon name="contentExternal" />
                      </a>
                    )}
                  </div>
                </div>
                {source?.global && source.editable ? (
                  <button
                    className={styles.row}
                    onClick={() =>
                      openShared({ slug: source.slug, global: true, label: source.label })
                    }
                  >
                    {source.label}
                    <EditorIcon name="chevron" />
                  </button>
                ) : source?.global ? (
                  <a
                    className={styles.row}
                    href={`${adminRoute}/globals/${source.slug}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <span className={styles.grow}>Open {source.label} in Payload</span>
                    <EditorIcon name="contentExternal" />
                  </a>
                ) : (
                  <>
                    <div className={styles.contentSearch}>
                      <EditorIcon name="contentSearch" />
                      <input
                        aria-label="Search content"
                        onChange={(event) => {
                          setSearch(event.target.value)
                          setPage(1)
                        }}
                        placeholder={`Search ${source?.label.toLowerCase() ?? 'content'}…`}
                        value={search}
                      />
                    </div>
                    {loading ? (
                      <p role="status">Loading content…</p>
                    ) : (
                      <ul className={styles.entries}>
                        {entries.map((entry) => (
                          <li key={entry.id}>
                            {source?.editable ? (
                              <button
                                className={styles.row}
                                title={entry.label}
                                onClick={() =>
                                  openShared({
                                    slug: source.slug,
                                    id: entry.id,
                                    label: entry.label,
                                  })
                                }
                                type="button"
                              >
                                <EditorIcon name="contentPage" />
                                <span className={styles.grow}>
                                  <strong>{entry.label}</strong>
                                </span>
                                <EditorIcon name="chevron" />
                              </button>
                            ) : entry.url ? (
                              <button
                                className={styles.row}
                                title={entry.label}
                                aria-current={current.id === entry.id ? 'page' : undefined}
                                disabled={busy}
                                onClick={() => (pending ? setNavigation(entry) : navigate(entry))}
                                type="button"
                              >
                                <EditorIcon name="contentPage" />
                                <span className={styles.grow}>
                                  <strong>{entry.label}</strong>
                                </span>
                                <EditorIcon name={current.id === entry.id ? 'check' : 'chevron'} />
                              </button>
                            ) : (
                              <a
                                className={styles.row}
                                title={entry.label}
                                href={`${adminRoute}/collections/${source?.slug}/${encodeURIComponent(entry.id)}`}
                                rel="noreferrer"
                                target="_blank"
                              >
                                <EditorIcon name="contentPage" />
                                <span className={styles.grow}>
                                  <strong>{entry.label}</strong>
                                </span>
                                <EditorIcon name="contentExternal" />
                              </a>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {!loading && !error && entries.length === 0 && <p>No matching content.</p>}
                    {error && <p role="alert">{error}</p>}
                    <div className={styles.pagination}>
                      <button
                        disabled={page === 1 || loading}
                        onClick={() => setPage(page - 1)}
                        type="button"
                      >
                        Previous
                      </button>
                      <span>
                        Page {page} of {totalPages}
                      </span>
                      <button
                        disabled={!hasNext || loading}
                        onClick={() => setPage(page + 1)}
                        type="button"
                      >
                        Next
                      </button>
                    </div>
                  </>
                )}
              </section>
            )}
            {view === 'shared' && (
              <section className={styles.view} key="shared">
                {sources
                  .filter((item) => item.slug !== current.collection)
                  .map((item) => (
                    <button
                      className={styles.row}
                      key={item.slug}
                      onClick={() => contentView(item.slug)}
                      type="button"
                    >
                      <span className={styles.tile}>
                        <EditorIcon name="globe" />
                      </span>
                      <span className={styles.grow}>
                        <strong>{item.label}</strong>
                        <small>{item.global ? 'Global settings' : 'Shared content'}</small>
                      </span>
                      <EditorIcon name="chevron" />
                    </button>
                  ))}
              </section>
            )}
            {view === 'settings' && (
              <section className={styles.view} key="settings">
                <div className={styles.sectionLabel}>LAYOUT</div>
                <div aria-label="Editor layout" className={styles.segmented} role="group">
                  {(['floating', 'sidebar'] as const).map((value) => (
                    <button
                      key={value}
                      aria-pressed={layout === value}
                      onClick={() => setWorkspaceLayout({ layout: value })}
                      type="button"
                    >
                      {value === 'floating' ? 'Floating' : 'Sidebar'}
                    </button>
                  ))}
                </div>
                <label className={styles.toggle}>
                  Container frame
                  <input
                    type="checkbox"
                    checked={framed}
                    onChange={(event) => setWorkspaceLayout({ framed: event.target.checked })}
                  />
                </label>
                <div className={styles.sectionLabel}>DOT PLACEMENT</div>
                <div className={`${styles.segmented} ${styles.placement}`}>
                  {(
                    [
                      ['top-left', 'Top left'],
                      ['top-right', 'Top right'],
                      ['bottom-left', 'Bottom left'],
                      ['bottom-right', 'Bottom right'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      aria-pressed={dotPosition === value}
                      key={value}
                      onClick={() => setDotPosition(value)}
                      type="button"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className={styles.sectionLabel}>SIDEBAR SIZE</div>
                <div
                  aria-label="Sidebar size"
                  className={`${styles.segmented} ${styles.slidingSegmented}`}
                  data-size={size}
                  role="group"
                >
                  {['standard', 'large'].map((value) => (
                    <button
                      key={value}
                      aria-pressed={size === value}
                      onClick={() => setSize(value)}
                      type="button"
                    >
                      {value === 'standard' ? 'Standard' : 'Large'}
                    </button>
                  ))}
                </div>
                <label className={styles.toggle}>
                  Full-screen height
                  <input
                    type="checkbox"
                    checked={layout === 'sidebar' || fullHeight}
                    disabled={layout === 'sidebar'}
                    onChange={(event) => setFullHeight(event.target.checked)}
                  />
                </label>
                <label className={styles.toggle}>
                  Reduce motion
                  <input
                    type="checkbox"
                    checked={reduceMotion}
                    onChange={(event) => setReduceMotion(event.target.checked)}
                  />
                </label>
                <p className={styles.hint}>
                  E opens or collapses the editor. Escape goes back one layer.
                </p>
                <a className={styles.row} href={adminURL} target="_blank" rel="noreferrer">
                  Open in Payload ↗
                </a>
              </section>
            )}
            <div
              className={styles.panel}
              hidden={view !== 'editor'}
              id="visual-editor-panel"
              key={`panel:${src}`}
            />
            <div
              className={styles.annotations}
              hidden={view !== 'annotations'}
              id="visual-editor-annotations"
              key={`annotations:${src}`}
            />
          </div>
          <footer
            className={styles.footer}
            data-collapsed={statusPanel.collapsed}
            ref={statusPanel.footer}
          >
            <span
              className={styles.statusAnnouncement}
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              {sharedPending ? 'Unsaved' : statusBadge}
            </span>
            <div
              className={styles.statusDetails}
              id="visual-editor-status-details"
              inert={statusPanel.collapsed}
              aria-hidden={statusPanel.collapsed}
            >
              <div className={styles.statusDetailsInner}>
                <div className={styles.changeLine}>
                  <button
                    className={styles.changeStatus}
                    aria-label={`Status: ${sharedPending ? 'Unsaved' : statusBadge}`}
                    disabled={!ready}
                    onClick={() => (sharedPending ? setSharedVisible(true) : editorView('changes'))}
                    type="button"
                  >
                    <span>Status</span>
                    <span
                      className={styles.statusBadge}
                      data-pending={pending || sharedPending}
                      data-error={!!statusError}
                    >
                      {sharedPending ? 'Unsaved' : statusBadge}
                    </span>
                  </button>
                  <div
                    className={styles.historyActions}
                    id="visual-editor-history-actions"
                    key={`history:${src}`}
                  />
                </div>
                {statusError && (
                  <p className={styles.statusDetail} role="alert">
                    {statusError}
                  </p>
                )}
              </div>
            </div>
            <div className={styles.footerActions}>
              <div
                className={styles.actions}
                hidden={sharedPending}
                id="visual-editor-actions"
                key={`actions:${src}`}
              />
              {sharedPending && (
                <button className={styles.row} onClick={() => setSharedVisible(true)}>
                  Review shared changes
                </button>
              )}
              <button
                className={styles.statusToggle}
                aria-label={
                  statusPanel.collapsed ? 'Expand status details' : 'Collapse status details'
                }
                aria-controls="visual-editor-status-details"
                aria-expanded={!statusPanel.collapsed}
                disabled={statusCollapseBlocked}
                onClick={statusPanel.toggle}
                title={statusPanel.collapsed ? 'Expand status details' : 'Collapse status details'}
                type="button"
              >
                <EditorIcon name="chevron" />
              </button>
            </div>
          </footer>
        </div>
        {sharedTarget && (
          <SharedContentEditor
            key={`${current.locale}:${sharedEpoch}`}
            navigationActions={navigationActions}
            onStateChange={(pending, busy) => {
              setSharedPending(pending)
              setSharedBusy(busy)
            }}
            target={sharedTarget}
            locale={current.locale}
            apiRoute={apiRoute}
            hidden={!sharedVisible || !open}
            enabledSources={sources.filter((s) => s.editable)}
            onOpen={openShared}
            onClose={() => {
              const previous = sharedTrail.at(-1)
              if (previous) {
                setSharedTarget(previous)
                setSharedTrail((t) => t.slice(0, -1))
              } else setSharedVisible(false)
            }}
            onCollapse={collapse}
            onPreview={(target, document, focusPath) => {
              sharedPreviews.current.set(`${target.slug}:${target.id ?? ''}`, {
                target,
                document,
                focusPath,
              })
              send('visual-editor:shared-preview', { target, document, focusPath })
            }}
            onSaved={() => send('visual-editor:refresh-shared')}
          />
        )}
      </aside>
      {navigation && (
        <dialog
          aria-labelledby="navigation-title"
          className={styles.scrim}
          onCancel={(event) => {
            if (switching) event.preventDefault()
            else setNavigation(undefined)
          }}
          ref={dialog}
        >
          <section className={styles.confirm}>
            <h2 id="navigation-title">Unsaved changes</h2>
            <p>Save your draft before switching pages, or discard the pending changes.</p>
            {navigationError && <p role="alert">{navigationError}</p>}
            <div className={styles.confirmActions}>
              <button
                className={styles.confirmSave}
                disabled={busy}
                onClick={() => void finishNavigation('save')}
                type="button"
              >
                {switching ? 'Switching…' : 'Save and switch'}
              </button>
              <button disabled={switching} onClick={() => setNavigation(undefined)} type="button">
                Keep editing
              </button>
              <button
                className={styles.confirmDiscard}
                disabled={busy}
                onClick={() => void finishNavigation('discard')}
                type="button"
              >
                Discard and switch
              </button>
            </div>
          </section>
        </dialog>
      )}
    </div>,
    document.body,
  )
}
