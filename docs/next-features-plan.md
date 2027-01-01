# Next features: stores, bank matching, splitting

Status: planned December 22, 2026. All three are built, and [onboarding](onboarding-plan.md) after them.

1. **Stores:** a page per store, with price history for things bought often.
2. **Bank matching:** upload a bank or card CSV and find the charges with no receipt.
3. **Splitting and paying back:** who paid, who it was for, and who owes whom.

## Decisions

| Topic | Decision |
|---|---|
| Opening a store | Tap its name on a receipt, or More → Stores |
| Price history | Items bought 3 or more times, compared across stores |
| Price jumps | Only in the monthly report, no notification |
| Bank files | Many different cards, so any CSV has to work, not a fixed list of banks |
| Who sees charges | Cards: the whole household. Checking and savings accounts: only the person who added them, unless they share it |
| Charge for a private receipt | Others see the charge, not the receipt or its items |
| Charge with no receipt | You choose: add a photo, create a receipt without one, or ignore it |
| Uploaded data | Keep the charges, never keep the file |
| Ways to split | Evenly, by amount, or by item |
| What splitting is for | Each person's spending, and paying back, with Settle up |
| Who can be in a split | People with an account, and others by name (a friend, a relative without a login) |
| People who pay together | One shared balance (parents, for example), each with their own login |
| Usual splits | Not saved. Every split is set on the receipt |

## The idea that ties it together: paid by, and for

A receipt has an owner today ("whose purchase this is") but nothing says who paid. Adding **paid by** covers the most common case without a split:

- Paid by Alex, for Alex: nobody owes anything. This is the default, and how every existing receipt is treated.
- Paid by Alex, for Sam: Sam owes Alex the whole amount. One tap, no split.
- Paid by Alex, split between Sam and a friend: each owes Alex only their own share.

The last case is why shares have names. For an $80 dinner on Alex's card, half for Sam and half for a friend, Sam owes $40 and never sees the friend's $40 as something to repay.

Rules:

- **Nobody owes anything unless someone says so.** Groceries for everyone stay with whoever they belong to, as now.
- **Friends' shares aren't household spending.** They're left out of budgets, Home, reports and exports' totals. A relative in the household without a login does count.
- **Existing receipts get paid by = owner**, so no old receipt turns into a debt.

## Phase 1: Stores

**Screens**
- **Stores list:** search, sorted by spending this year; each row has visits and total. **Store page:** total and average, visits by month, last visit, usual category, its receipts, and *Often bought* with the latest price and the change since the time before.
- **Item page:** a price chart over time, one line per store, plus a table of every purchase linking to its receipt. States the cheapest recent store when sizes match.
- **Fixing names:** rename a store (with Undo), or combine two that are the same ("Target" and "Target Store"). "Same item as another" joins two items, and an item can be separated again. Combining asks first, because it can't be undone.

**Data**
- `products` (one per size), `product_names` (name + size → product), `product_wordings` (store + receipt wording → product) and `merchant_aliases` (other names a store goes by). `line_items` gets `product_id`.
- Matching, in order: the same wording at the same store; the same readable name; otherwise a new product. Receipt wording is stable within one store, which makes the first rule reliable.
- Claude is given the household's common product names with each receipt, so it reuses "Whole milk" instead of inventing "Milk, whole". This adds no extra AI calls. It also reads the size when printed.
- Existing items are linked by a one-off job from saved data. Old receipts aren't read again, so they have no sizes.

**Rules**
- Price is what was paid ÷ quantity, one point per receipt. Coupon lines aren't subtracted; the page says so.
- Stores are only ranked against each other when size and unit match. Otherwise prices are listed with their sizes and no winner.
- Monthly report: an item bought 3+ times whose price is at least 10% and 25¢ above the median of its last three.
- Private receipts only count for the people who can see them, and never in the household report.

## Phase 2: Bank matching

**Cards.** Settings → Cards and accounts lists the last four digits already seen on receipts. Give each a nickname and a holder. A card can have several numbers, because a phone's wallet prints a different one than the card. Receipts show the nickname, and phase 3 works out *paid by* from the holder.

**Upload** (More → Bank charges → Upload)
- Any CSV with a date, a description and an amount works. Columns are recognised by their names, with presets for the big US issuers. If it can't tell, a sheet shows the first rows and asks which column is which, then remembers the answer for that format. A file with no column names works too.
- The sheet also asks which card or account the file is for, and shows a preview: how many charges, which dates, how many are already here. Nothing is saved until you confirm.
- Money out is positive on some exports and negative on others. It's worked out from the file and shown in the preview, where it can be flipped.
- Overlapping files are safe: a charge that's already here is skipped, and two real identical charges on one day are both kept.

**Matching**
- Compares amount, date (a charge can post up to 5 days after the purchase), store name and card digits. Each confirmed match teaches the app that bank's wording for the store.
- One clear answer is matched by itself. Anything less is a suggestion to confirm. Every match can be undone.
- Handles tips (charge higher than the printed total; saying yes adds the tip to the receipt), one order charged in parts (several charges, one receipt), and refunds. Card payments and transfers are set aside.
- Runs again whenever a receipt is filed, so a photo added later finds its charge.

**Screen:** three tabs, *No receipt*, *Check* and *Matched*. Each charge without a receipt offers **Add photo** (the photo then belongs to that charge), **Create receipt** (store, date, amount and owner filled in), **It's one I already have**, and **Ignore**, with "always ignore this store" on that card. A second list shows card receipts that no charge matches, only for dates a file covers.

**Privacy**
- The file is read on the phone or computer it's picked on, and never sent to the server: only its charges are. Card numbers are cut to the last four digits, and long digit runs are removed from descriptions.
- Charges are in the database, so they're also in the nightly backups and their offsite copy.
- An account is a card or a checking account. **Checking accounts start private:** their charges, matches and repayment suggestions are only shown to whoever added them. A switch on the account shares it.
- A charge matched to someone's private receipt says "matched to a private receipt" to everyone else, with no link.
- Members and admins upload and match. Viewers can look at what's shared.

**Data:** `bank_accounts` (card or checking, numbers, nickname, holder, visibility), `bank_imports`, `bank_charges` (unique fingerprint), `charge_matches`, `bank_wordings` (what a bank calls a store), `bank_ignores`, `csv_formats`.

## Phase 3: Splitting and paying back

**On a receipt:** *Paid by* and *For* rows. *For* opens a sheet: pick one person, or several and then **Evenly**, **Amounts** or **Items**. What's left is always shown, and Save waits until it adds up. The Add screen gets the same *For* choice, so buying something for someone else is one tap while the receipt is in your hand.
- By item, tax, tip and discounts follow each person's items in proportion. Shares always add up to the cent.
- If the total is corrected later, even and by-item splits recalculate. By-amount splits, and items nobody was picked for, ask to be checked.
- *Paid by* starts as whoever holds the card on the receipt, when it has been named under Cards and accounts. Nobody owes anything until someone says who a receipt is for, apart from *Covered by* below: receipts from before this, and ones just filed under a name, stay as they were.
- Reading a receipt again keeps who each item is for when the item still says the same.

**Who owes whom** (More → Paying back, and a line on Home when something is open)
- One row per person: "Sam owes you $142.10". Opening it lists every receipt and payment behind the number.
- What two people owe each other is netted. Debts are never passed along through a third person.
- People who pay together can share one balance.
- **Settle up:** the full amount or part, the date, and how (Zelle, cash, other). Either side can record it, with Undo.
- **Share a summary:** the open list as text or PDF, for someone without an account.

**With phase 2:** if a checking account's CSV is uploaded, an incoming Zelle that fits an open balance is suggested as its repayment, to the account's owner only. Always confirmed by a person. Repayments never count as income or spending.

**People** (Paying back → People): anyone without an account, as part of the household or as a friend, and who pays together. "They have an account now" moves a person's receipts and payments to their account.

**Covered by** (Paying back → People): who usually pays for what someone buys for themselves, like a student's parents. Their receipts are still for them, and start out with "Parents cover it" on. What they paid for is owed to them right away and counts as the parents' spending.
- In a split it's only about their own part: of a $60 dinner with two friends, the parents owe $20.
- It's the only start that makes someone owe before anyone has said anything about that receipt, so it gives way easily. Paid with a card of the parents', nobody owes, even if the card only gets its name later. With anyone else's card it's left open. A private receipt isn't covered.
- A private receipt that's shared later stays uncovered. It may have been a present for them.
- Whoever covers a part can see the receipt, and on their list of what they owe it says whose things it was.
- `user.covered_by` is the usual choice; each receipt keeps its own in `receipt_shares.covered_by`. The rules are in `lib/split/choices.ts`.

**Privacy:** household balances are visible to the household. What a friend owes is visible to the person they owe, and only whoever added a friend can pick them. Nobody else sees that a friend was in on a receipt either, and only whoever split it can change it. A private receipt behind a balance shows its amount to the other side of it, not its store. Splitting a private receipt with someone lets them see it, and the sheet says so.

**Data:** `receipts.paid_by_id`; `contacts` (name, in the household or not); `settle_groups`; `receipt_shares` and `line_item_shares` (a user or a contact, never both); `settlements`. Balances are always calculated, never stored, so they can't drift.

**Where totals change:** `lib/spending/allocate.ts` divides by person as well as category, which carries through Home, budgets, reports, the workbook and the PDF. Taxes keep using whole amounts, minus friends' shares. The receipt list and store pages keep showing whole totals. With no splits, every number is identical to before.

## Card statements

For someone whose card is paid back by somebody else, statement by statement, like a student's parents. Turned on by picking the day the card closes (Paying back → Card statements).

- Everything on a statement is theirs to pay back until its holder leaves it out: a charge, part of one, or a trip. For a trip they pick the days, and tap off what wasn't part of it. The list has what's on the card's other statements too, and says so. Refunds count too. Paying the card's bill doesn't.
- What friends or anyone else owe for a charge on Paying back is left out by itself, so nothing is asked for twice.
- Charges go by the day they posted (`bank_charges.posted`), like on the bank's own statement. A card from CSV files only has the date in the file.
- It counts charges, not the balance printed on the statement. Paying the card early lowers that balance, but not what was bought.
- **The PDF** has only what's asked for: date, store and amount, and the total. It never says that something was left out or split, and it has to match what's on the screen when it's made.
- **Paid back** is written down by hand, or offered when exactly that much came into the holder's own checking account.
- **Only the card's holder** can open any of it, whatever anyone else's role is. Nobody is told anything.
- It takes the place of *Covered by*: receipts don't make anyone owe for the same things again.
- Data: `bank_accounts.closing_day`, `bank_charges.kept_cents` (what was said about a charge, else it follows its receipt) and `statement_payments`. Totals are always worked out, never stored. Code: `lib/bank/statements.ts` (rules), `lib/statements`.

## Later additions

**Several receipts in one photo.** A switch on the Add screen. Claude finds the corners of each receipt, the person checks the outlines (drag, turn, remove, add), and each is cut out of the full-size photo and filed like any other. A pile saved as one receipt is caught when it's read, and Review offers to separate it. `photo_splits`, `lib/photo/`.

**Connecting a bank** (Plaid's Hosted Link, so there's no outside script and no bank password in the app). Everyone connects their own; only they see the connection. Cards are shared and checking accounts start private, as with files.
- They pick which accounts to bring in and from which day. An account that's here already carries on, and a charge from a file is taken over rather than doubled.
- The worker syncs every four hours. A bank that wants a new sign-in shows a banner and sends one notification.
- An account they allow for Plaid later, on the bank's own website, comes in with the next sync: checking and savings by themselves, only for them to see. A new card is asked about first, because everyone sees its charges. What they left out or removed (`bank_connections.left_out`) isn't brought up again.
- Money moved between someone's own accounts is never taken for a repayment.
- Disconnecting ends Plaid's access and keeps the charges.
- `bank_connections` (token encrypted with a key that's only on the server), `bank_links`, `lib/plaid/`.

## Returns

The family sends things back to Amazon through a store's counter (Kohl's, UPS). They print Amazon's slip, hand the thing
over and keep the papers, in case the refund never comes. Returns (under More) keeps track of each one: to drop off,
waiting for the refund, done. They're no receipts: nothing in `send_backs` counts as spending, or is in an export.

- **Adding one:** a photo of the slip, like a receipt, from anywhere (camera, Shortcut, email, several in one photo).
  Claude says what kind of paper it is (`return_paper` in `lib/ai/schema.ts`), and `filePaper` in `lib/send-backs` moves
  it from the receipts to the returns. A screenshot of the code works too, and it can be typed in.
- **The slip isn't proof.** It's printed before anyone goes to the store. What counts is the paper the counter gives for
  it, or the store's email. "I dropped it off" asks for a photo of that, and can be for several returns at once. Without
  a signal the photo waits on the phone. A drop-off receipt that's just photographed finds its return by number or name;
  when it could be for any of several, it asks.
- **The refund:** the slip has no price and no order number. They say what should come back, or pick the charge it was
  paid with. Then the same amount from the same store on a card that's here settles it (`lib/send-backs/money.ts`), or a
  refund receipt does. Refunds on cards that aren't here are asked about after 14 days, and after
  30, Amazon's own limit, the page has the proof as a PDF and where to contact them.
- **A likely refund** is asked about right away: money from the same store, after it was dropped off, when nobody said how
  much it should be or it's somewhat less. Each is offered to one return. Nothing from a private account is.
- **A card only for refunds:** most refunds go to their parents' cards, and a connected card shows everyone what's bought
  with it. So a card or account can be connected just to notice refunds (Returns → Notice refunds on your card, or a
  switch while connecting). `bank_accounts.only_refunds`: `lib/plaid/sync.ts` keeps its refunds and a charge that takes
  one back, and drops the rest as it comes in. It's for everyone's returns, which then say "on Ingrid's card", and it's
  nowhere among the bank charges. Settings → Cards and accounts can open it up later. Each bank takes one of the 10
  connections on Plaid's free plan.
- **Afterwards:** Amazon can refund as soon as the thing is scanned and charge it again if it never arrives. A second
  charge of the same amount within 60 days is pointed out.
- **Reminders** go to everyone at home, for a private one only to whoever added it: a week and two days before the last
  day, the day after it, when a refund is slow, when it's late, and a week after each "not yet". Home says the same, for
  phones without notifications.
- The pages are `app/(app)/returns`. The rules (stages, which paper is about what, which refund is whose) are pure and
  tested in `lib/send-backs/logic.ts`. Return deadlines from receipts moved here from Warranties.
- Not included: Amazon's emails by themselves (that's the email forwarding plan), and telling how a purchase that's in the
  app changes what was spent. A refund receipt does that, as before.

## iPhone Shortcut

Safari can't put a web app on the share sheet, so an iPhone gets an Apple Shortcut instead: "Add to Receipts" sends
photos and PDFs from any app, and opens the camera when nothing was shared (from the Action button). Each becomes its own
receipt, starting out the way that person's receipts do. Settings → iPhone Shortcut sets it up, on Apple's devices only.

- One private link each: where to send, and after the `#` a key. The key only adds receipts (`app/api/shortcut`), up to
  100 an hour, and stops when it's replaced or turned off, when the person is disabled or made a viewer, and when a lost
  phone is signed out. Only its hash is stored.
- The Shortcut is written in `lib/shortcut/file.ts`; `tests/shortcut.test.ts` runs its steps. It holds no address or key:
  iOS asks for the link when it's added.
- iPhones only add shortcuts from Apple's own servers, whatever Apple's guide says about links to a file. Signing one
  leaves a copy there, and that's what the button opens (`lib/shortcut/link.ts`). It takes a Mac:
  `scripts/make-shortcut.ts` says how. The server decides what the messages say, so most changes don't need a new one.
- Photos come the way the iPhone keeps them (HEIC), not as JPEGs like from the app. Opening one takes the server a few
  seconds, in a thread of its own so nobody else waits (`lib/images.ts`).
- No connection: the Shortcut says so before opening the camera. The app itself keeps photos until there is one.

## Launch screen

Opening the installed app shows navy with a soft blue glow, the icon and the name; the icon prints its receipt and the
app shows through. Only as long as loading takes, plus about half a second for the receipt; only when the app starts,
not on coming back to it or in a browser tab. With reduced motion it only fades.

- While the page loads, an iPhone shows a picture that fits its screen exactly (`lib/launch.ts` lists them). iOS keeps
  the one from when the app was added, so a new picture may need removing the app and adding it again. The same picture
  in light and dark: iOS can get stuck on the one it was added in.
- iOS lets go of that picture as soon as the page is laid out, before it's drawn, with white behind it. So the launch
  screen is drawn alone first and the app right after, underneath (`LAUNCH_SCRIPT` in `lib/launch.ts` says how).
- Android draws its own from the icon and the manifest's colour. The glow and the name join it once the page is there.
- Changing how it looks: `components/Launch.tsx` and `globals.css`, then `scripts/make-launch-images.mjs`. The icon is
  drawn in `scripts/make-icons.mjs` too.

## How each phase gets built

- Migrations only add things, so the server's automatic rollback still works.
- Pure, unit-tested code for the parts that can be wrong quietly: product matching, CSV reading, charge matching, shares and balances. CSV tests use made-up files only: this repository is public.
- A browser test per phase: a store with a price history; upload, match and create a receipt; split, owe and settle.
- The usual checks: types, lint, tests, both builds, phone and desktop, light and dark, large text, reduced motion.
- New screens follow the redesign: grouped rows, sheets, undo instead of "are you sure".

## Not included

- PDF statements, sending payments, and reminders to people who owe.
