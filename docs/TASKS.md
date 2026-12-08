# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: T010
- Last done: T009 (`d2cb4d7db7`)
- Last review: `c7195a9f2a`
- Notes for the next session: Use [isolated native trials](architecture.md#isolated-native-trial). As each task ships, fold its agreed behaviour into the corresponding standing section of the [product brief](brief.md) and remove the completed planned section. Use `to-do.md` only as the original report. M2-review should revisit the [editor-checking F6 workaround](architecture.md#desktop-ui-checks).

## M2 — Writing behaviour

- [ ] T010 — Write printed capitals in Fountain
  - Spec: [Fountain export writes printed capitals](brief.md#fountain-export-writes-printed-capitals); evidence in [Fountain cues](findings.md#character-cues-and-other-readers)
  - Files: `src/core/fountain/write.ts`, `src/core/fountain/losses.ts`, `src/core/clipping.ts` and their tests; `capitals` in `src/core/layout.ts`; `ELEMENT_FORMATS` in `src/core/format.ts`; caller tests that assert Fountain text (`src/ui/clipboard.test.ts`, `src/ui/drafts.test.ts`, `src/ui/saving.test.ts`)
  - Problem: T009 found that Tir stores cues as typed and prints them in capitals. The writer types names in lowercase, so every cue is exported as `@maya`, and other Fountain apps print `maya`. Separately, a cue with emphasis Fountain cannot mark gets an unnecessary `@`.
  - Change: For elements whose format prints capitals, write the text as `capitals` prints it, including text copied from within one such element. Then choose the plainest form that reads back. Compare those elements in printed capitals when checking readback and losses. Try the plain cue before `@` at each fit, as `choose` does. Keep `@` for a name with no letter, a name that still has a lowercase letter in print, and a cue with nothing under it.
  - Done when:
    - Smallest fixtures: `maya` over `Go.` writes `MAYA\nGo.`; `Maya (V.O.)` over `Go.` writes `MAYA (V.O.)\nGo.`; `int. house - day` writes `INT. HOUSE - DAY`; `cut to:` writes `CUT TO:` without `>`; a `close on lamp` shot writes `.CLOSE ON LAMP [[tir:shot]]`. `weiß` over `Ja.` writes `@WEIß\nJa.`, and a cue with nothing under it still writes `@`. `MAYA` with bold on `MA` and italic on `AY`, over `Go.`, writes `**MA**YA\nGo.`.
    - Export Fountain reports no loss for case alone, and emphasis in those elements stays on the same characters.
    - Dialogue, action, parentheticals, the `.tir` draft and pasting within Tir are unchanged. Opening an older draft rewrites only its generated copy, and the next backup succeeds.
    - fountain-js and screenplain, installed in a temporary directory outside Git, read those cues as cues in printed capitals.
    - [Fountain cues](findings.md#character-cues-and-other-readers) describes the new output.

- [ ] T011 — Force cues in scripts without capitals
  - Spec: [Fountain cues](findings.md#character-cues-and-other-readers), based on the Fountain syntax's advice that `@` helps with non-Roman names
  - Files: `isCue` in `src/core/fountain/syntax.ts`; `src/core/fountain/read.test.ts`, `src/core/fountain/write.test.ts`
  - Problem: `isCue` accepts any name with a letter and no lowercase letter, so names in scripts without capitals, such as Hebrew, count as capitals. Tir writes `מאיה\nGo.` without `@`, which screenplain and jouvence read as action. It also imports two lines of Hebrew action as a cue and dialogue.
  - Change: A plain cue's name needs an uppercase or titlecase letter (`\p{Lu}` or `\p{Lt}`); the writer's readback then forces other names with `@`. Fountain-js would then read such an unforced line as a cue where Tir reads action.
  - Done when: `מאיה` over `Go.` writes `@מאיה\nGo.`; `שלום עולם\nעוד שורה` imports as one action; `R2D2`, `TOMÁS` and `HANS (on the radio)` still write and read as plain cues.

- [ ] M2-review — Review writing behaviour
  - Range: Last review..HEAD
  - Check agreement between the editor and exports, caret-driven updates and selection boundaries.

## M3 — Backup setup on another machine

- [ ] T008 — Open a populated GitHub backup without a terminal
  - Spec: [Open an existing backup on this machine](brief.md#open-an-existing-backup-on-this-machine)
  - Files: `src/ui/backup.ts`, `src/ui/backup-panel.ts`, `src-tauri/src/backup.rs`, `src-tauri/src/git.rs`, `src-tauri/src/github.rs`, `src-tauri/src/dialogs.rs`, `src-tauri/src/lib.rs`; [native backup trials](architecture.md#isolated-native-trial)
  - Problem: Connect currently reports that the repository holds work and tells the writer to clone it with Tir closed.
  - Change: Offer a confirmed clone of a verified private, readable Tir backup. Reuse the unused current library when safe; otherwise choose a separate empty destination with the native picker. Preserve the locking, save-on-close and file access boundaries when handing over to the clone. Keep ordinary backup connection to a new empty remote.
  - Done when:
    - With a populated private test remote and fresh library, confirmation names both locations, the backup opens in Tir without a terminal, and subsequent backup uses the same remote.
    - With local work, unrelated files or meaningful Git state, the current location is not changed, the destination must be separate and safe, and the original work remains available after reopening the clone.
    - Cancelling, choosing an unsafe destination, failed transport, a non-private repository or an unreadable remote tree leaves the current library active and intact, with no new upload. Check privacy and transport failures with isolated fixtures and the success flow in native Tir against a local bare remote.
    - Connecting an empty private remote still backs up the current library.

- [ ] M3-review — Review backup setup
  - Range: Last review..HEAD
  - Check the library handover, data preservation on failure and the existing connect/backup flow.
