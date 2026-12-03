# Tutorsala design system (MASTER)

Source of truth for colour, type and contrast. Page-specific overrides go in `design-system/pages/<page>.md`.
Adopted 3 Dec 2026 (replaces the green / beige / DM Sans + Instrument Serif theme).

## Palette

| Token | Hex | Use |
|---|---|---|
| Ink `--ink`, `--text` | `#0F172A` | Text, headings, dark sections. Trust, owner audience |
| Sala Teal `--teal` | `#0F8B8D` | Large fills, badges, illustrations, decoration (not small text) |
| Teal, text-safe `--primary` | `#0B7275` | Primary buttons (white text 5.7:1), links, teal text on light backgrounds |
| Teal hover `--primary-hover` | `#095E60` | Hover/pressed for primary |
| Teal soft `--primary-soft` | `#DDF3F2` | Selected states, soft badges |
| Mango `--mango` | `#FF6B2C` | Main call to action only (Book demo, launch offer, WhatsApp) |
| Mango hover `--mango-hover` | `#F2551A` | Hover for Mango buttons |
| On Mango `--on-mango` | `#0F172A` | Text on Mango (Ink, 6.3:1) |
| Mango text-safe `--accent` | `#C2410C` | Orange text or badges on light backgrounds (4.9:1) |
| Mango soft `--accent-soft` | `#FFF1EA` | Soft orange fills |
| Paper `--bg` | `#F8FAFC` | Page background |
| Surface | `#FFFFFF` / `#F1F5F9` | Cards / secondary surfaces |
| Border | `#E2E8F0` | Dividers, inputs |
| Muted text `--text-muted` | `#475569` | Secondary text (7:1 on Paper) |

Status colours (danger red, warning amber, info blue, purple) are semantic and stay as they are.

## Contrast rules (WCAG AA)

- **Never white text on Mango** (2.8:1). Use Ink text on Mango.
- **White text on Sala Teal `#0F8B8D` is 4.1:1**: only for large/bold text (24px+, or 19px bold). Buttons use `#0B7275`.
- Teal or Mango **body-size text** uses the text-safe shades (`#0B7275`, `#C2410C`).

## Typography

- **Sora** (600–800, 500 available) for the logo wordmark and headings: `--font-display`.
- **Inter** (400–700) for everything else: `--font`.
- Sora has no italic. Emphasise in headings with Teal colour, not italics.
- Loaded from Google Fonts in `index.html` and `start-page.html`.

## Buttons

- `.btn-primary`: Teal (`--primary`) with white text. The default action in the app.
- `.btn-cta`: Mango with Ink text. Landing-page calls to action only; at most one per view.
- Start page: `.form__submit` and `.footer-cta__btn` are Mango with Ink text.

## Not yet done

- Dark mode (planned next).
- New logo mark (waiting on the brand-name decision).
