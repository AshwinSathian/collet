# Collet: interface design

Date: 2026-12-22. Status: draft for approval. Nothing is built, so nothing here has been measured on a screen. loupe and burnish were used at brief level only (section 9); their full reviews need a running build and are slice 9 of plan.md.

## 1. Who uses it and how

An engineer in the middle of something else: a token that will not verify, a log line with an epoch in it, a 40 MB export that will not open. They arrive from a search result or a bookmark with the value already on the clipboard, want the answer in seconds, and leave. Many come back several times a day.

That makes the register utilitarian. The interface is dense, fast and quiet, and the identity comes from how it behaves and from two visual choices (the monospace face and the colour scale for data types), not from decoration.

## 2. Principles

1. Paste first. Every screen accepts a paste before any other choice has been made.
2. The answer is on screen without a click. Cheap ops run as you type. Only slow ops (argon2, SQL, large files) have a Run button.
3. One viewport at normal zoom. Input, output and the primary action fit in the first screen at 1280x720 and at 390x844 with the on-screen keyboard closed. The workbench has a minimum height, the page scrolls below it to the reference prose, and at high zoom or in a short window the panes keep their minimum height and the page scrolls (WCAG 1.4.10).
4. Everything by keyboard, with two shortcuts to learn: `Cmd/Ctrl+K` opens the palette and `Cmd/Ctrl+Enter` does the primary action.
5. Nothing moves that is used constantly. Typing, tool switches, the palette and copying do not animate.
6. Claims are checkable. Anything the page says about privacy or offline use can be verified from the page itself.
7. Errors say what and where: line, column, the offending text and a likely cause. A raw exception message never reaches the screen.

## 3. Screens

### Home

A single input, focused on load, with the label "Paste anything". Below it, the detection result (section 4). Below that, pinned and recent tools, then the eight groups as compact rows of links. No hero, no feature tour. One screen tall on desktop; on a phone the group list scrolls.

```
┌──────────────────────────────────────────────────────────────┐
│ ◎ collet      [ Search tools            ⌘K ]        Local ▾  │
├──────────────────────────────────────────────────────────────┤
│  Paste anything                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │ eyJhbGciOiJSUzI1NiIsImtpZCI6...                        │  │
│  └────────────────────────────────────────────────────────┘  │
│  Looks like  [JWT · RS256, expired 3 days ago]   Open ↵      │
│  Also        Base64 (3 segments)                             │
│  ┌ header ──────────────┐ ┌ payload ─────────────────────┐   │
│  │ { "alg": "RS256" ... │ │ { "sub": "…", "exp": 1766… } │   │
│  └──────────────────────┘ └──────────────────────────────┘   │
│  Pinned  JSON · jq · Time      Recent  JWT · Hash · Diff     │
│  JSON and data · Encode · Web and HTTP · Crypto · IDs …      │
└──────────────────────────────────────────────────────────────┘
```

### Tool page, desktop (900 px and wider)

```
┌──────────────────────────────────────────────────────────────┐
│ ◎ collet      [ Search tools            ⌘K ]        Local ▾  │ 44 px
├────────┬─────────────────────────────────────────────────────┤
│ JSON   │ JSON format                    indent [2▾] sort [ ] │ options row
│ ▸ json │─────────────────────────┬───────────────────────────│
│   jq   │ Input        Paste Open │ Output    Copy ⌘↵  Save   │
│ Encode │                         │                 Then… ▾   │
│ Web    │  editor                 │  editor (read-only)       │
│ Crypto │                         │                           │
│ …      │                         │                           │
│        │ 1.2 KB · valid          │ 3.4 KB · 2 ms             │ status line
└────────┴─────────────────────────┴───────────────────────────┘
```

- Sidebar: 220 px, groups with their tools, hidden by a toggle in the toolbar. Real links.
- Options sit in one row above the panes. A tool with more options than fit puts the rest in a popover opened from the row. There is no inspector column: text tools have few options, and the width belongs to the two panes.
- The divider between panes drags and also moves with arrow keys when focused. Its position is remembered per tool.
- "Then…" opens the palette filtered to ops that accept this output, and continues in the pipeline view.
- Status lines carry size, validity, timing and errors. They are live regions.
- Reference prose (what the tool does, format notes, questions) sits below the workbench in the same document, visible, reached by scrolling. It is real content, written per tool.

Bench tools (the thirteen listed in tools.md) replace the two panes with their own layout inside the same frame: toolbar, sidebar, options row and status line stay where they are.

### Tool page, phone

Input on top, output below, each half the remaining height, with a handle to give one of them the whole screen. A bottom bar holds Paste, the primary action and Share, within thumb reach and above the safe-area inset. While the on-screen keyboard is open the bar may be covered (iOS does not resize the layout for the keyboard); the layout is specified and tested with the keyboard closed, and output still updates live behind it. Options open in a `<dialog>` sheet. The sidebar is a modal drawer.

### Pipeline (`/pipe`)

A vertical list of steps. Each step shows its op name, its options row and a collapsed preview of its output; the last step's output is open. Steps reorder with buttons and with keys (no drag needed). A step whose input type does not match the previous output shows the mismatch on the step, not in a toast.

### Palette

A `<dialog>` opened with `Cmd/Ctrl+K` or the toolbar field. It lists, in order: actions for the current tool (Copy output, Clear, Share link, Swap direction), then tools, then docs. Typo-tolerant, with aliases ("epoch" finds Time, "prettify" finds JSON format, "decode token" finds JWT). An empty result offers the home paste field.

### The "Local" panel

A toolbar button that opens a popover with facts read from the running page, each labelled with where it comes from:

- "Requests this document made, according to the browser's Resource Timing list", with each URL. The buffer size is raised at load so the list is not cut at 250. The label says what the list leaves out: the page load itself and requests made inside workers.
- "The security policy this page was served with", read by fetching the page's own URL again and showing the header, and saying that this is how it was read.
- whether this tool's engine is cached for offline use;
- a link to `/docs/verify-privacy`, which explains how to check each claim with the browser's own devtools.

It says nothing it cannot show. There is no shield icon and no "100% secure" line.

## 4. Paste-anything detection

The home field and every tool's input run detectors on what was pasted (the first 64 KB). Each detector returns a confidence and one line of specifics, and the top result's tool runs inline on the home page.

| Pasted | Shown |
|---|---|
| `eyJ…` with three dot-separated parts | JWT, with algorithm and expiry |
| `1766400000` | Unix time in seconds, with the date |
| `018f…-7…` | UUID v7, with its timestamp |
| `-----BEGIN CERTIFICATE-----` | X.509 certificate, with subject and days left |
| `*/5 * * * 1-5` | Cron, with its reading |
| `{"log":{"version":"1.2"…` | HAR file |
| `AKIA…` or a private key | A warning first: this looks like a live secret |

Rules:

- A detection is an offer. Nothing navigates without Enter or a click.
- A wrong guess costs nothing: the other candidates are listed beside it.
- On a tool page, pasting something that belongs to another tool shows one line under the input ("This looks like YAML. Convert it?") and does not interrupt.
- Prose and anything unrecognised show no guess at all. A table of fixtures in the test suite includes text that must detect as nothing.

## 5. Sharing and what is kept

- A share link holds the tool, its non-secret options and, for a pipeline, its steps, in the URL fragment. The fragment is not sent to Collet's server; it does stay in browser history and in whatever app the link is pasted into.
- Input is left out of the link by default. Including it is a separate, labelled choice. If the secret scanner finds anything, the dialog names what it found and offers a redacted copy before the link is made.
- Remembered between visits: option values from a fixed list of non-text options, pane split, pins and recents. Never remembered: input, output, and any free-text option such as a key or a filter.
- A link that carries input opens without running. The person presses Run.
- Within a tab's session, input survives a reload and follows the person to the next tool. Duplicating the tab copies it and a restored session may bring it back. "Clear everything" is in the palette.

## 6. Visual system

### Type

- Interface text: `system-ui`. It costs nothing and matches the machine.
- Data, code and the wordmark: Atkinson Hyperlegible Mono (SIL OFL, self-hosted, one variable file). It was drawn so that `0 O`, `1 l I` and `5 S` cannot be confused, which is the failure that matters when someone is comparing two hashes or reading a Base64 string. The licence and the variable-font file must be confirmed when it is added.
- Sizes: 13 px interface, 13 px data on desktop, both in `rem` so they follow the reader's browser setting; 16 px in any field on touch devices so iOS does not zoom. Tabular figures everywhere numbers line up.

### Colour

Subject: a tool room. Neutrals are steel greys with a slight cool cast. The one accent is the teal of machine coolant. Data types take their colours from the oxide colours steel passes through when it is tempered (straw, bronze, purple, blue), a real ordered scale that a machinist reads the way an engineer reads syntax colours.

Draft roles, checked with `loupe palette` on 2026-12-22:

| Role | Light | Dark |
|---|---|---|
| base | `#eceef1` | `#0e1114` |
| surface | `#fafbfc` | `#161a1f` |
| text | `#14181d` | `#e7eaee` |
| textMuted | `#4d5661` | `#9aa3ae` |
| accent | `#0a6464` | `#63d3c8` |
| onAccent | `#ffffff` | `#06201f` |
| focus | `#14181d` | `#f2c14e` |
| selected | `#3f6470` | `#7fa9b3` |
| error | `#b3261e` | `#ff9a8f` |

Results: every text and control pair passes (lowest 5.53:1). The palette is clear of loupe's catalogue of default looks (nearest is the shadcn default at OKLab distance 0.213). One failure: in dark mode, error and accent collapse for deuteranopia (ΔE 0.085). Until the dark error colour is retuned, and after, an error is never shown by colour alone: it always has an icon and text.

A first candidate with a blue accent (`#1747c9`) was rejected because loupe matched it to "indigo or violet accent on white or slate (AI-template SaaS)" at distance 0.014.

Not yet chosen: the five temper colours for syntax tokens in each theme, and a retuned dark error colour. Both are settled in slice 1, where they are first needed. The syntax colours must pass 4.5:1 on `surface` and stay distinct under the three colour-vision simulations, and `loupe palette` must pass before they are committed.

The theme follows the system setting. There is no toggle in version 1 (section 10, decision 2).

### Shape and density

- Control height 30 px with a pointer, 44 px on touch.
- Radius 6 px on controls, 0 on panes. Panes meet at 1 px lines, as machined parts meet.
- No shadows on panes. Popovers and the palette get one shadow and, in dark mode, a 1 px lighter top edge.
- No gradients, glass, glow, noise layers or emoji.

### Mark

A collet seen from the front: a ring with four radial slits. One SVG, one colour. It is also the favicon.

### Motion

| Where | Motion |
|---|---|
| Typing, output updates, tool switch, palette, copy | None |
| Popovers and the phone sheet | 120 ms fade and 4 px rise with `@starting-style`; none under reduced motion |
| Copy | The button label changes to "Copied" for 2 seconds and a live region announces it |
| Docs pages | Cross-document view-transition cross-fade |

Tool pages opt out of the view transition so that the shell does not flicker between two documents.

## 7. States every tool has

| State | What is shown |
|---|---|
| Empty | One line saying what to paste and a "Try a sample" link that fills the input |
| Running, under 150 ms | Nothing changes until the result |
| Running longer | A progress line in the output's status bar, with Cancel. Cancel always works because ops run in a worker that can be terminated. |
| Error in input | Message in the input's status line, the position marked in the editor, the previous good output kept and dimmed with a "stale" label |
| Engine failed to load | What failed, a Retry button, and whether the tool works offline |
| Too large | The limit, the size given, and what still works at that size |
| Offline, engine not cached | Says so, and names the tools that are available |

## 8. Accessibility floor

- WCAG 2.2 AA. axe runs on every page in three browser engines.
- Every flow is tested by keyboard only. Focus never lands on `<body>` after an action.
- The editor has an accessible name and does not capture Tab: Tab and Shift+Tab move focus, so there is no keyboard trap. Indenting uses the editor's bracket shortcuts. prism-code-editor captures Tab by default, so this must be configured off and tested.
- Status lines are `role="status"`; errors that block are `role="alert"`.
- Targets are 24 px at least with a pointer and 44 px on touch.
- Works at 200% text size, at 400% zoom and at 320 px width without sideways scrolling or lost content.
- `prefers-reduced-motion`, `prefers-contrast` and `forced-colors` are honoured.

## 9. What loupe and burnish contributed at plan stage

Both tools review a running interface. With no build, only their briefs could be run: `loupe brief` for the checks this kind of product must pass, `burnish brief` for catalogue patterns on these surfaces, and `loupe palette` on the colour roles. The verdicts below are plan-stage judgements, not review findings.

Adopted from burnish's catalogue:

| Pattern | Where it lands |
|---|---|
| `kbd.command-palette` | Section 3, palette |
| `nav.url-as-state` | Share links and options in the fragment |
| `nav.real-links` | Sidebar, palette results and home are `<a>` |
| `form.paste-friendly`, `form.forgiving-formats` | Detection; tolerant Base64, JSON5, epoch units |
| `form.smart-defaults` | Direction and format detected from input |
| `form.draft-recovery-guard` | Input survives reload within the tab |
| `search.typo-tolerance`, `search.zero-results`, `search.recents` | Palette |
| `start.teaching-empty` | Empty state with a sample |
| `feedback.copied-in-place` | Copy button |
| `feedback.anti-flicker-guard` | 150 ms threshold before any busy state |
| `feedback.disabled-says-why` | Run and Share when unavailable |
| `status.recoverable-error` | Section 7 |
| `kbd.shortcut-hints` | `⌘↵` beside the primary action, `⌘K` in the search field |
| `kbd.layout-aware` | Shortcuts shown as Ctrl on Windows and Linux, chosen per element, not by rewriting every `<kbd>` (a Lathe defect) |
| `overlay.anchor-positioning` | Option popovers |
| `overlay.find-in-page-collapsed` | Collapsed option groups and collapsed tree nodes that are in the DOM use `hidden="until-found"` where the browser supports it |
| `motion.reduced-motion-complete` | Section 6 |
| `surface.theme-color-chrome` | Browser chrome takes the base colour |
| `pwa.install` | Offered after the third visit, from the palette, never as a banner |
| `list.keyboard-navigation`, `list.no-dead-zones` | Sidebar and palette rows |

Rejected:

| Pattern | Reason |
|---|---|
| `feedback.press-scale`, `feedback.selection-glide`, `feedback.number-roll`, `feedback.icon-morph` | Motion on controls used many times a day; burnish's own frequency gate rules them out here |
| `feedback.rare-delight`, any signature flourish | Utilitarian register has a budget of zero |
| `motion.theme-switch` | No theme toggle |
| `kbd.single-key-off-switch` | No single-key shortcuts exist, because nearly every surface is a text field |
| `form.customizable-select` | Firefox does not support it; native selects are enough for short option lists |
| `pwa.share-target`, file handlers | Chromium only; deferred until the installed app has users |
| `ai.disclosure` | No AI features in version 1 |
| `feedback.haptics-semantic` | Nothing ships on iOS |
| `table.virtualise-findable` | Cannot hold: rows that are not in the DOM cannot be found by the browser's find. The JSON viewer, HAR table and SQL results have their own search field instead, bound to `Cmd/Ctrl+F` only while focus is inside the view. |

Checks from loupe's brief that shaped the spec: status messages announced without moving focus (4.1.3); every screen has empty, loading, error and offline states; errors name the cause and the next step; no error before the person has finished typing a value (validation waits 300 ms after the last keystroke, and never marks an empty field); focus has somewhere to go after every action; nothing repeated often is animated; non-text contrast of 3:1 on pane borders and the split handle.

## 10. Decisions made here that the owner may want to change

1. Name: Collet. The domain would be `collet.ashwinsathian.com`.
2. Theme follows the system with no toggle, as Lathe does. Engineers who keep a light OS and dark editors may ask for one.
3. Teal accent. The alternative, a brass or amber accent, would sit too close to Lathe.
4. Atkinson Hyperlegible Mono over the faces most developer sites use.
5. No single-key shortcuts and only two modified ones. More can be added once real use shows which actions repeat.
