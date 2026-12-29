# Releasing

`@plaindebug/core` and `@plaindebug/cli` share one version. Merging a higher version into `master` publishes both.

## Each release

1. On a new branch from `master`, run `npm run release:version -- patch` (or `minor`, or an exact version such as `0.2.0`). It updates both packages, the lockfile and the version in the PR check examples.
2. Commit, open a pull request and merge it.
3. The `release` job in `.github/workflows/ci.yml` waits for the other checks, publishes core and then the CLI, and creates the tag and GitHub release. Look at it in the Actions tab.

## Which number

The PR check examples pin `major.minor`, so users get patch releases without doing anything.

- **patch:** fixes that will not make a passing PR fail.
- **minor:** stricter rules, or changed CLI options.

With `minor`, the website's example can show the new version a few minutes before npm has it.

## One-time setup on npmjs.com

The job publishes through npm trusted publishing, so no token is stored. For each of the two packages, open **Settings > Trusted publishing**, choose **GitHub Actions** and enter:

| Field | Value |
| --- | --- |
| Organization or user | `nehalbandal` |
| Repository | `plaindebug` |
| Workflow filename | `ci.yml` |
| Environment name | leave empty |
| Allowed actions | allow `npm publish` |

A new entry expires unless it publishes within 2 days, so add it just before a release. npm does not check the values when you save: a typo only shows up as a failed publish.

After the first successful release, set **Publishing access** to "Require two-factor authentication and disallow tokens" on both packages.

## If the job fails

Fix the cause and re-run the job. It skips whatever is already on npm. A new version can take a few minutes to appear there.

Renaming `ci.yml` breaks publishing until the trusted publisher entries are recreated.
