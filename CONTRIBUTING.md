# Contributing

## Versions

Each mod carries its own version in its `.claude-plugin/plugin.json`, following [Semantic Versioning](https://semver.org/), and its own `CHANGELOG.md`. An installed mod updates only when that version changes.

To release a change to a mod:

1. Change the mod under `plugins/<mod>/`.
2. Run `claude plugin validate plugins/<mod>` and `claude plugin test plugins/<mod>`.
3. Raise `version` in `plugins/<mod>/.claude-plugin/plugin.json`: patch for a fix, minor for a new feature, major for a change that breaks stored state or options.
4. Add an entry for the new version to `plugins/<mod>/CHANGELOG.md`.
5. Commit on a branch, open a pull request, and squash-merge it into `main`: the catalog serves what `main` holds.

## Adding a mod

1. Put the mod in `plugins/<mod>/`, with its own `CHANGELOG.md` and its pictures in `docs/`.
2. Add an entry for it to `.claude-plugin/marketplace.json`, its `source` set to `./plugins/<mod>`.
3. Add a section for it to the root `README.md`, the only one in the repository, in both its English and its Russian part.
4. Run `claude plugin validate .` to check the catalog, and the two commands of step 2 above for the mod.

## License

[MIT](LICENSE)
