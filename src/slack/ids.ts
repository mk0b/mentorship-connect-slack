/** All action_id / callback_id / block_id strings in one place. */
export const IDS = {
  actions: {
    editProfile: "home_edit_profile",
    runAutoMatch: "admin_run_auto_match",
    logNote: "match_log_note",
    viewNotes: "match_view_notes",
    renew: "match_renew",
    wrapUp: "match_wrap_up",
  },
  views: {
    profile: "profile_modal",
    note: "note_modal",
    pastNotes: "past_notes_modal",
    matchResult: "match_result_modal",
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
} as const;
