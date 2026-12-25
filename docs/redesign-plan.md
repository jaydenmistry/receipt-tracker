# UI redesign plan

A plan, not a build. Drawn from two design skills: Emil Kowalski's **apple-design** (Apple's WWDC interface and motion principles, for the web) and **UI/UX Pro Max** (its
priority rules and pre-delivery checklist). Written against the app as deployed in December 2026, from phone (390 px) and desktop (1280 px) screenshots in light and dark.

The aim is the same "clean and calm" app, made to feel like a native iPhone app: things respond the instant they're touched, move continuously, come from where they were
triggered, and never block you. Nothing here changes what the app does.

## What already works (keep it)

- **Structure.** Large titles, grouped white cards on a soft gray background, a five-slot tab bar with a central camera button, a sidebar on desktop. It reads as iOS already.
- **Type.** SF Pro everywhere, tabular figures for money, tight large titles.
- **Colour discipline.** One accent (teal), category colours only on category icons, status shown with icon and text and never colour alone.
- **Dark mode** follows the system and looks good on desktop.
- **Accessibility basics.** Labelled icon buttons, 44 px controls, focus rings on inputs, a reduced-motion rule, `aria-current` on navigation, safe-area padding under the tab
  bar.

## What's wrong now

Ordered by how much it hurts day-to-day use.

1. **The receipt screen is a form, always.** Every field and every line item is an editable input from the moment it opens. Reading a receipt means reading input boxes, and
   the floating "Save changes" bar sits on top of the Date and Total fields. (apple-design §16 Simplicity: show the common path first; UI/UX Pro Max `fixed-element-offset`,
   `progressive-disclosure`.)
2. **No motion at all.** Pages swap instantly; menus, editors and confirmations appear in place with no origin; buttons give no pressed feedback beyond a colour change.
   Nothing feels physical. (apple-design §1 Response, §3 Interruptibility, §7 Spatial consistency.)
3. **"Where am I?" on Home.** Home opens with a back chevron and "December 2026", which reads as a back button, not a month switcher. There's no "Home" title.
   (apple-design §16 Wayfinding; UI/UX Pro Max `nav-state-active`.)
4. **Heavy chrome.** The tab bar is 90% white with a light blur and a hard top border, so it reads as a solid strip; headers don't float at all. The camera button sits
   half outside the bar with no label. Buttons and links show the browser's default focus outline rather than one consistent ring. (apple-design §12 Materials, scroll edge
   effects; UI/UX Pro Max `focus-states`.)
5. **Edits happen in place, not in sheets.** Category and budget editors, filters and "more" menus expand inline and push the page around. On a phone these belong in bottom
   sheets that come from the button you tapped and can be swiped away.
6. **Empty thumbnails.** Receipts without a photo (emailed ones, seeded data) show a blank gray square in the list.
7. **Category red vs error red.** "Gas & fuel" and a few others use the same reds as errors and "over budget" text.
8. **Filters are three native selects.** Fine on desktop; on a phone they're small, heavy, and don't show what's active at a glance.

## Design direction

### Foundations

- **Type scale with size-specific tracking** (apple-design §15). Large title 34/1.1 at -0.022em, title 22/1.2 at -0.015em, headline 17/1.3 semibold, body 17/1.45 at 0,
  callout 15, footnote 13 at +0.005em, caption 12. Body stays 16–17 px on phones (iOS won't zoom inputs). Sizes in `rem` so a larger system text size scales the layout.
- **Accent: calm blue** (replaces teal). Pick the exact blue in round 1 with UI/UX Pro Max's design-system search. It needs 4.5:1 for text on white and on the dark
  surface, and white text on it. Category colours that land too close to it (the preset's blues) shift to a neighbouring hue, so the accent always reads as "tappable".
- **Semantic tokens only.** Keep `bg / surface / ink / accent`. Add `status-good / warn / bad` in their own hues and move category colours off the status reds
  (Gas & fuel → amber-orange, for example). Check every text/background pair at 4.5:1 and every meaningful icon at 3:1, light and dark (UI/UX Pro Max §1, §6).
- **Elevation scale** with three levels: card, floating (tab bar, sticky save), sheet. Bigger surfaces get the softer, deeper shadow (apple-design §12). No ad-hoc shadows.
- **Spacing** on a 4 px grid with section tiers of 16 / 24 / 32. **Radii:** 12 for controls, 20 for cards, 28 for sheet tops.

### Materials

- **Tab bar and sticky headers become translucent**: `backdrop-filter: blur(20px) saturate(180%)` over a 70% surface, content scrolling underneath, with a soft
  scroll-edge fade instead of a 1 px border, and only while content is actually under them.
- `prefers-reduced-transparency` → solid surfaces; `prefers-contrast: more` → solid with a visible border (apple-design §14).
- Never translucent on translucent: sheets are solid, with a dimming scrim behind.

### Motion

One small motion system, shared by everything:

| Use                                   | Spring                                                   | Notes                                                   |
| ------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------- |
| Default (menus, cards, layout change) | critically damped: `bounce 0, duration 0.35`             | No overshoot.                                           |
| Sheet open / close                    | `bounce 0`, or `bounce 0.15` when released with a flick  | Hands off the finger's velocity; projects momentum.     |
| Press feedback                        | `scale(0.97)` on pointer-down, 100 ms                    | On press, not on release.                               |
| Exits                                 | ~65% of the enter time                                   | UI/UX Pro Max `exit-faster-than-enter`.                 |

- **Library:** [Motion](https://motion.dev) (`motion/react`, loaded lazily with `LazyMotion` to keep the bundle small) for springs, drag and velocity handoff. CSS
  transitions stay for colour and opacity. Motion sets styles from JavaScript, which the current CSP already allows, so no header changes are needed.
- **Page transitions:** React 19.3's `<ViewTransition>` (works in this Next.js with no configuration). The receipt thumbnail morphs into the detail photo; forward
  navigation slides in from the right and back slides out to the right; tab switches crossfade.
- **Bottom sheets** for every edit on phones: drag to dismiss with rubber-banding at the top, snap points chosen from the *projected* release position
  (apple-design §6, §9), opening from the tapped control. On desktop the same content opens as an anchored popover or a centred dialog.
- **Reduced motion:** springs and slides become 150 ms crossfades; nothing slides or bounces. Opacity and colour changes stay, because they carry meaning.
- **Never block input during an animation**; every animation starts from the element's current on-screen position.

## Screen by screen

### Navigation (all screens)

- Phone tab bar: **Home · Receipts · [Add] · Budgets · More**, translucent. The centre button sits inside the bar with a small "Add" label, and a long press opens a
  menu with Camera, Upload and "Forward an email".
- The Review count moves to a badge on Receipts, and a "3 to check" row at the top of the receipt list. The `aria-live` text is the whole phrase, not a bare number.
- Large titles collapse into a small centred title in the translucent header as you scroll, like iOS.
- Desktop keeps the sidebar but trims it to the same five destinations plus a "More" group, so phone and desktop share one map.

### Home

- Title "Home". The month switcher moves into the hero card as `‹ December ›` with a swipeable month pager (buttons too, for keyboard and for people who don't swipe).
- The hero card holds the month total, comparison with last month, and the overall budget ring, and stays the one focal point.
- "Coming up" (returns, warranties, expected bills) moves above the chart: it's the part you act on.
- The chart gets tap-to-inspect bars with a tooltip, a visible "Table" toggle, and a screen-reader summary sentence.

### Receipts list

- Rows: the photo thumbnail, or the **category icon** when there's no photo; store, total, date; the owner's avatar only when "Everyone" is selected.
- Swipe a row left for **Delete** and right for **Mark private**, with visible buttons on long-press and on desktop. A swipe never does anything that can't be undone,
  and every delete offers "Undo" in a toast.
- Filters become a single **"Filter"** button that opens a sheet, with active filters shown as removable chips under the search field.
- Section headers (months) stick under the translucent header, with month totals.

### Receipt detail (the biggest change)

- **Read mode by default.** The photo, then an iOS-style grouped list: Store, Date, Total, Category, Whose, Tax, Private, then Items (description and price as text).
- **Edit** in the header switches the same rows into fields, in place, with a shared spring; **Done** saves. No floating save bar, so nothing covers the inputs.
- Line items edit in a sheet (description, quantity, price, category, tax) instead of a dense column of inputs.
- The photo opens full-screen with pinch-zoom and swipe-down-to-close, morphing from its position in the page.
- "Needs a check" receipts open straight into edit mode, with the uncertain fields marked (icon + text, not just colour).

### Add receipt (capture)

- The camera button opens **the phone's own camera** (full resolution, its own focus, flash and HDR), as now. No in-app viewfinder.
- Each photo lands in a **capture sheet** with a page tray ("Page 2 of a long receipt"): "Retake", "Add page" (straight back to the camera) and "Done". Each upload then
  shows progress in the tray. Queued-offline uploads are labelled as such.
- Shows the email forwarding address as a secondary option, as it does now.

### Review

- A stack of receipts to check, one at a time: photo above, the uncertain fields below. "Looks right" (primary) and "Edit" (secondary). Swiping is a shortcut, never
  the only way.
- When the stack is empty, the current "All caught up" state stays.

### Budgets, Insights, Exports, Settings

- Budgets: the bar list stays. Editing a budget opens a sheet with a large number field and quick amounts; "Add a category budget" becomes a proper button.
- Insights: the report card becomes a reading surface (wider measure on desktop, 60–70 characters). The category list gets the same tap-to-inspect as Home.
- Exports: unchanged, apart from shared tokens and a progress state on the archive download.
- Settings: grouped lists like iOS Settings (icon tile, label, value, chevron). Destructive actions (disable person, revoke) are kept apart at the bottom of their group,
  in red.
- **Appearance switch** under Settings → Your account: System / Light / Dark, saved per person. The server puts the choice on `<html>`, so the page never flashes the
  wrong theme and no inline script is needed (the CSP stays strict). CSS moves from a plain `prefers-color-scheme` block to a `data-theme` attribute, with "System"
  still following the device. The browser's `theme-color` (status bar colour in the installed app) follows it too.

## How it gets built

Five rounds, each shippable on its own, each ending with the checks below.

1. **Foundations.** Tokens (type, colour, elevation, radius) with the new blue accent, the appearance switch, one `:focus-visible` ring for every control, the Motion setup and three primitives: `Pressable` (press feedback), `Sheet` (drag, snap, scrim, focus
   trap, Escape, return focus), `ViewTransition` wrappers. Translucent tab bar and headers. Category colours moved off the status reds.
2. **Receipt detail and list.** Motion and the `Sheet` primitive, then read/edit modes, line-item sheet, full-screen photo, thumbnail morph, list rows with swipe actions and undo, filter sheet.
3. **Capture and review.** Capture sheet with page tray around the phone's camera, review stack.
4. **Home, budgets, insights.** Month pager, hero card, coming-up section, chart inspection, budget sheet.
5. **Settings, desktop and a polish pass.** Grouped settings lists, desktop popovers and dialogs, then the full checklist on every screen.

### Checks for every round

From UI/UX Pro Max's pre-delivery checklist, adapted for a web app:

- Screenshots at 375, 390 and 1280 px, light and dark, plus landscape on a phone.
- Reduced motion on: no slides or springs, everything still understandable. Largest system text size: nothing truncated that matters, nothing overlapping.
- Contrast measured, not eyeballed: text 4.5:1, icons and control edges 3:1, in both themes.
- Every tappable thing at least 44×44 with visible press feedback within 100 ms; nothing hidden under the tab bar or the iPhone home indicator (safe-area insets).
- Every swipe or drag has a button or keyboard alternative. Sheets trap focus, close on Escape, and return focus to the button that opened them.
- No layout shift from press states or loading (reserve space; skeletons for anything over a second).
- The security headers stay A+ (no new inline scripts or styles outside the nonce).

## Decisions (December 20, 2026)

1. **Accent colour:** switch from teal to a calm blue.
2. **Receipt detail:** read mode with an Edit button.
3. **Review:** one receipt at a time.
4. **Swipe actions on receipts:** yes, with the same actions on long-press and desktop, and undo for deletes.
5. **Camera:** keep the phone's own camera; the new capture sheet wraps it with a page tray.
6. **Dark mode:** add a per-person System / Light / Dark switch.
7. **Motion library:** add Motion, loaded lazily.

## Progress

### Round 1: foundations (done)

- **Accent:** calm blue, `#2b5fd0` light and `#6ea8fe` dark, chosen from three candidates rendered on Home. Measured contrast: 5.8:1 on white and for white text on it;
  7.4:1 on the dark surface and for dark text on it. The app icon, manifest, invite email and Excel link colour follow it.
- **Tokens:** type scale as Tailwind text styles (`text-large-title` … `text-caption`), three elevation levels (`shadow-card`, `shadow-float`,
  `shadow-sheet`), sheet radius, `material`, `hairline` and `scrim`. Tertiary text (`ink-3`) was 3.1:1 on white; it is now 5.2:1 (light) and 5.0:1 (dark).
- **Appearance:** System / Light / Dark under Settings → Your account, stored per person (`user.appearance`). The server writes it to `<html data-theme>` and to
  the `theme-color` meta, so there is no flash and no inline script. Switching cross-fades the page.
- **Category colours:** the palette drops the reds, the warning amber and the accent blue; a migration moves existing categories. Glyphs and bars are mixed
  toward the theme's ink (`categoryInk()`), so every swatch has at least 3:1 against its tile in both themes. Insights reports show today's colours.
- **Focus and press:** one `:focus-visible` ring for every control; buttons dip 3% on press, tab items 6% (`pressable`), with `touch-action: manipulation`.
- **Chrome:** the tab bar is translucent, with the Add button inside it and labelled. Large titles collapse into a compact translucent bar with the back link.
  Both turn solid with Reduce Transparency or Increase Contrast.
- **Page transitions:** React `<ViewTransition>`, keyed by path. One click listener tags each navigation: forward slides in from the right, back from the left,
  tabs cross-fade. The tab bar and sidebar hold still. Reduced motion keeps only the cross-fade.
- **Changed from the plan:** `Pressable` became a CSS utility (it needs no JavaScript to answer on press). Motion and the `Sheet` primitive move to round 2,
  where the first sheets are built, so nothing ships unused.

### Round 2: receipt detail and list (done)

- **Motion** (`motion` 15) loads after first paint through `LazyMotion`, with Reduce Motion honoured app-wide. Nothing uses `AnimatePresence`'s `popLayout`, which
  would inject a `<style>` the nonce CSP blocks.
- **Sheet:** a `<dialog>` (focus trap, Escape, focus return, inert page) that is a bottom sheet on phones and a centred dialog from 640px. It follows the finger from its
  grabber, rubber-bands upward, and settles or closes from the projected end of the throw, carrying the finger's speed. Only a tap that starts on the scrim closes it,
  so lifting the finger after a long press doesn't. The page behind can't scroll.
- **List:** Filter sheet with removable chips; sticky month headers under the compact title; category icon tiles when there's no photo; avatars hidden when the list is
  already one person's; "N to check" row at the top, and the count badge on the Receipts tab.
- **Swipe actions:** left to delete, right to make private (or share again). Touch only, with 10px of slop before a direction is picked. A short swipe opens the row,
  a long or fast one acts. Long-press gives the same actions in a sheet. Mouse and keyboard get buttons on hover and focus.
- **Undo instead of confirm** for every delete, including the receipt's own page (which goes back to the list in the same round trip, so it never renders a deleted
  receipt). The server takes an undo within 10 minutes. Toasts sit above the tab bar, hold while touched or focused, and time out after 4 s (7 s with an action).
- **Receipt page:** read mode as grouped lists; Edit turns the same rows into fields, Done saves, Cancel asks before discarding. Line items edit in a sheet. Needs-check
  receipts open in edit mode with the doubtful fields tinted and flagged by an icon and "(check this)" for screen readers, and "Looks right, file it" below.
  "Read again with Claude" asks first, since it replaces edits.
- **Photo viewer:** grows out of the photo on the page and shrinks back into it. Pinch about the fingers' midpoint, double-tap to zoom at that spot, pan with
  momentum inside the edges, swipe down to close, swipe sideways between pages, tap to hide the controls. Wheel, drag and keys (arrows, +, −, 0, Esc) on desktop.
- **Thumbnail morph:** the list thumbnail and the receipt photo share a view-transition name, so opening a receipt grows one into the other above the sliding pages.
- **Privacy rule:** only the person a receipt belongs to (or who added it) can make it private, in the swipe action and in the editor, checked on the server.
- **Changed from the plan:** switching between read and edit swaps instantly instead of with a spring (left for the polish round). Swipe-right is offered only on
  receipts the person may make private. Motion's drag is not used: sheets and rows track Pointer Events directly, which also keeps the smaller feature bundle.

### Round 3: capture and review (done)

- **Capture sheet:** the phone's camera (or the file picker) hands each photo to a sheet with the photo large, a page tray under it (tap a page to see it),
  Retake and Remove on the photo, "+ Page" for the next part of a long receipt, then whose it is, Private and a note for Claude. Save uploads with a progress bar
  in the sheet's footer. Closing the sheet keeps the photos ("Not saved yet", with Continue or Discard).
- **Just added:** each save lands in a list under the capture card that follows Claude live: "Reading receipt…", then the store and total once filed, or
  "Needs a quick check". Duplicates say so and open the copy already saved; offline saves say they're on the phone.
- **Review stack:** one receipt at a time, the photo (tap for the full-screen viewer), the reasons in words, and the rows Claude doubted marked by icon and text.
  "Looks right" files it with Undo; "Edit" opens it in edit mode; "Later" moves it to the back. Receipts missing a total or date can't be filed from here: their only
  button says what to add. Ones Claude couldn't read offer "Read again" or "Fill it in". On touch, a throw right files and left defers; a short drag springs back.
  On desktop the photo and the fields sit side by side.
- **Sheets** put focus on their title when they open instead of on Close, so screen readers announce them and no focus ring appears on a button nobody chose.
- **Changed from the plan:** "Skip" is called "Later", since nothing is skipped. Throws use a snappier momentum rate than scrolling (0.99 instead of 0.998), so
  filing takes a deliberate flick: a slow 60px drag used to file a receipt in testing. The gesture maths now lives in one module (`lib/client/gesture.ts`); the
  sheet, swipe rows and photo viewer still carry their own copies until the polish round.

### Round 4: Home, budgets, insights (done)

- **Home** has its title, the person switch under it, then the hero card: `‹ December 2026 ›`, the month's total, the change from last month, and the overall
  budget as a ring with the percentage inside and "$2,482 left of $3,500" in words. Swiping the card pages between months (the figures follow the finger out
  and the next month slides in from that side); the buttons do the same, and the neighbouring months are prefetched. There is nothing after the current month,
  so that way rubber-bands.
- **Coming up** sits right under the hero, above the chart.
- **Chart:** a tap pins a column's tooltip on touch (tap again or anywhere else to let go); hover and keyboard focus show it on desktop. The Table toggle is a
  44px target, and a sentence gives screen readers the highest, the lowest and the current month.
- **Budget sheet:** every Edit / Set budget opens a sheet with a large dollar field, four quick amounts rounded near what's being spent, the month's spending
  for reference, Save, and Remove (with Undo). "Add a category budget" is a full-width button that opens a list of categories with this month's spending,
  then the same amount entry, with a way back.
- **Insights:** the report is a reading surface (17px type in full ink, at most 65 characters a line, roomier padding). On desktop the figures sit in a column
  beside it. Tapping a category opens that month's receipts in it.
- **Changed from the plan:** "tap-to-inspect" for Insights' categories became a link to their receipts, which answers "what was that?" better than a tooltip.
  The Budgets page keeps its plain month switcher; only Home pages by swipe.

### Round 5: Settings, desktop and polish (done)

- **Settings** is a grouped list like iOS Settings: You (Your account, Notifications), Household (People, Categories and Filing rules, with their counts) and
  System, whose detail line turns red with a warning icon when something needs attention. Each row has a coloured icon tile, a value and a chevron.
- **People** opens a sheet per person: their role as a checked list that says what each role can do, the addresses they forward receipts from, and, apart at
  the bottom in red, "Disable Sam's account" (with Undo). Inviting someone and the invites still waiting are groups of their own. Your own sheet has no
  disable button.
- **More** starts with your profile card, then grouped rows (Review shows how many are waiting), Settings on its own, and Sign out alone in red. Your account
  and Notifications use the same grouped sections. On desktop these lists keep to a readable width, lined up under the title.
- **Touch areas:** a `hit` utility gives a control a 44×44 touch area without changing how it looks, and every button has it. The person switch, the colour
  swatches, the tax-year pills and the switches are now 44px targets too. (The row buttons that appear on hover stay 36px: they only show with a mouse.)
- **Type:** the leftover pixel sizes and `text-sm`/`text-xs` are on the scale now (callout, footnote, caption, body, title). Secondary lines grew from 12 to
  13px. Chips never wrap.
- **Large text:** checked at 150% and 200% text size. Detail rows put the value under the label when both don't fit; warranty rows move the days chip and
  Done under the item name (a container query in rem, so it follows the text size); inputs grow with the text but never drop below 16px (which would make
  iOS zoom).
- **Gestures:** the sheet, the swipe rows and the photo viewer share one set of gesture maths (`lib/client/gesture.ts`). An open swipe row now closes when you
  tap anywhere else or scroll, as in Mail.
- **Reduced motion:** sheets fade instead of sliding, the month pager and review cards don't slide, and nothing is lost. Turning it on no longer makes the
  sheet's first render differ from the server's.
- **Sheets for the rest:** categories are edited, and warranties tracked, in a sheet like everything else.
- **End of a receipt:** Read again and Delete come last, and the activity list shows the latest five entries with the earlier ones folded.
- **Tabs switch at once**, as on iOS, instead of cross-fading. The fade needed a snapshot of the whole page, blurred bars included, and stuttered on a phone.
  Opening and leaving a receipt still slides.
- **Measured:** contrast on every screen in light and dark (no text under 4.5:1), no sideways scrolling at 375, 390, 844 (landscape) and 1280px, focus returns
  to whatever opened a sheet, and no console errors. The security headers are unchanged.
- **Changed from the plan:** on desktop, sheets stay centred dialogs (a fade and a slight scale) rather than popovers anchored to their buttons. It is one
  component with one focus trap, and macOS presents tasks like these as centred sheets too. The read/edit switch keeps its cross-fade; a spring there added
  motion without making anything clearer.

### Round 6: design audit (December 24, done)

Tried on a 360px Galaxy, an iPhone and a computer, with a weak signal, no signal and large text. Where this differs from the rounds above, this is how it is now.

- **Tabs:** Home · Receipts · Add · Paying back · More. Budgets lives under More, which is split into everyday things and records. The tapped tab lights at once, and an
  outline of the page shows if it takes a moment. With no signal, or when the server has a problem, the tabs stay and the page says what happened.
- **Adding:** picking, the photo sheet and uploading live in the app's frame (`components/capture`), so the camera opens over any page. Holding Add offers the other ways.
  "Added today" comes from the server and survives a reload. A receipt that's done is printed as a paper slip and drops onto that list; anywhere else a toast says so.
- **Swipes:** a flick only ever opens a row. Deleting takes a tap, or dragging the row most of the way across. Recently deleted keeps receipts for 30 days.
- **Questions:** the paper fills the card's width (`lib/photo/paper.ts`, on the phone), and Tesseract on the server finds the total, which gets a highlighter mark
  (`lib/photo/locate.ts`). Without it the question works the same, only without the mark. A possible copy is shown next to the receipt that's already there.
- **Who it's for:** one picker everywhere (`components/PeoplePicker.tsx`). A tap picks one person, people who pay together, or everyone; "Split it" picks several. A receipt starts
  out for whoever adds it, together with the people they pay together with. That start is kept as open (`Bought.assumed` in `lib/split`): a return still follows its purchase,
  and making the receipt private leaves it to one person, so a present stays a secret. No payer means no debt, so a card on it never makes someone owe by itself.
  Someone whose things others usually pay for starts out for themselves, with a switch that says so: see "Covered by" in [next-features-plan.md](next-features-plan.md).
- **Unsaved work:** a sheet with something unsaved in it springs back and asks, instead of closing (`onHold` on `Sheet`, `components/Unsaved.tsx`).
- **Wording:** everyday screens say "we". Claude is only named in Settings. The list of doubtful receipts is always "To check".
- **On a computer:** from 1408px the receipts stay beside the open one (`components/desk`). Up and down move through them and `/` searches.
- **Text size** follows the phone's own setting, plus a choice under Your account.

Three things that are easy to get wrong here:

- Chrome swallows the first tap after any quick drag the app tracks by hand. `useOwnTouches` (`lib/client/own-touches.ts`) prevents it.
- Lifting the finger from a long press clicks whatever has appeared under it. `ignoreRelease` (`lib/client/gesture.ts`) prevents it.
- Phones a few years old lack newer JavaScript such as `Map.groupBy`, and Next doesn't fill it in. ESLint rejects the common ones, and `tests/e2e/older-phones.spec.ts`
  opens the app without them.

## Notes on the skills

- Both skills were downloaded and read in full, and their scripts checked (no network calls; files are written only when asked), then installed in `~/.claude/skills`.
- UI/UX Pro Max's product search places this app under "Personal Finance Tracker": glassmorphism plus minimalism, with a calm palette that keeps success green and
  alert red for status. That matches the direction above (translucent chrome over a calm, minimal layout, status colours kept apart from category colours).
- Before round 1, run its design-system query to compare palettes and type pairings:
  `"personal finance expense tracker household mobile calm" --design-system --density 5 --motion 3`.
