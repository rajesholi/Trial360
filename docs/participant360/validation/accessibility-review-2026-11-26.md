# Participant360 accessibility review (gate G5)

Review of the participant portal against WCAG 2.2 level AA. Requirement PTP-44 (D22). Date: 2026-11-26.
Result: **PASS** after the fixes below. Reviewer: build (automated scan plus code and screen review).

## What was reviewed

Every screen a participant sees, in English and in Spanish, on a phone-sized screen (400 px wide):
sign-in, portal home, Activities, Messages, Settings, each diary question, the review screen, the sent screen with the
safety message, My answers, and the Report a mistake form. The activation and password reset pages use the same
sign-in shell and form parts as the sign-in page (`app/participant360/_kit/ui.tsx`).

## How

1. **Automated scan.** `A11Y=1 node tests/e2e/p360-irb-pack.mjs` runs axe-core 4.12 with the WCAG 2.0, 2.1 and 2.2
   A and AA rules on every screen of the IRB pack (34 screens), and adds three checks of its own:
   - reflow: no sideways scrolling at 320 px wide (1.4.10), at normal and at the largest text size;
   - page language: the page is marked Spanish when the participant reads in Spanish (3.1.1);
   - keyboard: the Report a mistake dialog takes focus, closes with Escape and gives focus back (2.1.1, 2.4.3).
   Findings are written to `test-screenshots/irb-pack/a11y.json` and fail the run.
2. **Code and screen review** of what a scan cannot judge: focus visibility, names of controls, error messages read
   aloud, working settings.

## Findings and fixes

| # | WCAG | Finding | Fix |
|---|---|---|---|
| 1 | 1.4.3 Contrast | Grey help text `#8A91A8` and `#8FA3BE` (2.2 to 3.1:1), orange `#F97316` (2.8:1) and green `#0AAF72` (2.6 to 2.8:1) were below 4.5:1 | Grey `#5F6784` / `#56698A`, orange `#B93D0A`, green `#067A52`, red `#C62828`: 4.5:1 or more on every background used |
| 2 | 1.4.3 Contrast | White text on the orange gradient buttons: 3.4:1 at the top of the gradient (axe cannot measure gradients) | Gradient `#C9480F` to `#A93A0A`: 4.75:1 or more |
| 3 | 4.1.2 Name | The diary progress bar had no name | Named with the visible "Question N of M" |
| 4 | 1.3.1, 4.1.2 | Answer choice groups had no name | Each group is named by its question |
| 5 | 2.4.7 Focus visible | Text boxes removed the focus outline | Outline restored |
| 6 | 3.1.1 Language | The page was always marked English, so screen readers read Spanish with English sounds | Page marked `es` or `en` to match the participant's language |
| 7 | 2.1.1, 2.4.3 Keyboard | Report a mistake dialog: focus stayed behind it, no Escape | Focus moves into the dialog, Escape closes it, focus returns to the button |
| 8 | 1.4.4 Resize text | The Settings text size buttons did nothing, and their labels were English only | Text size now works (90%, 100%, 120%, 140%), is remembered on the device, and applies to the portal, the diary and My answers; labels in both languages; the selected size is announced |
| 9 | 1.4.10 Reflow | At the largest text size the header and activity rows scrolled sideways | Header and rows wrap; the bottom tab bar keeps its normal size |
| 10 | 4.1.2 Name | Language button read as "EN" only | Named "Language: English. Cambiar a español" (and the Spanish equivalent) |
| 11 | 4.1.2 State | Bottom tabs did not say which tab is open | Open tab marked as current |
| 12 | 3.1 Language | Study status showed the database code ("enrolled") in Spanish too | Status shown in the participant's language |

## Result

After the fixes, the scan reports **0 findings on all 34 screens** in both languages, and the keyboard, language and
320 px reflow checks pass at normal and at the largest text size.

## Decisions

- **High contrast mode.** PTP-44 asks for "text size and high contrast". All colours now meet AA contrast, and the
  phone's own high-contrast and larger-text settings still apply. A separate high contrast mode is not built; it can
  be added if a site or ethics committee asks.
- **Not covered by this review:** testing with real assistive-technology users, and screen readers on real phones
  (VoiceOver, TalkBack). Recommended before the first study with participants who use them; the study's UAT (G8) is
  the place to record it.

## Keeping it true

Re-run `A11Y=1 node tests/e2e/p360-irb-pack.mjs` after any change to a participant screen. The same run regenerates
the IRB pack (G7).
