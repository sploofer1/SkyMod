# Site Interface Parts Update Implementation Plan

> **For agentic workers:** Execute task-by-task with TDD. Steps use checkbox syntax.

**Goal:** Add new parts of the current avatar.skyeng.ru schedule UI to the builder registry, refresh existing part metadata, and replace all part preview screenshots with current-looking images.

**Architecture:** `popup/parts.js` is the single registry for builder, docs, and AI prompts. Preview images live in `popup/img/parts/` and are referenced by each part's `image` field. Builder shows interactive preview for `schedule-card` and `custom-block`; other parts display their image.

**Tech Stack:** Vanilla JS, Node test runner, Playwright screenshots.

**Spec:** User-approved plan in chat (5 new parts: schedule header/week, day headers, time grid, lunch band, top navigation/profile; refresh existing card/popup/now-line metadata and all preview images).

## Global Constraints

- Keep all existing part ids: `now-line`, `schedule-card`, `custom-block`, `schedule-popup`.
- Keep all existing IDs and behavior tested by `tests/unit/parts.test.mjs` and `tests/e2e/builder.spec.mjs`.
- Do not touch release version.
- Reply in Russian, concise.

## Review Focus

- Part selectors must exist in the production bundle of avatar.skyeng.ru.
- Every `part.image` path must resolve to a real file.
- Interactive preview must remain limited to parts with `behavior`.
- New part prompts must include selectors and valid guidance.

---

### Task 1: Update parts registry

**Files:**
- Modify: `popup/parts.js`
- Test: `tests/unit/parts.test.mjs`

- [ ] **Step 1: Write failing test** asserting the 9 expected ids and that every part image exists on disk.
- [ ] **Step 2: Run unit tests, watch fail.**
- [ ] **Step 3: Update existing part notes/selectors** (card coursework/meeting/live-action; now-line jump data-test; popup custom links/webinar/antifraud) and add 5 new parts (`schedule-header`, `day-headers`, `time-grid`, `schedule-lunch`, `top-navigation`).
- [ ] **Step 4: Run unit tests, watch pass.**

### Task 2: Refresh preview images

**Files:**
- Modify/create: `popup/img/parts/now-line.png`, `schedule-card.png`, `schedule-popup.png`, `schedule-header.png`, `day-headers.png`, `time-grid.png`, `schedule-lunch.png`, `top-navigation.png`

- [ ] **Step 1: Generate screenshots** from current site styles extracted from production bundle (dark theme, current markup).
- [ ] **Step 2: Visually inspect images.**
- [ ] **Step 3: Run unit tests (image existence check).**

### Task 3: Full verification and commit

- [ ] **Step 1: Run `npm run test:unit`.**
- [ ] **Step 2: Run `npx playwright test --config tests/e2e/playwright.config.mjs`.**
- [ ] **Step 3: Check builder screenshot in site mode.**
- [ ] **Step 4: Commit and push.**
