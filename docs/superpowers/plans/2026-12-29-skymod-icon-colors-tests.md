# SkyMod Icon, Popup Palette and Automated Tests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Load the unpacked SkyMod extension into the CDP Chromium, attach the project icon and icon-matched popup defaults, and add a repeatable unit + Playwright E2E test suite covering the extension.

**Architecture:** Keep the extension runtime dependency-free. Test-only files live under `tests/` and use `node:test` for pure browser-global modules plus `@playwright/test` with `/usr/bin/chromium` and a temporary profile for MV3 E2E. Popup styling stays token-driven through CSS variables and `DEFAULTS` in `popup/popup.js`.

**Tech Stack:** Vanilla JS, Chromium MV3, Node 22 built-in test runner, Playwright Test.

**Spec:** `docs/superpowers/specs/2026-12-29-skymod-polish-tests-design.md`

## Global Constraints

- Runtime extension keeps zero dependencies and no build step.
- Only dev dependency: `@playwright/test`.
- Icon source stays `icon.png`; generated icons are `icons/icon-16.png`, `icon-32.png`, `icon-48.png`, `icon-128.png`.
- Popup defaults: background `#151011`, elevated `#211a1d`, text `#f7f1e8`, UI accent `#a312f3`, Mod gradient `#a312f3 → #f94919`, pulses `#f94919`.
- Site theme defaults and storage keys are not changed.
- Live browser uses `127.0.0.1:9222` and profile `/tmp/opencode/chromium-cdp`; tests use their own temp profile.

## Review Focus

- Icon paths in `manifest.json` must resolve from the extension root and be valid PNGs at exact sizes.
- Popup must render new default colors with empty storage, and reset must not write site-theme color defaults into storage.
- E2E must not depend on the real `avatar.skyeng.ru` account or network; all site pages are mocked.
- Extension E2E must wait for async storage-driven initialization, not fixed sleeps.
- Sandbox tests must prove user code runs without `chrome.*` access and that storage bridge works.

---

### Task 1: Test scaffold and pure-module unit tests

**Files:**
- Create: `package.json`
- Create: `tests/unit/helpers/load-script.mjs`
- Create: `tests/unit/schedule-core.test.mjs`
- Create: `tests/unit/part-runtime.test.mjs`
- Create: `tests/unit/settings-io.test.mjs`
- Create: `tests/unit/parts.test.mjs`
- Create: `tests/unit/manifest-rules.test.mjs`
- Modify: `.gitignore` (add `test-results/`, `playwright-report/`)

**Interfaces:**
- Produces: `loadScript(file, globals)` helper evaluating a browser-global JS file in `node:vm` and returning its global context.
- Produces: npm scripts `test`, `test:unit`, `test:e2e`.

- [ ] **Step 1: Create `package.json` with dev-only Playwright and scripts**

```json
{
  "name": "skymod-tests",
  "private": true,
  "scripts": {
    "test": "npm run test:unit && npm run test:e2e",
    "test:unit": "node --test tests/unit/*.test.mjs",
    "test:e2e": "playwright test --config tests/e2e/playwright.config.mjs"
  },
  "devDependencies": {
    "@playwright/test": "^1.56.0"
  }
}
```

- [ ] **Step 2: Install tests dependency without downloading browsers**

Run: `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install`
Expected: `node_modules/@playwright/test` exists.

- [ ] **Step 3: Write failing unit tests**

Cover:
- `schedule-core.test.mjs`: `skymodParseSlotLabel` for en dash, midnight wrap, no-match; `skymodAutoSubjectColor` stable + distinct; `skymodIsHexColor`; `skymodSubjectColor` override/fallback; `skymodBuildSchedule` phases `free/before/lesson/break/after`, sorting, overlap, `minutesLeft`, `dayProgress`, color map; `skymodLoadScheduleFromCache` stale-date returns empty.
- `part-runtime.test.mjs`: `skymodPartOwnsSettings`; `behaviorEscape`; `behaviorRenderTemplate`; `behaviorCleanValue` rejects `;{}<>url(`; `behaviorCleanState` filters reserved data keys and long values; `mapCardSelector` maps `.card .titles .subject` and drops `.type-icon`; `splitTopLevel` respects parentheses/quotes.
- `settings-io.test.mjs`: `SKYMOD_KEY_GROUPS` matches builder keys; every category key is unique; Telegram token/chat are absent; `skymodExportAllToFile` reads only listed keys and emits `skymodExport: 'all-settings'`.
- `parts.test.mjs`: `SKYMOD_PARTS` has unique ids and expected core parts (`schedule-card`, `now-line`); prompts include part title/CSS; `SKYMOD_SETTING_LABELS` covers locked keys.
- `manifest-rules.test.mjs`: manifest MV3 fields, content script order (`schedule-core.js`, `part-runtime.js`, `content.js`), sandbox pages, DNR rule file exists and blocks GA/GTM domains.

- [ ] **Step 4: Run unit tests and verify red**

Run: `npm run test:unit`
Expected: fails on manifest icon assertions and any missing fixture setup; pure-module tests should pass once helper is implemented.

- [ ] **Step 5: Implement test helpers and fix real bugs found; commit**

```bash
git add package.json package-lock.json .gitignore tests/unit
git commit -m "Add unit test scaffold"
```

### Task 2: Project icon attached to manifest

**Files:**
- Create: `icons/icon-16.png`, `icons/icon-32.png`, `icons/icon-48.png`, `icons/icon-128.png`
- Modify: `manifest.json`
- Modify: `tests/unit/manifest-rules.test.mjs`

**Interfaces:**
- Produces: manifest `icons` map `{ "16": "icons/icon-16.png", ... }` and `action.default_icon` with the same four entries.

- [ ] **Step 1: Add failing manifest test**

Assert each icon path exists, is PNG, and has exact pixel dimensions from `manifest.icons`; assert `action.default_icon` equals the same paths; assert no `icon.png` reference is required.

- [ ] **Step 2: Run `npm run test:unit` and verify manifest test fails**

Expected: missing `icons` field and `icons/` files.

- [ ] **Step 3: Generate icons from `icon.png` with Pillow LANCZOS and update manifest**

Resize `icon.png` to 16/32/48/128 into `icons/icon-<size>.png`. Add to `manifest.json`:

```json
"icons": {
  "16": "icons/icon-16.png",
  "32": "icons/icon-32.png",
  "48": "icons/icon-48.png",
  "128": "icons/icon-128.png"
},
"action": {
  "default_popup": "popup/popup.html",
  "default_icon": {
    "16": "icons/icon-16.png",
    "32": "icons/icon-32.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  }
}
```

- [ ] **Step 4: Run unit tests**

Run: `npm run test:unit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add manifest.json icons tests/unit/manifest-rules.test.mjs
git commit -m "Attach project icon to extension manifest"
```

### Task 3: Popup default palette from icon

**Files:**
- Modify: `popup/popup.css`
- Modify: `popup/popup.js`
- Create: `tests/e2e/popup-defaults.spec.mjs`

**Interfaces:**
- Produces: new CSS root tokens and `DEFAULTS.modColor` gradient `#a312f3 → #f94919`; `DEFAULTS.popupUiColor` `#a312f3`; `DEFAULTS.pulseColor` `#f94919`; fallback hexes in `applyPopupTheme` and PCB initial colors use `#a312f3` / `#f94919`.

- [ ] **Step 1: Write E2E assertion skeleton for default popup theme**

With empty storage, open extension popup and assert computed body background `rgb(21, 16, 17)`, root `--accent` `#a312f3`, `--mod-bg` contains `#a312f3` and `#f94919`, `--pulse`/PCB accent orange `#f94919`, and surface variable `--bg-elevated-2` equals `#211a1d`.

- [ ] **Step 2: Run popup E2E and verify it fails**

Expected: old black/gray values.

- [ ] **Step 3: Update `popup/popup.css` root tokens**

Set `--bg: #151011`, `--bg-elevated: rgba(33, 26, 29, 0.85)`, `--bg-elevated-2: #211a1d`, `--text: #f7f1e8`, muted tones to warm grays (`#b8aaa6`, `#8a7a75`, `#62524e`), `--accent: #a312f3`, `--accent-light` purple-light, `--accent-rgb: 163, 18, 243`, and replace hardcoded neutral `#27272a` scrollbar/thumb if present with warm token. Keep destructive red and warning amber.

- [ ] **Step 4: Update `popup/popup.js` defaults and fallbacks**

Change `modColor` default to `defaultColorGradient('#a312f3')` with a `#f94919` gradient? Use explicit gradient: `{ mode:'gradient', solid:'#a312f3', gradientType:'linear', angle:135, stops:[{color:'#a312f3',pos:0},{color:'#f94919',pos:100}], custom:'' }` via XML helper or new `defaultModGradient()`. Change `pulseColor` default to solid `#f94919`, `popupUiColor` default to solid `#a312f3`, update fallback `#8a8f98` in `applyPopupTheme`, `loadSettings` notifications, theme swatches/PCB initial color literals to `#a312f3` / `#f94919`.

- [ ] **Step 5: Run popup E2E + unit tests**

Run: `npm run test:unit && npx playwright test --config tests/e2e/playwright.config.mjs tests/e2e/popup-defaults.spec.mjs`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add popup/popup.css popup/popup.js tests/e2e
git commit -m "Match default popup colors to project icon"
```

### Task 4: Playwright extension harness and core E2E coverage

**Files:**
- Create: `tests/e2e/playwright.config.mjs`
- Create: `tests/e2e/helpers/extension.mjs`
- Create: `tests/e2e/popup.spec.mjs`
- Create: `tests/e2e/builder.spec.mjs`
- Create: `tests/e2e/sandbox.spec.mjs`
- Create: `tests/e2e/background.spec.mjs`
- Create: `tests/e2e/content.spec.mjs`
- Create: `tests/e2e/math-backup-docs.spec.mjs`

**Interfaces:**
- Produces: `launchExtension()` returning persistent context, extension id, service worker; `openExtensionPage(context, id, path)`; `mockSkyengPage(page, path, html)`.
- Uses `executablePath: '/usr/bin/chromium'`, temp profile per worker, args `--disable-extensions-except=<repo>`, `--load-extension=<repo>`, `--no-first-run`.

- [ ] **Step 1: Build harness and smoke test**

Config: testDir `tests/e2e`, workers 1, reporter list, timeout 30s, screenshot on failure. Helper waits for service worker and extracts extension id from URL, removes per-test storage keys via service worker.

- [ ] **Step 2: Popup E2E coverage**

Tests: tabs render (`Вид`, `Расписание`, `Удобство`, `Telegram`, `Попап`, `Ещё`); opening a group reveals fields; toggle `externalLinksNewTab` persists to storage and updates UI; change `popupSize` sets `data-size`; switching tabs persists `lastActiveTab`; reset button clears site color keys and restores defaults (including new popup defaults); export button triggers download JSON.

- [ ] **Step 3: Builder E2E coverage**

Tests: `builder.html` loads both popup/site modes; switching mode updates hint and dots; typing CSS into `#code-css` autosaves to `builderCss`; enabling `#opt-enabled` saves; adding a preset saves `builderPresets`; example selector populates code; parts tab selects part, edits CSS, saves `sitePartsCss`.

- [ ] **Step 4: Sandbox E2E coverage**

Open `sandbox.html` inside extension page iframe/parent test; send `skymod-sandbox-run` with JS writing `root.textContent`, check parent receives log/result; verify `typeof chrome` inside sandbox is `undefined`; verify `skymod-storage-get/set` round-trip through parent. Same for `behavior-sandbox.html` apply/render/sanitize.

- [ ] **Step 5: Background E2E coverage**

Using service worker evaluate: `setTrackerBlocking` API/tracker rules enabled from `chrome.declarativeNetRequest.getEnabledRulesets()` reflects `blockTrackers` storage changes; update check with mocked `fetch` (or seeded `updateInfo`) sets badge text `↑` for newer version and clears for same/dismissed; alarm names exist; `skymod-tg-send` response rejects/validates without token; Telegram tick with mocked fetch sends expected body and records `tgSentLog`.

- [ ] **Step 6: Content script E2E coverage on mocked LК**

Mock `https://avatar.skyeng.ru/student/schedule` route with fixture containing `.page-scroll`, `.dashboard-shell`, `.topbar`, schedule cards (`data-test="student schedule slot"`, `data-test-subject`, `.subject`, `.time`, `[data-test="student schedule slot open"]` with aria-label), `.day-col[data-test-date]`, `.now-marker`, `.now-label`. Seed storage `primaryColor`, `cardColor`, `scheduleSubjectColors`, `nowLineColor`, `customBlocks`, `blue` text. Verify `<style id="skyplus-theme">` exists, root color applied, card/block CSS present, custom block rendered, schedule cache saved; verify safe mode on `/code/test/` does not create theme style; verify external link uses new-tab message path.

- [ ] **Step 7: Math, backup, docs E2E coverage**

Mock `/code/task/123` and `/student/test-preparation/abc`: unified `#skyeng-next-task-btn` appears on task page after init, color setting applies, list page marks/links tasks; backup page lists categories and export triggers download; docs page renders parts/prompts and copy button works; `popup/behavior-sandbox.html` loads.

- [ ] **Step 8: Run full E2E**

Run: `npm run test:e2e`
Expected: all specs PASS.

- [ ] **Step 9: Commit**

```bash
git add tests/e2e package.json package-lock.json
git commit -m "Add Playwright E2E coverage for SkyMod"
```

### Task 5: Load extension into live CDP Chromium and verify

**Files:**
- No repo changes.

- [ ] **Step 1: Restart live CDP Chromium with unpacked extension**

Stop only the `/tmp/opencode/chromium-cdp` process on port 9222, relaunch `/usr/bin/chromium --remote-debugging-port=9222 --user-data-dir=/tmp/opencode/chromium-cdp --load-extension=/home/yabog/SkyMod --disable-extensions-except=/home/yabog/SkyMod --no-first-run --no-default-browser-check about:blank`, verify `/json/version` and extension service worker appear.

- [ ] **Step 2: Reload open ЛК tab and verify content script**

Use Playwright/CDP to navigate or reload `https://avatar.skyeng.ru/student/schedule`; check extension service worker is alive and content script can be injected. Do not alter user's site settings.

- [ ] **Step 3: Run full verification**

Run: `npm test`
Expected: unit and E2E all PASS. Report any environment-only skip explicitly.
