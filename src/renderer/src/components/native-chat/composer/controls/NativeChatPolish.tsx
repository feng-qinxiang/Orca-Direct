import { useEffect, useRef, useState, type RefObject } from 'react'
import { WandSparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatComposerInput } from '../editor/native-chat-composer-input'
import type {
  DirectChat,
  DirectProfilesApi
} from '../../../../../../shared/agent-accounts/direct-profiles'

export type PolishTarget = {
  choice: NonNullable<DirectChat['polish']>
  request: DirectProfilesApi['polish']
  input: RefObject<NativeChatComposerInput | null>
  composing: () => boolean
}

export function PolishButton({ open, disabled }: { open: () => void; disabled: boolean }) {
  const t = useTranslate()
  const label = t('accounts.direct.taskPolish', 'Polish prompt')
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={open}
      className="pointer-coarse:size-11"
    >
      <WandSparkles className="size-4" />
    </Button>
  )
}

export function PolishDialog({ target, close }: { target: PolishTarget; close: () => void }) {
  const t = useTranslate()
  const { choice, request, input, composing } = target
  const [source] = useState(() => {
    const editor = input.current
    if (!editor || editor.disabled || composing()) {
      return null
    }
    const value = editor.value
    const selected = editor.selectionStart !== editor.selectionEnd
    const from = selected ? editor.selectionStart : 0
    const to = selected ? editor.selectionEnd : value.length
    const text = value.slice(from, to)
    return text.trim() && text.length <= 32000 && editor.plainTextRange?.(from, to)
      ? { editor, value, from, to, text }
      : null
  })
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  useEffect(
    () => () => {
      if (pending.current) {
        pending.current = false
        void request(null).catch(() => {})
      }
    },
    [request]
  )
  function current() {
    if (
      !source ||
      source.editor !== input.current ||
      source.editor.disabled ||
      composing() ||
      source.value !== source.editor.value ||
      !source.editor.plainTextRange?.(source.from, source.to)
    ) {
      setError(t('accounts.direct.draftChanged', 'Draft changed. Close and try again.'))
      return false
    }
    return true
  }
  async function run() {
    if (!source || pending.current || !current()) {
      return
    }
    pending.current = true
    setBusy(true)
    const { id, agent, model } = choice
    const result = await request({ expected: { id, agent, model }, text: source.text }).catch(
      () => null
    )
    if (!pending.current) {
      return
    }
    pending.current = false
    setBusy(false)
    if (!current()) {
      return
    }
    if (result) {
      setPreview(result)
    } else {
      setError(
        t(
          'accounts.direct.polishFailed',
          'No usable reply. Check the auxiliary model and try again.'
        )
      )
    }
  }
  function replace() {
    if (!source || !preview || !current()) {
      return
    }
    const { from, to, editor } = source
    const end = from + preview.length
    if (
      editor.applyTextEdit?.({
        changes: [{ from, to, text: preview }],
        selection: { start: end, end }
      })
    ) {
      close()
    } else {
      setError(t('accounts.direct.draftChanged', 'Draft changed. Close and try again.'))
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          input.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('accounts.direct.taskPolish', 'Polish prompt')}</DialogTitle>
          <DialogDescription className="break-words">
            {choice.provider} · {choice.model}
          </DialogDescription>
        </DialogHeader>
        {source ? (
          <>
            <p className="text-sm text-muted-foreground">
              {preview
                ? t(
                    'accounts.direct.previewHint',
                    'Review before replacing. The message will stay in the editor.'
                  )
                : t(
                    'accounts.direct.polishHint',
                    'Only the text below will be sent for polishing. The provider may charge for this request.'
                  )}
            </p>
            <div
              className="max-h-[40vh] min-w-0 scrollbar-sleek overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-sm"
              aria-live="polite"
            >
              {preview || source.text}
            </div>
          </>
        ) : (
          <p className="text-sm">
            {t(
              'accounts.direct.plainOnly',
              'Select up to 32,000 characters of plain text, excluding attachment and skill chips.'
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {t('common.cancel', 'Cancel')}
          </Button>
          {source && !error && (
            <Button disabled={busy} onClick={preview ? replace : run}>
              {preview
                ? t('accounts.direct.replace', 'Replace text')
                : busy
                  ? t('accounts.direct.polishing', 'Polishing…')
                  : t('accounts.direct.generate', 'Generate preview')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
