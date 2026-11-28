# Mental Math Trainer: implementation plan

**What the app is for.** Raising a Zetamac score. It does that with one loop: play a round, see which questions were slow and the faster way to do each, then practise the slowest kinds of question until they stop being slow. The data has to be the same on the Mac and the iPhone, because practice happens on both.

Every feature in this plan serves that loop or keeps the two devices in step. The owner will add features later as the need shows up, so build exactly what is written here and nothing extra.

This plan is written for the model that builds the app. Sections 1–8 are the specification, section 9 is the build order with acceptance criteria.

---

## 1. Scope

**In.**

1. **Play**: a faithful 120 s Zetamac round with default settings, logging every question with its response time and whether a wrong digit was typed.
2. **Review**: after each round, every question slowest first, anything over 5 s flagged, each with the fastest mental method as verified steps and a mark where a mistake was made.
3. **Stats**: average time per trick type with a faster/slower marker, and a chart of scores over time, kept across sessions and devices.
4. **Drill**: a round that only asks chosen trick types: the slowest three by default, or any the owner picks. After a slow answer it stops the clock and shows the method.
5. **Sync**: rounds played on either device appear on the other.
6. **Install**: works as a home-screen app on iPhone and in a browser or Dock app on Mac, including offline.

**Out. Do not build these:** a settings screen (beyond connecting sync), custom ranges or durations, think-time tracking, alternative methods, retrying missed questions, export/import, pause/resume, sounds, accounts.

---

## 2. Decisions already made

| Decision | Choice | Why |
|---|---|---|
| Platform | Installable PWA (static site) | One codebase for phone and Mac, no Apple developer account. |
| Stack | Vite + React + TypeScript (strict) + Vitest, `vite-plugin-pwa`, `idb-keyval` | Small and standard. No router, state library or CSS framework. |
| Phone input | Custom on-screen keypad, no `<input>` element | The iOS keyboard causes viewport jumps and focus problems. On Mac the physical keyboard is captured globally. |
| What is stored | The raw round log: operands and milliseconds. Trick types and averages are computed when read | A rule change re-tags all history with no migration, and sync only has to move one kind of record. |
| Local storage | IndexedDB (one entry per round), not `localStorage` | With two devices feeding one history, `localStorage`'s few-megabyte limit would need pruning logic. IndexedDB needs none. |
| Sync | A private GitHub repository used as the data store, called directly from the app | No server to build or run and no new account. See section 6. |
| Stats | One merged set across devices | The owner judged typing speed differences unimportant. |
| Method selection | Fewest mental operations, ties broken by a fixed rule priority. One method per question | "Fewest steps" made precise: `630 + 72` is one printed step but three operations. |
| Verification | A method is a chain of expression trees; the same tree is evaluated and rendered | What is displayed is exactly what was verified. |
| Hosting | GitHub Pages | HTTPS is required for install. **Needs the owner's go-ahead**, see phase 6. |

---

## 3. Stack and layout

Scaffold with the current Vite React-TS template and current stable versions; do not pin versions from memory.

```
src/
  core/                 pure TypeScript: no DOM, no React, fully unit-tested
    types.ts            Op, Question, Round, TagId
    question.ts         present(q) -> { expr, answer }
    generator.ts        standard question generator (rng injected)
    expr.ts             expression tree, evaluate, render
    rules/              add.ts sub.ts mul.ts div.ts
    method.ts           bestMethod(q): { tag, chain }
    catalog.ts          per tag: label and one-line how-to
    tagIndex.ts         every question grouped by tag
    session.ts          round state machine (time injected)
    stats.ts            per-tag averages, drill selection
    store.ts            round store behind an interface (IndexedDB impl + in-memory impl)
    sync.ts             GitHub sync (fetch injected)
  ui/
    App.tsx             screen switch (plain state, no router)
    screens/            Home, Game, Review, Stats, DrillStart, Sync
    components/         Keypad, MethodChain
    styles.css
  main.tsx
reference/trick-rules-prototype.mjs   behavioural reference for the rules (do not import)
```

`src/core` never imports from `src/ui`. Randomness, time, storage and `fetch` are passed in, so every core test is deterministic and offline.

---

## 4. Game

### 4.1 Questions

A question is identified by its **generator operands** `{ op, a, b }`:

| op | ranges | displayed | answer |
|---|---|---|---|
| `add` | a, b ∈ 2..100 | `a + b` | a + b |
| `sub` | a, b ∈ 2..100 | `(a+b) − a` | b |
| `mul` | a ∈ 2..12, b ∈ 2..100 | `a × b` | a × b |
| `div` | a ∈ 2..12, b ∈ 2..100 | `(a×b) ÷ a` | b |

This is Zetamac's default generator: pick one of the four operations uniformly, then the operands uniformly. Display with the real characters `+ − × ÷`. Never show the same question twice in a row. The whole space is 21,780 questions.

### 4.2 Round

- 120 s. Score = number of correct answers. The timer shows whole seconds left.
- **Auto-advance**: after every keystroke, if the typed string equals `String(answer)`, the next question appears with an empty input. No Enter key, no wrong-answer feedback.
- Keys: digits, backspace, clear. Input capped at 5 digits.
- Deadline-based: compute `deadline = start + 120000` once and compare against the clock. Never count ticks.
- **Timing** is keystroke-to-keystroke: a question starts at the timestamp of the keystroke that completed the previous one (the first at round start) and ends at the keystroke that completes it. Use the event's own timestamp, not the time the handler runs.
- Log `[op, a, b, ms, errors]` per answered question. `errors` is the number of digit keystrokes that turned the input from a prefix of the correct answer (or empty) into a non-prefix. It is recorded from the first version because it cannot be reconstructed later.
- When time runs out, the question on screen is dropped.
- Leaving a round early (Escape, or the app going to the background) **discards the round**. Nothing is saved.

### 4.3 Round engine (indicative)

A plain TypeScript store outside React (render it with `useSyncExternalStore`, so React StrictMode cannot start two timers). Phases `idle → running → done`, plus `hint` during drills (6.4). Methods take the timestamp explicitly and never read a clock: `start(t)`, `press(key, t)`, `tick(t)`, `dismissHint(t)`, `abort()`. It is given a question source: the standard generator, or a drill source that samples from chosen tags.

---

## 5. Trick engine

`reference/trick-rules-prototype.mjs` is a runnable model of this section. Run it with `node reference/trick-rules-prototype.mjs`. Port its behaviour to TypeScript. Where this text and the prototype disagree, the prototype wins: it has been run against all 21,780 questions.

### 5.1 Expressions and verification

```ts
type Expr =
  | { k: 'n'; v: number }                        // literal
  | { k: '+' | '-' | '*' | '/'; l: Expr; r: Expr }
  | { k: 'p'; e: Expr };                         // display-only parentheses
```

- `evaluate(e)` throws unless every literal and intermediate value is a non-negative integer and every division is exact.
- `render(e)` prints with `+ − × ÷` and minimal parentheses.
- A method is a chain `question = link₁ = … = answer`, such as `9 × 78 = 780 − 78 = 702`. A rule supplies the middle links; the engine adds the question and the answer.
- **Every link must evaluate to the true answer**, which is computed directly from the operands. This check always runs. A chain that fails is dropped with a `console.error` (in tests it throws) and the next method is used.

### 5.2 Selection

Collect every applicable rule and take the one with the fewest `ops`; break ties by position in the tables below. `ops` is the declared number of mental operations: a times-table recall, a doubling or halving, an addition or subtraction of two numbers, and a ×10 shift each count as one. The chosen rule's chain is the method shown, and its tag is the question's **trick type**.

### 5.3 Rules

`u(x)` = units digit, `t(x)` = x minus its units digit. Tables are in priority order.

**Addition `a + b`** — *carry* means `u(a) + u(b) ≥ 10`.

| Rule | Applies when | ops | Example | Tag |
|---|---|---|---|---|
| add-round | an addend is a multiple of 10 | 1 | `47 + 30 = 77` | add:round |
| add-no-carry | no carry | 2 (1 if an addend < 10) | `43 + 25 = 60 + 8 = 68` | add:no-carry |
| add-compensate | carry, and an addend ends in 8 or 9. Round up the one with the larger units digit (tie: the second) | 2 | `47 + 39 = 47 + 40 − 1 = 87 − 1 = 86` | add:compensate |
| add-split | carry (fallback). Keep the larger addend whole, split the smaller; if the smaller is < 10, bridge through ten | 2 (1) | `47 + 36 = 47 + 30 + 6 = 77 + 6 = 83`, `47 + 6 = 50 + 3 = 53` | add:carry |

**Subtraction `c − a`** (c is the displayed minuend) — *borrow* means `u(c) < u(a)`.

| Rule | Applies when | ops | Example | Tag |
|---|---|---|---|---|
| sub-round | a is a multiple of 10 | 1 | `132 − 40 = 92` | sub:round |
| sub-no-borrow | no borrow | 2 (1 if a < 10) | `147 − 52 = 147 − 50 − 2 = 97 − 2 = 95` | sub:no-borrow |
| sub-count-up-close | borrow and `c − a ≤ 10` | 2 (1 if c is the round number) | `83 − 78 = (80 − 78) + (83 − 80) = 2 + 3 = 5` | sub:count-up |
| sub-compensate | borrow and a ends in 8 or 9 | 2 | `132 − 98 = 132 − 100 + 2 = 32 + 2 = 34` | sub:compensate |
| sub-count-up-100 | borrow and `a < 100 ≤ c` | 2 (1 if c = 100) | `132 − 47 = (100 − 47) + (132 − 100) = 53 + 32 = 85` | sub:count-up |
| sub-split | borrow (fallback). If a < 10, bridge down through ten | 2 (1) | `83 − 47 = 83 − 40 − 7 = 43 − 7 = 36`, `83 − 7 = 80 − 4 = 76` | sub:borrow |

**Multiplication `m × n`** (m ∈ 2..12 is shown first).

| Rule | Applies when | ops | Example | Tag |
|---|---|---|---|---|
| mul-fact | n ≤ 12 | 1 | `7 × 8 = 56` | mul:fact |
| mul-tens | m = 10, or n is a multiple of 10 | 1 | `7 × 60 = 42 × 10 = 420` | mul:tens |
| mul-near-round | n > 12 and (n ends in 9, or n = 98) | 2 | `7 × 49 = 350 − 7 = 343`, `6 × 98 = 600 − 12 = 588` | mul:near-round |
| mul-x2 | m = 2 | 1 | `2 × 47 = 94` | mul:x2 |
| mul-x4 | m = 4 | 2 | `4 × 47 = 2 × 94 = 188` | mul:x4 |
| mul-x5 | m = 5 | 2 | n even: `5 × 48 = 10 × 24 = 240`; n odd: `5 × 47 = 470 ÷ 2 = 235` | mul:x5 |
| mul-x9 | m = 9 | 2 | `9 × 78 = 780 − 78 = 702` | mul:x9 |
| mul-x11 | m = 11 | 2 | `11 × 47 = 470 + 47 = 517` | mul:x11 |
| mul-x12 | m = 12 | 3 | `12 × 47 = 470 + 94 = 564` | mul:x12 |
| mul-decomp | n > 12 and not a multiple of 10 (fallback) | 3 | `7 × 46 = 280 + 42 = 322` | mul:x{m} |

In practice `mul-decomp` supplies the tags `mul:x3`, `mul:x6`, `mul:x7`, `mul:x8`.

**Division `D ÷ m = n`** (n is the quotient).

| Rule | Applies when | ops | Example | Tag |
|---|---|---|---|---|
| div-fact | n ≤ 12 | 1 | `56 ÷ 7 = 8` | div:fact |
| div-tens | m = 10, or n is a multiple of 10 | 1 | `420 ÷ 7 = 42 ÷ 7 × 10 = 60` | div:tens |
| div-near-round | n > 12 and (n ends in 9, or n = 98) | 2 | `343 ÷ 7 = (350 − 7) ÷ 7 = 50 − 1 = 49` | div:near-round |
| div-halve | m = 2 | 1 | `94 ÷ 2 = 47` | div:d2 |
| div-halve2 | m = 4 | 2 | `188 ÷ 4 = 94 ÷ 2 = 47` | div:d4 |
| div-halve3 | m = 8 | 3 | `376 ÷ 8 = 188 ÷ 4 = 94 ÷ 2 = 47` | div:d8 |
| div-d5 | m = 5 | 2 | `235 ÷ 5 = 470 ÷ 10 = 47` | div:d5 |
| div-chunk | n > 12 and not a multiple of 10 (fallback): division via multiples | 3 | `432 ÷ 6 = (420 + 12) ÷ 6 = 70 + 2 = 72` | div:d{m} |

How the brief's method list maps onto these: round-and-compensate → add-compensate, sub-compensate, mul-near-round, mul-x9, div-near-round · decomposition → add-split, sub-split, mul-decomp · ×5 → mul-x5, div-d5 · ×11, ×12 → mul-x11, mul-x12 · doubling/halving → mul-x2, mul-x4, div-halve, div-halve2, div-halve3 · count-up subtraction → sub-count-up-close, sub-count-up-100 · division via multiples → div-chunk.

### 5.4 Acceptance data

Every one of the 21,780 questions gets a verified method. The number of questions per tag must be reproduced **exactly** (35 tags):

| Tag | Questions | Share of a standard round |
|---|---|---|
| add:round / no-carry / compensate / carry | 1880 / 3441 / 2430 / 2050 | 4.80% / 8.78% / 6.20% / 5.23% |
| sub:round / no-borrow / count-up / compensate / borrow | 990 / 4331 / 1911 / 1361 / 1208 | 2.53% / 11.05% / 4.87% / 3.47% / 3.08% |
| mul:fact / tens / near-round | 121 / 178 / 90 | 2.78% / 4.09% / 2.07% |
| mul:x2 | 79 | 1.81% |
| mul:x3, x4, x5, x6, x7, x8, x9, x11, x12 | 69 each | 1.58% each |
| div:fact / tens / near-round | 121 / 178 / 90 | 2.78% / 4.09% / 2.07% |
| div:d2 | 79 | 1.81% |
| div:d3, d4, d5, d6, d7, d8, d9, d11, d12 | 69 each | 1.58% each |

The prototype also prints 63 golden lines (question → tag, ops, chain). Copy them into a test fixture and assert them verbatim.

### 5.5 Catalog and index

- `catalog.ts`: for each of the 35 tags, a short label and a one-line how-to. Examples: `mul:x9` "×9: ten times the number, minus the number" · `div:d8` "÷8: halve three times" · `div:d7` "÷7: take out the biggest multiple of ten, divide what is left" · `sub:count-up` "Count up from the smaller number through the round number".
- `tagIndex.ts`: enumerates the full question space once (lazily, memoised) and gives the tag of any question and the list of questions per tag. Drill mode samples from these lists.

---

## 6. Data, stats and sync

### 6.1 The round record

The only thing stored and the only thing synced:

```ts
interface Round {
  id: string;                 // crypto.randomUUID()
  t: number;                  // start, epoch ms
  d: string;                  // id of the device that played it
  mode: 's' | 'd';            // standard or drill
  a: [op: 0 | 1 | 2 | 3, a: number, b: number, ms: number, errors: number][];   // answered questions, in order
}
```

Rounds are immutable and never deleted. Score is `a.length`.

### 6.2 Local storage

- Rounds: IndexedDB through `idb-keyval`, one entry per round keyed by `id`. Load all into memory at startup; write one entry when a round finishes or arrives by sync.
- `localStorage` key `mmt:sync`: `{ deviceId, repo, token, shas: {}, pushed: { [month]: count }, lastSync }`. `deviceId` is a random 8-character id created on first run. `pushed` records how many of this device's rounds each month's remote file holds; a month whose local count differs (or whose file is missing remotely) is pushed. (Implemented this way instead of an `unpushed` list, so finishing a round needs only one write.)
- `store.ts` exposes an interface with an IndexedDB implementation and an in-memory one for tests.

### 6.3 Stats

Computed from the in-memory rounds, all devices and both modes together, ordered by time:

- **Average for a trick type** = mean `ms` of its latest 20 answers. Using the latest 20 instead of all time is what lets a type drop down the list once it has been fixed.
- A type is **ranked** once it has at least 3 answers.
- **Trend for a trick type** = its latest 20 answers against the 20 before: "faster" or "slower" when the two averages differ by more than 5%, shown only once the earlier window has at least 10 answers. This is how the owner sees whether drilling a type worked.
- **Best score**, **average of the last 10** and the **score history** for the chart come from standard rounds only.

### 6.4 Drill

- **Which types**: by default the 3 ranked types with the highest average. The owner can instead pick any types by hand on the Stats screen, ranked or not. The default needs 3 ranked types; a hand-picked drill works from the first day.
- **Questions**: pick one of the chosen types uniformly, then a question uniformly from that type's list; reject anything asked in the last 5 questions.
- **Hint when stuck**: when a drill question is still unanswered 10000 ms after it appeared (separate from the 5000 ms review flag), the engine enters phase `hint`: the clock stops and a card shows the question, the answer and the method. A keystroke at or after that moment is ignored. Space, Enter or a tap on Continue resumes with the next question; digit keys do nothing. The question is logged with 10000 ms and its wrong-digit count (so stuck questions weigh on that type's average) but does not add to the score; the review marks it "no answer · hint". The stopped time does not count against the 120 s.
- Otherwise identical to a standard round: 120 s, same screen, same review, saved with `mode: 'd'`. Standard rounds never show hints.

### 6.5 Sync

**Design.** The owner's private GitHub repository is the data store. The app calls the GitHub REST API directly with a fine-grained personal access token that can only touch that one repository. There is no server. Each device writes only its own files, so two devices can never overwrite each other and no conflict handling is needed.

**Remote layout.** One JSON file per device per calendar month, all in one folder:

```
rounds/<deviceId>_<YYYY-MM>.json     an array of that device's rounds in that month (UTC, from t)
```

**One sync pass** (indicative):

1. **List**: `GET /repos/{repo}/contents/rounds` → `name` and `sha` of every file. A 404 means the folder does not exist yet: treat as empty.
2. **Pull**: for every file from another device whose `sha` differs from the one remembered in `shas`, fetch it (`Accept: application/vnd.github.raw+json`), add any rounds whose `id` is not yet known to the store, remember the `sha`.
3. **Push**: for every month whose count of this device's rounds differs from `pushed[month]`, or whose file is missing remotely, `PUT /repos/{repo}/contents/rounds/<deviceId>_<month>.json` with all of this device's rounds for that month (base64 JSON, plus the file's `sha` from step 1 if it exists). On success store the new `sha` and count. Step 2 also re-reads this device's own file when its `sha` changed, and with an empty local store every file is re-read, so a push never drops rounds.

**Rules.**

- Run a pass on app start, after every finished round, when the app becomes visible again, and from a "Sync now" button. Never run two passes at once.
- Rounds played before sync is connected are uploaded by the first pass, since their months have no remote file yet.
- Sync never blocks play. Offline or failing, the app works from local data and tries again at the next trigger.
- Send all GitHub requests with `cache: 'no-store'`; a cached listing would hand back a stale `sha` and the push would be rejected. The service worker must not cache `api.github.com`.
- Errors shown as one line on Home: 401 "token invalid or expired", 404 on the repository "repository not found or no access", anything else "sync failed, will retry". A rejected push (409 or 422) is retried once after a fresh listing.
- The token is never logged, never placed in a URL, and never leaves the device except in the `Authorization` header to `api.github.com`.
- Check the current GitHub REST documentation for the exact request and response shapes before writing `sync.ts`.

**Sync screen.** Two fields, repository (`owner/name`) and token (password field), and a Connect button that verifies access with `GET /repos/{repo}` and then runs a pass. When connected: the repository name, last sync time, Sync now, and Disconnect (forgets the token, keeps local rounds).

**Owner setup, documented in the README.** Create a private repository (initialised with a README) to hold the data. Create a fine-grained personal access token restricted to that repository with "Contents: read and write" and the longest expiry offered. Paste the repository name and token into the Sync screen on each device. The token sits in that device's browser storage and can do nothing beyond that one repository.

---

## 7. Screens

**Home.** Start, Drill, Stats. Best score, average of the last 10, and a small line chart of standard-round scores over time (inline SVG, no chart library). One line of sync status that opens the Sync screen ("Synced 2 min ago", "Sync not set up", or an error). On Mac, Enter or Space starts a round.

**Game.** Top: seconds left and score. Centre: the question, large. Below it: the typed answer. Bottom on touch devices: the keypad.

- Keypad: 3×4 grid, 1-2-3 on top, with backspace and clear. Fire on `pointerdown`, not `click`. `touch-action: manipulation`, no text selection, no tap highlight, a visible pressed state.
- Keyboard: one `keydown` listener on `window` for `0-9` (top row and numpad), Backspace, and Escape to leave. Ignore auto-repeat and anything with Cmd/Ctrl/Alt held.
- Hide the keypad when `(hover: hover) and (pointer: fine)`.
- Layout: `100dvh`, no scrolling, `overscroll-behavior: none`, safe-area padding, `viewport-fit=cover`. Must fit a 375 px wide screen with the keypad visible.
- In a drill, the hint card from 6.4 replaces the question area while the clock is stopped.

**Review.** Opens after every round. Ignore all input for the first 600 ms so keystrokes typed at the buzzer cannot press a button. Header: score and number flagged. Then every question, slowest first; each row shows `question = answer`, the time, the trick-type label, the method chain, and a small mark if `errors > 0`. Rows strictly over 5000 ms are highlighted. Buttons: Play again, Home.

**Stats.** One table: trick type, average, trend, number of answers. Ranked types slowest first, unranked ones at the bottom marked "not enough data". Tapping rows selects them; with at least one selected, a "Drill selected" button opens Drill start with those types.

**Drill start.** The chosen types (the 3 slowest when opened from Home, the hand-picked ones when opened from Stats), each with its average, its how-to line, and one worked example generated by the engine from a real question of that type. Start button.

**Sync.** As in 6.5.

**Look.** Calm and numeric: system font, `font-variant-numeric: tabular-nums`, one accent colour, light and dark from `prefers-color-scheme`. No animation on question change.

---

## 8. PWA

- `vite-plugin-pwa`, `registerType: 'autoUpdate'`, precache the build so the app works offline. Service worker in production builds only.
- `base: './'`, manifest `start_url: '.'` and `scope: '.'`, so the build works under a subpath.
- Manifest with name, `display: standalone`, colours, 192/512/maskable icons; `apple-touch-icon` and the iOS web-app meta tags. Generate icons from one hand-written SVG with `@vite-pwa/assets-generator`.
- Development-only switch: `?dur=15` shortens rounds when `import.meta.env.DEV` is true. It must not exist in production builds.

---

## 9. Build order

Finish each phase, including its checks, before the next. `npm run typecheck`, `npm run lint` and `npm test` pass at the end of every phase.

**Phase 0: scaffold.** Vite React-TS project in this folder (keep `PLAN.md` and `reference/`), strict TypeScript, Vitest, ESLint, the folder layout from section 3.
*Done when:* the empty app builds and one trivial test runs.

**Phase 1: trick engine** (`question`, `generator`, `expr`, `rules`, `method`, `catalog`, `tagIndex`).
*Done when:*
- an exhaustive test walks all 21,780 questions and every chosen chain verifies link by link;
- questions per tag equal the table in 5.4 exactly, 35 tags, each with a catalog entry;
- the 63 golden lines are asserted verbatim;
- `evaluate` rejects fractions, negatives and inexact division;
- a seeded generator test shows each operation near 25%, operands in range, no immediate repeats.

**Phase 2: round engine, store, stats** (`session`, `store`, `stats`).
*Done when* tests with explicit timestamps cover: auto-advance on the completing keystroke, backspace and clear, the 5-digit cap, per-question times that are keystroke-to-keystroke, `errors` counting, the round ending at the deadline with the open question dropped, abort saving nothing, the drill source emitting only the selected types, the hint phase (entered only in drills, once a question has been unanswered for 10 s, clock stopped, digits ignored, next question timed from the dismissal), the latest-20 average, the 3-answer ranking threshold, the trend, default drill selection, and best/last-10/score history from standard rounds only.

**Phase 3: screens** (Home, Game, Review, Stats, Drill start).
*Done when,* in a real browser (follow the owner's frontend verification instructions; use `?dur=15`):
- a full round can be played with the keyboard at desktop size and with the keypad at the mobile preset, with no console errors;
- the review is slowest first, flags rows over 5 s, shows the engine's chains, and marks a row where a wrong digit was typed on purpose;
- rounds survive a reload, the stats table and the score chart fill in;
- a drill started from Home and one started from hand-picked rows on Stats each ask only their chosen types, and when a question is left unanswered the hint card appears at 10 s and the seconds-left display does not move until it is dismissed.

**Phase 4: sync** (`sync.ts`, Sync screen, Home status line).
*Done when* tests against an in-memory fake of the three GitHub endpoints cover: first sync into an empty repository, two devices exchanging rounds in both directions, no duplicates when a pass is repeated, unchanged files not being re-downloaded, rounds played offline uploading later, history uploading when sync is connected after many rounds, a month boundary, a rejected push being retried once, and 401/404 surfacing the right message without losing local data.
Do not ask for the token in chat and do not enter it yourself. The live check happens in phase 6, with the owner pasting it into the app.

**Phase 5: PWA and README.** Manifest, icons, service worker, iOS meta tags. README: run, build, install on iPhone and Mac, sync setup from 6.5.
*Done when:* `npm run build && npm run preview` serves an app that still loads with the network disabled after the first visit, and the manifest and icons resolve without 404s.

**Phase 6: deploy and connect. Stop and ask the owner first.** Creating repositories and publishing a site are outward-facing: do neither without an explicit yes. With a yes: publish the app with GitHub Pages through a GitHub Actions workflow (a public repository on a free account; it contains no data), and have the owner create the private data repository and the token themselves. Then walk the owner through the live check: connect on the Mac, play a round, connect on the iPhone, confirm the round and stats appear there, play on the iPhone, confirm it appears on the Mac. Install steps: iPhone, Safari → Share → Add to Home Screen; Mac, Safari → File → Add to Dock, or Chrome → Install.

---

## 10. Easy to get wrong

- Building display strings separately from the verified expression trees.
- Counting printed links instead of declared `ops` when choosing a method.
- Storing trick types or averages. Store rounds only.
- Using an `<input>` on the game screen, or `click` instead of `pointerdown` on the keypad.
- Counting timer ticks instead of comparing against a deadline.
- Starting timers inside React effects that StrictMode runs twice.
- Letting sync block the UI, run concurrently with itself, or lose a round when a request fails.
- A device writing to another device's file.
- Caching GitHub API responses, in the browser or the service worker.
- Adding anything from the "Out" list in section 1.
