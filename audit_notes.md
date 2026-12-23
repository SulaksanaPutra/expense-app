# AI-Helper Feature Parity with AI-Report — Audit Notes

Compared `src/app/(app)/reports/components/ai-builder-chat-pane.tsx`, `src/app/(app)/reports/components/quick-report-chat-drawer.tsx`, `src/app/(app)/reports/hooks/use-ai-report-builder.ts`, and `src/app/(app)/reports/hooks/use-quick-report-chat.ts` against `src/components/shell/floating-ai-helper.tsx`, `src/components/shell/floating-ai-helper-panel.tsx`, and `src/components/shell/ai-helper-chat-controller.tsx`.

## Parity Features Ported

1. **Cancel / Stop in-flight request (`AbortController` + Stop button)**
   - Added optional `onCancelRequest?: () => void` to `FloatingAiHelperPanelProps` and `AiHelperChatControllerProps`.
   - In chat/starter/confirmation modes, replaced the disabled loading send button with a clickable Stop button (`id="floating-ai-helper-stop"`, `data-testid="floating-ai-helper-stop"`, `aria-label="Stop request"`) using `Square` from `lucide-react` whenever `isSending && onCancelRequest`.
   - In `GUIDED_FORM` mode, kept the `Cancel` button enabled while `isSending && onCancelRequest` so users can abort an in-flight guided submission.
   - Added `pendingRequestRef` and `handleCancelRequest` in `FloatingAiHelper` to abort `activeAbortRef`, increment `requestSequenceRef`, clear `isSending`, remove the aborted pending user entry, restore the submitted draft text into the input (if empty), suppress any spurious error banner, and return focus to `inputRef`.
   - Guarded post-await handling in `sendMessage` with `abortController.signal.aborted || reqSeq !== requestSequenceRef.current`.

2. **Auto-scroll down (callback-ref sentinel, zero `useEffect`)**
   - Added `lastScrolledCountRef`, `lastScrolledLoadingRef`, and `lastScrolledErrorRef` plus a bottom sentinel (`data-testid="floating-ai-helper-scroll-anchor"`) in `FloatingAiHelperPanel`, matching `ai-builder-chat-pane.tsx`'s `scrollIntoView({ behavior: "smooth", block: "end" })` pattern without introducing `useEffect` (compliant with `verify-no-use-effect.mjs`).
   - Triggers smoothly when `messages.length`, `isSending`, or `Boolean(errorBanner)` changes.

3. **Accessible message log & overscroll containment**
   - Added `id="floating-ai-helper-thread"`, `role="log"`, `aria-live="polite"`, `aria-label="LedgerSplit Helper messages"`, and `overscroll-contain` to the scrollable message thread container (matching `#ai-builder-chat-log` and `#quick-chat-log`).

## Files Staged

- `src/components/shell/floating-ai-helper.tsx`
- `src/components/shell/floating-ai-helper-panel.tsx`
- `src/components/shell/ai-helper-chat-controller.tsx`
- `tests/components/floating-ai-helper-ui.test.tsx`

## Scope Notes

- Did not touch Split Groups or empty-state files.
- Did not call `execute_bash` or run tests (staged per worker constraints).
