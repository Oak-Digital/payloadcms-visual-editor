'use client'

import type { DefaultTypedEditorState } from '@payloadcms/richtext-lexical'

import { RenderLexical } from '@payloadcms/richtext-lexical/client'
import { DocumentInfoProvider, Form, useAuth, useConfig } from '@payloadcms/ui'
import { useEffect, useRef, useState } from 'react'

import styles from './styles.module.scss'

const embeddedField = { label: false as const }

type Snapshot = { revision: string; schemaPath: string; value: DefaultTypedEditorState }

function prepareEditorValue(value: DefaultTypedEditorState): DefaultTypedEditorState {
  if (value?.root?.type !== 'root' || value.root.children?.length !== 0) return value
  // Lexical can parse an empty root, but cannot mount it as an editor state.
  // Seed only the editing surface; opening a field must not stage a content change.
  return {
    ...value,
    root: {
      ...value.root,
      children: [
        {
          type: 'paragraph',
          version: 1,
          children: [],
          direction: null,
          format: '',
          indent: 0,
          textFormat: 0,
          textStyle: '',
        },
      ],
    },
  }
}

/** Runs inside the host admin providers, so field features and drawers are unchanged. */
export function RichTextEditorView() {
  const { config } = useConfig()
  const { user } = useAuth()
  const apiRoute = config.routes.api
  const [staging, setStaging] = useState(false)
  const [embedded, setEmbedded] = useState(false)
  const [initialized, setInitialized] = useState(false)
  const [editorKey, setEditorKey] = useState(0)
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [value, setValue] = useState<DefaultTypedEditorState>()
  const [error, setError] = useState('')
  const [status, setStatus] = useState('Loading editor…')
  const [busy, setBusy] = useState(false)
  const [parameters, setParameters] = useState<Record<string, string>>()
  const editor = useRef<HTMLElement>(null)
  const loaded = useRef(false)

  useEffect(() => {
    const element = editor.current
    if (!element || loaded.current) return
    const report = () => {
      if (!element.querySelector('[contenteditable="true"], [role="alert"]')) return
      observer.disconnect()
      loaded.current = true
      window.parent.postMessage({ type: 'payload-visual-editor:loaded' }, window.location.origin)
    }
    // RenderLexical loads the configured field separately from the iframe and the initial value.
    const observer = new MutationObserver(report)
    observer.observe(element, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['contenteditable'],
    })
    report()
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const query = new URLSearchParams(window.location.search)
    setStaging(query.get('mode') === 'stage')
    setEmbedded(query.get('embedded') === 'true')
    const params = Object.fromEntries(
      ['collection', 'id', 'locale', 'path'].map((key) => [key, query.get(key) || '']),
    )
    setParameters(params)
    // Staged fields use the schema resolved by the arrange endpoint, including unsaved rows.
    // No direct save is exposed here; the batch endpoint validates paths and values again.
    const schemaPath = query.get('schemaPath')
    if (
      query.get('mode') === 'stage' &&
      schemaPath?.startsWith(`collection.${params.collection}.`)
    ) {
      setSnapshot({
        schemaPath,
        revision: '',
        value: prepareEditorValue({
          root: { type: 'root', version: 1, format: '', indent: 0, direction: null, children: [] },
        }),
      })
      setStatus('')
      return
    }
    const controller = new AbortController()
    void fetch(`${apiRoute}/payload-visual-editor/rich-text`, {
      body: JSON.stringify({ ...params, action: 'read' }),
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) {
          throw new Error(result.error)
        }
        const initialValue = prepareEditorValue(result.value)
        setSnapshot({ ...result, value: initialValue })
        setValue(initialValue)
        setStatus('')
        if (query.get('mode') === 'stage') {
          window.parent.postMessage({ type: 'payload-visual-editor:ready' }, window.location.origin)
        }
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setError(String(reason.message))
          setStatus('')
        }
      })
    return () => controller.abort()
  }, [apiRoute])

  useEffect(() => {
    if (!staging) {
      return
    }
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        (event.source !== window.parent &&
          event.source !==
            window.parent.document.querySelector<HTMLIFrameElement>(
              '[data-visual-editor-workspace] iframe[title="Website preview"]',
            )?.contentWindow) ||
        event.data?.type !== 'payload-visual-editor:initial'
      ) {
        return
      }
      const initialValue = prepareEditorValue(event.data.value)
      setInitialized(true)
      setValue(initialValue)
      setSnapshot((previous) => (previous ? { ...previous, value: initialValue } : previous))
      setEditorKey((previous) => previous + 1)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [staging])

  useEffect(() => {
    if (
      staging &&
      snapshot?.schemaPath &&
      new URLSearchParams(window.location.search).has('schemaPath')
    ) {
      window.parent.postMessage({ type: 'payload-visual-editor:ready' }, window.location.origin)
    }
  }, [staging, snapshot?.schemaPath])

  useEffect(() => {
    if (!embedded) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (
        document.querySelector('.drawer--is-open, dialog[open], [role="dialog"], [role="listbox"]')
      )
        return
      window.parent.postMessage({ type: 'payload-visual-editor:escape' }, window.location.origin)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [embedded])

  useEffect(() => {
    if (!embedded) return
    let previous = false
    const report = () => {
      const expanded = Boolean(document.querySelector('.drawer--is-open'))
      if (expanded === previous) return
      previous = expanded
      window.parent.postMessage(
        { type: 'payload-visual-editor:drawer', expanded },
        window.location.origin,
      )
    }
    const observer = new MutationObserver(report)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    })
    return () => observer.disconnect()
  }, [embedded])

  async function submit(action: 'publish' | 'save') {
    if (!snapshot || !value || busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`${apiRoute}/payload-visual-editor/rich-text`, {
        body: JSON.stringify({ ...parameters, action, revision: snapshot.revision, value }),
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      })
      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error)
      }
      setStatus(action === 'save' ? 'Draft saved.' : 'Published.')
      window.parent.postMessage({ type: 'payload-visual-editor:saved' }, window.location.origin)
      // Fetch a new revision before allowing a subsequent publish.
      const refreshed = await fetch(`${apiRoute}/payload-visual-editor/rich-text`, {
        body: JSON.stringify({ ...parameters, action: 'read' }),
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      })
      const next = await refreshed.json()
      if (!refreshed.ok) {
        throw new Error(next.error)
      }
      setSnapshot({ ...next, value: prepareEditorValue(next.value) })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className={`${styles.editor} ${embedded ? styles.embeddedEditor : ''}`} ref={editor}>
      {!embedded && <h1>Edit rich text</h1>}
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {snapshot && value && parameters && user && (!embedded || initialized) && (
        <DocumentInfoProvider
          id={parameters.id}
          collectionSlug={parameters.collection}
          currentEditor={user}
          hasPublishedDoc={false}
          isLocked={false}
          lastUpdateTime={0}
          mostRecentVersionIsAutosaved={false}
          unpublishedVersionCount={0}
          versionCount={0}
          disableActions
          disableLeaveWithoutSaving
        >
          <Form isDocumentForm onSubmit={() => {}}>
            <RenderLexical
              field={embedded ? embeddedField : undefined}
              initialValue={snapshot.value}
              key={`${snapshot.schemaPath}:${editorKey}`}
              path={parameters?.path}
              schemaPath={snapshot.schemaPath}
              setValue={(next) => {
                setValue(next as DefaultTypedEditorState)
                window.parent.postMessage(
                  { type: 'payload-visual-editor:changed', ...(embedded ? { value: next } : {}) },
                  window.location.origin,
                )
              }}
              value={value}
            />
          </Form>
        </DocumentInfoProvider>
      )}
      <div className={styles.actions} hidden={embedded}>
        <button disabled={!snapshot || busy} onClick={() => void submit('save')} type="button">
          Save draft
        </button>
        <button disabled={!snapshot || busy} onClick={() => void submit('publish')} type="button">
          Publish
        </button>
      </div>
    </main>
  )
}
