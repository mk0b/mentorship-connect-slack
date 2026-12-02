# Mentorship Connect — Product Notes & Decision Log

### 1. Core Vision & Pivot
- **Evolution:** Pivoted from a standalone 2021 Hackweek web portal (`Hackweek-MC`) into a **Slack-native mentorship app** (inspired by Donut, but purpose-built for structured, multi-week mentorship relationships).
- **Primary Goal:** Connect Mentors and Mentees across the company—supporting both specialized internship cohorts and open company-wide mentorship—and keep pairs engaged over multi-week cycles with automated check-ins and shared session notes.

### 2. Tech Stack & Architecture Decisions
- **V1 Surface Area:** **100% Slack-native first** (App Home tab, Slash Commands, Block Kit Modals, and 3-way Group DMs) so adoption happens where employees already work. *(Optional lightweight web companion via Sign in with Slack deferred to V2+).*
- **Framework:** Node.js + TypeScript + `@slack/bolt` using **Socket Mode** for local development without ngrok.
- **Database:** **SQLite + Prisma ORM** for local simplicity, structured cleanly for easy migration to PostgreSQL when deploying to the cloud.
- **Scheduler:** `node-cron` for scheduled matching rounds and bi-weekly mentorship prompts.

### 3. Key Product Decisions Made
- **Channel-Based Cohorts (Single Shared Channel):**
  - Instead of managing brittle dropdown tags for different internship programs, admins create a dedicated Slack channel (e.g., `#summer-2026-interns`), add **both Mentors and Mentees** to that single channel, and invite `@Mentorship Connect`.
  - Inviting the bot (`member_joined_channel`) automatically registers a `Cohort` record and posts an onboarding/configuration card in the channel.
  - Matching inside a cohort pulls active human members via `conversations.members` so each program stays isolated on its own schedule while building cohort community.
  - A **Workspace-Wide General Pool** remains active alongside cohorts for anyone outside a specific program.
- **Flexible Matching Modes (`AUTO` + `MANUAL` in V1, `BROWSE` in V2):**
  - **`AUTO` (Topic-Weighted Auto-Match):** Pairs active unmatched Mentees with available Mentors (under capacity, no repeat pairings) by overlapping topic score.
  - **`MANUAL` (People Team Assignment):** Allows People/HR admins to hand-pick pairs via Slack user dropdowns (`users_select`) + an optional pairing note, triggering the exact same group DM, welcome card, session notes, and check-in cadence as an auto-match.
  - **`BROWSE` (V2 Roadmap):** Stubbed in `matchingMode` so mentees can browse/request available mentors in a future release.
- **Manual Matching Visibility:**
  - Every program row in the **App Home Admin dashboard** has a **🤝 Create Manual Match** button that pre-selects that program in the modal. On `MANUAL` cohorts it is the primary action, with a note saying pairings are created by hand.
  - On `MANUAL` cohorts, the channel welcome card also shows **🤝 Create Manual Match**. Like **Configure Cohort**, it's visible to everyone, and non-admins who click it get a private "admins only" message.
  - The channel card is **kept in sync with cohort settings**. Saving *Configure Cohort* updates the original card in place, so the button appears or disappears when the mode changes. Cohorts created before cards were tracked get a fresh card once.
- **Cohort Role Pre-Assignment (Interns vs. Mentors):**
  - People teams usually know up front who the interns (Mentees) and employee volunteers (Mentors) are, and interns shouldn't be able to register as Mentors. *Configure Cohort* has two optional `multi_users_select` inputs, **Designated Mentees** and **Designated Mentors**, stored on the `Cohort` as `designatedMenteeIds` / `designatedMentorIds`.
  - **Profile setup:** designated people see their role read-only (🔒 *"Your role is set to Mentee for Summer Interns 2026"*) and only pick topics and bio. Locked mentees don't see *Max mentees*. Cohorts with both lists empty keep the open Mentor / Mentee / Both choice.
  - **Enforced server-side, not just in the UI:** the lock is applied when a profile is created or refreshed, when the profile form is submitted, and immediately to existing profiles when an admin saves designations. Inside a cohort, auto-matching only uses designated people on their designated side, even if their profile role says otherwise. Manual matches in that cohort reject a designated mentee as mentor and vice versa.
  - `UserProfile.role` stays **global**, consistent with shared profiles. If someone is a designated mentee in one cohort and a designated mentor in another, their profile role becomes `BOTH`, and each cohort still matches them only on its designated side. The same person can't be in both lists of one cohort.
  - Designations are about roles, not membership: cohort matching still pulls candidates from current channel members.
- **Ongoing Facilitation & Shared Notes:**
  - Every match opens a **3-way Group DM** (Mentor + Mentee + Bot) with a tailored kickoff card.
  - **Shared Session Notes (`/mentor-notes` + DM button):** Opens a Block Kit modal to log *Topics to Discuss*, *Takeaways / Growth Wins*, and *Action Items*, posting a formatted summary card straight to their shared DM.
  - **Automated Check-Ins:** Periodic prompts tailored to their cycle stage (kickoff goal-setting, mid-cycle check-in, end-of-cycle wrap-up/renewal).

### 4. Roadmap Parking Lot (V2 & Beyond)
- **Browse & Request Mode:** Allow mentees to filter and request open mentors directly in App Home when `matchingMode === "BROWSE"`.
- **Cloud Hosting & Production Deployment:** Migrate SQLite to PostgreSQL and host on Render/Railway/Fly.io with HTTP Request URLs instead of Socket Mode.
- **Lightweight Web Dashboard (Optional):** Next.js companion app with Sign in with Slack OAuth to view long-term mentorship history and admin program metrics.
