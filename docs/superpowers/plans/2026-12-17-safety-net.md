# Safety Net Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put automated tests and a CI check around the parts of Traumfänger whose failure would cost a live user a dream or corrupt the Google Sheet, without changing how the running app behaves.

**Architecture:** Vitest runs unit tests in `tests/`, mirroring `src/`. Server data code is tested through its existing local JSON backend (no Google, no Blob), pointed at a temporary directory. The browser's offline queue is tested with `fake-indexeddb` and a stubbed `fetch`. A GitHub Actions workflow runs lint, typecheck, tests and build on every push.

**Tech Stack:** Next.js 16.5.1, TypeScript 5, Node 22, Vitest ^5.1.2, fake-indexeddb ^6.2.9, GitHub Actions.

**Spec:** No separate spec. The scope was chosen with the user on 2026-12-17: "Safety net — unit tests for the Sheet, stats and merge logic plus a GitHub Actions check (lint, typecheck, test, build), so every later change to the live app is checked." The behaviour under test is described by the doc comments in the source files each task names.

## Global Constraints

- The app is in daily use: no change to runtime behaviour in production, and no source change for the tests' sake. (Task 3 first added a `TRAUM_DATA_DIR` override; it made Turbopack trace the whole project into the server bundle, so it was taken out again and the tests mock `process.cwd()` instead.)
- Do not rename Sheet tabs, Sheet columns, the IndexedDB name `traumfaenger`/version `1`, or any page URL (iOS Shortcuts open `/morgen`, `/fluestern?los=1`, `/nacht`).
- New dependencies are devDependencies only: `vitest@^5.1.2`, `fake-indexeddb@^6.2.9`, and `@types/node` raised from `^20` to `^22` (Vitest 5 requires it). Nothing else.
- Tests must never reach the live Sheet or Blob store: the Vitest config sets `GOOGLE_SERVICE_ACCOUNT_JSON`, `BLOB_READ_WRITE_TOKEN` and `BLOB_STORE_ID` to `""`.
- Tests run with `TZ=Europe/Berlin` (the owner's zone; date logic is local-time).
- Node 22 (Vitest 5 needs `^22.12.0`; this environment has 22.23.5).
- Test names and comments in English, matching the source's comment style; user-facing strings stay German.
- Every commit ends with the session's attribution lines.

## Review Focus

1. **Hand-edited Sheet:** the owner reorders columns, adds own columns and has rows of unticked checkboxes. Reads must map by header name and writes must leave unknown columns untouched → Task 3.
2. **Retry after a dropped connection:** saving the same dream ID twice must update, not duplicate, and must not wipe an interpretation or picture link saved in between → Task 4.
3. **One bad recording:** a recording that fails with a server error must not stop the others from uploading, and must stay on the device → Task 5.
4. **Offline at upload:** with no connection nothing is deleted from the device → Task 5.
5. **Night boundary and DST:** a night started at 15:00 belongs to the next day; week starts across the March/October clock change stay on Monday → Task 1.

---

### Task 1: Vitest setup and date logic

**Files:**
- Create: `vitest.config.ts`, `tests/stubs/server-only.ts`, `tests/lib/dream.test.ts`
- Modify: `package.json` (script `"test": "vitest run"`, devDependencies)

**Interfaces:**
- Produces: `npm test`; alias `@/` → `src/`; alias `server-only` → `tests/stubs/server-only.ts` (empty module, `export {}`); `process.env.TZ = "Europe/Berlin"` set at the top of `vitest.config.ts`; `test.env` blanking the three credential variables above; `test.environment: "node"`; `test.include: ["tests/**/*.test.ts"]`.

- [x] **Step 1: Install** — done on 2026-12-17 with the transcription fix: Vitest, `@types/node@^22`, `test` script, `vitest.config.ts`, `tests/stubs/server-only.ts`. `fake-indexeddb` was added in Task 5.

- [x] **Step 2: Write `tests/lib/dream.test.ts`** against `src/lib/dream.ts`:

```ts
expect(nightDate(new Date(2026, 11, 16, 14, 59))).toBe("2026-12-16");
expect(nightDate(new Date(2026, 11, 16, 15, 0))).toBe("2026-12-17");
expect(nightDate(new Date(2026, 11, 31, 22, 0))).toBe("2027-01-01");
expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday
expect(weekStart("2026-12-14")).toBe("2026-12-14"); // Monday
expect(weekStart("2026-03-29")).toBe("2026-03-23"); // DST starts
expect(weekStart("2026-10-25")).toBe("2026-10-19"); // DST ends
expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
expect(shiftDate("2026-03-01", -1)).toBe("2026-02-28");
expect(imagePath({ ...dream, imageUrl: "https://old.host/api/image?id=a" })).toBe("/api/image?id=a");
expect(imagePath({ ...dream, imageUrl: "https://x.test/elsewhere" })).toBeNull();
expect(imagePath({ ...dream, imageUrl: "" })).toBeNull();
expect(isNightNote({ ...empty, nightNote: "Boot" })).toBe(true);
expect(isNightNote({ ...empty, nightNote: "Boot", title: "T" })).toBe(false);
expect(isUnwritten({ ...empty, transcript: "x" })).toBe(true);
expect(isUnwritten({ ...empty, transcript: "x", summary: "y" })).toBe(false);
```

Put a `dream(overrides: Partial<Dream>): Dream` factory with all-empty fields in `tests/factories.ts`; later tasks reuse it.

- [x] **Step 3: Run** `npm test` → all pass (these pin existing behaviour; a failure means the test is wrong or a real bug: stop and report it, don't change `src/`).
- [x] **Step 4: Run** `npx tsc --noEmit && npm run lint` → clean.
- [x] **Step 5: Commit** "Tests: Vitest und Datumslogik".

### Task 2: Dream statistics

**Files:**
- Test: `tests/lib/stats.test.ts`

**Interfaces:**
- Consumes: `dream()` from `tests/factories.ts`; `countSigns`, `topSigns`, `dreamsPerWeek`, `tagsOf` from `src/lib/stats.ts`.

- [x] **Step 1: Write tests:**
  - `countSigns` merges case: people `["Anna"]` on 2026-12-01 and `["anna"]` on 2026-12-10 → one sign `{ name: "Anna", kind: "Person", count: 2, lastSeen: "2026-12-10" }`.
  - Same word as place and oddity (`"Meer"`) → two signs.
  - Order: count descending, then name by German collation (`"Ärger"` before `"Zug"` at equal count).
  - `topSigns(dreams, 30, 5, new Date(2026, 11, 17))` drops signs seen once and dreams dated before `2026-11-17`.
  - `dreamsPerWeek(dreams, 3, new Date(2026, 11, 17))` → starts `["2026-11-30", "2026-12-07", "2026-12-14"]` with the right counts.
- [x] **Step 2: Run** `npm test` → pass.
- [x] **Step 3: Commit** "Tests: Traumzeichen und Wochenzählung".

### Task 3: Sheet table layer (local backend)

**Files:**
- Test: `tests/lib/server/tables.test.ts`, helper `tests/server.ts`

**Interfaces:**
- Produces: `tests/server.ts` exports `freshData(): Promise<string>`: makes a temp dir with `mkdtemp`, mocks `process.cwd()` to return it (tests restore mocks after each), calls `vi.resetModules()` so module-level caches (`headers`, `turns`) start empty; also `readTables(dir)` / `writeTables(dir, data)` to edit `tables.json` the way a person edits the Sheet. Tests import `@/lib/server/tables` dynamically after `freshData()`.

- [x] **Step 1: Implement the override** in both files first, so no test can ever write into the real `.data/`.
- [x] **Step 2: Write tests** (each also asserts `tables.json` was created inside the temp dir):
  - `firstFreeRow([["H"], ["a"], ["", false], ["b"]])` → `3`; `[["H"], ["a"]]` → `null`; a row `["FALSE", ""]` counts as free.
  - `appendRow` then `readRows` returns values by column name, `rowNumber` 2.
  - Header reordered by hand in `tables.json` (cells moved with it) → `readRows` still maps every value to its column.
  - Own column `"Notiz"` added by hand with value `"meins"` → after `updateRow` on another column, `"Notiz"` still reads `"meins"`.
  - Stale read: read a row, change column B in the file by hand, `updateRow` changing only column C → both changes are present.
  - Row moved: two rows, read both, `deleteRow` the first, then `updateRow` the second (stale `rowNumber` 3) → the right row changes.
  - Duplicate key: two rows with the same first-column value → `updateRow` rejects with a message containing `more than once`.
- [x] **Step 3: Run** `npm test` → pass (these pin existing behaviour; a failure is a finding to report, not a reason to change `src/`).
- [x] **Step 4: Check** `git status --short .data` prints nothing.
- [x] **Step 5: Commit** "Tests: Tabellen im Sheet, Spalten nach Überschrift".

### Task 4: Journal merge rules

**Files:**
- Test: `tests/lib/server/journal.test.ts`

**Interfaces:**
- Consumes: `freshData()` from Task 3; `dream()` factory; `saveDream`, `updateDream`, `listDreams`, `addNightNote`, `deleteDream`, `setNight`, `listNights`, `clearNight` from `src/lib/server/journal.ts`.

- [x] **Step 1: Write tests:**
  - Retry: `saveDream(d)` twice with the same ID → `listDreams()` has length 1.
  - Merge: after saving, `updateDream(id, { interpretation: "D", imageUrl: "/api/image?id=x" })`, then `saveDream(d)` again with those empty → both survive.
  - `addNightNote({ id: A, date, text: "Boot" })`, then `saveDream({ ...d, id: B, date }, { takeNightNote: true })` → exactly one row that date, ID `B`, `nightNote` `"Boot"`.
  - `addNightNote` twice with `"Boot"` → `nightNote` is `"Boot"`, not repeated; a second text `"Sturm"` → `"Boot\nSturm"`.
  - `setNight(date, { remembered: true })` then `{ remembered: false }` → `remembered` stays `true`.
  - `deleteDream` of the only dream of a night with `"Traum erinnert"` = `ja` → that night's row is gone (nothing else in it).
  - `clearNight(date, "abend")` on a night that also has `exercise: "MILD"` → row stays, intention and day note empty.
- [x] **Step 2: Run** `npm test` → pass (a failure is a real finding: report it, don't change `src/`).
- [x] **Step 3: Commit** "Tests: Träume und Nächte im Tagebuch".

**Finding (2026-12-17, fixed the same day on the owner's request):** a whisper that is sent again after the morning dream has taken it over adds a second night-note row. `addNightNote` looks for an open note or the whisper's own ID, and after `saveDream(…, { takeNightNote: true })` the row carries the dream's ID and a title, so neither matches. The result is a duplicate note card that morning, not a lost dream. `addNightNote` now also treats words already noted in any row of that date as known.

### Task 5: Offline queue upload

**Files:**
- Test: `tests/lib/client/upload.test.ts`

**Interfaces:**
- Consumes: `enqueue`, `queued` from `src/lib/client/queue.ts`; `uploadWaiting` from `src/lib/client/dreams.ts`; `ApiError` from `src/lib/client/api.ts`.
- Setup: `import "fake-indexeddb/auto"` first; before each test `indexedDB = new IDBFactory()` (fresh database); `vi.stubGlobal("fetch", route)` where `route(url, init)` answers by path: `/api/transcribe` → `{ text }` from a per-test map keyed by audio content (`await (init.body as Blob).text()`), `/api/dreams`, `/api/night-notes`, `/api/evening` → `{}` with a status the test chooses, and records each JSON body. Audio is `new Blob(["piece-1"], { type: "audio/mp4" })`.

- [x] **Step 1: Write tests:**
  - Morning dream, pieces `order` 0 and 1 (no question) and one answer piece with `question: "Wo warst du?"` → one POST to `/api/dreams` with `transcript` `"eins zwei"` and `followUps` `[{ question: "Wo warst du?", answer: "drei" }]`; `queued()` is empty afterwards; result `1`.
  - A recording without `source` (made by an older app version) is uploaded as `"morgen"`.
  - Offline: `fetch` rejects → `uploadWaiting()` rejects with an `ApiError` whose `offline` is `true`; `queued()` still holds every recording.
  - One bad group: dream A's transcription answers 500, dream B succeeds → rejects with `status` 500; B is gone from `queued()`, A is still there.
  - Save fails: `/api/dreams` answers 500 → A's recordings remain.
  - Whisper group that transcribes to `""` → removed, result `0`, no POST to `/api/night-notes`.
- [x] **Step 2: Run** `npm test` → pass.
- [x] **Step 3: Commit** "Tests: Aufnahmen auf dem Gerät gehen nie verloren".

### Task 6: CI check and docs

**Files:**
- Create: `.github/workflows/check.yml`
- Modify: `README.md` (section "Lokal entwickeln": one line `npm test`)

**Interfaces:**
- Produces: workflow `Prüfen`, on `push` and `pull_request`, `ubuntu-latest`, `actions/setup-node` with `node-version: 22` and `cache: npm`; steps `npm ci`, `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`. No secrets: the build needs none (verified 2026-12-17: `npm run build` succeeds without env vars in 15 s).

- [x] **Step 1: Run the same five commands locally** in that order → all exit 0.
- [x] **Step 2: Write the workflow and README line.**
- [x] **Step 3: Commit and push** "CI: Lint, Typen, Tests und Build bei jedem Push"; then `gh api repos/tom-h2o/traumfaenger/actions/runs?branch=claude/loving-sagan-wsiq4g&per_page=1` → `conclusion: "success"`. — done on 2026-12-17 (commit 25cc695, check green on both branches).
