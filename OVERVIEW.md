Cleans up what Paseo leaves behind: subagents stuck as running, and agents, workspaces and
projects nobody has used in a week. It adds a **Cleanup** entry to the sidebar header, with the
number of stuck subagents beside it.

## Stuck subagents

A Claude background subagent that is cut off, for example when its parent session ends, can be
left with no outcome in either transcript, and Paseo then lists it as running forever. The plugin
lists, per Claude agent, the subagents whose transcript has no outcome and has been silent for
over an hour. Purging appends Claude Code's own interrupt record (`[Request interrupted by user]`)
to each transcript, so Paseo replays the subagent as canceled. An idle parent agent is reloaded
so its track updates at once; a running one is not, because a reload interrupts its turn. The
count beside the sidebar entry refreshes every five minutes and after each purge.

## Stale agents, workspaces and projects

- Agents that are not running and have had no update or user message for seven days can be
  archived.
- Workspaces with no running agent and no activity for seven days can be archived. Activity is the
  newest of the workspace's own activity time, its last user message, and every agent in it, matched
  by workspace or directory: an unarchived agent's last update or user message, an archived one's
  last user message. The creation time counts only when none is known, and a workspace with no
  known time is not offered. A missing folder is shown but never makes a recent workspace stale.
  Pinned workspaces are skipped. Archiving a Paseo worktree deletes its folder, so a worktree with
  uncommitted changes, commits not on its base branch, or unknown git state is listed as kept and
  never offered.
- Projects with no active workspace can be removed. Removing one archives nothing else and does
  not delete its folder.

Each item has its own button, and each section has one for all of its items. Every button rescans
first and skips items that are no longer stale.

## What it touches

The plugin reads Claude transcripts under `~/.claude`, `CLAUDE_CONFIG_DIR` and Paseo profile homes
on the daemon machine, appends to stuck subagent transcripts, checks whether workspace and
project folders exist, and removes projects through the daemon's `paseo project delete` command.
Agent and workspace archiving goes through the Paseo app's connection. Nothing is sent over the
network.
