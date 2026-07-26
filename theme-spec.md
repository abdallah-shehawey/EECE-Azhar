# Theme Spec — EECE-Azhar

> Visual direction for the Next.js rewrite. Slots into **Phase 0** of
> `Rewrite-architecture-plan.md` (Tailwind setup) and governs every phase after it.
>
> This document defines tokens and rules, not screens. If a component is not described
> here, build it from these tokens — do not invent a new palette, a new radius, or a
> second accent colour for it.

---

## 0. The brief

A graduation yearbook and project archive for the Electronics & Communication
Engineering department at Al-Azhar University. Bilingual: Arabic content with English
technical vocabulary.

**Direction:** dark-first, flat, engineering-instrument. The visual world is the
schematic and the terminal — hairline rules, reference labels, monospace data,
no ornament. Reference points the owner picked: `shehaweyblog.vercel.app` and
`scholar-phi.vercel.app`, both built on a GitHub-dark foundation.

**Dark is not a toggle.** It is the only theme. Do not build a light mode, do not add a
theme switcher, do not write `dark:` variants. Set `color-scheme: dark` on `:root` so
native controls, scrollbars and form fields match.

### 0.1 What this theme is not

These are the tells that make a site read as machine-generated. Each is banned outright:

- Blue→purple (or any) gradient backgrounds, gradient text, gradient buttons.
- Glassmorphism: `backdrop-filter: blur()` on cards, translucent white surfaces.
- Glow / neon: coloured `box-shadow` used decoratively, `text-shadow` on headings.
- Large border radii. Nothing above 8px except status pills.
- Soft drop shadows to fake elevation. **Elevation is expressed with a 1px border and a
  background-colour step, never with a shadow.**
- Floating blurred colour blobs in the hero.
- Emoji as UI icons.
- Animated backgrounds, particle fields, parallax.
- More than one accent hue.

If a choice is not derived from a token in §1 or a rule in §4, it is wrong.

---

## 1. Colour tokens

Surfaces step upward by lightness. Every step is separated by a border, never a shadow.

| Token | Hex | Use |
|---|---|---|
| `--canvas` | `#010409` | Page background. The darkest layer; nothing sits behind it. |
| `--surface` | `#0D1117` | Cards, panels, nav bar, footer, table rows. |
| `--raised` | `#161B22` | Hover state of a surface, inputs, code blocks, active nav item. |
| `--border` | `#21262D` | Default 1px hairline. Every card, divider, input. |
| `--border-strong` | `#30363D` | Hover borders, focused inputs, emphasised separators. |
| `--text` | `#E6EDF3` | Headings and primary body. Never pure `#FFFFFF`. |
| `--text-muted` | `#8B949E` | Secondary body, descriptions, metadata. |
| `--text-faint` | `#6E7681` | Timestamps, counts, placeholder text, disabled labels. |
| `--accent` | `#58A6FF` | Links, primary buttons, active states, the trace rail. |
| `--accent-hover` | `#79C0FF` | Accent on hover/focus only. |
| `--accent-wash` | `rgba(56,139,253,0.12)` | Accent-tinted fill behind selected chips and primary-ghost buttons. |

**Status colours.** Semantic only — never decorative, never a second brand accent.

| Token | Hex | Meaning |
|---|---|---|
| `--ok` | `#3FB950` | Approved, published, online. |
| `--warn` | `#D29922` | Pending review, awaiting publish. |
| `--danger` | `#F85149` | Rejected, destructive action, validation error. |

**Accent budget.** On any given viewport, `--accent` should appear in at most three
places. If a screen is dotted with blue, the emphasis has stopped meaning anything —
demote everything except the one thing the user should act on next.

---

## 2. Typography

Two families, three roles. Self-host both via `next/font/google` so there is no
render-blocking network call and no layout shift.

| Role | Family | Weights | Notes |
|---|---|---|---|
| **Display** | IBM Plex Mono | 500, 600 | Section headings, page titles, the wordmark. |
| **Body** | IBM Plex Sans Arabic | 400, 500, 600 | All prose, Arabic and Latin. Ships both scripts in one family. |
| **Data** | IBM Plex Mono | 400, 500 | Counts, years, IDs, tags, badges, code, file sizes. |

Using the mono face for headings is the deliberate choice here — it is what gives the
page its instrument-panel character, and it is why no third "display" typeface is
needed. It also means Latin headings sit naturally beside Arabic body text without a
family clash.

**Rules**

- Display headings: `letter-spacing: -0.01em`, weight 600, sentence case. Never
  ALL-CAPS except in eyebrows (§4.6).
- Arabic never renders in a mono face. Any element that could hold Arabic uses the body
  family; monospace is reserved for Latin/numeric data.
- Body line-height `1.65`, headings `1.2`.
- Measure caps at `72ch` for prose.
- Numbers in tables and stat blocks use `font-variant-numeric: tabular-nums`.

**Type scale** (rem, 16px root):

```
display-1  2.5    600   page title
display-2  1.75   600   section heading
display-3  1.25   600   card title
body       1.0    400
body-sm    0.875  400   descriptions, metadata
caption    0.75   500   badges, eyebrows, timestamps
```

Mobile: `display-1` drops to `2.0`, `display-2` to `1.5`. Everything else holds.

---

## 3. Space, radius, borders

- **Spacing:** 4px base unit. Use only multiples of 4. Section vertical rhythm is 96px
  desktop / 56px mobile. Card padding 20px. Gap between cards 16px.
- **Radius:** `6px` for cards, buttons, inputs, images. `999px` for status pills only.
  Nothing else. No `rounded-2xl`, no `rounded-3xl`.
- **Borders:** `1px solid var(--border)` everywhere. This is the primary structural
  device of the whole design — the site should read as a set of clearly bounded regions,
  the way a schematic reads as bounded blocks.
- **Shadows:** none. There is no shadow token. The only permitted `box-shadow` in the
  codebase is the focus ring (§6).
- **Max content width:** `1200px`, `72rem` for reading-heavy pages.

---

## 4. Signature and components

### 4.1 The signature: the trace rail

**Spend the boldness here and nowhere else.** A 1px line in `--accent` that runs along
the left edge of the content column, bending at 90° to meet each section heading, with a
3px filled circle — a *node* — at every bend. It reads as a PCB trace routed down the
page, connecting the sections the way a trace connects components.

Implementation:

- Pure inline SVG or CSS borders. No canvas, no JS.
- Stroke `1px`, colour `--accent` at `0.35` opacity; nodes at full opacity.
- On scroll, the segment belonging to the section currently in view goes to full
  opacity over `200ms`. That is the entire scroll behaviour of the page.
- Below `768px` the rail collapses to a plain 1px left border on each section — the
  bends disappear. Do not shrink the full drawing onto a phone.
- `prefers-reduced-motion: reduce` → the rail renders fully lit and static.

Nothing else on the site glows, animates on scroll, or draws attention to itself.

### 4.2 Cards (student, project, article)

`--surface` background, 1px `--border`, radius 6px, padding 20px.
Hover: background steps to `--raised`, border to `--border-strong`, `150ms ease`.
No lift, no scale, no shadow, no accent glow.

Internal order: photo/thumb → title (display-3) → one line of muted description →
a row of data-face chips (department · year · track).

### 4.3 Buttons

| Variant | Fill | Border | Text |
|---|---|---|---|
| Primary | `--accent-wash` | 1px `--accent` | `--accent` |
| Secondary | `--surface` | 1px `--border` | `--text` |
| Ghost | transparent | none | `--text-muted` |
| Danger | transparent | 1px `--danger` | `--danger` |

Height 36px, padding 0 16px, radius 6px, body-sm weight 500. Hover raises the fill one
step and the border to its `-hover`/`-strong` value. **No solid-filled accent button** —
the outlined-with-wash treatment is what keeps the palette quiet.

### 4.4 Badges and chips

Data face, `caption` size, `--raised` background, 1px `--border`, radius 6px, padding
2px 8px. Used for department, year, track, language (`AR` / `EN`).

Status pills are the one exception to the radius rule: `999px`, tinted with the matching
status colour at 12% and bordered at 40%. `Approved` = `--ok`, `Pending` = `--warn`,
`Rejected` = `--danger`.

### 4.5 Inputs and search

`--raised` background, 1px `--border`, radius 6px, height 36px. Placeholder in
`--text-faint`. Focus: border → `--accent`, plus the focus ring from §6. Search input
carries a leading outline icon in `--text-faint` and a monospace result count on the
trailing edge.

### 4.6 Section eyebrows

Above each major section heading, a small monospace label in `--text-faint`, uppercase,
`0.08em` tracking, prefixed with `//`:

```
// yearbook
// graduation projects
// department
```

This is the one nod to the terminal register in the reference sites. Use it on top-level
sections only — never inside cards, never more than five times on a page. Do not number
them; the sections are not a sequence.

### 4.7 Icons

One outline set, `1.5px` stroke, 16px or 20px, currentColor. Lucide is fine. Never
filled, never coloured independently of their text, never emoji.

### 4.8 Images and photos

Student photos: 6px radius, 1px `--border`. No circular crops, no ring, no gradient
overlay. Every `<img>` needs explicit `width`/`height` and a `--raised` placeholder
block so the grid does not reflow while thumbs stream in.

---

## 5. Motion

Total motion budget for the site:

1. The trace rail's section highlight (§4.1).
2. Hover colour transitions, `150ms ease`, on background/border/text only.
3. Page-level fade-in of content, `200ms`, once, no stagger.

Never animate `transform` on cards. No scroll-triggered reveals beyond the rail. No
count-up numbers. No typewriter effect — it is the single most common tell in
terminal-themed templates.

All of it wrapped in `@media (prefers-reduced-motion: reduce)` → transitions to `0ms`.

---

## 6. Accessibility floor

- Focus ring: `outline: 2px solid var(--accent); outline-offset: 2px`. Visible on every
  interactive element. Never `outline: none` without a replacement.
- `--text-muted` on `--surface` is the contrast floor — do not introduce a dimmer text
  colour on a lighter surface than `--canvas`. `--text-faint` is for non-essential
  metadata only, never for content the user must read.
- Status is never communicated by colour alone: every pill carries its word.
- Full keyboard operability on the filter panel and the admin approval queue.
- Responsive to 360px. Grid: 4 columns ≥1200px, 3 ≥900px, 2 ≥600px, 1 below.

### 6.1 Bilingual and RTL

- Set `dir` per content block, not globally — an Arabic article title inside an
  otherwise-English shell gets `dir="rtl"` on that element.
- Use logical CSS properties throughout: `padding-inline`, `margin-inline-start`,
  `border-inline-end`. No `left`/`right` in layout CSS.
- Latin data chips inside Arabic text get `dir="ltr"` and `unicode-bidi: isolate` so
  years and IDs do not scramble.
- The trace rail mirrors to the right edge under RTL.

---

## 7. Implementation

Tailwind v4. Tokens live in CSS and are exposed to Tailwind via `@theme inline` — one
source of truth, no duplicated palette in a JS config.

`app/globals.css`:

```css
@import "tailwindcss";

:root {
  color-scheme: dark;

  --canvas:        #010409;
  --surface:       #0D1117;
  --raised:        #161B22;
  --border:        #21262D;
  --border-strong: #30363D;

  --text:          #E6EDF3;
  --text-muted:    #8B949E;
  --text-faint:    #6E7681;

  --accent:        #58A6FF;
  --accent-hover:  #79C0FF;
  --accent-wash:   rgb(56 139 253 / 0.12);

  --ok:            #3FB950;
  --warn:          #D29922;
  --danger:        #F85149;

  --radius:        6px;
}

@theme inline {
  --color-canvas:        var(--canvas);
  --color-surface:       var(--surface);
  --color-raised:        var(--raised);
  --color-border:        var(--border);
  --color-border-strong: var(--border-strong);
  --color-text:          var(--text);
  --color-text-muted:    var(--text-muted);
  --color-text-faint:    var(--text-faint);
  --color-accent:        var(--accent);
  --color-accent-hover:  var(--accent-hover);
  --color-ok:            var(--ok);
  --color-warn:          var(--warn);
  --color-danger:        var(--danger);

  --font-sans: var(--font-plex-arabic), system-ui, sans-serif;
  --font-mono: var(--font-plex-mono), ui-monospace, monospace;

  --radius-DEFAULT: var(--radius);
}

body {
  background: var(--canvas);
  color: var(--text);
  font-family: var(--font-sans);
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

`app/layout.tsx` loads both faces with `next/font/google`, exposing
`--font-plex-arabic` and `--font-plex-mono` as CSS variables on `<html>`. Subsets:
`latin` + `arabic` for the sans, `latin` only for the mono.

**Component conventions**

- Primitives live in `components/ui/` — `Card`, `Button`, `Badge`, `StatusPill`,
  `Input`, `SectionHeading`, `TraceRail`. Everything else composes them.
- No arbitrary Tailwind colour values in feature code. `bg-[#1a1a1a]` in a PR is a
  defect; if a shade is missing, add a token here first.
- No inline `style` for colour or spacing.

---

## 8. Copy voice

The theme extends to words. Plain, active, specific, sentence case.

- Buttons say what happens: **Publish project**, not *Submit*. The name survives the
  whole flow — the button that says Publish produces the toast that says Published.
- Errors state what broke and what to do, without apologising: *That file is 8 MB. The
  limit is 5 MB — try a smaller PDF.* Not *Oops! Something went wrong.*
- Empty states are invitations, not moods: *No projects in this year yet. Add the first
  one.*
- Never sell the site to its own users. No "revolutionary", no "seamless", no
  "empowering the next generation of engineers".

---

## 9. Acceptance checklist

**Tokens**

- [ ] No hex literal appears anywhere outside `globals.css`.
- [ ] Grepping the codebase for `gradient`, `backdrop-blur`, `box-shadow` returns only
      the focus ring.
- [ ] No `dark:` variant and no theme-toggle component exists.
- [ ] Only one accent hue is present; status colours appear only on status.

**Type**

- [ ] Both fonts self-hosted through `next/font`; no `<link>` to Google Fonts.
- [ ] No Arabic string renders in a monospace face on any page.
- [ ] Headings match the §2 scale; no ad-hoc `text-[27px]`.

**Layout**

- [ ] No radius above 8px except status pills.
- [ ] Every card is separated from its background by a 1px border, not a shadow.
- [ ] Every spacing value is a multiple of 4.
- [ ] The yearbook grid is usable at 360px wide.

**Signature and motion**

- [ ] The trace rail renders on desktop, collapses to a plain border below 768px, and is
      static under reduced motion.
- [ ] Nothing else on the page animates on scroll.
- [ ] No typewriter or count-up effect exists.

**RTL and a11y**

- [ ] No `left:`/`right:` in layout CSS; logical properties throughout.
- [ ] An Arabic title with an inline year renders in the correct order.
- [ ] Every interactive element shows a visible focus ring on Tab.
- [ ] Every status is legible with colour removed.

**The eye test**

- [ ] Screenshot the home page beside `shehaweyblog.vercel.app`. It should read as the
      same family of design without being a copy of it.
- [ ] Screenshot it beside a generic AI-generated dark landing page. The differences
      should be obvious and nameable.
