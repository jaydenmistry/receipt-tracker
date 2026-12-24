# Onboarding: a phone set up in a few minutes

Status: built December 22, 2026, after the features in [next-features-plan.md](next-features-plan.md). What’s left is the list at the end: things only a real phone can show.

For people who don't want to deal with accounts, passwords or settings. An admin does the setup with them, in person or on a call. After that they tap an icon and they're in.

## Decisions

| Topic | Decision |
|---|---|
| Phones | Samsung (Android) and iPhone |
| Who sets it up | An admin, in person or talking them through it on a call |
| Signing in | A one-time code from the admin. No password. They stay signed in |
| What they get | The whole normal app, as a member, with a short tour. No separate simple version |
| Whose receipts | The household's, as for any member |
| A receipt that's hard to read | One simple question at a time |
| Text size and language | Same as the rest of the app; English |
| Practice receipt | None |
| Notifications | Off, and setup doesn't ask |
| Help button | None |
| One question at a time | For everyone, with "Edit everything" one tap away |
| Staying signed in | A year since they last opened the app |
| Email addresses | Each person's own, typed in by the admin |

## The steps

The app goes on the Home Screen **before** signing in. On an iPhone the Home Screen app usually keeps its own sign-in, separate from Safari's, so signing in first could mean doing it twice. The same order works on Android.

**The admin, once per person**
1. Settings → People → **Set up a phone**. Pick the person, or add a new one with a name and email.
2. The screen shows a QR code for the setup page, a link to text instead, and an 8-digit code like `4821 9037` with the time left. It says so when the phone is signed in.

**On their phone**
1. **Scan or tap the link.** The page has one job: "Put Receipts on your Home Screen." It shows an Install button when the browser offers one, else pictured steps for that browser (Safari, Chrome, Samsung Internet).
2. **Open Receipts from the new icon.** Opened this way and signed out, it asks for the code first, with a number keypad. Other ways to sign in are one tap below.
3. **"Hi, Alex."** They're signed in. The name was typed by the admin, so there's nothing to fill in.
4. **"Use your fingerprint or face next time?"** Yes or Not now. This is how they get back in if they're ever signed out. If the phone can't do it, the step is skipped.
5. **The tour**, then Home.

On a call, the admin texts the link and reads the code out.

## The tour

Four short cards on the real screens, each with one sentence, a Next button and Skip:
1. **Add:** "Tap the camera and take a picture of the receipt. That's it."
2. **Receipts:** "Everything the family has saved is here."
3. **Questions:** "If a receipt is hard to read, we'll ask you one thing about it."
4. **Paying back:** "See what you owe, and mark it paid."

It shows once per person, on any phone. Settings → Your account can show it again. People who had an account before the tour existed don’t get it by themselves. It moves with fades only when reduced motion is on, works with a screen reader, and never blocks the app if something fails.

## One question at a time

Instead of the editor, a receipt that needs checking asks about the first thing in doubt, with the photo above it and large buttons.

| What's in doubt | Question | Answers |
|---|---|---|
| Not sure, or the numbers don't add up | Is the total $42.10? | Yes · No, type it |
| No total | What's the total? | Number keypad |
| No date, or an odd one | When was this? | Today · Yesterday · Pick a day |
| No category | What was this for? | The likeliest few · More |
| Might be a duplicate | Is this the same receipt? (both shown) | Yes, remove the new one · No, keep both |
| Not a receipt | Is this a receipt? | Yes · No, delete it |

- Every question has **I'm not sure**, which leaves the receipt in Review for someone else. When only those are left, Review says that’s all for now.
- Opening a receipt that needs checking leads here too, also from "Added today" and from a notification.
- Most receipts need one answer. When more is in doubt, the next question follows. Never more than three; the rest stays in Review.
- Answers can be undone, like filing today. Foreign currency and unreadable photos go straight to the full editor.
- **Edit everything** is always one tap away.

## Codes and safety

The site is on the public internet, so a short code has to be hard to guess.
- Made only by an admin, for one person. Works once, for 15 minutes. A new code cancels the old one.
- Stored only as a keyed hash.
- Five wrong tries from one address means a 15-minute wait. Ten wrong tries from anywhere while a code is live cancels it and tells the admins. Tries are counted one at a time, so sending many at once doesn’t help.
- Codes never sign in to an **admin** account.
- Making and using a code is logged on the System page.
- A lost or new phone: make another code, with a switch to sign out their other devices. A phone stays signed in for a year, so this is how a lost one is cut off.
- The current invite link stays for people who'd rather have a password or Google.

## Where it lives

- Codes: `lib/phone-codes.ts` (limits), the `phone-code` plugin in `lib/auth.ts` (signing in), `phone_codes` and `phone_code_tries`.
- Setup: `app/setup` (steps per browser in `lib/install-steps.ts`), `app/login/SignIn.tsx`, `app/welcome`.
- Questions: `lib/questions.ts` decides what to ask, `app/(app)/review` asks it.
- Tour: `components/Tour.tsx`.

## To check on real phones

Before anyone's setup day, on a Samsung and an iPhone:
- Whether Samsung Internet offers the Install button. Reports conflict, so the pictured steps must stand on their own.
- Whether the sign-in survives closing the app and restarting the phone.
- Whether a fingerprint saved in Samsung Internet also works in Chrome. If not, setup should say which browser to use.
- The camera opening from the installed app.
- The phone's own large-text setting on every setup screen.
