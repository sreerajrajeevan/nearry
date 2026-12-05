# One question per screen signup — design

**Why:** the first signup screen asks for photo, name, birthday and gender at once and only says what is missing after Continue. It feels like a form. Sree wants each detail on its own full screen ("shows whats ur gender and 3 buttons"), for every signup page.

**Goals:** one question per screen; Continue stays disabled until that screen's answer is valid, with a hint saying why; single-choice screens move on when tapped; Back works on every screen; "finish later" stays available for personal accounts; half-finished signups resume at the first unanswered question.

**Non-goals:** no new questions, no change to what is saved, no change to the welcome/role-choice or sign-in screens.

**Approaches considered:**
1. *Steps as a data list in a pure module (chosen):* `onboardingSteps(role)` lists step ids; `stepHint(id, draft)` says why a step isn't done; the screen renders by id. Testable and keeps order in one place.
2. *Separate navigation screen per question:* real stack screens per question. More files and navigation churn, and draft/back handling is spread out.
3. *Keep step numbers, just restyle step 0:* smallest change but leaves numbers hard-coded everywhere.

**Screens:**
- Personal: name → birthday (shows age; under 18 stopped here) → gender (three full-width buttons, auto-advance) → photo (skip) → interests → when you're free (days + times together) → area → rules & terms.
- Business: your name → business name → category (big tiles, auto-advance) → area → review & terms.

**Resume:** a saved draft resumes at the earlier of its saved step and the first required step that isn't complete.

**Left to the builder:** copy, spacing, animation between screens.
