/** All action_id / callback_id / block_id strings in one place. */
export const IDS = {
  actions: {
    editProfile: "home_edit_profile",
    runAutoMatch: "admin_run_auto_match", // value: cohortId, or "" for the general pool
    createManualMatch: "admin_create_manual_match", // value: cohortId, or "" for the general pool
    configureCohort: "cohort_configure", // value: cohortId
    logNote: "match_log_note",
    setGoal: "match_set_goal", // value: matchId
    viewNotes: "match_view_notes",
    renew: "match_renew",
    wrapUp: "match_wrap_up",
  },
  views: {
    profile: "profile_modal",
    note: "note_modal",
    pastNotes: "past_notes_modal",
    matchResult: "match_result_modal",
    cohort: "cohort_modal",
    manualMatch: "manual_match_modal",
    goal: "goal_modal",
    cohortSaved: "cohort_saved_modal",
  },
  profile: {
    role: "role",
    topics: "topics",
    bio: "bio",
    maxMentees: "max_mentees",
    status: "status",
  },
  note: {
    match: "note_match",
    agenda: "note_agenda",
    takeaways: "note_takeaways",
    actions: "note_actions",
  },
  cohort: {
    name: "cohort_name",
    cycleWeeks: "cohort_cycle_weeks",
    mode: "cohort_mode",
    status: "cohort_status",
    mentees: "cohort_designated_mentees",
    mentors: "cohort_designated_mentors",
    endMode: "cohort_end_mode", // "weeks" | "date"
    endDate: "cohort_end_date",
    applyEnd: "cohort_apply_end_date",
  },
  goal: {
    text: "goal_text",
  },
  manual: {
    cohort: "manual_cohort",
    mentor: "manual_mentor",
    mentee: "manual_mentee",
    note: "manual_note",
  },
} as const;

/** Sentinel option value for "General workspace pool" in cohort selectors. */
export const GENERAL_POOL = "general";
