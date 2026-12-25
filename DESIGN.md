---
name: Vasukriti Jewels
description: Emerald Darbar, the storefront's jewel room of gilded arches on ivory with emerald rooms for the moments that matter.
colors:
  jade-950: "#061c15"
  jade-900: "#092a20"
  jade-800: "#0e3b2e"
  jade-700: "#174a3b"
  jade-600: "#2c5a4b"
  jade-300: "#9fb5aa"
  jade-200: "#cfdcd3"
  gilt-800: "#6b4e19"
  gilt-700: "#7a5a1f"
  gilt-500: "#c6a15b"
  gilt-300: "#e7cf95"
  gilt-100: "#f4e9cf"
  ivory: "#f7f0e3"
  ivory-deep: "#efe5d2"
  paper: "#fffdf8"
  rule: "#e3d6bc"
  ink: "#1e2621"
  ink-muted: "#5e655f"
  ruby: "#8e2a2a"
typography:
  display:
    fontFamily: "Playfair Display, Times New Roman, serif"
    fontSize: "clamp(2.4rem, 1.6rem + 3.6vw, 4.375rem)"
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "Playfair Display, Times New Roman, serif"
    fontSize: "clamp(2rem, 1.4rem + 2.6vw, 3.25rem)"
    fontWeight: 400
    lineHeight: 1.08
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Playfair Display, Times New Roman, serif"
    fontSize: "clamp(1.875rem, 1.35rem + 2.2vw, 2.875rem)"
    fontWeight: 400
    lineHeight: 1.12
    letterSpacing: "-0.01em"
  price:
    fontFamily: "Playfair Display, Times New Roman, serif"
    fontWeight: 600
    fontFeature: "tnum, lnum"
  body:
    fontFamily: "Lato, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.75
  label:
    fontFamily: "Cinzel, Times New Roman, serif"
    fontSize: "0.75rem"
    fontWeight: 400
    letterSpacing: "0.16em"
  button:
    fontFamily: "Cinzel, Times New Roman, serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    letterSpacing: "0.2em"
rounded:
  none: "0px"
  arch: "999px 999px 0 0"
  round: "9999px"
spacing:
  frame-inset: "16px"
  frame-inset-hover: "22px"
  arch-mat: "6px"
  card-pad: "10px"
  page-gutter-phone: "16px"
  page-gutter-desk: "64px"
  container: "1440px"
components:
  button-gilt:
    backgroundColor: "{colors.gilt-500}"
    textColor: "{colors.jade-900}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0.85rem 2rem"
    height: "48px"
  button-gilt-hover:
    backgroundColor: "{colors.gilt-300}"
  button-jade:
    backgroundColor: "{colors.jade-800}"
    textColor: "{colors.ivory}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0.85rem 2rem"
    height: "48px"
  button-jade-hover:
    backgroundColor: "{colors.jade-700}"
  button-line:
    backgroundColor: "transparent"
    textColor: "{colors.jade-800}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0.85rem 2rem"
    height: "48px"
  button-line-hover:
    backgroundColor: "{colors.jade-800}"
    textColor: "{colors.ivory}"
  button-line-gilt:
    backgroundColor: "transparent"
    textColor: "{colors.gilt-300}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0.85rem 2rem"
    height: "48px"
  button-line-gilt-hover:
    backgroundColor: "{colors.gilt-500}"
    textColor: "{colors.jade-900}"
  button-sm:
    padding: "0.55rem 1.2rem"
    height: "40px"
  field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "0.75rem 0.9rem"
    height: "48px"
  label:
    textColor: "{colors.jade-800}"
    typography: "{typography.label}"
  panel:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.none}"
  jade-room:
    backgroundColor: "{colors.jade-800}"
    textColor: "{colors.ivory}"
  product-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "{spacing.card-pad}"
  arch-image:
    backgroundColor: "{colors.ivory-deep}"
    rounded: "{rounded.arch}"
  medallion:
    rounded: "{rounded.round}"
    padding: "{spacing.arch-mat}"
  icon-button:
    backgroundColor: "{colors.ivory}"
    textColor: "{colors.jade-800}"
    rounded: "{rounded.round}"
    size: "36px"
---

# Design System: Vasukriti Jewels

## Overview

**Creative North Star: "The Darbar Jewel Room"**

The storefront is a jewel room, not a fashion grid. Every piece is shown inside a gilded mehrab arch on a warm ivory page, and the moments that matter (the hero, the testimonials, the footer, the promo bar) are deep emerald rooms framed by a fine gold hairline. Gold is the jeweller's thread: it draws lines, outlines arches, sets small diamond ornaments and fills exactly one kind of button. It is never a fill colour for surfaces and never small text on ivory.

The density is calm and gallery-like: square paper cards on ivory, generous section spacing, centred headings with a hairline-diamond-hairline ornament under them, and type in three voices (Playfair Display for anything spoken, Cinzel tracked capitals for anything that is a sign, Lato for reading). Motion is slow and settling, on one easing curve; it never blocks browsing, and all of it stops for a visitor who asks for reduced motion.

The whole world lives under one scope, the `.sf` wrapper set on every customer-facing page. The admin panel is the same house in working clothes: it has its own scope (`.adm`) and stylesheet, described under "Admin panel" at the end, and nothing in the storefront sections applies to it.

**Key Characteristics:**
- Ivory page, emerald rooms, gold only as line, ornament and the one solid CTA on emerald.
- Square corners everywhere except arches (rounded tops) and round medallions and icon buttons.
- Three typefaces with fixed jobs: Playfair (headings, prices, wordmark), Cinzel (tracked capitals for navigation, labels, buttons), Lato (body).
- Product photographs are shown unaltered inside arches; the 3D stage reframes the same photos, it never replaces them.
- One easing curve (`cubic-bezier(0.16, 1, 0.3, 1)`), and reduced motion turns every movement off.

## Colors

A three-material palette: emerald stone, ivory paper and gold thread, with one ruby for errors.

### Primary
- **Darbar Emerald** (jade-800): the house colour. Emerald rooms (hero panel, testimonials, footer), primary buttons on ivory, section and page titles, prices, labels, focus rings and the text caret.
- **Night Emerald** (jade-900): the deepest room tone, used as the page background behind the storefront (`html`), the promo bar and text on gold buttons. jade-950 is the selection and shadow tint (as `rgb(6 28 21 / a)`).
- **Lit Emerald** (jade-700): hover state of emerald buttons and the skeleton block of the hero title while it loads. jade-600 is a supporting step in the ramp.
- **Mist Jade** (jade-200, jade-300): body and secondary text on emerald rooms (the hero description is jade-200).

### Secondary
- **Darbar Gold** (gilt-500): hairlines, arch and medallion outlines, the diamond ornament, the inset frame on emerald rooms (at 50% alpha), the gold border of toasts and of the phone bottom bar, the slider thumb, the bullet diamonds in prose, and the solid CTA on emerald. On emerald it is also the colour of small Cinzel group labels.
- **Pale Gilt** (gilt-300): text and outlines on emerald: the italic second clause of the hero title, the outline-gold button's text, links on emerald, the "NEW" badge text, the emerald-side wordmark, and the hover fill of the gold button.
- **Antique Gilt** (gilt-700): every small gold-coloured text on ivory (group labels, the JEWELS line of the wordmark, the placeholder "Vasukriti" in an empty image), at 5.6:1 on ivory. It is also the arch outline colour when a product card is hovered. gilt-800 and gilt-100 complete the ramp.

### Tertiary
- **Ruby** (ruby): errors only: invalid field borders and destructive buttons.

### Neutral
- **Ivory** (ivory): the page.
- **Deep Ivory** (ivory-deep): the empty image well behind photographs and the base of the skeleton sheen.
- **Paper** (paper): raised surfaces on ivory: product cards, panels, fields, menus, dialogs, toasts.
- **Rule** (rule): every border and divider on ivory (cards, panels, fields, the header's hairlines, slider track). Fields darken their border to `#cdbb97` on hover.
- **Ink** (ink): body text on ivory and paper.
- **Muted Ink** (ink-muted): secondary text such as "incl. GST", struck-through prices, "Out of stock". Placeholders use `#6b716c`.

### Named Rules
**The Gold Thread Rule.** Gold (gilt-500) is line, outline, ornament or the one solid CTA on an emerald room. It is never a surface fill, never a solid button on ivory, and never small text on ivory; small gold text on ivory is gilt-700.

**The Emerald Action Rule.** On ivory, the primary action is solid emerald (jade-800 with ivory text); the secondary action is an emerald outline. The gold solid button exists only on emerald.

**The Two Grounds Rule.** Every element knows which ground it sits on. Anything inside an emerald room carries the `on-jade` context, which turns labels to gilt-500, titles to ivory, links to gilt-300 and focus rings to gilt-300.

## Typography

**Display Font:** Playfair Display, weights 400 to 600 and a 400 italic (with a metric-matched Times New Roman fallback)
**Body Font:** Lato 400 only (with system-ui)
**Label Font:** Cinzel 400 to 500, tracked capitals (with a metric-matched Times New Roman fallback)

**Character:** a high-contrast serif that speaks, a lapidary capital that signs, and a quiet humanist sans that reads. Together they read as an engraved jeweller's card rather than a fashion magazine.

All three are self-hosted Latin subsets with `font-display: swap` and none is preloaded (preloads competed with the CSS and the first image on a phone). The rupee sign is outside the subsets, so every stack falls through to a 1 KB file of Playfair's ₹; Lato Bold is not shipped, so prices use Playfair 600 and the rare bold word uses Lato's synthesised weight. Numbers are lining everywhere and tabular in prices and tables.

### Hierarchy
- **Display** (Playfair 400, fluid 2.4rem to 4.375rem, line-height 1.05): the hero title only, ivory on emerald. A title with a comma splits there: the first clause roman, the second on its own line in italic gilt-300.
- **Headline** (Playfair 400, fluid 2rem to 3.25rem, 1.08): the page title of every inner page (shop, product, cart, account, policies).
- **Title** (Playfair 400, fluid 1.875rem to 2.875rem, 1.12): section headings, centred, with the ornament beneath. Ivory on emerald.
- **Price** (Playfair 600, tabular lining numerals): every price, in jade-800, followed by a small muted "incl. GST".
- **Body** (Lato 400, 1rem, 1.75): reading text, capped at 68ch in long-form prose. Prose subheads are Playfair 400 at 1.5rem and 500 at 1.2rem.
- **Label** (Cinzel 400, 0.75rem, 0.16em, uppercase): field labels and shadcn labels in jade-800. Group headings of lists (footer columns, mega-menu groups, filter groups, search result groups) and small data labels use the same face at 0.75rem and 0.22em in gilt-700 (gilt-500 on emerald).
- **Button and nav capitals** (Cinzel 500, 0.8125rem, 0.2em, uppercase): buttons, the navigation row, the promo bar and text links (text links at 0.75rem). No storefront text is smaller than 12px (0.75rem) except the JEWELS line of the wordmark, which is a logotype. The storefront's root size is 16px on every screen (the admin panel keeps 14px on a phone).

### Named Rules
**The Three Voices Rule.** Playfair for what the shop says (headings, product names, prices, quotes, the wordmark), Cinzel for what is a sign (navigation, labels, buttons, badges), Lato for what is read. Never set a paragraph in Cinzel or a button in Lato.

**The Italic Clause Rule.** Italic Playfair is the accent: the second clause of the hero title in gilt-300 and testimonial quotes. It is not used for emphasis in body text.

## Layout

The page is a 1440px container with 16px gutters on a phone, 24px from 640px and 64px from 1024px. Headers and section headings are centred; the desktop header is a three-column grid (search field left, the wordmark centred with JEWELS under it, account, wishlist and bag right) over a Cinzel navigation row set between two rule hairlines. On a phone the header is a 60px sticky bar (menu, wordmark, search and bag) on 95% ivory with a light blur, and a 64px bottom bar (home, shop, account) sits on the same translucent ivory with a gold top hairline, clear of the safe area and hidden on checkout. On a product page and the bag an action bar of the same height and material takes its place (see "Phone action bars"). The promo bar is one line on a phone: its lines sit in a snap strip that moves on every 6 seconds (never with reduced motion) instead of wrapping to three lines.

Emerald rooms come in two kinds. A framed panel (the hero, the thank-you card, the auth card's side panel, the occasion tiles) is inset from the viewport edge (the hero 10px on a phone, 64px on a desktop) and carries an inset gold hairline frame 16px inside its edge. A band (the testimonials, the footer, the promo bar, the phone menu's header) runs the full width with no frame. The hero is a two-column room on a desktop (copy left, the arch triptych right, the centre arch taller and in front) and stacks on a phone with the arches above centred copy and a full-width gold CTA.

Product grids run four across on a desktop and two across on a phone. On a phone an odd last card sits centred under the pair at the width of one column, so a row of three reads as chosen. Sections are separated by generous vertical space (about 80px to 96px); emerald rooms pad 80px top and bottom, 90px on a desktop.

Breakpoints are Tailwind's (640, 768, 1024); 1024 is where the desktop header, two-column hero and four-across grids arrive.

## Elevation & Depth

Flat by default. Depth comes from material (paper on ivory, ivory on emerald), hairline frames and the arch mat, not from shadow. Shadows exist only as soft, low, emerald-tinted ambient glows with large negative spread, under things that float (menus, dropdowns, the wishlist button over a photograph) or as a response to hover on buttons and medallions. There are no hard or offset shadows and no grey shadows.

### Shadow Vocabulary
- **Floating panel** (`box-shadow: 0 18px 40px -24px rgb(6 28 21 / 0.45)`): select menus, the account dropdown and other floating panels.
- **Gold button hover** (`box-shadow: 0 10px 24px -14px rgb(6 28 21 / 0.7)`): the gold button lifting on emerald.
- **Emerald button hover** (`box-shadow: 0 12px 26px -16px rgb(6 28 21 / 0.8)`).
- **Medallion hover** (`box-shadow: 0 18px 30px -22px rgb(6 28 21 / 0.55)`): a category medallion turning to the light.
- **Icon on photo** (`box-shadow: 0 6px 14px -8px rgb(6 28 21 / 0.6)`): the round wishlist button sitting on a product photograph.

Overlays behind sheets and dialogs are emerald at 55% with a 2px blur.

### Named Rules
**The Lit-From-Within Rule.** A surface rises by material and hairline, not shadow. A shadow appears only under something that floats or as an answer to the pointer, always tinted emerald, always soft.

## Shapes

Square is the house corner: buttons, fields, cards, panels, menus, dialogs, toasts, badges, slider tracks are all 0px. Two shapes are exceptions and carry the whole world's character:

- **The mehrab arch** (fully rounded top, square base: 999px 999px 0 0): every product photograph, the hero triptych, and the brand-story image. An arch may sit inside an arch frame, a 1px gilt-500 outline with a 6px mat of ground colour between outline and photo.
- **The round** (9999px): category medallions (a photo in a circle inside a 1px gold ring with a 6px mat), icon buttons (the wishlist heart, sheet and dialog close buttons, carousel arrows).

The diamond (an 8px square turned 45 degrees) is the ornament: centred between two 70px gold hairlines under every section title, as list bullets in prose (6px), as the slider thumb (16px, gold with an emerald edge) and as hero slide markers.

## Components

### Buttons
Tracked Cinzel capitals in a square box: engraved, quiet and confident.
- **Shape:** square (0px), 48px minimum height, 0.85rem by 2rem padding; the small size is 44px with 0.55rem by 1.2rem padding and 0.75rem text. Every control is at least 44 by 44px on a touch screen: small text links and breadcrumbs grow their target with padding cancelled by a negative margin (`.sf-hit`; a text link grows upwards only, keeping its underline), footer links become 44px rows, and the price slider's diamond keeps its size inside a 44px target.
- **Emerald (primary on ivory):** jade-800 fill, ivory text; hover to jade-700 with a soft emerald glow.
- **Emerald outline (secondary on ivory):** 1px jade-800 border and text; hover fills emerald with ivory text.
- **Gold (primary on emerald only):** gilt-500 fill, jade-900 text; hover to gilt-300 with a soft glow.
- **Gold outline (secondary on emerald):** 1px gilt-500 border, gilt-300 text; hover fills gold.
- **States:** colour and border transitions at 200ms on the house curve; pressing moves the button down 1px; disabled is 45% opacity with a not-allowed cursor. shadcn buttons inside the storefront are restyled to the same square Cinzel look (primary to emerald, outline to emerald outline, destructive to ruby).

### Text Links
- **Style:** Cinzel capitals at 0.75rem, 0.2em tracking, jade-800, with a full-width 1px gold underline drawn as a background. On hover the underline shortens to 40% and the text lightens to jade-700. On emerald the text is gilt-300. "Add to bag" on product cards is this link.

### Cards / Containers
- **Product card:** a paper card with a 1px rule border and square corners, 10px padding (14px from 640px), everything centred: the photograph in an arch (4:5) on deep ivory, the name in Playfair, the price in Playfair 600 with muted "incl. GST", then the "Add to bag" link pinned to the foot. A "NEW" badge is a small emerald rectangle with gilt-300 Cinzel text centred near the top of the arch; the wishlist heart is a 44px round ivory button at the top right.
- **Panel:** paper with a 1px rule border, square; used for menus, account boxes, summaries and auth cards. shadcn cards inside the storefront take the same look with Playfair titles.
- **Emerald room:** jade-800 with ivory text and the `on-jade` context; inset panels and tiles carry the inset gold frame, full-width bands do not.
- **Shadow strategy:** none at rest (see Elevation & Depth).

### Inputs / Fields
- **Style:** paper fill, 1px rule border, square, 48px minimum height (shadcn inputs 46px), 1rem text in ink, placeholder `#6b716c`.
- **Hover:** border to `#cdbb97`.
- **Focus:** border to jade-800 with a 3px emerald halo at 12% (`0 0 0 3px rgb(14 59 46 / 0.12)`).
- **Error / Disabled:** invalid fields take a ruby border; disabled is 55% opacity.
- **Label:** Cinzel capitals at 0.75rem, 0.16em, jade-800, 0.4rem above the field.
- **Select menus and sliders:** select menus are square paper panels with the floating shadow and ivory-highlighted items; sliders are a 2px rule track, an emerald range and a gold diamond thumb.

### Navigation
- **Desktop:** the wordmark centred in Playfair (2.5rem) over JEWELS in Cinzel tracked 0.5em in gilt-700; a Cinzel capital navigation row between rule hairlines; a mega menu of paper panels whose groups are headed by gilt-700 Cinzel group labels over a rule hairline.
- **Phone:** sticky translucent ivory bar, a slide-in menu sheet with the same group labels, and the bottom bar of three thin-stroke icons with labels.
- **Footer:** an emerald room with the ivory-tone wordmark, gilt-500 column labels and jade-200 links.
- **Icons:** Lucide line icons at a 1.4 stroke width, in jade-800 on ivory.

### Toasts and Overlays
Toasts are square paper boxes with a 1px gold border, jade-900 text, a Playfair 500 title and muted description. Sheet and dialog overlays are emerald at 55% with a 2px blur; their close button is a 40px round target with a thin 20px cross.

### Added to your bag
The answer to every Add to bag: a paper panel with a gold border and the floating shadow, the piece in a small arch, "Added to your bag" in Playfair with a check, the quantity and price, the bag's pieces and subtotal, the distance to free shipping in gilt-700, and two small buttons (emerald outline "View bag", which opens the drawer, and emerald "Checkout"). It never takes focus or dims the page and stays until closed, Escape, the bag opened or a page change. On a phone it sits above the bottom bar; on a desktop at the right under the header's icons. It rises 12px into place (320ms), still with reduced motion.

### Phone action bars
Below 1024px the product page and the bag replace the bottom bar with an action bar: 64px, translucent ivory with a gold top hairline, the price (or total) in Playfair 600 with a muted line under it at the left, and one emerald button at the right, not full width. The page's own button for the same action is hidden at those widths, so there is one button and it is always within the thumb's reach.

### Checkout start (signed out)
Two square panels under "How would you like to check out?": the guest panel first (left on a desktop, on top on a phone) with the solid emerald "Continue as guest", a muted line saying no account is needed, and two thin-stroke reassurance lines; then "Shopped with us before?" with the emerald outline "Sign in", Google's button when it is set up, and a quiet "Create an account" link. Forcing an account is one of the most common reasons checkouts are abandoned (Baymard), so the guest action is never second.

### Private order link (guest thank-you)
Inside the thank-you emerald room: a gold-hairline box with the gilt-500 Cinzel label "Your private order link", one jade-200 line on keeping it private, the link in a small monospace box that wraps, and two buttons (gold "View your order", gold outline "Copy link"). Below the room, on ivory, a square panel offers "Create an account to track orders faster" (name and email filled in, password twice, Google when set up), and confirms in place once made.

### Photo viewer
Full screen on jade-950 (a portal outside the page): the photo fits the screen with object-contain, the product name in Playfair at the top left with the count and a 44px round gold-outline Close, and round gold-outline buttons (previous, zoom out, zoom in, next) at the foot with a one-line hint in jade-200. The page behind does not scroll. Click, wheel, double-tap and pinch zoom up to 4x around the pointer; drag pans within the photo; swipe changes photo.

### Phone field
A field split by a hairline: the country button (ISO code in muted Cinzel, the calling code, a chevron) and the number. The country list is a paper panel with a search field (a combobox) over a listbox of countries, India and the usual diaspora countries first. A muted line under the field says why the number is asked for.

### Section Heading (signature)
A centred Playfair title with the gold hairline-diamond-hairline ornament 16px beneath it. It may align left inside a two-column section (the brand story). It carries no label above the title.

### Arch Stage (signature)
The hero triptych: three arched photographs (side arches 200 by 330 of a 610 by 520 stage, the centre 250 by 460, taller and in front), each in a gold arch frame. On a desktop pointer the stage leans towards the pointer (up to 10 degrees around the vertical axis, 6 around the horizontal) with CSS perspective. On a capable device, after the first sign of visitor attention (pointer over the hero, a touch or a scroll), while the hero is on screen and the browser is idle, a WebGL stage loads and sets the same photographs in gilded 3D arches (gold metal at metalness 1, roughness 0.28, emerald backs). The photographs are drawn unaltered (no tone mapping), the stage fades in over them only once drawn, and if anything fails the photographs simply stay. It never loads with reduced motion, data saver, fewer than 4 cores or less than 4 GB of memory, or without WebGL. three.js marks the page with `window.__THREE__` when it loads, and the end-to-end tests rely on that marker to prove the stage stayed unloaded.

### Motion
One curve, `cubic-bezier(0.16, 1, 0.3, 1)`, for everything that settles.
- **Hero entrance:** the arches rise 36px and unveil their tops in turn (1100ms, centre first, sides at 120ms and 220ms); they start visible so the hero photograph is the largest paint from the first frame. The copy rises 14px in sequence (900ms, 90ms apart).
- **Scroll reveal:** sections and grid items rise 28px as they enter, driven by the scroll position itself (no script), staggered 6% per item; arches unveil from the top. Browsers without scroll-driven animation, and anything on screen at load, show content at rest.
- **Page change:** a page reached by navigation inside the shop settles in (520ms, a 14px rise and a clearing 2px blur); the first page of a visit is painted without animation.
- **Hover (pointer devices only):** a card's photograph scales to 1.05 (900ms) while its arch frame lifts 4px and darkens to gilt-700; a medallion lifts 6px and turns -4 degrees; an occasion tile's photograph scales to 1.06 and its inset frame widens from 16px to 22px.
- **Overlays (bag drawer, phone menu, search):** open in 250ms and close in 200ms (side panels slide, the search dialog fades and zooms from 95%), transform and opacity only. They answer the tap in the next frame: their code is fetched once the page is idle (not with Data Saver) and when the pointer or focus reaches their button, and a tap that comes before it gets a shell of the overlay (the same frame, skeleton rows) that the real one replaces in place, carrying on the opening motion. Opened from the keyboard, an overlay waits for its code instead (fetching starts when its button takes focus), so focus goes straight into the real one. The bag's items are drawn with the panel; only a removal animates.
- **Skeletons:** a warm sheen across deep ivory, never a grey block.
- **Reduced motion:** every movement stops: the CSS above sits behind `prefers-reduced-motion: no-preference`, Framer Motion's global `skipAnimations` follows the media query live, the pointer lean is not attached, and the 3D stage never loads.

## Do's and Don'ts

### Do:
- **Do** wrap every customer-facing page in the `.sf` scope, and keep admin pages in their own `.adm` scope (see "Admin panel").
- **Do** use gilt-500 for hairlines, arch and medallion outlines, diamond ornaments and the solid CTA on emerald; use gilt-700 for any small gold-coloured text on ivory.
- **Do** make the primary action on ivory solid emerald (jade-800, ivory text), with an emerald outline for the secondary.
- **Do** put every product photograph in an arch (999px 999px 0 0), shown unaltered, on deep ivory while it loads.
- **Do** keep corners square on buttons, fields, cards, panels, menus, toasts and badges; round only medallions and icon buttons.
- **Do** mark emerald rooms with the `on-jade` context so labels, titles, links and focus rings switch to their emerald-ground colours.
- **Do** follow every price with "incl. GST" in muted ink, and set prices in Playfair 600 with tabular lining numerals.
- **Do** give every movement a reduced-motion off switch, and gate the 3D stage on capability and visitor attention.
- **Do** centre an odd last product card under the pair on a phone.

### Don't:
- **Don't** fill a surface or a button on ivory with gold, or set small text in gilt-500 on ivory (it falls to about 2:1).
- **Don't** round the corners of buttons, fields, cards or panels.
- **Don't** use hard, offset or grey shadows; a shadow is soft, emerald-tinted and only under something that floats or as a hover answer.
- **Don't** set paragraphs in Cinzel or buttons and navigation in Lato or Playfair.
- **Don't** preload the storefront faces or add font files (such as Lato Bold) without measuring the phone's first paint.
- **Don't** let the 3D stage load with the page, replace or recolour the photographs, or block browsing or checkout.
- **Don't** put the inset gold frame on a full-width emerald band; the frame belongs to inset panels and tiles.
- **Don't** put a label above a section or hero title; the ornament under the title is the section's mark.

## Admin panel

**North Star: "The Counting House"**: the back room of the same jewel house, built for the owner's daily work on a laptop and still usable on a phone. It is an Operate surface: scanability, consistency and familiar admin patterns come first, and the house shows in precise details (the emerald sidebar, the gold diamond on the active item, Playfair page titles, square corners, warm paper). Everything lives in `frontend/src/app/admin/admin.css`, loaded only by the admin layout, scoped to `.adm` (and `body:has(.adm)` for portalled dialogs, menus and toasts), so no storefront page downloads or is touched by it. The shared shadcn variables (`--primary`, `--border`, `--radius` and so on) are redefined there as real colours, so every primitive in the admin takes the house palette.

### Tokens
- **Ground** `#f6f2e9` (the work surface, a paler ivory than the storefront's for long sessions), **Panel** `#fffdf8` (paper), **Sunken** `#f1ebdf` (table headers, inset rows), **Hover** `#faf6ec` (row hover), **Line** `#e6dcc8` (dividers and panel borders).
- **Field border** `#958b77`: 3.3:1 on paper, so every input, select and checkbox edge meets WCAG's 3:1 for controls; hover `#6f6757`, focus jade-800 with a 3px jade halo, invalid ruby.
- **Ink** `#1e2621` and **Muted** `#5a615b` (5.7:1 on ground). Primary action jade-800 with ivory text (hover jade-700); destructive ruby `#8e2a2a` (hover `#a33434`). Gold is never a fill or a text colour on paper: it appears only on the emerald sidebar and as outlines (state icons, the avatar ring).
- **Night emerald** jade-900 for the sidebar and the phone top bar; its links jade-200, its group labels jade-300 Cinzel at 0.625rem, the active item jade-800 with ivory bold text, a gilt-500 icon and the 7px gold diamond at its right end.

### Type
One reading face: **Lato** 400 and 700 (the admin has its own family, `app/admin/fonts.ts`, with a real Bold that the storefront does not ship; ₹ comes from the 1 KB sans rupee file). **Playfair Display** 400 only for page titles (1.625rem, 2rem from 1024px) and dialog titles, in jade-800. **Cinzel** only for the sidebar's group labels and the "Back office" line under the wordmark. Body 0.9375rem; table text 0.875rem; table headers 0.75rem bold uppercase with 0.04em tracking in muted ink; tabular lining numerals in every table, total and KPI.

### Layout
A 248px emerald sidebar from 1024px (grouped: Overview, Catalogue, Sales, Shop), a drawer from a 56px emerald top bar below it. The content column is at most 1440px with 16/24/40px gutters. Every page opens with the same header: Playfair title, one-line description in muted ink, primary action on the right (full width on a phone), and a back link above the title on detail and edit pages.

### Components (`frontend/src/components/admin/`)
- **kit.tsx**: PageHeader, Panel (paper, 1px line, a head row with title and actions), FilterBar and SearchField, StatusChip and its order, payment, stock and active variants, EmptyState, ErrorState (with Try again), SkeletonLines and PageSkeleton, Pagination, FormSection, Field and SaveBar, and the INR and date formatters.
- **data-table.tsx**: the list. From 768px a table in a scroll box with a sticky header, row hover, right-aligned numbers and amounts; below 768px each row becomes a record card (the primary column as its heading, the rest as label and value lines, the actions at its foot), so a phone never scrolls sideways. Loading shows skeleton rows, a failure an error with a retry, an empty list a sentence that says what to do next.
- **Status chips**: a label, a 6px dot and a tinted fill, never colour alone: success green (`#1d5a34` on `#e3efe6`), info blue, progress violet, warning (`#6b4e19` on `#f7ecd2`, with a diamond instead of a dot), danger ruby (with a bar instead of a dot), neutral grey; every pair is at least 6.5:1. Orders map pending to warning, confirmed and processing to info, shipped to progress, delivered to success, cancelled to danger; stock is "In stock: n", "Low: n" (5 or fewer) or "Out of stock".
- **KPI ledger**: the dashboard's four figures in one bordered strip divided by hairlines (two across on a phone), not four floating cards; growth shows an arrow and the word for screen readers, not colour alone.
- **Forms**: titled sections (title and help beside the fields from 1024px, above them on a phone), labels in Lato bold with a ruby asterisk for required, help and inline errors under each field (`aria-invalid`, focus moves to the first error), and a sticky save bar at the foot of long forms (product, coupon, settings, every CMS editor).
- **confirm.tsx**: every destructive action asks in an in-page dialog (`useConfirm`) that names the action on its button, starts focus on Cancel and closes on Escape; there is no `window.confirm` or `alert` in the admin.
- **Toasts**: sonner only (the root layout's Toaster), paper with a line border; errors carry a ruby edge and icon.
- **ImageUpload**: a dashed drop zone; photos are resized in the browser (long edge 2000px, quality 0.85) and sent one at a time, each with a progress bar, a timeout, and on failure its reason with Retry and Remove; uploaded images show as square tiles with the main image marked, a description field and "Make main".

### Motion
150ms colour and border transitions on the house curve, a 1px press on buttons, a skeleton sheen; no entrances, no 3D, and everything off under `prefers-reduced-motion`.

### Admin do's and don'ts
- **Do** use the kit for every new admin screen: the same header, panel, list, chips and save bar everywhere.
- **Do** right-align amounts and counts, and format money with `formatINR` (prices include GST).
- **Do** give every list its loading, empty and error states, and every destructive action an in-page confirmation.
- **Don't** set data, labels or buttons in Playfair or Cinzel, or put gold text on paper.
- **Don't** add hard-coded Tailwind greys, ambers or reds, gradients or emoji to admin pages; use the tokens above.
- **Don't** import admin code or `admin.css` from a storefront component.
