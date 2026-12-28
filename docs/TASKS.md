# Tasks: undo in text fields and small repairs

From the M38 review at `0a1eba2` on 27 December 2026. The writer chose both items.

## Status

- Next: T280
- Last done: M38-review
- Last review: M38 through `ddf4df5`; fixes in `0715d0d` and `4707c1c`

## Working through the list

- Use `implement` for **Next**, one task per session unless the writer names a wider scope. Read the linked requirements and the relevant code first. The [brief](brief.md) describes shipped behaviour; only the selected task's part of [Planned changes](brief.md#planned-changes) supersedes it.
- Work top to bottom. T281 needs T280; the others have no prerequisite. If a criterion can't be verified, leave the task open with a `Blocked:` reason and the condition for resuming, and set **Next** to the first actionable item.
- File lists are starting points. Each task includes its tests, callers, accessible names, focus and empty or error states. Run the [checks](../AGENTS.md#checks) that cover the change.
- **Before UI edits**, follow [Changing the UI](development.md#changing-the-ui) and use only the [isolated trial](development.md#isolated-native-trial). Press real keys in WebKitGTK: happy-dom has no native undo.
- On completion update the [README](../README.md), the brief's current behaviour, [architecture](architecture.md), [findings](findings.md), [regression cases](regression-cases.md) and [known limits](brief.md#known-limits-and-verification-gaps) where affected. Remove the finished item and its part of Planned changes, advance **Status**, and commit code, tests and docs together under the task's ID. Run `mise run doc-links`.

## M39 — Undo in text fields and small repairs

- [ ] T280 — Undo and redo in the title page's fields
  - Spec: [Undo in text fields](brief.md#undo-in-text-fields), [title page](brief.md#title-page). Files: `src/ui/{title-page,dom,command-records,desk}.ts`; `title-page`, `writing-window`, `desk` tests.
  - Now: Ctrl+Z and Ctrl+Shift+Z do nothing in Title, even just after typing there. WebKit [keeps undo steps but no key runs them](findings.md#selection-and-input). It keeps one list for the whole page, so `execCommand("undo")` in one field can take back text typed in another or composed in the script: use it only if live runs show it can't leave the field.
  - Write the failing tests first: undo in a title field changes neither the script, its history nor another field; the step is saved; steps from before a replaced or switched draft can't come back.
  - Done when: in WebKitGTK, typing, deleting, cutting, pasting, a Compose character and **Use project title** each undo and redo in every title field, with the caret, the print preview and the saved `.tir` following. Extra presses past the first or last step do nothing. Type in the script, then in two title fields, and undo in one: the others and the script stay, and back in the script Ctrl+Z still undoes the script. Repeat after a cancelled close, after a stalled arrival replaces the draft, and after switching drafts.

- [ ] T281 — Undo and redo in Tir's other text fields
  - Spec: [Undo in text fields](brief.md#undo-in-text-fields). Depends on: T280, whose handling it shares. Files: `src/ui/{dom,name-field,note-dialog,projects-screen,sidebar,backup-panel,library-move-dialog,rename-character-dialog,page-position}.ts` and their tests.
  - Now: the keys do nothing in Filter projects. The other fields weren't tried; check each before changing it.
  - Done when: in Filter projects and Filter scenes the list and count follow each step, and an emptied filter's text comes back. A note and the name fields undo and redo their own text, and validation messages follow. Nothing pressed in Projects or a dialog changes the script behind it. Find's Ctrl+Z still reverses Replace all in one step from wherever focus is left after it.

- [ ] T282 — Retake the README's Dialogue review picture
  - File: `docs/images/dialogue.png`, from 17 December. It lacks the **Current scene** button between the speaker and Context, among later changes.
  - Done when: the picture shows the current window at the size, theme, draft, speaker and scroll position of the old one, taken in the trial with the kit's invented Salt Line sample. Its alt text is still true. Check the other four README pictures against the current window and retake any that differ.

- [ ] T283 — Stop WebKit crashing as Tir closes
  - Files: `src/ui/{desk,main,writing-window}.ts`, `src-tauri/src/closing.rs`, `tools/trial/{launch,trial}.ts`; `trial` tests.
  - Now: open an earlier version from the draft menu, try to drag a row in the scene list, press Escape and close the window. `WebKitWebProcess` then segfaults: WebKitGTK 2.54.3 handles a field's blur after its page has gone. `coredumpctl` recorded four on 27 December with one stack: `WebPage::windowAndWebPageAreFocused`, from `resetInputMethodStateAfterBlur`, from the task `elementDidBlur` queued. The process seems to linger for 1 to 2 minutes because its core dump is being written. It happened before T276 added dragging too. No writing was at risk: the draft was saved and Tir itself had gone.
  - The trial kit hides it: it reported three of the four as Tir not exiting within 60 s, and one as a normal close.
  - Use `diagnosing-bugs`. Find which element blurs as the window closes and why the press matters, then whether closing with focus in the script, Find, a filter or a title field crashes too. Try settling focus before `close_window` destroys the window.
  - Done when: none of those closes leaves a new core dump. If Tir can't prevent it, [findings](findings.md) and [known limits](brief.md#known-limits-and-verification-gaps) say what happens and when. Either way the kit fails a close whose web process crashed and names the dump, with a test. Closing still finishes every save and backup.

- [ ] M39-review — Check undo across fields, then retire the plan
  - Range: `0a1eba2` through T283. Use `review-changes` with a fresh reviewer. Look hardest for any order of typing, undo, switching, holds and arriving work that changes the script, another field or another draft.
  - When everything has shipped, remove [Planned changes](brief.md#planned-changes) and this file, and leave no dangling links.
