# review

Read /private/tmp/expim-review.md and fix all review findings with regression tests. Follow the role brief for each affected area.

Read AGENTS.md and the relevant role brief and project documents. Verify that your initial detached HEAD matches integration/expim before editing. If it differs, report the mismatch. Stay on detached HEAD per Rex. Leave tracker state untouched.

Use the tdd skill at ~/.agents/skills/tdd/SKILL.md on the pre-agreed public boundaries in the assigned work. Run the required checks. Use only disposable isolated databases and verify isolation before writes or resets. Use dedicated API and web ports 18031 and 15204 for local servers, with temporary overrides if necessary. Keep overrides out of commits.

Communicate and commit in English. Keep UI copy in Russian. Report commits, checks and limitations.
