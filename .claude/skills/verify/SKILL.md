---
name: verify
description: Run the EECE-Azhar site locally and drive it in a real browser to verify a change. Use for any change to script.js / portal.js / style.css / index.html.
---

# Verify EECE-Azhar

The site is a vanilla-JS SPA (no build step). Verification = serve it, drive it
in Chrome, observe. There are no tests to run.

## 1. Serve it

```bash
python3 scripts/dev-server.py 8091      # pick a free port; 8080 is the default
```

This mirrors `vercel.json`'s rewrite (any extensionless path → `index.html`), so
clean URLs (`/yearbook`, `/profile/<id>`, `/project/<key>`) and refreshes behave
exactly like production. A plain `python -m http.server` does NOT — it 404s on
those paths and the router never runs.

The page pulls live data from Firebase, so real students/projects render. Give it
**~4s after the first cards appear** before asserting anything: the initial paint
comes from the local fallback/cache, then the Firebase payload lands and
legitimately re-renders the grids (`applyDbPayload` → `_dbVersion++`). Asserting
before that lands produces phantom "the grid was re-rendered!" failures.

## 2. Drive it

Playwright's Python package is installed, but **its browsers are not** — point it
at system Chrome instead of running `playwright install`:

```python
browser = pw.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True)
page.goto("http://localhost:8091/yearbook", wait_until="domcontentloaded")
```

Gotchas that cost real time:

- `wait_until="load"` **hangs** (the background audio element never finishes
  loading). Always use `domcontentloaded` for `goto`, and `wait_until="commit"`
  for `go_back()` / `go_forward()`.
- `locator.click()` auto-scrolls the target into view. When a check involves
  scroll position, click via `page.evaluate("document.querySelectorAll(...)[i].click()")`
  instead, or you'll measure Playwright's own scrolling.
- Don't assert on absolute `window.scrollY` across a card open/close: lazy images
  above the fold decode and Chrome's scroll anchoring shifts it on its own.
  Assert on a card's `getBoundingClientRect().top` — that's what the user sees.

## 3. Flows worth driving (SPA navigation)

Navigation is the fragile part — history entries, overlays, and the profile page
all share one `popstate` handler in `script.js`. After touching any of it, drive:

1. Yearbook → member card → close. Grid DOM must be **untouched** (tag a node with
   a JS property before, check it survives) and the URL back to `/yearbook`.
2. Profile → **Graduation Project tab** → team member card → close. Must stay on
   the GP tab (this regressed once: it reset to About).
3. Projects → project card → member card → close. The project card stays open.
4. …→ member card → "View full profile" → Back, Back, Back. Each Back retraces
   exactly one step and resurrects what was underneath (project card, member card).
5. Refresh on `/profile/<id>` and `/project/<key>` — deep links must rebuild.

The invariant behind all of it: **a Back/Forward replay onto a view that never
changed must not re-render it.** The grids stamp `dataset.dbv = _dbVersion` when
they render; `switchMode` skips the rebuild when the stamp is still current.
Breaking that is what makes closing a card look like a page reload.
