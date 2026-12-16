# claude-mods

## Clean up after yourself

Always leave the computer as you found it. It also runs CI jobs, so a forgotten process breaks other projects.

- **Processes.** Before you end a turn, check with `ps` that nothing you started is still running, unless the user asked for it to stay.
- **Mass test runs** (mutation checks, loops of `claude plugin test`): that command starts one child process per test file, so stopping the parent alone leaves the children running. Start each run in its own process group, kill the whole group on a timeout, and run no more than 4 at a time.
- **Files.** Delete temporary folders, backups and logs as soon as they are not needed.
- **Trial sessions and mods.** Delete the transcripts of test sessions, the test data they wrote to `~/.claude/plugins/store`, and trial copies of mods once the release is out.
- **Branches.** Delete a branch, local and remote, once its pull request is merged.
- **Only your own.** Before you stop or delete anything, make sure this session created it. If you cannot tell, ask.
