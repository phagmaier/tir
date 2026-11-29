# Tir: build plan

The task list for building V1. Intended behaviour is in
[brief.md](brief.md), design rules in [architecture.md](architecture.md),
outside facts in [findings.md](findings.md), and the chosen screens in
[prototype/index.html](prototype/index.html).

Completed Stages 0–6 and tasks 7.1–7.2 are in [history.md](history.md).

## Current status

- [7.3](#task-7-3) is done, and the user's [writing check](#task-7-4)
  passed (2026-11-29). Its follow-ups [7.4a](#task-7-4a) to
  [7.4d](#task-7-4d) are done: the top bar now shows every element and
  format with their keys, and a sheet lists every key. The user has not
  yet used that top bar in the installed release (`nix profile upgrade
  tir` brings it). The user kept the current [PDF scope](brief.md#pdf-export)
  for V1; that and the [Final Draft deferrals](#final-draft-evidence)
  are recorded under [Known gaps](#known-gaps).
- The user asked for a more polished look and chose
  [piece 10](prototype/10-look.html)'s look A with the status below
  ([7.5](#task-7-5)). [7.5a](#task-7-5a) to [7.5d](#task-7-5d) applied
  it to the app, checked in a browser only. [7.5e](#task-7-5e), the
  user's check in the installed release, is next.

## How to work this plan

- **Select only authorized work.** Take the first ready task within the
  request unless the user names another ready task. Respect dependencies
  and stage gates. Continue to another task only if the user requested it.
- **Starting a task:** set its `Status:` to `in progress` and update
  "Current status".
- **Before finishing:** use the [smallest check that covers the change](architecture.md#running-and-checking),
  review the implementation and tests with the adopted review method in
  [AGENTS.md](../AGENTS.md#planned-implementation), and keep the relevant
  documents current. Report what was and was not checked.
- **Finishing a task:** check the box only when its "Done when" is
  verified. Remove `Status:` and add concise `Evidence:`: what ran or
  was observed, the result, and any limits. Keep open issues on the task
  that owns them; update "Known gaps" and "Current status". Use
  `Status: blocked (why)` or `verification pending (what is missing)`
  for unfinished work. Archive completed stages in [history.md](history.md),
  keeping task anchors, reviewed revisions, and user sign-offs.
- **Review tasks** (titled "Review: …") add a deeper scheduled review.
  Review the named scope against its checklist, fix concrete findings
  within the stage, and rerun affected checks. In `Evidence:`, record the
  reviewed commit (`git rev-parse HEAD`, plus "uncommitted changes" if
  any), findings, and fixes or deferrals. Put deferred findings in
  "Known gaps". Commit verified fixes even while the review stays open,
  so the tasks after it start from a clean tree.
- **User check tasks** (titled "User check: …"): give the user exact
  steps and wait for their report. Only the user can delegate the check
  or waive the gate. Record their words and date, and the observed result
  of any delegated check. Turn notes into follow-ups with IDs like `1.11a`.
- **When reality differs from the plan**, keep existing task IDs and say
  why a task was split, reordered or added. Do not silently drop or weaken
  scope. If a premise or design rule does not hold, stop that task,
  record the finding, update the plan, and tell the user. Ask before
  changing a settled product decision.

## Stages

| Stage | Result | Ends with |
| --- | --- | --- |
| [0. Skeleton and page engine](history.md#stage-0-skeleton-and-page-engine) | Toolchain, script model, Fountain, layout and pagination checked against Final Draft PDFs | 0.10 |
| [1. Writing](history.md#stage-1-writing) | The editor, in the settled look | 1.11 |
| [2. Library, projects and drafts](history.md#stage-2-library-projects-and-drafts) | Saving, projects, drafts, title page, Fountain import and export | 2.8 |
| [3. PDF](history.md#stage-3-pdf) | PDF export matching the editor | 3.4 |
| [4. Final Draft files](history.md#stage-4-final-draft-files) | FDX import and export | 4.4 |
| [5. Find, formatting check, spell check](history.md#stage-5-find-formatting-check-spell-check) | The three checks | 5.5 |
| [6. GitHub backup](history.md#stage-6-github-backup) | Automatic backup to a private repository | 6.5 |
| [7. Install and finish](#stage-7-install-and-finish) | Tir installed on NixOS; a final review of V1 | 7.4 |

V1 is done when [7.4](#task-7-4) passes.

## Stage 7: install and finish

<a id="task-7-3"></a>

- [x] 7.3 — Review: V1
  - Depends on: [7.2](history.md#task-7-2), 7.3b, 7.3d, 7.3e, the
    [gap follow-ups](#v1-gap-follow-ups), and the
    [focused code reviews](#focused-code-reviews). None of that work
    waits for this review to close. The user's existing V1 deferral of
    the Final Draft checks in 7.3a and 7.3c still applies.
  - Scope: the whole repository.
  - Check:
    - Trace every item in the brief's "V1 must have" list to working,
      tested behaviour, and list any gap.
    - Security: Tauri capabilities, file scopes, the content security
      policy, git, and XML parsing.
    - Data safety, again across the whole app.
    - Performance on a 120-page script: opening, typing, scrolling,
      exporting.
    - Documents describe the present: architecture.md matches the code,
      and findings.md and Known gaps are current.
  - Done when: each follow-up and focused review has evidence, remaining
    gaps or unavailable checks have an explicit user-agreed disposition
    under Known gaps, and `mise run check` passes on the resulting V1.
  - Scope reviewed: `920cc30c096e5567f72ee9a2b328a951937ec0ca` plus
    uncommitted changes, using the adopted review method and independent
    product and data-safety reviews. V1 trace:
    - Script rendering and parity: `layout`, `paginate` and `projection`
      tests and [native placement](history.md#task-1-10).
      [PDF matches Tir's editor](history.md#task-3-2) in the tested set,
      not necessarily Final Draft; see [7.3a](#task-7-3a).
    - Projects and drafts: `projects`, `opening` and `drafts` tests and
      the [user's import, fork, switch and reopen check](history.md#task-2-8).
    - Sidebar, page position and Go to page: `script-map` and `projection`
      tests, native navigation ([1.7](history.md#task-1-7),
      [4.3](history.md#task-4-3) and 7.3).
    - Element switching and autocomplete: `commands` and `suggestions`
      tests and native typing ([1.4](history.md#task-1-4),
      [1.5](history.md#task-1-5) and [1.10](history.md#task-1-10)).
    - Find, formatting and US English spelling: `find`, `formatting-check`
      and `spelling` tests, [native check](history.md#task-5-5), and
      [release spelling](history.md#task-7-2).
    - Title page and PDF: `pdf` and `drafts` tests, [native preview and
      restart](history.md#task-2-5), [PDF viewer](history.md#task-3-2)
      and [user check](history.md#task-3-4).
    - Copy/paste and undo/redo: `clipboard` and `commands` tests and
      [cross-application clipboard trial](history.md#task-1-6).
    - Focus mode, zoom and both papers: `desk` and `settings` tests and
      native layout and restart ([1.8](history.md#task-1-8) and
      [1.10](history.md#task-1-10)).
    - Import report and Fountain/FDX import and export: codec and
      `projects` tests, native new-file export and unchanged imports
      ([2.6](history.md#task-2-6), [4.1–4.3](history.md#stage-4-final-draft-files)).
      The [user check](history.md#task-4-4) covered Story Architect import,
      not opening Tir's export in Final Draft.
    - GitHub backup: [Stage 6 evidence](history.md#stage-6-github-backup);
      [7.2](history.md#task-7-2) checked release events, save on close and
      backup to a bare repository. Did not repeat the Stage 6 review.
  - Performance, 2026-11-28: isolated WebKitGTK development build, original
    120-page spike (2,280 elements). Opening a saved draft from Projects
    took 246 ms to layout, 263 ms through the next frame and timer. Twelve
    real typing/delete keys had 13 ms median layout and 21 ms median frame
    and timer. Scrolling to page 91 took 26 ms through a frame and timer;
    the caret did not move. Confirming Export PDF to the native chooser
    took 1,418 ms; `pdfinfo` counted 121 pages (one title page), and
    `pdftotext` found `INT. STATION 120 - NIGHT` on the last page. This
    includes the chooser opening; it is not a new interface-thread
    stall measurement. See the [short-draft release trial](history.md#task-7-2).
  - Review fixes: the page indicator no longer jumps back to the caret
    when squiggles arrive, the spelling menu owns the arrows beside a
    page gap, accepted combined headings teach autocomplete and spell
    check their locations, and a blank new draft opens without a stray
    line warning. Tightened the toolbar's compact spacing. Fountain keeps
    literal private-use characters; FDX preserves unlabelled title-page
    fields beside Tir labels and bounds its parsed output. Import reports
    gave the first script page of the element holding an anchored
    omission; 7.3c gives the omission's own page. Both native imports cap input
    bytes. File publication is owner-only; a draft rename prepares both
    files before publication; Delete refuses a declared foreign project
    format; and startup refuses to write without an instance lock.
  - Verification: `mise run check` passed (Biome, both TypeScript checks,
    759 Vitest tests, rustfmt, clippy and 100 Rust tests); the Nix flake
    passed `nixfmt --check`. In isolated development WebKitGTK, Down
    selected the next spelling suggestion at an internal page gap without
    moving the selection. After typing, the new squiggle arrived while
    the view was scrolled to page 2 and the caret was still on page 1;
    the indicator stayed on page 2.
    The rebuilt Nix package installed in a new profile and opened
    outside the dev shell. In a 931 px Hyprland tile a new draft showed
    zero findings with the caret in its blank heading; Ctrl+S wrote both
    files. A native Fountain import reported a note on page 2, left the
    source SHA-256 unchanged, and created a mode-0600 draft. Pointing
    the release at a temporary file in place of its settings directory
    opened only the startup error dialog and exited with status 1.
  - Final pass after 7.3d and 7.3e, 2026-11-28, reviewing
    `8a7337d6c5103997640519879bfd53732793d18f` (this record then
    committed on top, documents only), with the adopted review method.
    The trace's changed items:
    - Script rendering: body tabs take one cell and pasted accents one
      composed letter in the editor (`editor-placement` per character,
      [7.3d](#task-7-3d)) and the PDF (`pdf` tests).
    - Title page and PDF: a character Courier Prime lacks, dual dialogue
      longer than a page and a title-page line off the paper stop the
      export with a message before any file is written ([7.3d](#task-7-3d)).
    - Copy/paste and undo/redo: Backspace, Delete and typing over a
      selection across elements follow Cut, with one-step undo
      (`clipboard` tests and native keys, [7.3e](#task-7-3e)).
    - Sidebar, Title page, draft menu, paper switch and zoom: reached
      with F6, Tab and Enter and left with Esc (`desk` tests and native
      keys, [7.3e](#task-7-3e)).
    - Autocomplete and spell check: a screen reader is told the
      highlighted option (Orca's log, [7.3e](#task-7-3e)).
    Security: neither task adds a capability, command, file access or
    parser; the PDF refusal travels in the existing error message. Data
    safety: export still writes only after the Save dialog and never
    replaces a file; selection edits change only the script on screen,
    and Ctrl+Z restored each in tests and natively. Performance: writing
    the 120-page feature PDF with curly quotes and accents took 484 ms
    median in Node against 461 ms before; `editor-timing --pairs 8` on
    the spike gave 12–14 ms layout and 18–20 ms frame medians for
    ordinary typing and deleting, 13 and 19–20 with the autocomplete
    popup open, in line with the [typing baseline](findings.md#typing-baseline).
    Documents: brief, architecture and findings describe both tasks;
    Known gaps holds the deferrals below, including the Final Draft
    checks. `mise run check` passed (Biome, both TypeScript checks, 791
    Vitest tests, rustfmt, clippy, 100 Rust tests). No new findings to
    fix. At that pass, 7.3 stayed open for the user's deferral decision.
  - Evidence (2026-11-29, `e77c7cc` plus working-tree fixes): the adopted
    review method checked the four remaining [7.3r1](#task-7-3r1)
    findings against the page rules and the hand-worked regression cases.
    Overlong action and speech can start with their heading at a wrapped
    line; an overwide word after a typed indent fills its first row;
    long repeated cues stay below the page number and use body rows when
    necessary; a dual cue's automatic (CONT'D) wraps before entering the
    other column. Isolated native WebKitGTK at 100% and PDF.js readback
    agreed on the action, indent, repeated cue and dual cue in one
    original five-page draft. These were Tir checks, not Final Draft
    parity. No capability, file access or backup behavior changed.
    [7.3i6](#task-7-3i6) records the live metadata read and separate
    local refusal. The user's PDF scope decision is under Known gaps.
    Final `mise run check` passed: Biome, both TypeScript checks,
    879 Vitest tests, rustfmt, clippy and 149 Rust tests. The
    case-insensitive-volume Rust test was ignored in this run.

<a id="task-7-3a"></a>

- [ ] 7.3a — Final Draft page parity
  - Status: deferred by the user: implemented, not tested in Final Draft.
    On 2026-11-28 the user, who has no copy of Final Draft, said: “Just
    mark it as not tested on final draft but that it's implemented and
    should work i guess”. Tir follows Final Draft's documented default
    format, calibrated against Final Draft PDFs ([Calibration](findings.md#calibration));
    exact parity is unverified. Run the steps below if access appears.
  - Depends on: [7.2](history.md#task-7-2) and the matched references
    described under [Final Draft evidence](#final-draft-evidence).
  - Spec: [Page parity](brief.md#page-parity). Target the default US Letter
    feature screenplay template at Normal spacing. Custom templates,
    locked production pages and revision numbering remain outside V1.
  - Current gap: PDF reconstruction is [diagnostic](findings.md#calibration).
    Automatic `(CONT'D)` and splitting dual dialogue are unverified;
    some elements wrap differently, with few cue and dual-parenthetical
    width samples.
  - Do: Have Final Draft save the original FDX and export its PDF from the
    same script and settings. Cover a feature-length script and focused
    cases for action splits, continuation cues, dual dialogue across a
    page boundary, and borderline wraps in dialogue, cues and dual
    parentheticals. Use the FDX source to distinguish an authored break
    from automatic pagination. Use only original test scripts.
  - Done when: Tir, given the reference scripts, matches the first script
    line of every page from page 1, without reseeding, including page
    count. Record the version, settings, fixtures and comparison results.
    If references cannot be obtained, leave the task open. Matching Tir's
    editor to Tir's PDF does not verify Final Draft parity.

<a id="task-7-3b"></a>

- [x] 7.3b — Bound autosave loss and clarify destructive actions
  - Depends on: [7.2](history.md#task-7-2).
  - Spec: [Saving and backup](brief.md#saving-and-backup),
    [Projects](brief.md#projects).
  - Gap closed: a one-second pause started a save, with no loss bound
    during continuous typing; the stale-draft error did not say how to
    keep the edits, and promised a retry that could not help.
  - Do: Keep the one-second pause save and also save during uninterrupted
    writing. Target at most five seconds of lost edits after an abrupt
    exit on working local storage; a save failure must still be visible.
    Keep Ctrl+S, save before switching or closing, and the deliberate
    second-close escape. Keep the close–pull–reopen handoff; do not add
    live sync or redo Stage 6.
  - Do: When a draft changed on disk, explain how to preserve the
    on-screen edits before reopening. Do not promise a retry will fix the
    conflict. Make same-named projects distinguishable in the Projects
    list, Delete confirmation and Import destination.
  - Done when: an isolated continuous-typing and abrupt-exit test shows
    the recovered draft meets the target; normal close saves; a stale
    save leaves the changed file intact and gives actionable guidance;
    and the writer can tell duplicate projects apart before acting.
  - Evidence (2026-11-28, `d34f0c8` plus uncommitted changes): `mise run check`
    passed (Biome, both TypeScript checks, 763 Vitest tests, rustfmt,
    clippy, 100 Rust tests). New tests cover saving unbroken typing within
    `SAVE_WITHIN_MS`, a single save queued behind a long one (the test
    fails with the guard disabled), the changed-draft message, folders for
    repeated names, and `library::changed`. In isolated development
    WebKitGTK on the 120-page `featureScript(150)` draft, real keys every
    ~140 ms and then `kill -9` lost 1.6 s and 3.2 s; each recovered draft
    was a whole prefix ([findings](findings.md#typing-baseline)). After a
    simulated pull of the open draft, typing showed the refusal with the
    Export Fountain… advice and no retry promise; the pulled file stayed
    byte-identical. Following the advice (export, Close without saving,
    relaunch on the pulled draft, Import… as a new draft) restored all
    1,970 on-screen elements as draft "kept". Two "Salt Line" projects
    showed their folders in the list, the Delete confirmation and
    Import's list. Closing the window 0.6 s after typing saved the keys.

<a id="task-7-3c"></a>

- [ ] 7.3c — Import accuracy and editable FDX exchange
  - Status: local work done; the Final Draft check is deferred by the user
    (2026-11-28, as for [7.3a](#task-7-3a)): implemented, not tested in
    Final Draft.
  - Depends on: [7.2](history.md#task-7-2), not on completing 7.3a.
  - Spec: [Scope](brief.md#scope) (FDX, Fountain and the import report).
  - Do: Keep titles and author names out of the credit field when they
    end in “by”. Keep Tir's fixed layout, but disclose unsupported
    layout or formatting discarded on import rather than saying
    “Nothing was left out”. Report the location of an anchored omission
    accurately, or label the page number as the element's starting page.
    Keep imports read-only and exports non-overwriting.
  - Local verification: focused fixtures cover title-field mapping and
    report accuracy, including a note in an element that crosses a page.
  - Done when: local verification passes and Final Draft itself opens and
    can edit a Tir-exported original screenplay. Check its title page,
    element types, emphasis, dual dialogue, explicit breaks and default
    settings. Record the receiving version and observations. Tir reading
    its own export and the Story Architect import check do not substitute.
  - Evidence, local (2026-11-28, `5b2fc875c954257041ea2c8d68e0b6125c0e5fc3`
    plus uncommitted changes): `mise run check` passed (Biome, both
    TypeScript checks, 774 Vitest tests, rustfmt, clippy, 100 Rust tests).
    New fixtures cover a two-line title ending in “By”, an author named
    “Ren By”, a second credit kept among the authors, each kind of layout
    and formatting disclosure, Final Draft's defaults written out in full
    (nothing reported), Fountain title-page emphasis and extra blank lines,
    note places through Fountain syntax, and, in both formats, a note late
    in an action split across pages 1 and 2. The title, disclosure and
    note-place tests failed against the readers at that revision. Three
    public Final Draft files gave the rows [findings](findings.md#fdx-import-structure)
    describes. In isolated development WebKitGTK, a native FDX import
    reported “late note (on page 2)” from an element starting on page 1,
    “Formatting: strikeout” and “Layout: page margins”; it read the title
    “The Man Who / Stood By”, credit “Written by” and authors “Jo Vale /
    Ren By”, and left the source's SHA-256 unchanged. Story Architect's
    exporter writes margins that are not points, so its imports list page
    margins ([findings](findings.md#story-architect)). Not done: the Final
    Draft check.

<a id="task-7-3d"></a>

- [x] 7.3d — PDF fidelity for submitted scripts
  - Depends on: [7.2](history.md#task-7-2).
  - Spec: [PDF export](brief.md#pdf-export).
  - Gap closed: the PDF embedded only Courier Prime; missing glyphs, body
    tabs and overlong dual dialogue could silently misrender.
  - Do: Print accented Latin text correctly in body and title fields,
    including pasted decomposed accents. Use the same body-tab layout
    in the editor and PDF. Do not silently clip overlong dual dialogue
    or emit missing glyphs: render the text correctly or explain what
    prevents export and where to find it. Full multilingual typesetting
    and right-to-left layout are outside this task.
  - Done when: fixtures check editor and PDF agreement for body tabs and
    accented Latin text, and an overlong dual pair and an unsupported
    character either render completely or produce an actionable message
    before any misleading PDF is written.
  - Evidence (2026-11-28, `8898d5e` plus uncommitted changes): `mise run
    check` passed (Biome, both TypeScript checks, 780 Vitest tests,
    rustfmt, clippy, 100 Rust tests). New `pdf` tests read the PDF back
    with pdf.js: "é", "ë" and "É" pasted as a letter and an accent, in
    body, cue and title fields, print as Courier Prime's letters on the
    engine's grid, and a bold span ending inside "é" prints it whole and
    bold; body tabs print one cell each; "Ж" (twice), a title-page "✓"
    and a soft hyphen stop the export, naming "Page 1, in “Жить.”",
    "Title page, Contact" and U+00AD, the repeated word once; dual
    dialogue of 61 rows stops it, naming page 2, MAYA and JO, while 54
    rows print; a 71-cell contact line stops it and a 70-cell one prints.
    All five failed against the earlier writer, which read "Zoe" and
    U+0308 back as "Zoé", set a tab as four spaces and wrote the other
    three PDFs. In isolated development WebKitGTK, `editor-placement` on
    the `every` fixture, now holding pasted tabs and separate accents and
    a centred line half a cell off the grid, found all 314 characters of
    those lines in their cells at 75%, 90% in focus mode, 100% and 125%;
    at 150% WebKit's pixel snapping put boxes 1.2 px off on lines without
    tabs, including the existing line-start check's "MAYA". A native
    export read back with `pdftotext` as "José and Zoë count: un, deux,
    trois." and "São Paulo", each tab one space, and `pdffonts` listed
    the four subset faces. After typing "Жить" the export showed only the
    message box "Tir could not export “First Draft”" naming page 2 and
    the word; no Save dialog opened and no file was written. Writing the
    120-page feature script with curly quotes and accents took a 484 ms
    median in Node, against 461 ms before.

<a id="task-7-3e"></a>

- [x] 7.3e — Predictable selection edits and keyboard access
  - Depends on: [7.2](history.md#task-7-2).
  - Spec: [Elements and keys](brief.md#elements-and-keys),
    [Copy and paste](brief.md#copy-and-paste).
  - Do: Use Cut's element-boundary rules for Backspace, Delete and typing
    over a selection across elements, preserving the types of surviving
    text as Cut does. Keep ordinary collapsed-caret editing and Tab's
    screenplay behavior. Give the main controls a discoverable keyboard
    route with visible focus, including the sidebar, scenes, paper switch,
    draft menu and Title page. Expose the active autocomplete and spelling
    choices to a screen reader.
  - Done when: selection tests cover matching boundaries and clean Undo,
    and an isolated native check reaches the controls without a pointer,
    returns focus to the script and verifies suggestion announcements.
    Defer drag/drop, primary-selection paste and a broader accessibility
    audit.
  - Evidence (2026-11-28, `d89d7ac` plus uncommitted changes): `mise run
    check` passed (Biome, both TypeScript checks, 791 Vitest tests,
    rustfmt, clippy, 100 Rust tests). New `clipboard` tests run six
    boundary cases (from an element's start, both ends in part, from an
    element's end, part then whole, whole elements, a whole parenthetical)
    and select all through Cut, Backspace, Delete, Ctrl+Backspace,
    Ctrl+Delete and typing, check that a selection within an element, over
    only a break, or a caret is left to the usual deletion, and that one
    Ctrl+Z restores the script and selection after Backspace or typing.
    In a worktree of `d89d7ac` all eight failed; there ProseMirror's own
    deletion and typing retyped a cue's "RA" as action. `desk` tests cover
    F6, Shift+F6 and Esc. In isolated development WebKitGTK, keys sent
    only through Hyprland: F6 reached the sidebar toggle, Tab the project
    title and draft menu, Enter opened it, Down reached Export PDF…, Enter
    opened its dialog, and Esc twice gave focus back to the trigger and
    then the script. Shift+F6 reached the current scene; Shift+Tab the
    Title page row, whose Enter opened the title page and Esc returned;
    Enter on another scene jumped there with focus in the script; Tab
    reached the paper switch, whose Enter turned the paper white and back,
    and the zoom buttons. F6 in focus mode showed the bar, Esc went to the
    script and a second Esc left focus mode; a collapsed sidebar was
    passed over. Each control matched `:focus-visible` with a 2 px ring,
    seen in screenshots. A selection from an action's end into the cue
    "TEO" left cue "O" for Backspace and Delete, cue "LO" for typed "L"
    and cue "éO" for a dead-key "é"; Ctrl+Z restored each. With the trial
    on an accessibility bus of its own and Orca 51.1 (debug log, no
    sound), Orca said "Character", "List with 2 items", "MAYA used 3×" as
    the popup opened, then "(V.O.) used 1×", "(O.S.)", "(O.C.)" with Down,
    and "Spelling", "List with 2 items", "Sago", "SA" for F7 and Down.
    Limits: Orca only, read from its log rather than heard.

### V1 gap follow-ups

Take one ready task per handoff. After 7.3f1 and 7.3f2, the remaining
tasks are grouped by subsystem, not a serial dependency chain.
Use original fixtures and isolated native trials for local verification.
Preserve the [design rules](architecture.md#design-rules) and settled
choices in the brief. Where a task calls for a feasibility check,
record what the supported environment can actually do. If the remedy
requires a product decision or external access, leave the affected
outcome open and state the exact decision or evidence needed; do not
mark a documented limit as fixed.

#### Editor and writing

<a id="task-7-3f1"></a>

- [x] 7.3f1 — Keep graphemes on one editor row
  - Do: Align line-end projection with grapheme boundaries even when
    emphasis or a Find highlight ends inside a combining sequence.
  - Done when: a decomposed accent at a line end gets no extra row with
    either decoration, and the editor still agrees with the layout engine
    at the next line and page boundary. Check in isolated WebKitGTK.
  - Evidence: isolated WebKitGTK at 100% reproduced the extra 16 px
    row and a duplicated internal page gap. After the fix, the base and
    accent shared a row under both bold and a real Find query, and all
    112 line starts matched the engine in the four-page fixture.
    `mise run editor-placement` on that fixture found no cell or click
    misses. Arrow keys crossed the internal page gap. Focused Vitest
    (93 tests), Biome, TypeScript and implementation review passed.

<a id="task-7-3f2"></a>

- [x] 7.3f2 — Close the backup panel when focus mode hides its controls
  - Done when: entering focus mode with the panel open, or letting the
    revealed bar fade with it open, dismisses it without stranding focus;
    opening the panel and closing it with Esc still work in a native trial.
  - Evidence: isolated WebKitGTK reproduced the orphaned panel and
    trapped focus before the fix. Afterward, Ctrl+Shift+F dismissed it
    and focused the script or title page. F6, Shift+F6 and a click on
    bare canvas dismissed it as the revealed bar faded; focus went to
    the expected destination. Pointer and keyboard opening, Esc back
    to the indicator, and the separate connect dialog's Esc passed.
    Focused Vitest (18 tests), Biome, TypeScript and implementation
    review passed.

<a id="task-7-3f3"></a>

- [x] 7.3f3 — Match canonically equivalent text in Find
  - Do: Map matches back to the stored text without removing accents or
    normalizing the rest of the draft.
  - Done when: composed and decomposed queries find either spelling,
    and Find, Replace and Replace all use the right ranges on mixed
    text. Include a native highlight and replacement check.
  - Evidence: in isolated WebKitGTK, both query spellings visibly
    highlighted the same three mixed-spelling matches, not the
    unaccented text. Replace selected the next match; Replace all
    changed the two remaining matches and one Ctrl+Z restored both.
    The replacement and unrelated text retained their stored spelling.
    Focused Vitest (56 tests), Biome, both TypeScript checks and
    implementation review passed.

<a id="task-7-3f4"></a>

- [x] 7.3f4 — Give drag and drop the editor's copy and paste rules
  - Done when: dragging within a draft preserves the element boundaries
    and types that Cut and Paste would, leaves the source intact if the
    drop fails, and undoes in one step. External drops use Paste's
    Fountain rules. Verify both paths with a real pointer.
  - Evidence: in isolated WebKitGTK on Wayland, a pointer drag moved
    whole Character and Dialogue elements with their types and boundaries
    intact. A self-drop left the draft unchanged; one Ctrl+Z restored the
    moved text and caret to the source. A real drop from a separate GTK
    window read plain text as Fountain and undid in one step. Focused
    Vitest (211 tests), Biome, TypeScript and implementation review passed.

<a id="task-7-3f5"></a>

- [x] 7.3f5 — Respect Linux primary-selection paste
  - Done when: middle-click pastes the primary selection, not the regular
    clipboard, and Ctrl+V still uses the regular clipboard. Prove it with
    different text in each selection on the supported Wayland desktop.
    If WebKitGTK cannot expose the selection, document the exact boundary
    before proposing a wider native clipboard integration.
  - Evidence: in isolated Hyprland/Wayland with WebKitGTK 2.54.2,
    middle-click inserted PRIMARY's multiline Fountain at the pointer
    as a scene heading, character and dialogue. One Ctrl+Z restored the
    draft. With both selections still holding different text, Ctrl+V
    inserted only the regular clipboard text. See
    [WebKitGTK's event boundary](findings.md#editor). Focused Vitest
    (224 tests), Biome, TypeScript and implementation review passed.

<a id="task-7-3f6"></a>

- [x] 7.3f6 — Cover the checking tools at the desktop surface
  - Done when: an automated isolated desktop check exercises a Find match,
    an F8 formatting result, and spell-check refresh after editing plus
    F7 menu selection. Cover a view or scheduling failure the existing
    command tests cannot see. Keep the check scoped to these three tools.
  - Evidence: [`mise run editor-checking`](architecture.md#desktop-ui-checks)
    passed on isolated Hyprland/WebKitGTK. Find showed two matches and
    scrolled the second into view; Escape kept the native selection.
    F8 moved the caret to the cue with no dialogue and activated its
    margin mark. The spell worker drew a squiggle after typing, before F7
    could force a check; F7 selected the typo and Enter corrected it.
    Focused Biome, TypeScript and implementation review passed.

<a id="task-7-3f7"></a>

- [x] 7.3f7 — Reduce the typing pause when a page disappears
  - Done when: a focused reproduction crossing the page-removal boundary
    measures the pause, the fix reduces it against that baseline, and
    selection, page position and undo remain correct. Check the actual
    editor and keep the [typing baseline](findings.md#typing-baseline) current.
  - Evidence: isolated WebKitGTK/Hyprland at 100% zoom, 36 pages: median
    Backspace layout 23 → 9 ms. On the 120-page spike,
    `mise run editor-timing --page-boundary --pairs 7` measured 19 ms
    layout, 26 ms frame and 37 ms busy, down from the recorded
    [baseline](findings.md#typing-baseline). The native caret stayed in
    view and the page indicator, sheet placement and undo/redo passed.
    `editor-placement --fixture every --zoom 1` found no misses.
    Focused Biome, TypeScript, projection and command tests (155), and
    implementation review passed.

<a id="task-7-3f8"></a>

- [x] 7.3f8 — Keep common Find and Replace all queries responsive
  - Done when: a scaled draft with a very common match shows lower
    interface-thread latency, and counts, replacements, formatting and
    one-step undo remain correct. Depends on [7.3f3](#task-7-3f3).
  - Evidence: in isolated Hyprland/WebKitGTK on a 16-page draft with
    1,536 matches, Find, Replace all and Undo all took less
    [time to frame](findings.md#editor). The native trial checked the
    count, current and passive highlights, formatting and one Ctrl+Z
    restoring the matches. `mise run editor-checking` verified Find
    navigation and Escape with F8 and F7 still working. Focused Vitest
    (279 tests), TypeScript, Biome and implementation review passed.

<a id="task-7-3f9"></a>

- [x] 7.3f9 — Keep the writing position visible in narrow tiles
  - Done when: typing and moving the caret at high zoom in an isolated
    narrow Hyprland tile keep the writing position visible, without
    rewrapping the script or silently changing zoom. If the page is wider
    than the tile, retain access to all of it by horizontal scrolling.
  - Evidence: isolated 931 px Hyprland/WebKitGTK tile at 200%. At a
    rendered line end, End left the native caret at x=1,343 before the
    fix and x=929 after it. Home, Right across the break, Shift+End,
    typing and Go to page kept the caret visible. F6/Esc and Projects/Esc
    restored both axes. The native horizontal scrollbar reached both
    paper edges without moving the caret or changing zoom. Zoom kept the
    engine breaks; `editor-placement --fixture every --zoom 1` found no
    misses. Focused Biome, TypeScript, 161 tests and implementation
    review passed.

<a id="task-7-3f10"></a>

- [x] 7.3f10 — Expose inline spelling findings to a screen reader
  - Done when: a writer can discover a misspelling from the script and
    reach its correction without a pointer. Verify with audible output
    and the accessibility tree in an isolated Orca session; distinguish
    actual speech, logs and any untested reader in the evidence.
  - Decision: the user approved the native accessibility exception to
    [design rule 3](architecture.md#design-rules). Spelling and caret
    logic stay in TypeScript; GTK forwards the announcement.
  - Evidence: isolated WebKitGTK 2.54 and Orca 51.1. The AT-SPI tree
    showed the finding beside the focused Script entry. Entering `teh`
    emitted one polite announcement; moving twice within it did not
    repeat it. F7 exposed `the` as the selected spelling; Enter replaced
    the word and returned to the Script entry. Orca logged the exact
    cue and suggestion. Speech Dispatcher played the cue through
    eSpeak NG to PipeWire; the playback log reached the final word and
    the recording contained non-silent output during playback. No human
    listening check or other screen reader was tested.
    `editor-checking`, focused Biome, TypeScript, 11 spelling tests,
    Rust format, the native build, and implementation review passed.

#### Formats and export

<a id="task-7-3g1"></a>

- [x] 7.3g1 — Bound Fountain import work and report size
  - Done when: small fixtures exercise both sides of parsed-output and
    report limits, including omission-heavy input. Normal imports keep
    accurate counts and locations; an over-limit import explains the
    limit and does not leave a partly imported draft.
  - Evidence: fixtures exercised both sides of the combined line and
    style range limit, line and total text limits, and report row and
    text limits. Isolated WebKitGTK refused a 5,001-note file with a
    5,000-omission message before asking for a destination or writing
    to the library. A normal import reported 2 pages, 2 scenes and
    1 character, with an omission on each expected page. It wrote the
    draft and Fountain copy; both import sources were unchanged.
    Focused Vitest (288 tests), Biome, both TypeScript checks and
    implementation review passed.

<a id="task-7-3g2"></a>

- [x] 7.3g2 — Preserve what Fountain can represent
  - Do: Start with the loss list in `src/core/fountain/write.ts`: tabs,
    empty first or last element lines, and whitespace and emphasis.
  - Done when: ordinary script fixtures round-trip each representable
    case with independent expected text and emphasis. Document and
    disclose the remaining losses where appropriate, without presenting
    Fountain as a replacement for the `.tir` draft.
  - Evidence (2026-11-28, `2338aa2` plus uncommitted changes): `mise run
    check` passed (Biome, both TypeScript checks, 832 Vitest tests,
    rustfmt, clippy, 100 Rust tests). An ordinary-scene fixture holding
    empty lines first, in a run and last in action, dialogue, a heading,
    a transition and a shot, a parenthetical with an inner ")" and an
    empty last line, indented action, underline stopping between words
    and centred action with an empty line round-trips equal. With it, the
    new rows for tabs (written as the one space they print as), a cue's
    line break (now a space; the line after it was dropped) and the
    reader's two-space and escaped-")" rules: 9 of 10 failed at `2338aa2`;
    an empty first line in action already worked. 300 seeded scripts
    with such cases round-trip visibly and report nothing; 300 with
    indentation, tabs, trailing spaces, centring and mid-word styles read
    back as exactly what the writer says it kept, with every element and
    word. Across element types × eight line shapes × centring or a break
    × four places, failing round trips fell from 284 of 768 to 116, all
    cue line breaks, centring in a speech, or a parenthetical opening
    with an empty line. The remaining losses are in `write.ts`,
    architecture, brief and findings. In isolated development WebKitGTK,
    Export Fountain… on a draft with a two-line cue, centred dialogue and
    an empty Contact line asked first, listing those three and naming
    Export Final Draft… as keeping them; Cancel opened no Save dialog and
    wrote nothing; Export Fountain wrote a mode-0600 file that read back
    as the kept script. A changed draft's save refusal now advises Export
    Final Draft…, which round-trips exactly. Writing the 120-page
    `featureScript(150)` took a 142 ms median in Node (140 ms before),
    and 142 ms with the loss check. Limits: no other Fountain app read
    the output; the native trial preceded three internal changes (the
    exact-two-space rule, a lazy fallback and skipping unchanged
    elements in the loss check) that the tests cover.

<a id="task-7-3g3"></a>

- [x] 7.3g3 — Reduce large-script copy and Fountain export stalls
  - Baseline: the [120-page copy trial](history.md#task-1-6) took
    200–230 ms. The two-file save measurement is not a Fountain export
    baseline.
  - Done when: scaled measurements separate clipboard and export work on
    the interface thread and show a reduction against their baselines.
    Verify Paste in another application and the bytes of the exported
    Fountain file. Keep copying synchronous where the clipboard requires
    it. Depends on [7.3g2](#task-7-3g2).
  - Evidence (2026-11-28, `44ea074` plus uncommitted changes): the
    Fountain writer no longer searches for emphasis in unstyled lines,
    parses lines without escapes or markers directly, compares read-backs
    without serializing them, reads later paragraphs with
    `titlePage: false` instead of a dummy title page, and keeps character
    styles as bitmasks. Copy stays synchronous in the `copy` event, and
    Export Fountain… stays on the interface thread
    ([architecture](architecture.md#fountain)). In isolated development
    WebKitGTK on `?fixture=spike`, real Ctrl+A, Ctrl+C presses (seven at
    HEAD, nine after) gave the first two rows; the others time each call
    in the page, median of seven to nine:

    | Work on the interface thread | Before | After |
    | --- | --- | --- |
    | Copy handler, median (range) | 195 ms (173–234) | 24 ms (18–42) |
    | Copy key to next frame, median | 198 ms | 35 ms |
    | `clippingOf` / `writeClipping` | 2 ms / under 1 ms | 2 ms / under 1 ms |
    | `clippingToFountain` | 182 ms | 25 ms |
    | `fountainExport` (Export Fountain…) | 174 ms | 19 ms |
    | `fountainExport`, a fifth of `featureScript(150)` styled | 215 ms | 58 ms |

    In Node, `writeFountain` on the spike went from 153 to 9 ms. The
    Fountain, kept script, loss message and clipboard text were identical
    to HEAD's for `everyFormat`, `featureScript(150)`, the spike, two styled
    variants and 400 seeded elements of Fountain syntax, plain and styled.
    `wl-paste`, as another Wayland client, read the copied 195,845
    characters of `text/plain`; they matched HEAD's bytes and the page's
    own Fountain, and the offered types were unchanged. Export Fountain…,
    through the draft menu and GTK Save dialog after one typed letter,
    asked nothing and wrote a mode-0600 file of 195,867 bytes, identical
    to HEAD's writer output for the same script. A new write test keeps a
    later `Title:` line plain; it failed with title-page reading forced on
    for later paragraphs. Breaking either fast path, the escaping or
    `visibleStyles` each failed existing tests. Vitest on the 14 related
    files (499 tests), Biome and both TypeScript checks passed; reviewed
    with the adopted method, no findings. Limits: no GUI application
    pasted the text; development build only; neither the tests nor the
    output comparison fail if `alike` skips the style comparison when
    only one side is unstyled, a case they never reach; `mise run check`
    was not run (no Rust change).

<a id="task-7-3g4"></a>

- [x] 7.3g4 — Establish a safe path to broader PDF character coverage
  - Do: Evaluate embeddable fallback fonts against the engine's measured
    cells, on screen and in the PDF. Name the scripts supported by a
    feasible first change and record which still require shaping or
    bidirectional layout. Follow the [current PDF contract](brief.md#pdf-export)
    until the user approves an extension.
  - Done when: supported additions match editor placement and PDF text
    extraction in original fixtures, and unknown characters still stop
    export before a file is written. Record remaining script coverage.
  - Decision: of eight measured fonts ([findings](findings.md#courier-prime)),
    the user chose Courier Prime's own Cyrillic alone (2026-11-28), over
    also printing Greek, Vietnamese and other Latin in Liberation Mono.
    The [brief](brief.md#pdf-export) names the languages it covers;
    findings records what remains refused and why.
  - Evidence (2026-11-28, `85b0613` plus uncommitted changes): the editor
    and the PDF fall back from Courier Prime to its Cyrillic, face by face.
    New `pdf` tests read back, with pdf.js, a Cyrillic heading, cue,
    dialogue and title page at their exact points. A pasted "и" and breve
    prints as "й". Each cell is checked for the font it takes, including
    across bold, and an underline runs unbroken across both fonts. The
    Cyrillic is embedded only when used, as a subset. Greek, Cyrillic
    stress marks and the bold italic "Ө" its font lacks still stop the
    export; the refusal test failed when coverage was checked in the
    regular face only. Vitest on `pdf`, `pdf-export`, `commands`,
    `projects` and `saving` (205 tests), Biome, both TypeScript checks and
    a Vite build passed. In isolated development WebKitGTK,
    `editor-placement` on `every`, now with wrapped, centred, dual and
    four-face Cyrillic, found all 516 characters beyond ASCII in their
    cells at 75%, 90% in focus mode, 100% and 125%. `document.fonts` showed
    the four Cyrillic faces loaded. Export PDF…, through the draft menu and
    GTK Save dialog, wrote a mode-0600 PDF of three pages. `pdffonts`
    listed eight subset faces, and `pdftotext` read
    “INT. КВАРТИРА АННЫ - НОЧЬ” and “Сергей”. After typing “Ζωή”, Export
    PDF… opened only the message box naming page 2 and the three letters,
    with no Save dialog or file. In Node, writing the 120-page feature
    script with curly quotes and accents took a median of 422–435 ms,
    against 414–450 ms at `85b0613`; with Cyrillic in a fifth of its
    elements, it took 503 ms. Reviewed with the adopted method; no
    findings remained. Limits: development build only, not the Nix release;
    150% zoom was not checked (WebKit's known 1.2 px snapping); the font
    comes from an archived copy of a defunct site.

<a id="task-7-3g5"></a>

- [x] 7.3g5 — Assess shaped and right-to-left screenplay text
  - Depends on [7.3g4](#task-7-3g4)'s font and metric findings.
  - Done when: an original mixed-direction fixture demonstrates whether
    cursor order, wrapping and PDF text/placement can agree with one
    engine. Record the supported cases and either implement a
    user-approved scope or name the design constraint and keep the
    unimplemented coverage open.
  - Evidence (2026-11-28): [mixed-direction trial](findings.md#mixed-direction-text)
    records the original fixture, isolated WebKitGTK caret and wrapping
    measurements, FriBidi line order, and fontkit, pdf.js and Poppler
    probes. Hebrew fit the shared visual grid; wrapped PDF extraction
    did not recover logical order. Arabic needs shaped advances and
    glyph offsets. Reviewed against the PDF contract and confirmed
    stock export refused the fixture before Save. No production change.

<a id="task-7-3g5a"></a>

- [ ] 7.3g5a — Support an approved right-to-left text scope
  - Status: deferred until after V1 by the user (2026-11-29).
  - Done when: the editor and PDF agree on line placement for the
    approved scope, including mixed numbers and punctuation across a
    wrap, the caret follows visual positions without changing logical
    edit offsets, and PDF text reads back in logical order. Verify run
    and page boundaries. Keep refusal for unverified coverage.

<a id="task-7-3g5b"></a>

- [ ] 7.3g5b — Support an approved shaped text scope
  - Status: deferred until after V1 by the user (2026-11-29).
  - Done when: the engine uses the approved text's shaped clusters and
    advances to choose breaks; the editor caret and PDF placements
    follow that plan, and PDF extraction keeps the draft's text. Verify
    joining, mark placement and style boundaries for the chosen scope.
    For right-to-left text, also meet [7.3g5a](#task-7-3g5a)'s criteria.
    Keep refusal for unverified coverage.

<a id="task-7-3g6"></a>

- [x] 7.3g6 — Keep a Unicode character whole in FDX emphasis
  - Done when: a hand-edited `.tir` draft with a style boundary between
    the two UTF-16 units exports and reimports the intact character
    with a defined style, without changing valid neighboring runs.
    Export never writes invalid XML or silently replaces characters.
  - Evidence: the `.tir`→FDX round trip keeps the whole character in the
    first UTF-16 unit's style, preserving neighboring emphasis.
    Separate cases verify refusal of XML-forbidden text, including lone
    surrogates. The focused FDX reader, writer and draft action checks
    passed (43 tests), as did implementation review. Final Draft itself
    was not tested.

<a id="task-7-3g7"></a>

- [x] 7.3g7 — Publish exports on filesystems without hard links
  - Done when: a safe method is verified on a supported non-hard-link
    filesystem, including new-file publication, an existing name or
    symlink, and injected write or publication failure. Do not weaken
    atomic publication or non-overwrite; record unsupported volumes
    and keep a clear refusal where those guarantees cannot be met.
  - Evidence: [isolated Linux VFAT trial](findings.md#export-publication-on-vfat)
    reproduced the old refusal and verified new-file publication, a
    late name collision and cleanup after an injected partial write.
    Syscall injection verified the hard-link fallback and safe refusal
    when neither operation is available. Rust format and the 13 focused
    file and dialog tests passed, including symlink protection.
    Implementation review found no remaining defects in scope.

#### Library and saving

<a id="task-7-3h1"></a>

- [x] 7.3h1 — Recover the Fountain copy after an interrupted save
  - Done when: failure between draft and Fountain writes, including a
    restart, preserves the authoritative draft and reconciles or clearly
    flags the stale copy. Test both the failure and recovery; never report
    Saved for an incomplete save or publish a stale copy over a newer draft.
  - Evidence (2026-11-28): focused Biome and app type checks passed,
    as did 77 Vitest and 33 Rust library tests, rustfmt and clippy.
    Tests cover partial publication, a failed repair, retry after reopen,
    undo after another partial save, and refusing a copy prepared for a
    draft that changed before publication. In isolated native WebKitGTK,
    a blocked repair kept the draft open with Not saved; retry and a
    separate cold restart repaired stale copies without changing the
    draft's bytes or inode. Ctrl+S after editing wrote both files.
    Review found no remaining issue in scope; races with writers outside
    the library lock remain in [7.3h6](#task-7-3h6).

<a id="task-7-3h2"></a>

- [x] 7.3h2 — Allow case-only project and draft renames
  - Depends on: [7.3h3](#task-7-3h3).
  - Finding: [Linux VFAT](findings.md#case-only-renames-on-vfat) reports
    success without changing the stored spelling. A temporary-name hop
    alone can strand the project or leave the manifest naming a missing
    draft. Keep the [library's on-disk invariant](architecture.md#library-on-disk):
    each published manifest must name a draft that can be opened, even
    between rename steps. Test interruption as well as success.
  - Done when: tests or isolated trials on case-insensitive and
    case-sensitive volumes verify case-only renames, unrelated-name
    collision refusal, and reopening the same draft after each rename.
  - Evidence (2026-11-28): focused Biome and app type checks, 77 Vitest
    tests, 86 Rust library/Git/backup tests, rustfmt and clippy passed.
    The `case_only_` tests on Btrfs and a disposable FAT16/VFAT volume
    verified the stored and committed spellings, refusal of occupied
    names and reopening. Injected second-hop failures on VFAT left the
    project and draft openable and retryable; no power loss was tested.
    In isolated native WebKitGTK, both Rename dialogs changed case,
    Ctrl+S wrote the renamed draft and copy, and a cold restart reopened
    the same draft with the edit. Review found and fixed Git retaining
    the old spelling on VFAT.

<a id="task-7-3h3"></a>

- [x] 7.3h3 — Reconcile partially published project operations
  - Done when: injected directory-sync and folder-move failures leave
    Create and Rename accurately reported and recoverable. The Projects
    list and saver follow the state that reached disk, without a
    duplicate project or a stale follow-up operation.
  - Evidence (2026-11-28): 38 Rust library tests, 8 file tests and 56
    Vitest tests passed, as did focused Biome, the app type check,
    rustfmt and clippy. In isolated native WebKitGTK, an injected
    library-sync failure after Create warned and opened the only project.
    An injected move failure kept the original row and manifest. A
    sync failure after Rename moved the row and saver to the new folder,
    kept the old name, and allowed retry from that row. Saves between
    steps reached both the draft and its Fountain copy. Review found no
    remaining defect in scope. System crash and case-only rename
    behavior were not tested here.

<a id="task-7-3h4"></a>

- [x] 7.3h4 — Distinguish a damaged Tir project from an unrelated folder
  - Done when: deletion of an unrelated folder is refused even with no
    usable format declaration, and the writer still has an explicit way
    to remove a damaged Tir project. Cover both, along with refusal of
    a declared foreign format. Do not broaden the library write scope.
  - Evidence (2026-11-28, `43b0814` plus uncommitted changes): a project
    file declaring no format Tir can read now permits Delete only when
    its folder holds a `.tir` draft and nothing else Tir does not make
    ([architecture](architecture.md#library-on-disk)). New Rust tests
    put five such files (no format, an empty one, a number, truncated,
    not UTF-8) beside each of ten things Tir never makes: a file, a
    folder, `.git`, another program's temporary file, a hidden, non-UTF-8
    or linked draft name, a folder in `drafts`, and `drafts` as a link.
    They also leave out the draft. Each is refused, naming the entry,
    with every byte and link target unchanged. The same files beside
    Tir's temporary leftovers and an extra draft are deleted. A damaged
    project holding a note is refused until the note is moved out, then
    deleted; a declared foreign format shaped like a Tir project is
    refused. The unrelated-folder test and the note step failed against
    the previous rule. `cargo fmt --check`, clippy and all 112 Rust tests
    passed; Biome passed on `library.ts`. In isolated development
    WebKitGTK, through each row's menu and the Delete confirmation,
    "Harbour" (no format, a `notes.txt`) and "Other app" (a declared
    foreign format) showed refusal boxes naming `notes.txt` and the other
    format; their SHA-256s were unchanged. A project Tir had made and
    saved, its manifest replaced by Git conflict markers, beside a
    leftover `project.json.4242-0.tmp` and a `notes.txt`, was refused
    naming `notes.txt`. After the note was moved out, Delete removed the
    project and left no hidden folder. The adopted review added the
    draft requirement, since a lone `project.json` was deletable; the
    native trial preceded it, and the tests cover it. Limits: a folder
    shaped exactly like a Tir project, with no declaration, is still
    deletable; races with programs changing the folder during Delete
    remain in [7.3h6](#task-7-3h6).

<a id="task-7-3h5"></a>

- [x] 7.3h5 — Allow only one Tir writer per library
  - Done when: two isolated instances using different settings directories
    cannot both write to the same library, separate libraries still work,
    and relaunch after the first instance exits releases the restriction.
  - Evidence (2026-11-28, `43b0814` plus uncommitted changes): at launch
    Tir now makes the library's folder and locks it with `flock` beside
    the settings directory, before any window
    ([architecture](architecture.md#settings)). Backup makes no
    repository of a library holding nothing but hidden entries, so a
    backup can still be cloned into the folder made at launch
    ([findings](findings.md#git)). New `instance` tests refuse a second
    claim on one library from other settings, also through a link, let
    a separate library and a library set to the settings directory run,
    and accept the library again after the first is dropped or released;
    a library that is a file refuses start and lets the settings go. A
    new backup test, which failed before the change (`.git` and
    `.gitignore` were made), leaves an empty library untouched, then
    records its first project. rustfmt, clippy and all 117 Rust tests
    passed. In isolated development WebKitGTK: A held its new, empty
    library (`flock -n` refused) and saved a project. B, with its own
    settings naming A's library, directly and then through a link,
    showed only "The library is already open", naming the path, and
    exited 0 on OK; A's files stayed byte-identical and A saved again
    afterwards. C, with its own library, ran beside A and saved there. A
    first B launch whose settings lacked `format` used its own library,
    ran beside A, and left that empty folder with no `.git` at closing.
    After A closed (recording its project), its library was unlocked;
    B relaunched on it, showed A's draft and saved a new project there.
    Settings naming a file as the library showed "Tir could not start"
    with `File exists` and exited 1. Reviewed with the adopted method;
    no findings. Limits: development build only; no network filesystem;
    the lock covers the folder found at launch, so a folder swapped in
    while Tir runs ([7.3h6](#task-7-3h6)) or a library inside another
    library is not excluded.

<a id="task-7-3h6"></a>

- [x] 7.3h6 — Guard saves and deletions against external replacement
  - Do: Assess and tighten the races between saving or confirmed deletion
    and external file replacement. Check what the background startup
    check can warn about before a conflicting edit without making
    offline writing depend on it. Include a library folder replaced
    while Tir runs, which [7.3h5](#task-7-3h5)'s lock on the folder
    found at launch misses.
  - Done when: injected replacements demonstrate which saves and
    deletions refuse a changed target and which races remain. Preserve
    the close–pull–reopen handoff; do not promise protection against
    arbitrary external writers or add live sync.
  - Evidence (2026-11-28, `43b0814` plus uncommitted changes): the
    guards and remaining races are in [architecture](architecture.md#library-on-disk),
    "Changes made outside Tir", and the facts behind them in
    [findings](findings.md#files-another-program-replaces). Rust tests
    replace files, git-style, at `files::race`, the moment after Tir's
    last check. A save, a project-file change and adding a word refuse a
    file replaced then; with `RENAME_EXCHANGE` (Btrfs) the new file is
    swapped back and kept. Deleting the draft on screen refuses one
    changed before or during the deletion: it goes back and the project
    names it again. A draft rename keeps an old file changed during
    cleanup and warns. Delete refuses a project changed after listing,
    before or during its move, and moves it back. Commands and backup
    refuse a library folder put in place of the locked one. The save,
    draft-deletion and project-deletion race tests failed against the
    previous code, which overwrote or deleted the pulled draft. With the
    exchange refused (`EINVAL`, simulated), a file replaced after the
    check is still overwritten; that race, writers holding a file open,
    unchecked Fountain copies, a library swapped between Tir's identity
    check and its path lookups, and a library inside another remain. The
    startup check now lists the drafts GitHub changed (`git::incoming`);
    by the user's choice (2026-11-28, from the options shown: “Show a
    message box once, naming the draft…”), a message box names the draft
    on screen. Offline, no check runs and writing goes on. `mise run
    check` passed (Biome, both TypeScript checks, 843 Vitest tests,
    rustfmt, clippy, 127 Rust tests, 1 ignored). In isolated development
    WebKitGTK with a local bare repository for GitHub: after another
    clone pushed a change to the open draft, launch showed Backup paused
    and “GitHub has a newer ‘First Draft’”; the local draft was
    unchanged and nothing merged. A git-style replacement of Tide Line's
    draft after the Projects list showed, then Delete, showed “‘Tide
    Line’ changed after the list was shown, so Tir deleted nothing”; the
    draft's SHA-256 was unchanged, and Delete from the refreshed list
    removed it, leaving no hidden folder. With the library moved aside
    and a byte-identical copy in its place, typing showed Not saved and
    the “not the one Tir opened” message with the keep-on-screen advice;
    neither folder changed, and at closing backup logged the problem and
    committed and pushed nothing. Limits: development build only; the
    save and draft-deletion races were exercised in tests, not natively;
    VFAT's exchange is from the Linux source; no exFAT or network share.
    Review with the adopted method fixed a draft already gone at deletion
    leaving its Fountain copy behind.

#### GitHub backup and recovery

<a id="task-7-3i1"></a>

- [x] 7.3i1 — Show meaningful draft dates after clone or pull
  - Done when: a draft written on the other machine shows its earlier
    edit date rather than the clone or pull time, and a newer local edit
    still shows its newer date. Check Projects and the draft menu with
    local bare repositories; avoid walking history on every listing.
  - Evidence (2026-11-28): isolated native development run with a local bare
    remote. Projects showed Jan 1, 2020 after clone, Feb 1 after pull, and
    “Just now” after typing and saving. The draft menu showed the same two
    historical dates and then “Now” for the edited draft; the untouched
    draft kept Jan 1. History is cached by HEAD. Adopted review checked
    local edits, deleted paths and the page count cache. Focused Rust
    library and Git tests passed (48 and 20; the isolated-volume test was
    skipped), as did Projects tests (29), Biome, TypeScript, rustfmt and
    clippy. Historical dates use Git's recorded date, not a recovered
    file modification time; no real library or GitHub repository was used.

<a id="task-7-3i2"></a>

- [x] 7.3i2 — Avoid unnecessary shutdown work behind an active backup
  - Done when: an isolated slow or offline backup demonstrates the
    changed close and relaunch behavior, including edits saved on close
    after the in-flight backup began. Do not claim Backed up for changes
    not pushed or release the library lock while work still owns it.
  - Evidence (2026-11-28): `cargo fmt --check` and all 30 focused backup
    tests passed, including failed and successful in-flight pushes and
    an expired closing budget. In an isolated native run against a local
    bare repository, close saved an unsaved edit and its Fountain copy
    during a deliberately blocked push. The library stayed locked until
    the push returned offline; Tir recorded both files without a second
    attempt and the window disappeared. Relaunch reopened the edited
    draft and showed Backed up after both files reached the bare
    repository. No live GitHub test.

<a id="task-7-3i3"></a>

- [x] 7.3i3 — Bound what backup trusts from local Git configuration
  - Do: Identify helpers, filters and other configuration Tir needs for
    its trusted setup and remove any unnecessary ambient trust.
  - Done when: local test repositories cover the tightened boundary
    without breaking the documented credential flow. State what still
    requires a trusted local Git installation; do not claim arbitrary
    user configuration is safe.
  - Evidence (2026-11-28): rustfmt, Clippy and focused Git, backup,
    GitHub, instance and library tests passed (109 passed; one
    isolated-volume test skipped). Local bare repositories verified
    unchanged draft bytes, no redirected push, and refusal of unsafe
    repository settings. Git's credential command verified the trusted
    HTTPS helper chain and resets with fixture credentials. Review also
    caught that push can apply fetch mappings, so only matching `origin`
    tracking refs are permitted. The shutdown regression passed with
    explicit lock release after backup finishes. The remaining trust
    boundary is in [Backup](architecture.md#backup); no live GitHub or
    SSH login was tested.

<a id="task-7-3i4"></a>

- [x] 7.3i4 — Make deletion warnings account for backup history
  - Done when: a local bare repository fixture covers a draft renamed
    since its last backup and one never backed up. Warnings distinguish
    a version actually found in known remote history from one Tir
    cannot prove recoverable.
  - Evidence (2026-11-28): rustfmt, Clippy, Biome and TypeScript passed;
    54 focused Rust tests and 54 Vitest tests passed. A bare repository
    fixture verified matches under an old name and after the original
    version left the remote tip, without counting local-only commits
    or matches from another project. Review caught the unreadable
    repository case; it now reports an unverified backup. In isolated
    native Tir, opened and cancelled the Delete dialogs for a renamed
    draft, a never-backed-up draft and a project with a different
    version at its path. No live GitHub test.

<a id="task-7-3i5"></a>

- [x] 7.3i5 — Verify a safe recovery workflow from backup history
  - Done when: a recoverable draft can be restored without overwriting
    newer work, shown with two isolated libraries and a local bare
    repository. Document the recovery procedure. In-app history and
    restore are [outside V1](brief.md#not-in-v1); implementing them
    requires a separate product decision.
  - Evidence (2026-11-28): followed the [recovery procedure](architecture.md#recover-a-draft-from-backup-history)
    with two isolated libraries and a local bare repository. The selected
    commit predates a draft deletion. The extracted manifest, `.tir`
    draft and Fountain copy matched the commit byte for byte. Opened the
    recovered draft through Projects and the draft menu in native Tir
    (`mise run dev`). After closing, the newer working files (including
    work not yet backed up), working HEAD and bare remote HEAD were
    unchanged; the recovery library had no remote. No live GitHub test.

<a id="task-7-3i6"></a>

- [x] 7.3i6 — Verify the public-repository check against GitHub
  - Done when: a separately authorized, read-only user observation
    establishes the result from GitHub's unauthenticated public-repository
    endpoint and that Tir refuses the public destination, without pushing
    or using a real library, settings or credentials. Automated tests and
    agent trials stay local; sample responses are not live evidence.
  - Evidence (2026-11-29): the authorized, unauthenticated metadata
    read of `api.github.com/repos/git/git` returned HTTP 200,
    `private: false`, `visibility: public`. In an isolated native trial
    with that address mapped to a local bare repository readable by
    both Git configurations, Check and connect warned “This repository
    is public”, left the status Not backed up, set no origin and left
    the bare repository without refs. No live Git transport, real
    library, settings or credentials were used.

### Focused code reviews

Run each review as a separate handoff after its slice's changes are
verified or have a recorded blocker. Use the adopted review method and
the evidence format above. Review requirements, behavior, and test
quality; fix concrete in-scope findings and rerun affected checks.
Record any unresolved finding with a task ID or an explicit deferral.
These passes feed 7.3; they do not replace the final V1 gate or depend
on the deferred Final Draft checks.

<a id="task-7-3r1"></a>

- [x] 7.3r1 — Review: Script model, layout, pagination and PDF
  - Scope: core model and page engine, projection, PDF and parity tools.
  - After: 7.3f1, 7.3f7, 7.3g4–7.3g5.
  - Check: offset and page-boundary invariants, title page, both papers,
    overflow refusals and editor/PDF agreement. Separate that evidence
    from Final Draft parity and review test oracles for page starts.
  - Evidence (2026-11-29): reviewed `bdcee68` (clean) with the adopted
    method: three independent reviews (page engine; projection, sheets and
    placement tools; PDF and parity tools), then a review of the fixes.
    Fixed:
    - Pagination: a scene heading ended a page when what followed moved
      on to keep its transition or what a shot keeps, and a transition
      started a page after dual dialogue or a split action's rest. A
      heading now keeps all its next element needs, a shot only its start
      ([findings](findings.md#pagination)). A run of headings or
      transitions too long for a page keeps only the next one's start:
      the review of the fixes found 30 headings in a row taking a page
      each without that. A speech that fits a page is no longer split
      mid-sentence for its transition, and a dual cue's automatic
      (CONT'D) follows its centred name.
    - Layout: a zero-width non-joiner, Hangul jamo and other joining
      characters took a cell each; character counts now match
      `Intl.Segmenter` across the Basic Multilingual Plane.
    - Editor: a cue whose automatic (CONT'D) wrapped to its own row drew
      no row for it, so every later line sat a row high; a later line's
      indent drew twice when bold or Find split its first character.
    - PDF: an accent with no letter printed with no width, a cell off the
      grid, and seven single characters neither font holds printed as
      their NFC twins (Ω for the ohm sign); both now stop the export.
    - Parity tool: a page starting inside a split speech was paginated
      without its cue; left-out pages were counted twice in the report.
  - Test oracles: page starts in the `layout`, `paginate`, `script-map`
    and `projection` tests are worked by hand from the findings' widths
    and rules, on short pages and at 54 rows. The layout-cache and
    long-script `script-map` tests compare with a fresh run or a scan of
    the same pages: agreement, not correctness. `pdf` tests read back
    hand-computed points with pdf.js, except "prints every line of the
    engine's pages", which takes them from `paginate`. The parity round
    trip takes its page starts from Tir's engine, so it tests the PDF
    reader. Each new test failed against `bdcee68` or a mutation of its
    fix.
  - Editor/PDF agreement, Tir only: in isolated development WebKitGTK,
    `editor-placement` found no misses on `every` (5 pages, 91 lines, 536
    characters beyond ASCII, 4 printed marks) at 75%, 90% in focus mode
    and 100% on Night and white paper, or on `feature` at 100% (121
    pages, 5,040 lines, 83 marks). At 125% two dual cues at half-pixel
    places read 1 px left. Without the new CSS, 47 lines sat a row high;
    with the old indent span, "étienne waits.)" sat a cell right. An
    inspector snapshot showed the accent over its letter. In the PDF of
    `every`, read back with pdf.js, the wrapped (CONT'D)s, the dual cue
    and the accented line sat at the engine's points. The display was
    asleep at first; the user agreed to wake it, and the session's lock
    screen ruled out window screenshots.
  - Final Draft parity: not tested ([7.3a](#task-7-3a), [7.3c](#task-7-3c)
    deferred). `mise run parity` still gives 582 of 605 reseeded page
    ends and 270 of 722 starts, page for page as at `bdcee68`; a
    diagnostic only.
  - Verification: `mise run check` passed (Biome, both TypeScript checks,
    874 Vitest tests, rustfmt, clippy, 137 Rust tests, 1 ignored).
    Paginating the 120-page feature script took 5.7 ms median (5.6 ms at
    `bdcee68`); 2,000 headings in a row took 9.5 ms.
  - The four remaining pagination findings were fixed in the
    [final V1 review](#task-7-3). The title page's placement, both papers'
    metrics and the overflow refusals were sound at the tested limits.

<a id="task-7-3r2"></a>

- [x] 7.3r2 — Review: Editor interaction, checks and accessibility
  - Scope: the Desk, editor, sidebar, title-page controls, clipboard,
    Find, formatting and spelling views.
  - After: 7.3f2–7.3f6, 7.3f8–7.3f10.
  - Check: key and pointer behavior, selection/undo, focus return,
    labels and announcements, and asynchronous checks. Exercise a
    focused keyboard and screen-reader pass on the actual window.
  - Evidence (2026-11-28): reviewed `31e0796` with uncommitted changes.
    Fixed focus return with Title page, Focus mode and Find; gave scene
    and page numbers distinct spoken labels; prevented stale spelling
    replies and announcements; corrected the PRIMARY insertion point
    and undo for whole-element deletion and drag. The checking harness
    now types only into the addressed trial window. Focused Biome,
    TypeScript and six Vitest files (246 tests) passed.
    `mise run editor-checking` passed in isolated Hyprland/WebKitGTK.
    A separate native Wayland trial exercised F6, Tab, Escape, scene
    navigation by pointer, Title page and preview, and middle-click
    inside a selection. Orca 51.1 logged the scene and page, the inline
    spelling cue, and `the` as the highlighted F7 suggestion. F8 from
    the top bar did not repeat the old spelling cue. No audio, other
    screen reader, or artificially delayed worker was tested.

<a id="task-7-3r3"></a>

- [x] 7.3r3 — Review: Fountain, FDX and native export
  - Scope: interchange codecs, import reports, dialogs and publication.
  - After: 7.3g1–7.3g3, 7.3g6–7.3g7.
  - Check: original fixtures, malformed and oversized input handling,
    Unicode and loss disclosure, accurate report locations, read-only
    sources, no-overwrite exports, and interface-thread cost.
  - Evidence (2026-11-28): reviewed `c433d11` plus uncommitted changes
    with the adopted method, including independent codec and native
    reviews. Fountain keeps supplementary characters intact in UTF-8,
    reports both title-field losses, and anchors notes through punctuation,
    tabs and markup. FDX locates run omissions on the correct side of a
    wrap, keeps “Co-written by” in Credit, checks inherited formatting
    once per attribute and bounds report text. Exports refuse a temporary
    name found to have been replaced before publication. Biome, both
    TypeScript checks, 354 focused Vitest tests, rustfmt and 17 native
    file and dialog tests passed. The latter covered read-only sources,
    byte limits, collisions, symlinks and interrupted publication.
    In isolated development WebKitGTK, a 265-element, 16-page original
    fixture took median 3 ms (Fountain) and 5 ms (FDX) to parse and
    paginate; Fountain export took 3 ms and FDX export was below the
    timer's resolution. FDX with 1,000 runs inheriting 1,000 style tokens
    took 2 ms to import. The GTK Open dialog launched, but the chooser
    flow did not complete with the display asleep. No new VFAT or Final
    Draft trial.

<a id="task-7-3r4"></a>

- [x] 7.3r4 — Review: Library, projects, drafts and saving
  - Scope: project/draft commands and views, saver and native storage.
  - After: 7.3h1–7.3h6.
  - Check: atomic publication, restart recovery, stale-draft handling,
    names, deletion scope, startup locking, and external-write limits.
    Check that failure messages and tests reflect the state on disk.
  - Evidence (2026-11-28): reviewed `3a6081f` plus uncommitted changes
    (7.3i1–7.3i5's work) with the adopted method: three independent
    reviews (Rust project storage, Rust draft storage, the saver and
    project views), then a review of the fixes. Fixed:
    - Startup locking: `instance` tests failed in 2 of 5 full `cargo
      test` runs, as a Git child forked by another thread kept the lock
      until exec ([findings](findings.md#desktop-stack)). Locks now unlock
      when dropped; a test holding a duplicated descriptor failed before.
      Eight later full runs passed.
    - Stale drafts: a save, or the copy repair on opening, of a draft a
      pull took away (its file, `drafts` or project folder) failed as
      retryable and retried forever; it is now refused as changed, with
      the keep-on-screen advice. The indicator promised a retry even for
      a changed draft. Each refused retry also reset backup's
      three-minute wait, postponing automatic backup indefinitely.
    - Restart recovery: a failed copy check on a just-opened, unedited
      draft blocked opening, switching, deleting and closing, and closing
      claimed edits would be lost; the draft held the script, so these
      now proceed and the copy is checked when the draft next opens.
    - Names: a project named “X.tmp” got a folder Git ignores, never
      backed up; such names now gain “_”. A project named
      “dictionary.txt” before the first word broke the dictionary; no
      project folder takes that name.
    - Deletion and publication: Delete of a folder Tir cannot read said
      it changed after listing; it now gives the reason. A draft deletion
      that kept files now warns; a new draft claims its copy's name; a
      draft rename whose manifest stayed published despite another
      program's write is reported done, not undone.
    - Listing ran Git's draft-date queries under the library command
      lock (up to about 6 s before a save); they now run after it.
    - Tests: a simulated case-folding volume runs the interrupted
      two-hop project rename in the normal suite (it ran only on VFAT).
  - Verification: `mise run check` passed (Biome, both TypeScript
    checks, 856 Vitest tests, rustfmt, clippy, 137 Rust tests, 1
    ignored). The lock and taken-away-draft tests failed against the
    earlier code. Isolated development WebKitGTK, with the display asleep
    (no screenshots; window titles from Hyprland, dialog text through
    AT-SPI): with a folder at
    Harbour's copy path, launch showed “Tir could not save “Harbour””,
    then Projects opened Salt Line, the settings named it, and Harbour's
    draft was byte-identical. With Salt Line's draft renamed on disk,
    typing showed “… is no longer where Tir opened it … Saving again
    cannot fix this. To keep what is on screen …” and nothing was made
    at the old name; moved back, the retry saved the key. Closing with
    Harbour's copy failing closed Tir without the Close without saving
    question.
  - Not changed: deleting the open project after its own save wrote
    since listing is refused as changed after listing, which is safe;
    Delete from the refreshed list works. A copy-check retry may still
    fire after `settle` lets the writer leave; at worst a deletion
    warning says the backup was not verified. Untested: Delete's
    could-not-put-back message, a swap-back failure in `publish_if`, the
    `library.ts` bridge, and `show` during a save under way. The
    indicator text and naming rules were checked in tests only.
    Deferred to [7.3r5](#task-7-3r5): the draft-date cache.

<a id="task-7-3r5"></a>

- [x] 7.3r5 — Review: GitHub backup, shutdown and recovery
  - Scope: Git and GitHub boundary, backup state and recovery workflow.
  - After: 7.3i1–7.3i6.
  - Check: destination and configuration trust, offline and divergent
    histories, sync and close ordering, what Backed up asserts, and
    deletion and recovery claims. Use a local bare repository.
  - From [7.3r4](#task-7-3r4): `git::DraftDates` keeps an empty result
    for a HEAD whose `git log` failed or timed out, so drafts show
    checkout times until HEAD moves. Retrying on each listing no longer
    delays saves, but costs listing time; decide which.
  - Evidence (2026-11-29): reviewed `1c9d008` (clean) with the adopted
    method: three independent reviews (Git and GitHub boundary; backup
    worker, closing and locks; the page, deletion warnings and recovery
    procedure), then a review of the fixes. Fixed:
    - What Backed up says: after connecting a library whose newest commit
      was days old, the panel said it was pushed that day. `backed_up` is
      now when Tir last saw GitHub's branch move (the tracking ref's log),
      else that commit's time. Back up now and Resume did nothing visible
      when the script on screen could not be saved and that failure had
      been told once; they now say why each time.
    - Divergent histories: a Resume that found nothing new and then
      failed to push stayed "Backing up…" with no retry or check; it is
      now offline or failing and retried. The panel's pull command gains
      `--ff`, without which `merge.ff=only` aborted it.
    - Destination: a refused connect made an empty library a repository,
      so the advised clone into it failed; the library becomes one only
      once every check passes. The privacy check ran past the closing
      budget (20 s per step for GitHub's API); it now has the sync's time
      left, the whole request bounded.
    - Deletion warnings: a project holding a file backup leaves out
      (`research.pdf`, which Delete removes too) was "found in GitHub's
      known backup history"; it is no longer confirmed. Delete of the open
      project from Projects vouched for the disk while the edits on
      screen could not be saved; it now says the backup could not be
      verified, as the draft menu did.
    - Backup stopped on a hidden name its `.gitignore` lets through (an
      editor's `.#First Draft.tir`, a hidden folder's `project.json`) until
      the writer removed it; hidden names are now left out.
    - Draft dates: a merging pull dated each draft it brought in at the
      merge; each now keeps the date of the commit that changed it. The
      7.3r4 question: a failed or timed-out walk stays cached for its
      HEAD, since a timeout repeats (2.2 s at 20,000 loose commits; Tir
      never packs). A HEAD moved on from a whole walk now reads only the
      new commits, where each backup commit made the next listing re-read
      all history (0.53 s at 5,000 loose commits).
    - Recovery procedure: names beyond ASCII printed escaped (now
      `core.quotePath=false`), and it now says how to bring the draft into
      the regular library and that this step changes it. Run end to end
      on a local bare repository with spaces, `$`, `'`, brackets and
      accents in names; `--keep-old-files` refused a second extraction.
  - Tests: the regression tests for Resume, the refused connect, project
    coverage, merge-pull dates, incremental dates and the backed-up time
    failed against `1c9d008`. The tracking-ref test (GitHub's branch
    deleted or rewound) failed with `fetch`'s `update-ref -d` removed.
    Tests of the backoff, a save during a commit staying pending, a
    connect into a library not yet a repository and a request to a local
    socket that never answers guard the reviewers' mutations or moved
    code; they were not run against the old code, nor was the hidden-name
    case. `backup.test.ts` now holds "Backed up" until a privacy check, a
    known time and a successful save; removing those guards passed before.
    The `main.ts` wiring has no unit test; the native trial covers it.
  - Native trial: isolated development WebKitGTK, a local bare repository
    for GitHub. After a pull while Tir was open, typing showed the
    changed-draft message once; Back up now then showed “Tir could not
    save “Salt Line”” again; Delete of the open project on the Projects
    screen said “Tir couldn’t verify the backup.” where `backup_of`
    answered `all`. Cancelled; the pulled draft stayed byte-identical.
    The indicator said “Last backed up to GitHub just now” for a push made
    at setup. Keys went by Hyprland's `send_shortcut` to the trial window,
    as the desktop kept focus; no screenshots.
  - Sound: destination and configuration trust (only supported
    `.git/config` keys; rewrites, push URLs and other helpers refused;
    `https:ssh` only, no redirects), path checks on staging and every
    outgoing commit, process-group timeouts, offline versus failing,
    pausing for a remote ahead, diverged or force-pushed, close ordering
    (the command under way, the sync under way, a record and at most one
    push in the budget, locks held until the worker answers), and Backed
    up needing a save, nothing pending or waiting, a privacy check and a
    known time.
  - Not changed: a writer whose Git has no name and email is asked for one
    by Git before the panel's pull can merge (architecture, "Paused").
    Tir never packs its repository; Git's own pull may. `incoming` stays
    empty for unrelated histories, or when GitHub moves between Tir's
    fetch and push, until Resume. Untested: the installed path's Git
    (`Git::system()`), Git Credential Manager (it may need settings Tir
    does not pass), the live API at the time of this review (see the
    later [7.3i6](#task-7-3i6) observation) and cancelling a slow name lookup.
  - Verification: `mise run check` passed (Biome, both TypeScript checks,
    874 Vitest tests, rustfmt, clippy, 149 Rust tests, 1 ignored).

<a id="task-7-3r6"></a>

- [x] 7.3r6 — Review: Native app boundary, release and tooling
  - Scope: Tauri command and event boundary, capabilities, CSP, startup,
    Nix package, pinned tooling and isolated test harness.
  - After: 7.3g7, 7.3h4–7.3h6, 7.3i2–7.3i3.
  - Check: path ownership, least privilege, development-only inspector
    and settings isolation. Verify an isolated release launch and
    settings failure; confirm checks cover the changed surfaces.
  - Evidence (2026-11-29): reviewed `91762c9` (clean), then the
    uncommitted fixes, using the adopted method. Rust owns the import
    and export paths; exports refuse existing names. The local main
    capability grants event listening only, not dialog or filesystem
    commands. The release CSP and lockfile-backed build needed no changes.
  - Fixed: GTK now renders percent signs in native warning and error
    text literally. The editor tools verify that the trial owns the
    inspector's listener and address that window directly; removed the
    desktop-wide pointer, text and screenshot helpers. Fixtures and
    editor globals are absent from the production bundle. The temporary
    file collision test now occupies the first name Tir would try.
  - Verification: Biome, TypeScript, 19 focused Vitest tests, rustfmt,
    Clippy, 29 focused Rust tests, `nixfmt --check`, and the Vite
    production bundle check passed. The isolated Nix profile opened the
    trial's last draft at 125% without Vite; neither inspector port
    listened with both variables supplied. A real edit saved to the
    draft and its Fountain copy. A file in place of the settings
    directory showed only the startup error and exited 1 without
    creating a library. A blocked library path containing `100% full`
    appeared literally in the native error.
  - In isolated development WebKitGTK, the editor checking and
    placement tools passed, and a second Tir window could not borrow
    the first's inspector; its settings and library were untouched.
    The one-pair page-boundary timing check passed on a headless output,
    including actual keys, caret placement and undo/redo. No real
    settings, library or GitHub repository was used.

### Writing check

<a id="task-7-4"></a>

- [x] 7.4 — User check: V1
  - Depends on: 7.3
  - Check: the user installs Tir, starts it from the launcher, and writes
    in it for a session.
  - Use [Installing the release](architecture.md#installing-the-release).
    Start Tir from the Hyprland launcher, write in a draft, and close and
    reopen it. Report whether the draft reopened with the edits; note
    anything that lagged or interrupted the session.
  - Evidence: the user's report, 2026-11-29: "Everything seemed more or
    less fine but there are a couple issues", and, asked whether the
    draft reopened with the edits after closing and reopening Tir: yes.
    The issues became [7.4a](#task-7-4a) to [7.4d](#task-7-4d): the Go to
    page control covered General in the top bar; what General is and
    whether Tir needs it; whether the elements are complete, naming
    simultaneous dialogue, which Tir had only as Ctrl+Alt+D ("A user
    should not have to remember to do all this … allow people to select
    it visually"); and whether transitions are a fixed list.

<a id="task-7-4a"></a>

- [x] 7.4a — Keep the top bar's right side off the element buttons
  - Done when: at no window width does the page position or indicator
    cover an element button.
  - Evidence: in headless WebKit on the Vite dev server (`?fixture=sample`
    and `feature`), "Page N of M" overlapped General by up to 61 px for
    windows from about 1,101 to 1,230 px wide before the fix: the right
    side could shrink below its contents, which spilled left. After it,
    from 800 to 1,920 px nothing overlapped; layouts at or below 1,100 px
    and from 1,280 px matched the old ones. With Go to page open or the
    title page shown at 1,160 px, the bar stayed clear; in that tight
    range the open field moves the buttons 36 px left, as it already did
    at or below 1,100 px. Not checked in the native window.

<a id="task-7-4b"></a>

- [x] 7.4b — Decide whether Tir keeps General
  - Evidence: the user kept it, 2026-11-29 ("okay if this is what you
    think is best we can do it this way"), on the recommendation that
    imported `.fdx` General paragraphs would otherwise become Action and
    gain a blank line, moving page breaks. Recorded in the
    [brief](brief.md#elements-and-keys).

<a id="task-7-4c"></a>

- [x] 7.4c — Every element and format picked visually, and every key shown
  - Decision: the user chose [prototype piece 9](prototype/09-formats-and-keys.html?v=A),
    A, one bar, over B, a format row (2026-11-29).
  - Done when: bold, italic, underline, centre, dual dialogue and page
    break are top bar buttons that show their state; every element and
    format control's tooltip names its key; a sheet lists every key; Find
    and focus mode have buttons; and the bar folds without overlap as the
    window narrows.
  - Evidence: focused Vitest (commands, desk, shortcuts, suggestions,
    clipboard, find, projection, editor-model: 318 tests), both
    TypeScript checks and Biome passed. In headless WebKit on the Vite
    dev server (`?fixture=feature`, at "Page 121 of 121"): from 700 to
    1,920 px nothing overlapped, with at least the bar's 8 px gap between
    the middle and the right end; the folds fell at 1,640, 1,540, 1,410
    and 1,010 px. The Format menu's Dual dialogue put two speeches side by
    side and left focus in the script; Ctrl+B and the Centre button showed
    pressed; Dual dialogue showed dimmed with its reason in an action.
    By keyboard, F6 then Tab reached the element menu's button, Enter
    opened it on the current element, Down and Enter changed the element
    and returned focus to the script. Ctrl+/ opened the sheet and Esc
    closed it, back to the script; the Find and focus mode buttons and
    Esc worked; the title page hid the middle. Not checked in the native
    window or with a screen reader.

<a id="task-7-4d"></a>

- [x] 7.4d — Transition suggestions before typing, with SMASH CUT TO:
  - Decision: 2026-11-29. The user added SMASH CUT TO:, and leaned to
    showing the transitions before typing, which was recommended. Tab
    still changing an empty element there is agent-selected.
  - Evidence: Vitest cases through the editor's keys: Tab from an empty
    cue opens the ten transitions, SMASH CUT TO: last and the script's
    own first; Enter writes CUT TO: as one undo step; Tab there gives a
    Scene Heading; Ctrl+6 on an empty element opens it, on text it does
    not; moving the caret into an empty transition opens nothing. Part of
    the run above.

### Look

<a id="task-7-5"></a>

- [x] 7.5 — User check: a more polished look
  - Added 2026-11-29, after the writing check. The user: "The application
    is not ugly but it comes off as a little amateurish and or
    unpolished. I would like for the application to be cleaner, more
    professional, sleeker, modern." They agreed to new prototypes.
  - Evidence: [piece 10](prototype/10-look.html), two rounds, 2026-11-29.
    Round 1 (A Refined, B Quiet, C Layered): "Refined and Layered look
    the best not sure if i have a prefrence between the two. What I will
    say is layered's top bar looks the best but the top bar is the
    ugliest part and biggest problem. Tons of negative space it looks
    scattered and messy and i dislike the two buttons in the [middle] the
    element type and then the format. it looks terrible". The two buttons
    were the menus the bar folded to in the user's window. Round 2 (looks
    A and C with three top bars): "I think i prefer refined and i like
    bar 2 with the status below." Also: Centre and Page break leave the
    bar, "these are things almost never needed in scripts … keep as
    bindings just in case but they don't need a visual cue"; and "i'm
    given way too much freedom to like move the actual writing page
    around". The user did not report their window's width.
  - What read as unpolished in the app (agent's reading of the Vite dev
    build, `?fixture=sample`, 1,440 px wide): the top bar's items all had
    one size and grey, and its buttons folded into two menus below
    1,410 px; the bar, sidebar and Night page were nearly one colour;
    `app.css` used ten text sizes and twelve corner radii; scene headings
    wrapped raggedly over two lines; panels appeared without motion.

<a id="task-7-5a"></a>

- [x] 7.5a — One system of colours, sizes and motion
  - Evidence: `theme.css` holds piece 10's look A colours and the sizes;
    a scripted pass put every `font-size`, font shorthand and
    `border-radius` in `app.css` on four text sizes (12, 13, 15, 20 px),
    a 32 px display size for the Projects heading, and two radii (6 and
    10 px). The bars' controls are 28 px high, the status bar's 22 px and
    dialog buttons 32 px. The uppercase labels became plain small
    headings; `.pop` panels and menus fade in over 0.14 s, not under
    reduced motion. Scene headings keep to one line with "…". Seen in
    Chromium on the Vite dev server (`?fixture=sample`): the writing
    window on both papers, the find bar, the title page, the keyboard
    shortcuts, the element menu, and, with the native calls stubbed, the
    backup panel and the empty Projects screen.
  - Limits: the time of day is not dimmed in a scene's row, as the
    prototype's is (a row keeps one text node, for the cost of an edit
    that moves pages; findings, "Editor"). Not seen: a Projects list with
    projects, the draft menu, the connect and delete dialogs, the
    autocomplete and spelling lists; their rules took the scripted pass
    only. Nothing was seen in the native WebKitGTK window.

<a id="task-7-5b"></a>

- [x] 7.5b — The top bar: four formats, centred on the page
  - Evidence: `toolbar.ts` shows `BAR_FORMATS`; Ctrl+E still moved a
    line's start from 516 to 540 px and back, and Ctrl+Enter took the
    sample from 5 pages to 6 and back, with no button for either.
    `top-bar.ts` places the tools (`top-bar.test.ts`, five worked cases).
    Measured in Chromium, `?fixture=sample`, from 800 to 1,920 px with
    the sidebar open and closed: no part overlapped another; the tools'
    centre matched the page's at 1,280 px and wider. With a draft button
    naming "Rewrite, Nov 2026" the long names went at 1,180 px, the
    draft's name at 1,080, the padding at 960, the format buttons at 920
    and the element buttons at 860.
  - Limits: not measured in WebKitGTK, whose text widths differ a little.

<a id="task-7-5c"></a>

- [x] 7.5c — The status bar
  - Evidence: in Chromium: F6 went script, top bar, sidebar, status bar
    (the paper switch), script; Ctrl+G opened its field in the status
    bar and Esc gave focus back to the script; a caret walked down from
    just above the bar scrolled the document and stayed 5 px above it; a
    find match came to the window's middle; focus mode faded all three
    bars to 0 and back; with the native calls stubbed, the backup panel
    opened above the indicator, its bottom 3 px above the bar.
  - The plan first called this a strip; the app, the brief and the
    keyboard shortcuts call it the status bar.
  - Limits: the autocomplete and spelling lists use `scriptFloor` but
    were not opened near the bar; a zoom step with the caret near the
    bar was not tried.

<a id="task-7-5d"></a>

- [x] 7.5d — Less room to move the page
  - Evidence: the desk's side margin is 16 px, not 48, and 72 px lies
    under the last page, not 140. In Chromium with the sidebar open the
    document had no sideways scroll at 1,200 px (before: any width below
    1,176 px, by up to 96 px of empty desk); at 1,100 px it scrolled 12 px.
    `overscroll-behavior: none` stops a pull past the document's edges.
  - The user's words are in 7.5's evidence. Whether this is all of what
    they meant is for 7.5e.
  - Review of 7.5a to 7.5d (uncommitted changes on 823a218): no defect
    found; Biome, both type checks and Vitest (910 tests) passed. The
    Rust side is unchanged and its checks were not run.

<a id="task-7-5e"></a>

- [ ] 7.5e — User check: the new look in the installed release
  - Depends on: 7.5a to 7.5d
  - Check: the user upgrades the release (`nix profile upgrade tir`),
    writes in it, and reports on the look, the top bar at their usual
    window width, the strip, and how far the page moves.

### Final Draft evidence

Arrange access to a named desktop Final Draft version in one handoff.
Use only original test scripts and record the version for each check:

- [7.3a](#task-7-3a): **Final Draft → Tir**. Save the original FDX and
  export a matched PDF from Final Draft with the same template and
  settings. Compare Tir's page starts against that PDF.
- [7.3c](#task-7-3c): **Tir → Final Draft**. Open and edit Tir's exported
  FDX in Final Draft and inspect the fields and settings named in the task.
  These observations do not verify page parity.

Neither check can substitute for the other. Both are deferred by the user
(2026-11-28, no copy of Final Draft); run them if access appears.

## Known gaps

The issues the user asked to address are owned by the
[V1 gap follow-ups](#v1-gap-follow-ups). Keep current blockers on their
own tasks; list enduring limitations or V1 exceptions here with the
reason and the user's decision. This is not a list of completed work.

- **Not tested in Final Draft.** The user approved this V1 exception
  because Final Draft is unavailable. Exact page parity
  ([7.3a](#task-7-3a)) and editable FDX exchange in Final Draft
  ([7.3c](#task-7-3c)) remain open; run the
  [two checks](#final-draft-evidence) if access appears.
- **PDF export still refuses right-to-left and otherwise unsupported shaped
  text.** [7.3g5a](#task-7-3g5a) and [7.3g5b](#task-7-3g5b) remain open;
  the [trial](findings.md#mixed-direction-text) explains why adding a
  fallback font is insufficient. The user kept the existing PDF scope
  and explicitly deferred both extensions beyond V1 (2026-11-29).
- **In-app browsing and restoration of backup history remain outside V1.**
  [7.3i5](#task-7-3i5) covers a verified recovery procedure without
  changing the [V1 scope](brief.md#not-in-v1).
