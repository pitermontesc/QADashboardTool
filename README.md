# QA Dashboard Tool

A local app to log day-to-day tests (functional, exploratory, re-test…) and large suites (Smoke, Regression), with a metrics dashboard and Jira tickets loaded as buttons.

Written in TypeScript end to end: React UI, Node (Express) server and a domain model shared by both. The UI can be switched between English and Spanish.

> 📘 **Going to use the app?** Read the [step-by-step user guide](docs/USER-GUIDE.md), with screenshots of every screen.

## Requirements

Node.js 20 or later.

## Usage

```bash
npm install     # first time only
npm start       # builds and opens the app at http://127.0.0.1:8765
```

On macOS you can also double-click `Start QA Dashboard.command`. If you downloaded the repository as a ZIP instead of cloning it, macOS blocks the file the first time: allow it in **System Settings → Privacy & Security → Open Anyway**.

The app opens in its own window. Keep the terminal open while you use it; `Ctrl+C` closes it.

### Desktop app

```bash
npm run desktop        # builds and opens the app in an Electron window (no terminal or browser)
npm run desktop:pack   # generates release/mac-*/QA Dashboard.app
npm run desktop:dist   # .dmg and .zip installers for Apple Silicon (arm64) and Intel (x64)
```

Shortcuts (also in the app menu):

| Shortcut | Action |
| --- | --- |
| `⌘N` or `N` | New run |
| `⌘1` `⌘2` `⌘3` `⌘4` | Dashboard, Runs, Types & settings, Team |
| `⌘F` or `/` | Search runs |
| `⌘R` | Refresh Jira tickets |
| `⌘K` | Claude assistant |
| `⌘↵` / `Esc` | Save / cancel the form |

The window remembers its size and position. Drag `QA Dashboard.app` to `/Applications` and open it like any other app. `desktop:pack` builds for the Mac that packs it; the installers for both architectures are built by `npm run desktop:dist` (`release/QA-Dashboard-<version>-{arm64,x64}.{dmg,zip}`). The app is **not signed**. An app you packed yourself opens directly; one you received (Slack, AirDrop, a download) is blocked the first time: allow it in **System Settings → Privacy & Security → Open Anyway**, or run `xattr -dr com.apple.quarantine "/Applications/QA Dashboard.app"`. On current macOS, right-click → Open no longer skips this check. Jira links open in the browser. If `npm start` is already running, the desktop app reuses that server.

### Team view

The **Team** tab (`⌘4`) brings every QA's runs and reports together with no server. Each one chooses the same folder that the team syncs (Google Drive, Dropbox, iCloud, OneDrive…). Each app writes only its own file there, `<name>--<id>.qa-team.json`, and reads everyone else's:

- **What goes in the file:** the app's runs, its QA reports (no process, log path, queue state or Jira comment draft), what waits in its queue (kind, ticket, site and when it was queued) and its test types' names and colors. Never the Jira connection, the settings or the QA profile.
- **When it is written:** when the data or the name changes, at most once a minute, and at least once an hour so the others see the app is active. It is written to a hidden temporary file and renamed, so a sync app never uploads half of it.
- **Reading the others:** every file is checked like an import (the same limits and link rules). One that cannot be read is listed under **Files that could not be read**, never fatal. If two files claim the same app, the newest wins.
- **Identity:** the app's team id is made once and kept. Importing a backup does not bring someone else's.
- **What the tab shows:** the team's totals for the period (a Jira bug found by two people counts once), a row per person (with what they are running and how long ago their file was updated), the tickets validated with the orchestrator and by whom, and the latest runs. A teammate's report opens read only.
- **No ticket validated twice:** a ticket card says when a teammate is validating it (**Luis Torres is validating it · 12 min**), has it queued, or validated it on that site (**Marta Gómez validated it on 11/25/2026: PASSED**). Launching one a teammate is running or has queued takes a second click (**Run anyway?**). **Validate all** leaves those tickets unchecked and says who has them. When a queued ticket's turn comes, it is skipped if a teammate is validating it, or validated it on that site after it was queued. A teammate's running and queued runs count while their file is less than 2 hours old (a live app writes it every hour); a validation counts until this app validates the ticket again. BLOCKED and test-mode runs validate nothing. The folder is read every minute, so two Macs that start the same ticket within that minute can still overlap.
- **Leaving the team** takes this app's file out of the folder. The demo has a team folder of its own with two sample teammates.

### Releases and updates

New versions are [GitHub releases](https://github.com/pitermontesc/QADashboardTool/releases). To publish one:

1. Bump the version (`npm version X.Y.Z --no-git-tag-version`) and write its `## [X.Y.Z]` section in `CHANGELOG.md`.
2. Commit and push, then tag it: `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. The **Release** workflow (`.github/workflows/release.yml`) checks that the tag is the `package.json` version, runs lint, types and tests, builds the four installers on macOS and creates the release with the CHANGELOG section as notes (`scripts/release-notes.ts`).

The app asks `https://api.github.com/repos/pitermontesc/QADashboardTool/releases/latest` 10 s after it starts and every 6 hours (no token; a generic `User-Agent`). A newer version shows in the header and in **Types & settings → App version** with the installer for the Mac's architecture and the steps to install it; **Help → Check for updates…** checks right away. A failed check (no connection, GitHub's limit) is shown on the card and never stops the app. The demo does not check.

| Variable | Purpose | Default |
| --- | --- | --- |
| `QA_DASH_PORT` | Server port | `8765` |
| `QA_DASH_DATA` | Data folder | macOS: `~/Library/Application Support/QA Dashboard` |

## Onboarding another QA

The checklist for another team member to use the app and the QA skills with their own account is in [docs/NEW-QA-ONBOARDING.md](docs/NEW-QA-ONBOARDING.md): installation, Claude Code and Claude in Chrome, their QA profile (`~/.config/avm-qa/profile.json`, so the skills assign tickets to them and not to someone else), the app settings and a final check.

**Types & settings → Set up this Mac** checks what runs with Claude need, on the Mac running the app:

| Check | How | If it is missing |
| --- | --- | --- |
| Claude Code installed | the `claude` command (`~/.local/bin`, Homebrew or the login shell's PATH) | **runs are refused** |
| Signed in to Claude Code | `claude auth status` | **runs are refused** |
| QA skills | the configured skills against `claude plugin list --json` (with each plugin's prefix) and the personal, synced and runs-folder skills | **runs that use it are refused** |
| avm-qa-skills version | the plugin's version in `claude plugin list --json`, or its `.claude-plugin/plugin.json` | advice: below 2.5.0 the orchestrator ignores the approvals and returns no PASSED W/F bugs (never blocks a run) |
| Claude in Chrome connected | Claude Code's connection file for Chrome (or Edge, Brave, Chromium) | advice: runs without the browser end BLOCKED |
| QA profile | `~/.config/avm-qa/profile.json` with `tester.name` and `tester.accountId` (filled in from **My QA profile**: the tester from the Jira account, the TC executor searched in Jira by name; optionally the tester's Slack member ID, `tester.slackUserId`, so the orchestrator sends them a Slack notice per bug it creates) | advice: the skills use the Jira account |
| Jira | the Jira connection | advice: no tickets for the orchestrator |

What is missing shows how to fix it, with the command to copy. A check that could not be done (for example, skills on an older Claude Code) does not stop runs. The app checks when it starts, every 5 minutes, with **Check again**, when you come back to the window while something is missing, and before a launch if the last check is more than a minute old or failed, so a fix counts right away. A configured skill that Claude Code has only under another plugin prefix is switched to that name (it says so on the card). While something required is missing, the dashboard says what and links to the card.

## Demo

`npm run demo` (or `npm run demo:en`) opens the app at `http://127.0.0.1:8790` with sample data in a temporary folder that is reset on every start. Jira, Claude Code and translation are simulated (`src/server/demo.ts`): Claude runs write their activity step by step and report a sample result, and nothing leaves the machine. In the desktop app it is under **Help → Open demo (sample data)**. The script for presenting it is in [docs/DEMO.md](docs/DEMO.md).

## Jira tickets

In **Types & settings → Jira connection**, enter the site (`https://your-site.atlassian.net`), your email and an API token (id.atlassian.com → Security → API tokens). The default JQL loads the tickets assigned to you in the last 14 days:

```
assignee WAS currentUser() AND updated >= -14d ORDER BY updated DESC
```

To load the tickets of a **board**, paste its link in the *Board* field as you copy it from the browser, including the people filter if it has one:

```
https://your-site.atlassian.net/jira/software/projects/ABC/boards/1?filter=assignee+IN+(...)
```

The app takes the site and the filter from the link, requests the tickets from the Jira Agile API and leaves out the ones that are already done. The JQL field becomes an optional extra filter. Tickets refresh on their own every 5 minutes and when you return to the window, with a notice when a new one lands in On Develop or On Staging; **Refresh from Jira** on the dashboard queries the board again right away.

Tickets in **On Develop** or **On Staging** have the **Run QA orchestrator** button: it runs Claude Code in the background with `/avm-qa-skills:avm-qa-orchestrator <TICKET>` (requires the `claude` command and the skill installed). The skill sizes the ticket and, on a small one, runs only some of its agents; the **Full** button next to it asks for full coverage, every agent whatever the size (slower and uses more tokens). The first time, both open an **approvals** dialog with the orchestrator's gate questions (data changes it may make on the site, one setting in one shop, other, full coverage, and the developer to return the ticket to, filled in from Jira); once confirmed they are saved, the buttons launch with them straight away (the developer comes from Jira at launch) and the card's **⚙** opens the dialog to change them. The answers travel in the prompt as a `TESTER APPROVALS` clause (`avm-qa-skills` 2.5.0 or later). On PASSED W/F, the report lists the bugs the orchestrator prepared: the tester picks and creates them on Jira (active sprint, `Relates` link, GIF from Downloads), and each one is announced with one Slack line through the tester's own Incoming Webhook. Before publishing the QA comment, the verdict and the developer can still change.

The **Smoke** suite card has one button per configured site (by default **Smoke on QA** and **Smoke on STG**, against test.alpinedatasolutions.com and staging.alpinevm.com), a line saying what the smoke is and **What it covers**, which lists its 22 areas by priority, what it leaves out and QA next to STG (from `src/shared/smokeCoverage.ts`, kept in step with the `avm-smoke-tester` skill), and the **Regression** card has the **Run regression** button. The highlighted **Regression**, **Functional** and **Performance** cards also say what their suite is, and **What it covers** opens what it runs, its verdicts and what it leaves to the other suites (from `src/shared/suiteCoverage.ts`, kept in step with the `avm-regression-runner` and `avm-qa-orchestrator` skills and the 1-user checks). The sites, the Jira statuses that are ready for the orchestrator, the test run domains and the skills (by default `/avm-qa-skills:avm-qa-orchestrator`, `/avm-qa-skills:avm-smoke-tester` and `/avm-qa-skills:avm-regression-runner`) are configured in **Types & settings → Sites & skills**. Every run tells the skill the URL of its site and to open that URL even where the skill names another host, so a site that moves only needs its URL changed there. Runs execute with no window and no questions (`claude -p --chrome --permission-mode auto` in `~/qa-dashboard-runs`, with their log in `logs/`); the dashboard marks them as **Running** in the header, on the suite card or on the ticket card, and their report shows the live activity and a button to stop them. Runs on the same site go **one at a time** (they share Chrome, the test users and the data): a run asked for while its site is busy waits in that site's queue and starts by itself 30 s after the site is free, while QA and STG run in parallel. **Validate all** queues every ready ticket per site: tickets last BLOCKED by the environment last, then the most urgent Jira priority (one level up every 30 days of age), the shortest expected run (median of earlier runs of the same ticket type) and the oldest, with each epic together and a ticket after the one it is blocked by. A ticket BLOCKED by the environment is retried once; an expired sign-in session pauses its site at once (the run waits first in line, its retry kept), two such runs in a row pause the site, and Claude's usage limit pauses every site with runs waiting. The queue is saved and survives a restart, and a finished batch shows a summary. Launching the orchestrator assigns the ticket to the tester in Jira (the click is the approval); Claude does not write in Jira itself, since the connector's writes need an approval nobody can give in a run with no window: it prepares the QA comment and the steps after it (transition, assignment back, `[TC]` board items), and the report publishes them in one click with the QA's Jira token, stopping at the first that fails and going on from there next time. Every run launched with Claude (orchestrator, smoke, regression) appears in Runs as "In progress" as soon as it is launched; when it finishes, Claude reports the verdict to `POST /api/automation/:id/result`, and the app completes that run and shows it in the **Automated QA runs** section.

Each ticket appears as a button on the dashboard; clicking it opens a new run with the ticket and title already filled in.

## Data and security

- Everything is stored in `qa-tests.json` in the data folder (see `QA_DASH_DATA`), outside the repository; the browser and the desktop app share the same file. That file contains the Jira API token and is created with `0600` permissions.
- The server listens only on `127.0.0.1` and only answers its own page: it rejects requests with an external `Host` or with an `Origin` other than its own (another local port included), refuses changes that are not JSON, and sends `X-Frame-Options: DENY` and a Content-Security-Policy.
- Each Claude run gets a secret report key in its report URL (`/api/automation/<id>/result/<key>`); a result without that key is refused. The key is stored only as a hash and never reaches the UI.
- The Jira token is kept only for the site it was saved for (the site must be `https://`).
- The token is never sent to the UI; the API only reports whether one is saved.
- **Types & settings → Data backup** exports JSON or CSV and imports a JSON backup.
- **Automatic copies:** the first change of each day copies `qa-tests.json` to `backups/` in the data folder (the last 14 days are kept), and so do an import and a restore (the last 10 of those). They hold the Jira token too, so they are `0600` like the data file. The same card restores a copy or takes one by hand. Saving writes a temporary file, flushes it to disk and renames it, so a crash or a power cut leaves either the old data or the new, never a half-written file.
- **App log:** `logs/app.log` in the data folder records what the app launched, queued, skipped or paused, run results, Jira failures, imports and restores, and unexpected errors with their stack. It rotates at 1 MB (`app.log.1` keeps the previous one). The Jira token, report keys and authorization headers are replaced with `<hidden>`/`<key>` before anything is written. **Help → Show the app log** opens it in Finder; **Data backup → Copy the last lines** copies the end to share it. Each Claude run still has its own step log in `~/qa-dashboard-runs/logs/`.

## Development

```bash
npm run dev         # server with reload + Vite at http://localhost:5173
npm test            # Vitest: logic, API and UI
npm run test:coverage  # the same, with coverage (HTML report in coverage/); fails below the floor in vite.config.ts
npm run typecheck   # strict TypeScript, client and server
npm run lint        # Oxlint (rules in .oxlintrc.json): errors fail, warnings are reported
npm run build       # builds to dist/
```

**CI.** Every push to `main` and every pull request runs [`.github/workflows/ci.yml`](.github/workflows/ci.yml) on GitHub Actions: lint, typecheck, tests with the coverage floor, and the build. The coverage report is attached to the run as an artifact. The desktop app is not packed in CI (it is packed on a Mac with `npm run desktop:pack`).

### Structure

```
src/
  shared/    Domain model and pure logic (types, dates, statistics)
  server/    REST API: validation (zod), persistence, Jira client
  desktop/   Electron main process (desktop window)
  client/    React UI
tests/       Statistics, API (real server on a temporary port) and UI (jsdom)
performance/ Submodule: the JMeter scripts of the critical scenarios (private repository)
```

`performance/` is a git submodule pointing to a **private** repository, `avm-perf`: the plans name the test environment, its Keycloak client and the AVM API, which must not be public. This repository only records which commit of it goes with each version. With access to it:

```bash
git clone --recurse-submodules https://github.com/pitermontesc/QADashboardTool.git
git submodule update --init performance   # in a copy cloned without it
```

Without access the folder stays empty and the app works the same: it neither builds nor packages it. After committing inside `performance/`, push there first, then commit the new submodule pointer here.

### Decisions

- **Persistence in a JSON file** with atomic writes instead of a database: there are only a few runs per day, and this way there are no native dependencies to compile. `Store` isolates access in case it is worth changing some day.
- **Validation at the edge:** every API input goes through zod schemas; the rest of the code works with already validated types.
- **Pure metrics logic** in `src/shared/stats.ts`, with no React or Node dependencies, so it can be tested in isolation.
- **Injectable Jira:** the server receives the `fetch` function, so tests simulate Jira without network access.

### API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/state` | Settings (with `launchApprovals`, the approvals dialog's defaults), runs and Jira status, `slack: {configured, hint}` (never the webhook URL), `setup`: what this Mac has for runs with Claude (null until the first check ends), and `team.claims`: the tickets teammates are validating, have queued or validated |
| POST | `/api/runs` | Creates a run (`testMode: true` marks a rehearsal: listed, but left out of the dashboard's numbers) |
| PUT / DELETE | `/api/runs/:id` | Edits or deletes a run |
| POST | `/api/scenarios` | Creates a critical scenario of the app under test (module, priority, steps, API calls, load, SLA, script coverage) |
| PUT / DELETE | `/api/scenarios/:id` | Edits or deletes a scenario |
| POST | `/api/scenario-checks` | `{ids, site?}`: runs each scenario's JMeter script with 1 user on `site` (`test`, the default, or `stage`), one after another (read scenarios with a script only), and answers at once; the results arrive in the state. A scenario already running or waiting is not added twice. While a round runs on one site, asking for the other answers 409. A check that finds something saves a report for developers in `perf-reports/`, next to the data file, and the check points to it (`report`) |
| GET | `/api/scenario-checks/live` | What the checks of the current (or last) round said while they ran, by scenario in the order they started: `{roundStartedAt, scenarios: [{scenarioId, startedAt, finishedAt, dropped, lines: [{at, text}]}]}`. Only in memory; each scenario keeps its last 1,500 lines, without tokens or emails |
| POST | `/api/scenario-checks/:id/jira` | `{project, issueType, summary, description}`: creates a Jira issue (unassigned) for that scenario's last check and saves its key on the check (`jira`). Once per check: 409 if it was already reported |
| DELETE | `/api/scenario-checks/:id` | Stops the check of that scenario, or takes it out of the line; the rest go on |
| DELETE | `/api/scenario-checks` | Stops the check in progress and empties the line |
| POST | `/api/scenario-calls/check` | Asks Test and Stage now which version of their app they run and reads its public code (no sign-in) for the scenarios' calls, even on the version checked last time; answers at once and the result arrives in the state (`perf.calls`). The app also does it when it starts and every 6 hours, then reading the code only for a new version or new calls. Needs `performance/` with `tools/callcheck.py`: 400 without it |
| POST | `/api/scenario-calls/apply` | `{scenarioId, method, path, to}`: what the QA confirmed for a call on the list (404 otherwise). `to` is the path that replaces it (`/api/…`, no spaces, `?`, `#` or `..`; 400 otherwise) or `null` to remove it. The call's time is cleared and a note in the scenario's language keeps the old path; then its file in `performance/` and the plan built from it change. Answers `{scenario, files: {rebuilt, byHand, notInFiles, errors} or {problem, message}, perf}`. 409 while that scenario is being checked, or if it already has the new call |
| POST | `/api/scenario-calls/keep` | `{scenarioId, method, path}`: keeps a call on the list as it is, hidden while the same sites miss it |
| DELETE | `/api/scenario-calls/kept` | Shows again every call kept |
| POST | `/api/scenario-answers/accept` | `{scenarioId, site, call}`: the answer of that call on that site, listed in `perf.answers` because its shape (field paths and JSON types, never values) differs from the accepted one, becomes the accepted one; the next checks compare with it. 404 if it is not on the list. Each 1-user check takes in the shapes `check.py` says (v1.47.0): the first one seen is accepted, and an answer back to the accepted shape leaves the list by itself |
| PUT | `/api/scenario-modules` | Saves the modules the scenarios must cover (the coverage map) |
| POST | `/api/scenario-reviews` | Records the two-weekly review of the scenarios, with optional notes |
| POST | `/api/scenario-import` | Imports a scenario catalog: `merge` updates by module and title and adds the rest, `replace` drops the others |
| PUT | `/api/settings` | Saves the settings: types, environments, ticket URL, language, theme, and sites & skills |
| POST | `/api/import` | Replaces the data with a backup (and the QA reports, if the backup has them). A copy of the current data is kept first; 409 while a run is in progress or queued |
| GET / POST | `/api/backups` | Lists the automatic copies of the data (`{dir, items}`, newest first; `dir` shows the home folder as `~`), or takes one now |
| POST | `/api/backups/:name/restore` | Restores the runs, reports and settings of a copy (the Jira connection is kept); a copy of the current data is kept first; 409 while a run is in progress or queued |
| GET | `/api/work-report` | The work report of a sprint of the Jira board, a week or a month: `?span=sprint\|week\|month&back=N` (0 = this one, 1 = the one before…) `&lang=es\|en`; returns `{name, period, label, empty, counts, jiraError, html, text}`: the standalone HTML file and the short text for a channel. `counts.tcsCreated` is null without Jira or when it fails (`jiraError` says why); a sprint needs a connected board (409) |
| GET | `/api/work-reports` | The work reports the app saved on its own when a sprint, a week or a month ended (`{dir, items}`, newest first) |
| GET | `/api/site-logins` | The saved sign-ins per site (`{available, logins: [{site, username, urlChanged?}]}`; `urlChanged` when the site URL points to another address than when the password was saved); passwords never come back |
| PUT | `/api/site-logins/:site` | Saves a site's username and password for its current URL (`{username, password?}`; without a password, keeps the saved one, unless the site URL changed address), encrypted with the macOS Keychain |
| DELETE | `/api/site-logins/:site` | Deletes a site's saved sign-in |
| POST | `/api/site-logins/:site/test` | Signs in to the site now in Chrome with its saved sign-in (refused while a run uses the site) |
| GET | `/api/log` | The last 300 lines of the app log (`{file, lines}`) |
| POST | `/api/setup/check` | Checks the Mac again (Claude Code, its sign-in, the configured skills, Claude in Chrome, the QA profile, Jira) and returns the state |
| POST | `/api/updates/check` | Asks GitHub for the latest release now and returns the state (`update`: `{current, arch, latest, available, checkedAt, error}`) |
| GET / PUT | `/api/profile` | Reads or saves the QA profile the skills read (`~/.config/avm-qa/profile.json`): `{tester, tcExecutor}`, each `{name, accountId}` (`tcExecutor` may be null); `tester` may also have `slackUserId` (a Slack member ID such as `U0123ABCD45`; empty removes it). Other keys in the file are kept; PUT returns `{profile, setup}` |
| GET / PUT / DELETE | `/api/team` | The team view (`{folder, name, ownFile, writtenAt, readAt, error, members, problems}`, this Mac first); PUT `{folder, name}` joins or changes the shared folder (created if its parent exists); DELETE leaves it, taking this app's file out |
| GET | `/api/team/folders` | Synced folders found on this Mac (Google Drive, OneDrive, Dropbox, Box, iCloud), to suggest where the team folder goes |
| GET | `/api/jira/myself` | The Jira user of the saved token: `{name, accountId}` |
| GET | `/api/jira/assignee/:key` | Who a Jira issue is assigned to now, for a bug's Slack notice: `{assignee: {name, accountId} \| null}` |
| GET | `/api/jira/developer/:key` | Who to give a ticket back to, for the approvals dialog: `{dev, source}`, its assignee (`assignee`) or, if it is already the tester's, the person it was taken from in its changelog (`changelog`); `{dev: null, source: "none"}` if neither |
| GET | `/api/jira/users` | Active Jira people whose name or email matches `?query=` (2+ characters): `[{name, accountId}]` |
| PUT | `/api/jira/config` | Saves the Jira connection |
| POST | `/api/jira/refresh` | Reloads the tickets from Jira |
| POST | `/api/orchestrator/:key` | Launches the QA orchestrator on a loaded ticket, on the site its Jira status maps to (409 if the status is not ready or the ticket is already running or queued). Optional `{fullCoverage: true}` runs every agent of the skill whatever the ticket size. Optional `approvals: {data, settingNote, other, dev}` (the approvals dialog) adds the TESTER APPROVALS clause to the prompt and become the saved approvals (`settings.approvalsConfirmed` turns true); `dev: null` takes the ticket's previous assignee at launch. `{saved: true}` instead launches with the saved approvals. Like smoke and regression: 200 with the run, or 202 `{queued, position}` if its site is busy |
| POST | `/api/smoke` | Launches the smoke test on a site (`{site}`, a site id from Sites & skills). Every launch (orchestrator, smoke, regression, Validate all) answers 503, recording and queueing nothing, while Claude Code is missing, signed out or without the run's skill |
| POST | `/api/regression` | Launches the regression (`{run}` test run link, optional `{dryRun: true}` for test mode: nothing is created or marked) |
| POST | `/api/queue` | "Validate all": queues the given tickets (`{keys}`), each on its site, in the app's order; optional `approvals` (as for one ticket, without `dev`: each goes back to its previous assignee) apply to all of them; returns the state |
| DELETE | `/api/queue/:id` | Takes a run out of the queue |
| POST | `/api/queue/:id/move` | Moves a queued run one place within its site (`{direction: "up" \| "down"}`) |
| POST | `/api/queue/resume` | Resumes a site's queue paused because Claude could not start (`{site}`) |
| POST | `/api/automation/:id/result/:key` | Claude reports the run's result (verdict, summary, details). `:key` is the run's report key from its prompt; without it the result is refused (403) |
| GET | `/api/automation/:id/activity` | What Claude is doing: steps read from the run's log, and the log path |
| POST | `/api/automation/:id/stop` | Stops a run in progress; it is closed as BLOCKED (409 if it already has a result) |
| DELETE | `/api/automation/:id` | Deletes a QA report (stopping its run and removing its "In progress" run first, if it had not finished) |
| PUT | `/api/automation/:id/bugs` | Edits the bugs of a finished report (`{lang, bugs}`) |
| POST | `/api/assistant` | Assistant: `{messages}` → `{reply, actions}`; actions are only proposed, and the app runs them if the user confirms |
| POST | `/api/automation/:id/translate` | Translates Claude's report into the requested language (`{lang}`) |
| POST | `/api/automation/:id/jira-publish` | Publishes on Jira what Claude left ready: the QA comment (optional edited `{body}`), then its steps in order (transitions, assignments, new issues); stops at the first that fails and goes on from there next time |
| POST | `/api/automation/:id/jira-comment` | Same as `jira-publish` (the name before 1.24.0) |
| POST | `/api/automation/:id/jira-comment/dismiss` | Dismisses the Jira comment, or restores it with `{dismissed: false}` |
| PUT | `/api/automation/:id/verdict` | Before publishing an orchestrator's QA comment: `{verdict, dev?, body?}` changes the verdict line of the comment, the ticket's transition (Passed QA 81, In Progress 21, Blocked 51), the run's result and its test run, and the developer it is assigned back to (409 once anything was published) |
| POST | `/api/automation/:id/prepared-bugs` | Creates the PASSED W/F bugs the orchestrator prepared, as picked and edited: `{bugs: [{index, summary, assignee: {name, accountId}}]}`. Each one, in order: create (active sprint), description, `Relates` link to the ticket, the GIF from `~/Downloads`, read-back and the Slack line. A bug that has its key is never created again: calling it again goes on from the step that failed |
| PUT | `/api/slack` | Saves the Slack Incoming Webhook for the bug notices (`{webhook}`, `https://hooks.slack.com/services/…`; empty removes it). Returns `{configured, hint}`: the URL never comes back |
| POST | `/api/slack/test` | Sends a test line to the saved webhook |
