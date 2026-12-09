# skink3-engine — rules for Claude

This is the **public** engine repository. Read `README.md` and `docs/PRINCIPLES.md` first.

## Must

- **General code only.** No channel names, series, episodes, video topics, scripts, characters of a specific production, or decisions of a specific production. Those live in the private production repository that depends on this engine. Examples and test scenes use neutral content.
- **English only:** code, comments, docs, commit messages. The one exception is test fixtures that check non-Latin script rendering, which must say so in the file name.
- **Engine development is done by agents on Opus 5.5, launched only on the owner's explicit command** (the owner, 2026-12-09: Fable 5.2 is no longer used). Critical engine work (the renderer, the scene model, motion, physics, the reviews, a new kind of graphics) runs at effort xhigh; non-critical work (docs, records, research, small fixes, examples) at effort high. The main session never spawns or resumes an agent on its own initiative. Without such a command it does a small task itself and asks the owner before a big one. For work given to an agent, the main session only orchestrates: it plans, writes briefs, reviews and talks to the owner, and executes nothing itself: no commands, file edits, checks, renders or commits.
  1. It delegates each engine task to a worker (Agent with `model: "opus"` and the effort above). The definition in `.claude/agents/worker.md` uses `model: opus`, `effort: xhigh`; a non-critical task passes `effort: "high"`.
  2. Agents do all the execution. The worker, or a separate checking agent, runs the checks, produces the review materials (stills, strips, contact sheets), commits the work and pushes it after the pre-push search below.
  3. The main session reviews by reading: the diff, the agent's report, the check outputs, and the stills or strips the agents produced.
  4. It sends any fixes back to the same worker, then reviews again.
  5. One big task goes to one agent. A second agent is used only when one cannot carry the task.
  6. This file is edited by the main session itself, or by an agent the owner ordered to edit it, and only after the owner's explicit approval.
- **Parallel agents during the switch to the new graphics** (the owner, 2026-12-09; an exception to item 5 above). While the engine moves to characters from parts (`docs/PRINCIPLES.md`), several engine agents work at once, one part each.
  - **One branch, one checkout** (the owner, 2026-12-09). There is one branch, `main`, and one engine checkout per machine: no worktrees and no feature branches. All the agents work in that checkout at once, each on its own write paths.
  - Each stages and commits its own paths only (never `-a` or `-A`; in a file another agent also edits, only its own hunks), and never stashes, resets or checks out another agent's files.
  - **Check the staged change against HEAD right before each commit** (2026-12-09, after a commit staged on an older HEAD took another agent's landed hunks out). `git diff --cached HEAD --stat` names only its own files, and `git diff --cached HEAD -- <shared file>` shows only its own hunks. If HEAD moved after staging, it restages from the working file. Or it builds the commit in a private index (`GIT_INDEX_FILE`) as HEAD plus its own hunks, and checks that tree in a temporary export.
  - Each lands early and often: when a coherent piece works and its own tests and `npm run check` are green, it runs `git pull --ff-only origin main`, then `git push origin main`. If the fast-forward is refused, it asks its session. A check that fails only in another agent's unfinished files is reported, and does not hold back its own paths.
  - New drawing lives in a new file of its own. In shared files (`src/scene/types.ts`, `src/index.ts`, `src/render/draw.ts`, `docs/QUICK-REFERENCE.md`, `docs/SCENES.md`) an agent adds small pieces: a type, an export, a one-line hook, an entry.
  - **The engine is changed, not extended beside itself.** Old scenes need not render the same: defaults change where the new look needs it. For this work there are no accepted-frame comparisons, no guard and no announcement of an engine change.
- **Principles are binding** (`docs/PRINCIPLES.md`):
  - characters from parts (ink outlines, cel light, smooth-stroke limbs, mitten hands without fingers, shoes, faces with brows, eyes and a talking mouth), with flawless motion;
  - determinism (frame *n* is a pure function of scene, bake cache and *n*; fixed seeds; pinned versions);
  - text is data (no on-screen text in scene code, only string-table keys; layout fits any length);
  - cel light from the shape;
  - measured look and pace (a camera setup holds 2.5–4 s; cuts come at phrase starts).
- **No third-party footage, frames or brand assets** in the repository. Metrics tools may analyse any video, but only our own renders and numbers are committed. A reference studied for its look gives measurements only: no character, frame, logo or name of it goes into code, tests, examples, docs or commit messages.
- **Pin dependency versions exactly.** The physics bake cache is keyed by engine and physics versions.
- **Commit explicit paths only:** no `git commit -a` and no `git add -A`.
- **Before every push:** search the diff for production-specific names, the name of a studied reference, non-English prose, personal data, keys and file paths of a specific machine.

## How to work

- Previews render at 1920×1080, 60 fps. 4K masters are rendered only on explicit request.
- Run the checks before any render. Review with stills, strips and contact sheets rather than full renders.
- Keep scratch files out of the repo; `out/` and `cache/` are ignored.
