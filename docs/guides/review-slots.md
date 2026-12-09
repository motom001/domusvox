# Fixed review slots

Changes are merged as soon as their checks are green; the maintainer does not try each one out. Instead there are two fixed slots a week of about 20 minutes each, with everything collected in one list. Mistakes that get through are expected and fixed after the slot. The persona journeys catch most of them before (see [See a change without trying it out](journeys.md)).

## When

**Monday and Thursday, 19:30 (Berlin), about 20 minutes.** An hour before, the workflow **Review list** opens an issue `Review <date>` with the label `review`, assigned to the maintainer. The previous list is closed. A list can also be opened at any time: Actions → Review list → Run workflow.

## What the list holds

1. **Merged since the last slot**, each with what changed on screen (from the persona journeys comment).
2. **Open pull requests**, likewise.
3. **Decisions waiting**: every issue marked `status:needs-decision`.
4. **Persona journeys on main**: the last run and its screens, and the image to try (`ghcr.io/motom001/domusvox:next`).

## The 20 minutes

| Minutes | What |
| --- | --- |
| 0–10 | Go through the merged and open pull requests. Look only at the **Changed** screens in each journeys comment. Tick what is fine. |
| 10–15 | Answer the decisions waiting. One sentence in the issue is enough. |
| 15–20 | Optional: open DomusVox on the NAS (`:next`, updated after every merge) and the hallway tablet, and try one thing that the pictures cannot show (touch, speed, sound). |

Anything that looks wrong goes into a comment on the pull request or a new issue. It is fixed after the slot, not during it.

## For contributors (and Claude)

- Decide small things yourself and say so in the pull request; mark a question that changes the goal with `status:needs-decision` instead of waiting.
- Keep pull requests small, so that each journeys comment shows one thing.
- When a journey stops because a page changed on purpose, change the journey in the same pull request.
