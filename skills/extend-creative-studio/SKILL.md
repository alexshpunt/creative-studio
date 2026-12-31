---
name: extend-creative-studio
description: Use automatically when a requested work needs a capability that Creative Studio lacks, including a new kind of work such as video editing.
---

# Extend Creative Studio for a work

A request for the work is enough. Deliver the missing tool with the work. Do not wait for a separate request to improve the studio. Follow the permissions of the project for publishing and releases.

1. Read [the engine list](../../README.md), the nearest work skill, its examples and the code. Try to express the work with them. A new drawing, a new instrument made from existing sounds or a different curve belongs in the work, not in the studio.
2. If a reusable operation is missing, add it to the nearest engine and update its skill. For example, add a missing audio filter to the sound engine. Add a new engine only when the work needs a different format or a different way to view or edit it. Do not make a private player or a copy of the engine for one project.
3. Work in a source checkout of [Creative Studio](https://github.com/alexshpunt/creative-studio), not the installed package. Check the remote, branch and local edits first. Follow its project rules. Keep the work and all private data in the user's project. Use a small original example made for publication in the studio. The studio must not depend on the app that uses it.
4. For a new kind, add a workspace in `viewers/<kind>`, a library for scripts, a viewer, `tests/project` and a skill under `skills/`. Use the project contract in the README. Use the inspector, controls and change stream in `shared/`. Give each selectable layer a stable ID and a name. Supply children, time intervals, motions and key times from the work. Do not infer motion from rendered frames. Keep selection separate from comments. Add a check to `checks/layers.mjs`. Accept the project as the working directory, listen on loopback at `PORT`, print the address first and show saved changes. Support a named work in the URL fragment. For embedded views, support the look, comments and pictures as in `viewers/motion/src/`. Register the kind in the README, lockfile, skill test and browser checks.
5. Test the operation, error recovery, and a real work in the viewer. For motion, check the endpoints and seek back. Run `npm test` and the relevant browser checks. Check the shared behavior in existing viewers too. Review the diff for private files, paths and examples. Commit only your changes and push to the shared branch.
6. Release the change. Check the latest tags and package version, set a new version in the package and lockfile before the release commit, then push a matching `vX.Y.Z` tag. Check the Release workflow, the archive contents and the SHA-256 checksum against the published file. A pushed branch alone does not install a tool.
7. Update each consuming app in scope: pin the release URL and checksum, register any new work kind and point its agent instructions at the skill. Test, commit, push and check the installed version. For a standalone install update it through its package manager. If a permission or a release step blocks delivery, report exactly what remains. Do not claim that a source checkout is an installed update.
8. Finish the requested work with the installed engine. Verify that a fresh chat in a different project can make another work of this kind without a hint about the skill. Inspect its script and play the result.

## Rule changes

- For a rule that uses existing tools, edit the relevant skill in the Creative Studio checkout. Keep project details in the project.
- Run `node --test test/skills.test.mjs`, review the diff, commit and push the skill. Use the rule immediately. Skip the tool release and app update.
- Leave installed packages intact. See [live animation skills](../../README.md#live-animation-skills) for local links.
