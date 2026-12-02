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
- **Strictly Channel-Scoped Programs (No Implicit Workspace-Wide Pool)**, decided Dec 2026:
  - Mentorship Connect **only** runs mentorship programs inside Slack channels the bot has been invited to (`Cohort` channels). There is no implicit "General Workspace Pool".
  - **Why:**
    - **Clear opt-in:** you take part by joining a program's channel, not just by having a profile.
    - **Privacy:** the bot only matches people within channels it was explicitly added to.
    - **Admin control:** every program has a visible home, an owner, and its own settings (mode, duration, role pre-assignment).
  - **Open, company-wide mentorship** is still supported: an admin creates a public channel like `#mentorship` and invites the bot.
  - **Data model:** `Match.cohortId` is **required**. `OrgConfig` holds only the workspace-wide schedule (`matchDayOfWeek`, `checkinFrequencyWeeks`); mode, cycle length and end date live on each `Cohort`. Existing general-pool matches were removed in the migration.
  - **Matching & scheduler:** on match day, the scheduler auto-matches only active `Cohort`s with `matchingMode === "AUTO"`. Manual matches must pick a cohort. Someone with a profile who isn't in any cohort channel is never matched.
  - **App Home:**
    - The *General Workspace Pool* row and *Pool Settings* modal are gone; admins manage every program as a cohort.
    - Everyone sees **🎓 Your mentorship programs**: the active cohort channels they belong to, their role there, the mode and the duration. This comes from one `users.conversations` call.
    - People who aren't in any program yet see a friendly onboarding message explaining how to join a program channel.
- **Channel-Based Cohorts (Single Shared Channel):**
  - Instead of managing brittle dropdown tags for different internship programs, admins create a dedicated Slack channel (e.g., `#summer-2026-interns`), add **both Mentors and Mentees** to that single channel, and invite `@Mentorship Connect`.
  - Inviting the bot (`member_joined_channel`) automatically registers a `Cohort` record and posts an onboarding/configuration card in the channel.
  - Matching inside a cohort pulls active human members via `conversations.members` so each program stays isolated on its own schedule while building cohort community.
  - ~~A **Workspace-Wide General Pool** remains active alongside cohorts for anyone outside a specific program.~~ *Superseded (Dec 2026) by **Strictly Channel-Scoped Programs** above. Open programs are now just public cohort channels.*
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
  - **Group DM Topic Header:** Slack group DMs (MPIMs) can't be renamed like channels, so right after opening one the bot calls `conversations.setTopic` to label it, e.g. *"Mentorship: Priya Shah & Alex Kim • Summer Interns 2026"*. This needs the `mpim:write.topic` and `im:write.topic` scopes. It's best effort: if the topic can't be set, the match still launches.
  - **Shared Session Notes (`/mentor-notes` + DM button):** Opens a Block Kit modal to log *Topics Discussed*, *Takeaways / Growth Wins*, and *Action Items*, posting a formatted summary card straight to their shared DM. *(The first field was renamed from "Topics to Discuss" to **"Topics Discussed"**, in both the modal and the note card, because notes are logged after a session.)*
  - **Shared "Main Goal" for the Cycle:** Each match has an optional `mainGoal`, plus who set it and when. A **🎯 Set / Update Main Goal** button appears on the kickoff card and on the App Home match card, and the kickoff card asks the pair to agree on a goal first. Either partner can set or update it in a modal. Each change posts a short confirmation in the group DM and refreshes both partners' Home tabs. The goal is shown prominently on the Home match card and repeated in every check-in prompt, which nudges pairs who haven't set one.
  - **Automated Check-Ins:** Periodic prompts tailored to their cycle stage (kickoff goal-setting, mid-cycle check-in, end-of-cycle wrap-up/renewal).
- **Flexible Program Duration (Weeks *or* Fixed End Date):**
  - Each `Cohort` has `cycleWeeks` and an optional `endDate`. *(This originally also existed on `OrgConfig` for the General Pool, which has since been removed.)* In *Configure Cohort*, right below the cohort name, a **"Cycle duration"** radio offers `Cycle length (weeks)` or `Specific end date`. It defaults to the end date when one is set.
  - **Only the chosen input is shown.** The radio uses `dispatch_action`, and its `block_actions` handler re-renders the modal with `views.update` (passing the view `hash`), showing either the weeks input or the date picker. The *"move active matches"* option appears only with an end date. Values typed into the hidden input are kept in `private_metadata`, so toggling back and forth doesn't lose them.
  - **Saving:** `WEEKS` saves `cycleWeeks` and clears `endDate`. `END_DATE` saves the date and keeps the stored `cycleWeeks`, which is still used for renewals and as the fallback once the date passes.
  - We use an explicit choice instead of "date picked means date mode" because a Slack datepicker can't be cleared once a date is chosen.
  - **New matches:** `endsAt` is the fixed end date if one is set and still in the future, otherwise `startedAt + cycleWeeks`. Once a fixed date has passed, new matches fall back to weeks until an admin sets a new date.
  - **Editable anytime:** when the program has active matches, the settings modal offers **"Also move the end date of N active matches to the new end date"**, ticked by default. Pairs whose `endsAt` actually changes get a short 📅 notice in their group DM. Check-in stages (midpoint, wrap-up) adjust automatically because they're based on each match's own start and end dates.
- **Run Auto-Match from Cohort Management:**
  - **⚡ Run Auto-Match Now** is available wherever admins manage a cohort, so they don't have to go back to App Home: on each program's App Home row, on the cohort's **channel card** when the cohort is in `AUTO` mode (admin-only on click), and **right after saving** *Configure Cohort*.
  - After saving, the form is replaced by a **"✅ Saved"** view. It has **⚡ Run Auto-Match Now** for `AUTO` cohorts and **🤝 Create Manual Match** for `MANUAL` ones. Results appear in that same window.

### 4. Roadmap Parking Lot (V2 & Beyond)
- **Browse & Request Mode:** Allow mentees to filter and request open mentors directly in App Home when `matchingMode === "BROWSE"`.
- **Cloud Hosting & Production Deployment:** Migrate SQLite to PostgreSQL and host on Render/Railway/Fly.io with HTTP Request URLs instead of Socket Mode.
- **Lightweight Web Dashboard (Optional):** Next.js companion app with Sign in with Slack OAuth to view long-term mentorship history and admin program metrics.

### 5. Future Polish / Low-Priority To-Dos
- [ ] **Messaging & Copy Audit:** Do a full review and tone polish of all kickoff messages, check-in prompts, and modal copy.
- [ ] **Branding, Color Scheme & Official Logo:** Finalize the official brand color palette, Block Kit visual styling, and final app logo.
