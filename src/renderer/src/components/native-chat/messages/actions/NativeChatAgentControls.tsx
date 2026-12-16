import type { AgentJournalTurnLifecycle } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { NativeChatTurnMetrics } from '../../conversation/turns/NativeChatTurnMetrics'
import { useContext } from 'react'
import { BookOpen, ArrowUp } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { NativeChatMarkdown } from '../../markdown/NativeChatMarkdown'
import { NativeChatPlainCodeBlock } from '../../markdown/code/NativeChatCodeBlock'
import { nativeChatUserMessageFolds } from '../../../../../../shared/native-chat/transcript/folding/native-chat-user-message-fold'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '../../../../lib/class-names'
import { useTranslate } from '../../../../i18n/use-translate'
import { NativeChatCopyButton } from './NativeChatCopyButton'
import { NativeChatReplyAction } from './NativeChatReplyAction'
import { NativeChatReplyBotContext } from '../../composer/reply/native-chat-reply-context'
import { NativeChatMessageTimestamp } from '../rows/NativeChatMessageTimestamp'
import { withoutNativeChatVisualDirectiveLines } from '../../../../../../shared/native-chat/visuals/native-chat-visual-directive'

// Row actions sit a step paler than faint text (about 3:1), so they read as chrome under the reply.
const ROW_ACTION_TONE = 'text-chat-hint'

export function NativeChatAgentControls({
  markdown,
  messageId,
  timestamp,
  turn,
  onScrollToTop,
  action,
  revealOnHover
}: {
  markdown: string
  /** Offers Reply when set; image-only responses have nothing to quote. */
  messageId?: string
  timestamp: number | null
  turn?: AgentJournalTurnLifecycle
  onScrollToTop: () => void
  /** A row action of its own, drawn beside Copy (Fork). */
  action?: React.ReactNode
  revealOnHover: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const readLabel = t('components.native-chat.readMessage', 'Reading view')
  const text = withoutNativeChatVisualDirectiveLines(markdown)
  const replyBot = useContext(NativeChatReplyBotContext)
  const scrollToTopLabel = t(
    'components.native-chat.scrollMessageToTop',
    'Scroll this message to top'
  )
  const reveal =
    revealOnHover &&
    'transition-opacity motion-reduce:transition-none can-hover:pointer-events-none can-hover:opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 [.group:has(:focus-visible)_&]:pointer-events-auto [.group:has(:focus-visible)_&]:opacity-100'
  return (
    // Row chrome, not transcript: find skips it. Pulled left by a button's 5px inset so the first 14px glyph sits on the reply's edge.
    <div
      data-native-chat-find-skip
      data-native-chat-reply-actions
      className={cn(
        'mt-2 -ml-1.25 flex h-5 max-w-full select-none items-center gap-1',
        turn ? '@container/response' : ['w-fit', reveal]
      )}
    >
      {turn && <NativeChatTurnMetrics turn={turn} startedAt={null} visible={false} />}
      <div
        className={cn(
          'flex items-center gap-1 @max-[20rem]/response:gap-0',
          turn && [
            'ms-1 border-s border-border ps-1 @max-[20rem]/response:ms-0 @max-[20rem]/response:border-0 @max-[20rem]/response:ps-0',
            reveal
          ]
        )}
      >
        {/* A visual line means nothing pasted outside Orca, so the copy leaves it out. An image-only
          response has nothing to copy, so it has no Copy. */}
        {markdown.length > 0 ? (
          <NativeChatCopyButton text={text} className={ROW_ACTION_TONE} />
        ) : null}
        {messageId && markdown.length > 0 ? (
          <NativeChatReplyAction
            source={{
              messageId,
              author: 'agent',
              text,
              ...replyBot
            }}
            className={ROW_ACTION_TONE}
          />
        ) : null}
        {nativeChatUserMessageFolds(text) ? (
          <Dialog>
            <Tooltip>
              <TooltipTrigger asChild>
                <DialogTrigger asChild>
                  <button
                    type="button"
                    aria-label={readLabel}
                    className="flex size-6 shrink-0 items-center justify-center rounded-md text-chat-hint hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <BookOpen className="size-3.5" />
                  </button>
                </DialogTrigger>
              </TooltipTrigger>
              <TooltipContent side="top">{readLabel}</TooltipContent>
            </Tooltip>
            <DialogContent
              surface="opaque-panel"
              aria-describedby={undefined}
              className="flex max-h-[85dvh] flex-col sm:max-w-3xl"
            >
              <div className="shrink-0 border-b border-border px-5 py-4 pe-12">
                <DialogTitle size="compact">{readLabel}</DialogTitle>
              </div>
              <div
                tabIndex={0}
                role="region"
                aria-label={readLabel}
                className="scrollbar-sleek min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-8 select-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <NativeChatMarkdown
                  variant="document"
                  content={text}
                  className="mx-auto max-w-[72ch] text-sm leading-relaxed"
                  renderImages={false}
                  renderCodeBlock={NativeChatPlainCodeBlock}
                />
              </div>
            </DialogContent>
          </Dialog>
        ) : null}
        {action}
        <Tooltip>
          <TooltipTrigger asChild aria-describedby={undefined}>
            <button
              type="button"
              onClick={onScrollToTop}
              aria-label={scrollToTopLabel}
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-chat-hint transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowUp className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {scrollToTopLabel}
          </TooltipContent>
        </Tooltip>
        <NativeChatMessageTimestamp
          timestamp={timestamp}
          className={turn ? '@max-[28rem]/response:sr-only' : undefined}
        />
      </div>
    </div>
  )
}
