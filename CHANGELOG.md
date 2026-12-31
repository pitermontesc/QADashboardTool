# Changelog

This project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.50.0] - 2026-12-31

### Added
- **What Regression, Functional and Performance cover.** Like the Smoke card, the highlighted **Regression**, **Functional** and **Performance** cards say in one line what the suite is, and **What it covers** opens the details. **Regression** lists the 18 sections it opens first, the order it works in, what it leaves in testomat.io and Jira, and its verdicts, decided by bug severity. **Functional** lists the orchestrator's agents, how many work by ticket size, the data it may change and its verdicts. **Performance** says what the 1-user check measures, how many scenarios only read and how many write, and when the JMeter load tests run. Each says what it does not cover, and which suite covers that instead. Each **What it covers** button is now named after its dialog (**What the smoke covers**, **What the regression covers**…), for screen readers.

## [1.49.0] - 2026-12-30

### Changed
- **The approvals dialog no longer opens on every ticket.** It opens the first time you launch the orchestrator. Once you confirm your answers, they are saved: **▷ Run QA orchestrator**, **Full**, **Validate** in *Your day* and the assistant launch with them straight away, and the developer comes from Jira at launch, as in **Validate all**. To change the answers for one launch, use the new **⚙** button at the end of the ticket card. The button's tooltip says which way it will go. If you already launched with approvals before this version, nothing is asked again.
- **A clearer approvals dialog.** It has a **Full coverage** box, says that the answers are saved and where to change them, and no longer shows the developer's Jira accountId (it is in the name's tooltip). The note that Chrome need not be free now shows only in **Validate all**.

## [1.48.0] - 2026-12-29

### Added
- **What the smoke covers.** The Smoke card now says what the smoke is (**22 areas · happy path only · creates no data**), and **What it covers** opens the 22 areas grouped by priority with what each one checks, which failures make the run NO-GO (Core and Critical, areas 1-11) and which only GO W/C (High and Medium, 12-22), what a smoke does not cover (records created or changed, calculations, permissions per role, integrations, uploads, mobile, performance) and QA next to STG with each site's URL. The demo's smoke reports now have the 22 areas, named as the skill reports them (**1. Login + Dashboard** … **22. Tools**), so its changes since the previous smoke compare area by area. Goes with `avm-qa-skills` 2.6.0, whose smoke tester knows QA at test.alpinedatasolutions.com, runs unattended when the app launches it and reports one module per area.

## [1.47.0] - 2026-12-29

### Added
- **Answers that changed.** The app under test changes its answers too (a field renamed, gone, or sent as text instead of a number), and a script that reads a field that is gone fails without saying why. Each 1-user check now notes the shape of each call's answers that went well: the name and JSON type of each field, never its values. The first shape seen of a call on a site is the accepted one. When a later check sees another, a box in **Scenarios** lists it: the scenario, the call, the site, the fields no longer there, with another type or new, and whether the script reads one that is gone, with the script to change. A field under an empty list or a null object is not counted as gone, and null is no type change. **Accept the new answer…** makes it the one the next checks compare with, once you confirm it; an answer back to the accepted shape leaves the list by itself. Test and Stage keep their own. Needs the `avm-perf` copy whose `check.py` says the shape of the answers.

## [1.46.0] - 2026-12-28

### Added
- **Calls that changed in the app.** The app under test changes its API calls from one version to the next, and a script that asks the old one fails (Test's Close Work Order dialog moved from `…/auto-creation-count` to `…/close-preview`). A box at the top of **Scenarios** now says whether every call of the scenarios is still in the app of Test and Stage, and which version each runs. The app asks each site which version it runs when it opens and every 6 hours, and reads the site's public code (no sign-in) only for a new version or new calls; **Check now** reads it again. Each call no longer there says where it is missing (both sites, Test only, or not on Stage yet) and which words left the code. **Change…** offers the most similar paths of the same service, another path or removing the call, and shows what will change. Nothing changes until you confirm it. Then the scenario gets the new path, the call's baseline is cleared and its notes keep the old path, and its file in `performance/` and the plan built from it are updated (the notice names a plan written by hand, to change by hand). **Keep as is** hides a call while the same sites miss it. Needs the `avm-perf` copy with `tools/callcheck.py`.

## [1.45.0] - 2026-12-28

### Added
- **See the checks live.** Starting a 1-user check (one, Check all or a Write scenario) opens a window with what each scenario is doing, line by line, grouped by scenario in the order they run, each with its state: the script's steps and one line per call as it ends, with ok or FAIL, HTTP code, time and the call. The group running is open and follows the new lines; closing the window stops nothing, and **See it live** in the progress bar opens it again. It keeps the current round (or the last one) in memory, the last 1,500 lines per scenario, without passwords, tokens, emails or answers. Needs the `avm-perf` copy whose `check.py` says each call.

### Changed
- **Automated QA runs lists the last 10 days.** The dashboard section listed only the runs of today (and the latest 6 when there were fewer), so yesterday's smoke or last week's validations left it in the morning. Now it lists every run worked on in the last 10 days (today and the 9 days before); the count at the top still says how many are from today.

## [1.44.1] - 2026-12-28

### Changed
- **The Performance card says which scenarios Check all leaves out.** The count of checked scenarios includes the ones that write, but the button never runs them, so the card showed "29 of 29 scenarios checked" next to "Check all 27". Now, when some scenarios write, the card adds a line such as "2 write data: check them one by one, in Scenarios", and the button says "Check 27" instead of "Check all 27".
- **Closing a work order is checked only on Stage.** The `wo-close` script (scenario *Add spare parts and close a work order*) creates the invoice, moves stock and makes accounting events, so `check.py` runs it only with Stage chosen; on Test the check stops and says to choose Stage. Each check closes the next test work order of `work-orders-to-close-stage.csv` that has not been used. Needs the `avm-perf` copy with `STAGE_ONLY`.

## [1.44.0] - 2026-12-23

### Added
- **The user guide explains the skills and agents behind each button.** A new section, **Skills and agents behind each button**, says which `avm-qa-skills` skill each Claude button runs and which test type it logs (Functional, Smoke, Regression), lists the other skills of the plugin (the new `avm-edge-case-tester` included), and describes every agent of a Functional run with the model family it uses. The onboarding checklist points to it and asks for plugin 2.5.0 or later.
- **Full coverage also runs the edge-case explorer.** The **Full** prompt asks the orchestrator for its new A9 agent (plugin 2.5.0), which tries the edges the acceptance criteria do not spell out and leaves a ranked guide for manual testing in the report. With an older plugin the report marks A9 as blocked.
- **Check on Test or Stage.** A **Test | Stage** switch next to **Check all** in **Scenarios** says where the 1-user checks run; the app remembers it on this Mac and the dashboard uses it too. A round runs on one site, and each result says where it ran. Stage uses its own test user (`performance/work-orders/users-stage.csv`) and data files (`*-stage.csv`), and has no baselines yet. Needs the `avm-perf` copy with `check.py --site`; checks on Test work with older copies.
- **A report for dev when a check finds something.** A check with a failing call, a call over the limit or a call clearly slower than its baseline saves a report for the developers in `~/Library/Application Support/QA Dashboard/perf-reports/`, and the end notice says so. The scenario shows it in **Report for dev**: site, findings with HTTP codes and first answers, what the user does, every call, how to repeat it and notes. **Copy** copies it with its format for Jira or Slack; **Save** downloads the page.
- **Report a check in Jira.** **Create Jira ticket** in the report opens the issue ready to edit (project, type Bug, summary and the report as description) and creates it only when you click **Create in Jira**, unassigned. The check keeps the key and shows its link; each check is reported once.
- **Answer the orchestrator's questions before it starts.** **▷ Run QA orchestrator** and **Full** open a dialog with what the orchestrator asks at its gate in a chat: the data changes it may make on the site (create PIT test data; receive PIT POs; close PIT WOs and POs, never email or print; mass upload with PIT files; change a shop or site setting in one shop and restore it, with a note of which), anything else you allow, and the developer to return the ticket to, filled in from Jira (its assignee, or who it was taken from) and editable with the people search. The answers reach the skill as a `TESTER APPROVALS` clause it reads instead of asking (`avm-qa-skills` 2.5.0); what is not approved stays forbidden and those flows end BLOCKED with the unblock step. The prompt preview shows the clause, your choices become the next defaults and **Cancel** launches nothing. **Validate all** asks once for every ticket (each goes back to its own previous assignee), and a run the assistant proposes opens the same dialog. The app never asks whether Chrome is free: it already runs one run at a time per site.
- **Create the PASSED W/F bugs from the report.** On PASSED W/F, the orchestrator reproduces every High, Medium and Low finding again, records a GIF and returns a ready bug for each one that reproduced. **Bugs to create (PASSED W/F)** lists them with a checkbox, an editable title and assignee, the description and the GIF name; **Create N bugs on Jira** makes each one with your Jira token: in the board's active sprint, description set after the project automation runs, `Relates` link to the ticket, GIF uploaded from `~/Downloads`, a read-back and one Slack line. Each step shows done, failed (with Jira's or Slack's message) or skipped; a bug is never created twice, and **Retry the pending steps** goes on from the one that failed. A missing GIF or a failed Slack post never stops or undoes the bug.
- **Change the verdict and the developer before publishing.** Until anything is published, the QA comment has **Verdict** and **Return the ticket to**: the comment's verdict line (icon and word only), the transition (Passed QA 81, In Progress 21, Blocked 51), the assignment, the run's verdict and its record in Runs follow, and so do the `[TC]` hand-off steps.
- **Bug notices in Slack through your own webhook.** **Types & settings → Bug notices in Slack** takes a Slack Incoming Webhook (to your DM or a private channel) and has **Send test**. Each bug created from a report posts one line, without emoji: `[<link|AVM-XXXX>] [summary] [assignee] - bug found on [AVM-YYYY]`. In a chat run the skill sends it; in a run from the app only the app does, so it never arrives twice.
- **Set up this Mac checks the avm-qa-skills version.** It reads it from `claude plugin list` or the plugin's `plugin.json` and warns, with the fix, when it is older than 2.5.0. It never blocks a run; an unknown version shows **Not checked**.

### Security
- **The Slack webhook is a secret, like the Jira token.** It is kept only in the app's data file and its automatic copies (readable only by you), outside the settings: it never comes back to the screen (only its last characters), is not exported or shared in the team folder, and is hidden in the app log. Only a `https://hooks.slack.com/services/…` URL is accepted.
- **Nothing typed in the approvals dialog can change the prompt.** Quotes, brackets, semicolons, equals signs, backslashes, shell characters and line breaks are removed from the free text (setting note, other) before it reaches Claude, on the server too; the developer's accountId must look like one.
- **The GIF the app attaches must be a bare file name in Downloads.** A path from Claude's report is dropped, so a report cannot make the app upload any other file.

## [1.43.0] - 2026-12-22

### Added
- **Copy a bug's Slack notice from its report.** Each bug with a Jira key in a report has a copy button that copies the line the orchestrator sends by Slack for a bug it creates: `[AVM-7049] [title] [assignee] - bug found on [ticket]`, with whoever Jira has it assigned to now and the key linked to the bug when pasted in Slack. Runs the app launches cannot send it themselves, since they cannot write in Slack or Jira. If Jira cannot be read, the line is copied without the assignee and the app says so.

## [1.42.0] - 2026-12-22

### Added
- **Your Slack member ID in My QA profile.** **Types & settings → My QA profile** has an optional **Slack member ID** field for the tester (in Slack: your profile → ⋮ → **Copy member ID**). It is saved as `tester.slackUserId` in `~/.config/avm-qa/profile.json`, and the orchestrator in `avm-qa-skills` 2.3.0 uses it to send you a one-line Slack notice for each bug it creates. A value that is not a member ID (`U` and 8 to 11 capital letters or digits) cannot be saved, emptying the field removes it, and the rest of the file is kept as it was. **Use my Jira account** keeps the member ID you typed.

## [1.41.0] - 2026-12-22

### Added
- **Click "Bugs found" or "Cases executed" on the dashboard to see what makes up the number.** **Bugs found** lists the period's bugs with their Jira key and link, title, severity, module and the run that found them. A bug that several runs found with the same Jira key is one row that names every run. Runs that counted bugs without a report listing them (logged by hand, for example) appear under **Counted without detail**. **Cases executed** lists the runs that recorded cases, with their passed/failed/blocked counts. Both lists add up to the number on the card, leave out runs in test mode, and open each run's report.
- **The Team tab opens the same lists.** Click the team's **Cases executed** or **Bugs found** to see everyone's runs and bugs, with who logged or found each one, or click the cases or bugs number in a person's row to see only theirs. A bug two people found with the same Jira key is one row, and a teammate's report opens read only.

### Security
- **A saved site password is only used with the address it was saved for.** If a site's URL is changed in Settings to another address (another domain, port, or `http` instead of `https`), the app no longer sends the saved password there: it does not sign in on its own, **Try** is off, and the sign-in card says the URL changed until the password is typed again. Changing only the username does not carry the password over to the new address. Passwords saved before this version are tied to their site's current URL when the app starts.

## [1.40.0] - 2026-12-22

Not released: GitHub never started the build of its installers. Its change is in 1.41.0, under **Security**.

## [1.39.0] - 2026-12-21

### Added
- **A scenario that writes can be checked too, one at a time and confirmed each time.** Its row has **Check…**, which opens it; **Check once with 1 user** shows a notice that the check writes on the test environment, with the scenario's test data, and runs only after **Run it once**. **Check all** never includes it, and the app refuses a write check that was not confirmed or comes with others. The scripts decide which write plans can run: one whose effect cannot be undone stays out until the team agrees to it, and the app says so. Needs an up-to-date `performance/` folder.

## [1.38.0] - 2026-12-21

### Fixed
- **The Mac no longer goes to sleep in the middle of a check or a Claude run.** While checks, Claude runs or the queue are in progress, the app keeps the Mac awake; the screen can still turn off. On battery, a sleep used to cancel a whole **Check all**, because on waking the check counted the pause as a timeout. Closing the lid still puts the Mac to sleep.
- The regression warning said a new test run has about 1,066 cases. The suite has more (1,296 on December 18) and keeps growing, so the warning now says "more than 1,000".

## [1.37.0] - 2026-12-18

### Changed
- **The Performance suite is no longer empty when you highlight it.** Its card on the dashboard says how the last 1-user checks went and how many scenarios are checked, and has **Check all**. A run you log with that type, such as a load test, is shown apart.
- **Run regression says what happens without a test run.** The dialog warns that a new one is created in testomat.io with the whole suite (about 1,066 cases), that test mode creates none and reads the most recent one, and that a pasted run is the one used. The assistant gives the same warning before you confirm, and sends you to the dialog for test mode. Creating the run needs `avm-qa-skills` 2.1.0.

### Fixed
- The Performance card said that scenarios "are checked with 1 user" when they only can be.

## [1.36.0] - 2026-12-16

### Added
- **Check all the scenarios at once.** **Check all** in **Scenarios** runs, one after another, every scenario in the list that can be checked, and says about how long it takes. A bar that stays in view shows which one it is on, how long is left and **Stop all**. You can also add scenarios while another is checked, or take one out of the line. If sign-in fails, JMeter is missing or the environment does not answer, the rest are cancelled.
- **How the scenarios answer, at a glance.** Tiles on top count the scenarios that fail, are slow, answer well or were not checked, and each one filters the list. Each row shows its slowest answer against its limit.

- **Performance, on the dashboard too.** A card says how many scenarios fail, are slow, answer well or were not checked, lists the ones to review, and has **Check all**. A click on a number or on a scenario opens it in **Scenarios**.

### Changed
- **The Scenarios view is organized around the results.** The list is grouped by priority and each row has its **Check** button. The coverage map is behind **See by module**, and export and import are in **More**. An open scenario shows the result first, then what the user does and the data for the performance test.
- **The result is easier to read.** It says first whether every call answers, then shows each time as a bar with its limit, and how it compares with the baseline. Differences too small to mean anything say **Similar**.
- **The limit of each scenario is the one in its SLA**, and 2 s only when it names none: a heavy report allowed 5 s is no longer marked slow at 3 s.
- The notice at the end of a check opens that scenario.
- A scenario that cannot be checked says why when you open it.

## [1.35.0] - 2026-12-16

### Added
- **Check a scenario with 1 user, from the app.** A read scenario with its JMeter script in `performance/` has a new **Check with 1 user** button. It checks sign-in, runs the script with 1 user for a minute (about 2 minutes in all) and shows which calls fail and why, and how long each takes next to its baseline, with those over 2 s marked. The last result of each scenario is kept, and a notice tells when it ends.
  - It only reads and it is not a load test: scenarios that write never have the button.
  - One check at a time, and it can be stopped. Closing the app stops it too.
  - If something is missing (JMeter, the test user, the scripts folder), it says what and how to fix it. If sign-in fails, the script is not run, so the test user is not locked.

## [1.34.2] - 2026-12-15

### Fixed
- **The pages of Latest runs were easy to miss.** The buttons were only above the list, and with real notes a page is much taller than the window, so at its end there was no way on. **Older →** and **← Newer** are now below the list too, and from there the next page opens at its start.

## [1.34.1] - 2026-12-15

### Fixed
- **The indicator of what is running was cut off in the header.** With one run in progress it lost its end at almost any window width, in both languages. The header now measures its content and gives up the least important things first (labels, tab icons, logo), only when they do not fit, and the indicator gets shorter instead of being cut: from "Running · Orchestrator AVM-7057 · 12 min · 3 queued" to "AVM-7057 · 12 min · 3 queued". Its tooltip always says it all. Checked from 1600 to 900 px, the app's smallest width, in both languages.

## [1.34.0] - 2026-12-15

### Added
- **Latest runs has pages.** The dashboard section showed only the 8 most recent runs. **Older →** and **← Newer** now go through all of them, 8 at a time, and the header says which ones you are seeing.

### Fixed
- **Automated QA runs hid part of the day.** The dashboard section showed only the 6 latest runs, so on a busy day the first ones were missing. It now lists every run of the day, with how many there are, and still shows the latest ones of earlier days when today has fewer than 6.

## [1.33.0] - 2026-12-15

### Added
- **Work report by sprint, with the test cases created.** In **Types & settings → Work report**, **This sprint** and **Last sprint** come first, with the dates of the connected Jira board; weeks and months are still there. The report, its summary for Slack and the card now say how many **TCs were created** in the period (your `[TC]` items in Jira) next to the **TCs executed**, which used to be called cases. A TC carried over to the next sprint counts only in the one it was created in. Without Jira the report comes out as before, without that number. The app also keeps the report of each finished sprint on its own.

### Fixed
- When a work report could not be prepared, its card stayed on "Preparing the report…". It now says that it failed.

## [1.32.0] - 2026-12-15

### Fixed
- **Scenarios no longer mix languages.** With the app in English, the scenarios written in Spanish showed their titles, steps, SLA and notes in Spanish inside the English screen. Each scenario now keeps the language it was written in, and when the app is in the other one Claude translates its texts once, in the background, like the reports of runs; the view says so meanwhile. API paths, methods, numbers and names of screens are not translated. Changing the coverage or the script keeps the translation; editing a text translates it again. The Markdown and CSV exports come out in the app's language.

## [1.31.0] - 2026-12-14

### Added
- **JMeter in Set up this Mac.** The card checks whether JMeter is installed and, if not, gives the command to copy (`brew install jmeter`). It is recommended, only for the performance scripts of the **Scenarios** view: it never stops a run with Claude. The onboarding checklist lists it too.

## [1.30.1] - 2026-12-14

### Fixed
- **The header overflowed with the new Scenarios tab.** In Spanish, from 1440 px down, the **New run** button was cut off at the right. The header now drops the tab icons, the RAVN logo and the button's label earlier; checked from 1440 to 820 px in both languages.

## [1.30.0] - 2026-12-14

### Added
- **Critical scenarios, for performance scripts.** A new **Scenarios** view (`⌘5`) keeps the main flows of the app under test, written so any QA understands them: module, priority, kind (read or write), why it matters, preconditions, user steps, the API calls with their measured baseline (time and size, or *to capture*), test data, expected load, SLA, and whether a performance script covers it.
  - **Coverage by module**: every module to cover, red without scenarios, amber with scenarios still unscripted, green when all are scripted.
  - **Two-weekly review**: the view and the tab say when the 14 days are up; **Mark review done** records it with a note.
  - **Export** to Markdown (to read and share), CSV with one row per API call (for JMeter) and JSON; **Import** merges a teammate's catalog.

## [1.29.0] - 2026-12-14

### Added
- **Your day, at the top of the dashboard.** A ring that fills toward your daily goal of runs (3 by default, in **Types & settings → Daily goal**), your streak of days in a row with QA work (weekends without runs do not break it) with your record, and the **next step**: the ticket **Validate all** would pick first, with why, and a **Validate** button. It replaces the runs/cases/bugs chips of today.
- **Trends in the summary.** Each KPI has a small chart per day or week and how it moved against the previous period of the same length (percent, or points for the pass rate; green good, red bad, gray for bugs and time). Under the KPIs, your records: best week and longest streak.
- **Dock badge and progress (desktop app).** The Dock icon shows how many tickets wait for you and a progress bar while a run is going; in the browser, the tab title starts with the count. Clicking the system notification of a finished run opens its report.

## [1.28.1] - 2026-12-11

### Fixed
- **No tickets loaded after the update when the Jira filter named "On QA".** Jira now rejects any JQL with that status ("The value 'On QA' does not exist for the field 'status'"), and v1.28.0 renamed it only in the sites, not in **Extra JQL** (`status in ("On QA", "On Staging")`, as the guide suggested). The app now changes "On QA" to "On Develop" there too, once; a JQL you write afterwards is kept.

## [1.28.0] - 2026-12-11

### Changed
- **Jira renamed "On QA" to "On Develop".** The QA site now takes the tickets in **On Develop** (the status Jira returns; the board may label its column differently), so the orchestrator buttons, **Validate all** and the queue see them again. Settings saved by an earlier version change "On QA" to "On Develop" once, when the app updates; a status you set afterwards is kept.

### Added
- **The status of the [TC] items is configurable.** **Types & settings → Sites & skills → Status of the [TC] items on a pass** (by default On Develop) is the Jira status the orchestrator moves a passing ticket's [TC] items to, with the TC executor. It used to be "On QA", written into the prompt and into the steps the dashboard adds.

### Fixed
- **Sign-in to the sites:** the column titles (Username, Password) line up with their fields; each row was its own grid, so the header spread its columns differently.

## [1.27.0] - 2026-12-09

### Added
- **The app signs in when a site's session expires.** Claude does not type passwords, so an expired session in Chrome used to pause the site until you signed in by hand. Now **Types & settings → Sign-in to the sites** keeps a username and password per site, and when a queued run ends because the session expired, the app signs in to that site in your Chrome (a new tab it fills in, checks and closes) and the queue goes on with the blocked run first. If it cannot (wrong password, a second factor, Chrome not allowing it), the site stays paused and says why. It signs in on its own at most once every 15 minutes per site, and **Try** signs in on demand.
  - Passwords are encrypted with the macOS Keychain (Electron's safeStorage) in `site-logins.json` next to the data, readable only by your user; they never come back through the API and are not in the backups. Desktop app only.
  - Needs, once, Chrome's **View → Developer → Allow JavaScript from Apple Events**, and allowing QA Dashboard to control Chrome when macOS asks.

## [1.26.1] - 2026-12-09

### Changed
- **Sites that move only need their URL changed.** The URL of each site in **Types & settings → Sites & skills** used to reach only the smoke test: the orchestrator and the regression went to the host written in the skill (qa.alpinevm.com, staging.alpinevm.com), whatever the settings said. Now every run tells Claude its site and URL (`-- SITE: QA (https://…)`) and to open that URL even where the skill names another host. The tooltips of the orchestrator buttons and the regression dialog show it.
- **QA's default URL is `https://test.alpinedatasolutions.com`.** It applies to new installs and to **Restore defaults**; a site you already saved keeps its URL, so change it in **Sites & skills** if yours still says qa.alpinevm.com.

## [1.26.0] - 2026-12-09

### Added
- **Work report.** A record of what you tested in a week or a month, in **Types & settings → Work report**. Pick this week, last week, this month or last month, and Spanish or English:
  - **Save report (HTML)** saves a standalone file: the summary (runs, cases, pass rate, bugs, time), each validated ticket once with its final verdict and its retests, smoke tests, regressions, reported bugs and the runs logged by hand. It needs no internet and prints cleanly to PDF.
  - **Copy summary for Slack** copies the headline numbers, the tickets with their verdicts and the bugs, ready to paste in the team channel.
  - **Automatic copies:** when a week or a month ends, the app saves its report once in the `reports` folder next to the data file, if anything was tested in it, and never rewrites it.
  - Runs in test mode stay out, and a bug with the same Jira key in several reports counts once, as on the dashboard.

## [1.25.1] - 2026-12-02

### Fixed
- **The `[TC]` items reach the TC executor on every ticket.** When a ticket passed, its `[TC]` board items had to go to On QA (the IN TEST column) and to the TC executor, but that depended on Claude remembering it, and on a retest the app refused it: the items already existed from the failed run, and only the ticket and items made in the same run could be changed. On AVM-7012 those steps were listed under "Will not be made" and the items stayed with the tester. Now:
  - **Claude is told the cycle on every ticket**, with the TC executor from your QA profile: one `[TC]` item per TC, linked to the ticket (reuse the existing ones, create the missing ones), In Progress with the tester, and on PASSED or PASSED W/F to On QA with the executor. With any other verdict they stay with the tester.
  - **The app adds what is missing:** when the ticket passes, each `[TC]` item made by the run, or by an earlier run of the same ticket, that has no assignment to the TC executor gets **Move to On QA** and **Assign to** the executor at the end of the steps, so you see and publish them with the rest. An item an earlier run already handed off is left alone. With no TC executor in the profile, nothing is added.
  - **A step can change an existing issue linked to the ticket**, such as a `[TC]` item of an earlier run or one made by hand. Publishing first checks in Jira that the issue is linked to the ticket (or is a sub-task of it); if it is not, the step fails, says why, and nothing is changed.

## [1.25.0] - 2026-12-01

### Added
- **Changes since the previous smoke.** The last five smokes were GO W/C with nearly the same 4 or 5 warnings out of 22 areas, so finding what was new meant reading every module. A smoke's report now opens with what changed since the previous smoke on its site: whether the frontend bundle is new, each module whose state changed, appeared or went away, and the warnings that stay. A BLOCKED smoke that tested nothing is skipped as the comparison point.
- **Warning, a module's own state.** A module that works but has a caveat to review shows **Warning** in yellow and opens on its own. Claude is asked to report it as status `warning` (never `passed`); it is kept as passed plus a `warning` flag, so it counts as passed and a teammate's app before 1.25.0 still reads it. Reports from before, whose notes open with WARN, read the same way.
- The assistant sees which modules have a warning, with the note.

## [1.24.1] - 2026-12-01

### Added
- **GO W/C (GO WITH CAVEATS) for smoke and regression.** The skills close with GO, GO WITH CAVEATS, NO-GO or INCOMPLETE, but the dashboard only took GO, so a run with warnings or skipped areas was saved as a clean GO: 12 of the first 22 smokes. Now it is **GO W/C**, in yellow like PASSED W/F, and counts as passed; Claude is told what it means and never to send it as GO. "go with caveats" and "GO con advertencias" are read as GO W/C.

### Changed
- **Earlier runs are reclassified when the app opens:** a smoke or regression saved as GO whose summary says GO WITH CAVEATS becomes GO W/C, and its record in Runs too, unless you edited its title or notes.
- **A verdict this version does not know is read as none**, so a teammate's file from a newer app is not unreadable. Apps before 1.24.1 cannot read a teammate's file with GO W/C: the whole team should update.

## [1.24.0] - 2026-11-30

### Added
- **The orchestrator does every Jira step, through the app.** In a run with no window the Jira connector's writes wait for an approval nobody can give (the organization requires it), so the orchestrator could not assign the ticket, post the verdict, move it or create the `[TC]` board items. Now:
  - **Launching it assigns the ticket to you** (your click is the approval) and tells Claude who had it, to give it back at the end. If Jira cannot, the run starts anyway and the assignment becomes a step to publish.
  - **Claude prepares the Jira writes instead of attempting them**: the QA comment and, after it, the steps in the skill's order (the transition for the verdict, the assignment back, each `[TC]` board item with its sprint, description and link to the ticket, and its transition).
  - **One click publishes it all** with your Jira token: the report lists each step with **done / pending / failed** and Jira's reason, and the button reads **Publish on Jira (comment + N steps)**. The first step that fails stops the rest; publishing again goes on from there, without posting the comment or creating an item twice. A transition to the status the ticket already has does nothing.
  - Only the run's ticket, its project and the items made by earlier steps can be changed; any other step Claude prepared is listed apart and never made.
- `POST /api/automation/:id/jira-publish` (`jira-comment` does the same).

### Changed
- The assistant's **post the Jira comment** action also publishes the pending steps.

## [1.23.2] - 2026-11-30

### Fixed
- **An orchestrator run no longer dies when its executor tests for more than 10 minutes.** With no window, Claude Code stopped background agents 10 minutes after its last turn, and the orchestrator ends its turn while its executors test: the executor was killed midway and the run ended BLOCKED "without reporting a result". QA runs now wait for their agents; the app's 4-hour limit still applies.
- The Run queue card no longer starts every pause reason with "Claude could not start"; that line is only for a run Claude Code could not start.

### Changed
- **An expired sign-in session pauses its site after the first run, not the second.** When a run ends BLOCKED because the SSO session of QA or STG expired in Chrome (Claude never types passwords), its site pauses with **Sign in to … in the Chrome Claude uses, then Resume**. A queued run so blocked waits first in line and keeps its retry, since nothing was tested.

## [1.23.1] - 2026-11-29

### Fixed
- **Your own validations count per site, like a teammate's.** A ticket that passed on QA and then moved to On Staging comes checked in **Validate all** on STG, without QA's verdict, instead of looking already validated. A run BLOCKED by QA's environment no longer sends the ticket to the end of STG's lane, and a validation on another site no longer hides a teammate's validation on this one. Runs saved before site ids count by their environment.
- **A ticket's status color follows its site, not its name.** The status configured for the release gate (STG) is purple and any other site's is blue, so a status renamed in Jira and in **Sites & skills** keeps its color. A status no site uses is gray (green when done, red when blocked); before, a name with "qa" or "test" was blue even if no site used it.

## [1.23.0] - 2026-11-27

### Added
- **No ticket validated twice in a team.** Through the team folder, a ticket card says when a teammate is validating it (**Luis Torres is validating it · 12 min**), has it queued, or validated it on the site it would run on (**Marta Gómez validated it on 11/25/2026: PASSED**). Launching one a teammate is running or has queued takes a second click (**Run anyway?**). **Validate all** leaves those tickets unchecked and says who has them. When a queued ticket's turn comes, it is skipped, saying why, if a teammate is validating it or validated it on that site after it was queued.
- A teammate's running and queued runs count while their file is less than 2 hours old; a validation counts until this app validates the ticket again. BLOCKED and test-mode runs validate nothing.
- The team file also carries what waits in the queue (kind, ticket, site and when it was queued). Files from 1.22.0 are still read.
- `state.team.claims`.

### Changed
- In the demo, Marta's validation of AVM-7064 is on STG, the site of its status.

## [1.22.0] - 2026-11-27

### Added
- **Team view.** A new **Team** tab (`⌘4`, **View → Team**) brings every QA's runs and reports together with no server. Everyone chooses the same folder the team syncs (Google Drive, Dropbox, iCloud, OneDrive); each app writes only its own file there and reads everyone else's. It shows the team's totals for the period (a Jira bug found by two people counts once), a row per QA with what they are running and how fresh their file is, the tickets validated with the orchestrator and by whom, and the latest runs. A teammate's report opens read only.
- What is shared: runs and QA reports. Never the Jira token or email, the settings, the QA profile, or anything about the Mac (no process, log path, queue or Jira comment draft).
- Teammates' files are checked like an import; one that cannot be read is listed, never fatal. The app's team id is made once and kept; an imported backup does not bring someone else's. Leaving the team takes this app's file out of the folder.
- The demo has a team folder with two sample teammates.
- `GET`/`PUT`/`DELETE /api/team` and `GET /api/team/folders`.

## [1.21.0] - 2026-11-27

### Added
- **Installers for Apple Silicon and Intel, published as GitHub releases.** `npm run desktop:dist` builds a `.dmg` and a `.zip` per architecture (`QA-Dashboard-<version>-arm64` and `-x64`). Pushing a version tag (`v1.21.0`) runs the new **Release** workflow: it checks that the tag is the app version, runs lint, types and tests, builds the four installers on macOS and publishes the release with this CHANGELOG section as notes.
- **The app tells you when there is a new version.** It asks GitHub for the latest release 10 s after it opens and every 6 hours (no account, nothing about you). A newer one shows in the header; **Types & settings → App version** has the download for your Mac, the steps to install it (your data is kept) and what changed, and warns you to wait for runs in progress. **Help → Check for updates…** checks right away. Without a connection it says it could not check, and the app works as always.

### Changed
- The app runs on Intel Macs too.
- The user guide and the onboarding checklist install the app from the releases page.

## [1.20.0] - 2026-11-26

### Added
- **My QA profile.** A card in **Types & settings** fills in the profile the QA skills read (`~/.config/avm-qa/profile.json`) without typing JSON: **Use my Jira account** takes your name and accountId from the Jira connection, and the TC executor is found with **Search Jira by name** (active people only, no apps). It checks what is typed (a tester is needed, an accountId must look like one, the executor is whole or none) and keeps any other settings in the file. After saving, **Set up this Mac** shows the profile as ready.
- `GET`/`PUT /api/profile`, `GET /api/jira/myself` and `GET /api/jira/users?query=`.

### Changed
- **Set up this Mac** points to **My QA profile** when the profile is missing or incomplete.
- The demo keeps its QA profile in its own folder and its simulated Jira has people to search; it never touches the real profile.

### Fixed
- **Check again**, and saving the profile, could answer with a check that had started before the change (for example, the one when the app opens) and still show the old state. They now wait for it and check again.

## [1.19.0] - 2026-11-26

### Added
- **Set up this Mac.** A card at the top of **Types & settings** checks what runs with Claude need on the Mac running the app, so another QA can set it up alone: Claude Code installed (its version), signed in (`claude auth status`), the configured QA skills (against `claude plugin list --json`, with each plugin's prefix, and the personal and synced skills), Claude in Chrome connected, the QA profile (`~/.config/avm-qa/profile.json`) and Jira. What is missing says how to fix it, with the command to copy. It is checked when the app starts, every 5 minutes, with **Check again** and when you come back to the window while something is missing (about a second).
- While Claude Code is missing or signed out, the dashboard says so and links to the card.
- A configured skill that Claude Code has only under another plugin prefix is switched to that name, and the card says so.

### Changed
- **A run this Mac cannot do is refused instead of ending in BLOCKED.** Without Claude Code, signed out, or without the run's skill, the orchestrator, smoke, regression and **Validate all** answer what is missing (503) and record or queue nothing; a queued run whose turn comes then pauses its site. A check that could not be done (for example, skills on an older Claude Code) does not stop a run. Before a launch, a check older than a minute, or one that failed, is done again, so a fix counts right away.

## [1.18.1] - 2026-11-26

### Fixed
- **Demo mode: a full-coverage orchestrator run is simulated as an orchestrator run.** The simulator chose the kind of run by looking for "regression" anywhere in the prompt, and the full-coverage instructions name the regression runner, so the run ended **BLOCKED** with a regression summary. It now goes by the skill that starts the prompt. Real runs were not affected: Claude gets the prompt as it is.

## [1.18.0] - 2026-11-25

### Added
- **Full coverage for the orchestrator.** Each ticket ready for the orchestrator has a **Full** button next to **Run QA orchestrator**. The skill sizes each ticket and, on a small one (most tickets), runs only part of its team: one executor, no impact review, the regression folded into the executor. **Full** asks it for every agent whatever the size: analyst and impact review, strategist, executors, regression runner as its own agent, automation TC author and bug reporter. It takes longer (up to about 2.5 h) and uses more tokens. The report shows **Full coverage**, the run keeps it while it waits in the queue and in its automatic retry, and its tooltip shows the exact prompt. `POST /api/orchestrator/:key` takes `{fullCoverage: true}`.

### Changed
- Ticket cards are at least 262 px wide (were 250 px), so both buttons fit in Spanish.
- The user guide explains how the orchestrator sizes a ticket and which agents run at each size.

## [1.17.2] - 2026-11-25

### Fixed
- **The orchestrator always uses the `avm-qa-skills` plugin's skill.** The app launched it as `/avm-qa-orchestrator`, with no prefix, while Claude Code has two different skills with that name: the plugin's and an older copy the organization syncs (`anthropic-skills:avm-qa-orchestrator`). It now launches `/avm-qa-skills:avm-qa-orchestrator`, like the smoke and the regression. The old name, whether saved in the settings or in a backup you import, changes by itself; a skill name you chose is left alone.

## [1.17.1] - 2026-11-25

### Changed
- **No lint warnings left, and none can come back.** The 13 React warnings are fixed (`npm run lint` now fails on any warning, in CI too). What you may notice: "5 min ago", the minutes a run has been going and the dashboard's "today" now move on by themselves (every 30 seconds) instead of only when something else changed.
- Internal: the time comes from one `useNow` hook instead of being read while drawing; the settings forms follow restored data without an extra render; the report translation and the app's refresh read the current state through `useEffectEvent`. Tests now cover the forms following restored data, the Jira token box, retrying a failed translation and the notice when a run finishes.

## [1.17.0] - 2026-11-25

### Changed
- **Runs in test mode do not count in the dashboard.** A regression in test mode is a rehearsal: the cases it did not run counted as blocked and pulled the pass rate down (one rehearsal took it from 87% to 13%), and its bugs, cases and time were added too. Its run now stays in **Runs** with a **Test mode** tag and its report, but no KPI, chart or highlighted suite counts it; a line under the KPIs says how many were left out. Runs from earlier regressions in test mode are marked when the app opens or a backup is imported.

### Added
- **Test run** in the run form, to mark any run as a rehearsal (or unmark one so it counts). The CSV export has a **Test mode** column.

## [1.16.1] - 2026-11-25

### Changed
- **Electron 45.5.0** (was 45.3.4): Chromium 156.0.8078.109 with the latest security fixes from Chromium, V8, ANGLE, Dawn, FFmpeg and PDFium, plus Electron's own crash fixes. Nothing changes in how the app works.

## [1.16.0] - 2026-11-24

### Added
- **Automatic copies of the data.** The first change of each day keeps a copy of the data as it was before it (the last 14 days), and an import or a restore keeps a copy of what it replaces (the last 10). **Types & settings → Data backup** lists them with their date and how many runs and reports each has, restores one after asking (the Jira connection stays; the restore itself can be undone), and has **Back up now**. The copies live in `backups/` in the data folder and, like the data file, only your user can read them.
- **App log.** `logs/app.log` in the data folder records what the app launched, queued, skipped or paused, run results, Jira failures, imports, restores and unexpected errors with their stack (1 MB, then it rotates to `app.log.1`). The Jira token, run keys and authorization headers are never written. **Copy the last lines** (Data backup) puts its end on the clipboard to share; in the desktop app, **Help → Show the app log** and **Help → Open the data folder**.

### Changed
- **Import waits for the runs.** Importing (or restoring) while a run is in progress or queued is refused until they finish or are stopped: their results would have landed in data that no longer had them.
- Saving flushes the data to disk before replacing the file, so a crash or a power cut cannot leave it half-written.

## [1.15.2] - 2026-11-24

### Fixed
- **Numbered Jira priorities order the queue.** The AVM project names its priorities `1`…`5` (1 the most urgent, 5 the default); they were read as unknown and all counted as Medium, so priority did not change the order. Now `1`…`5` and `P1`…`P5` are read as Highest…Lowest.

## [1.15.1] - 2026-11-24

### Added
- **Smarter queue order.** Within each site: tickets last BLOCKED by the environment go last; then the most urgent Jira priority, moving up one level for every 30 days since the ticket was created; then the shortest expected run; then the oldest. Tickets of the same epic go together, and a ticket "blocked by" another one in the list goes after it. Each ticket says why it is where it is.
- **Estimates.** Each run is estimated from earlier ones (the median of runs on tickets of the same type, or of the same site for smoke and regression; BLOCKED runs do not count). **Validate all** shows the total and when each site would be free; the Run queue card shows when each run should start.
- **The queue protects itself.** A queued ticket BLOCKED by the environment (site, login, browser, or Claude ending without a report) is retried once at the end. Two runs in a row BLOCKED by the environment pause that site, and Claude's usage limit pauses every site with runs waiting, each with the reason and a **Resume** button.
- **Batch summary.** When everything queued with one click is done: **Queue finished: 4 PASSED · 1 FAILED · 1 BLOCKED · 2 h 10 min** (a retried ticket counts once).
- Jira tickets now carry their epic (parent) and the tickets they are blocked by.

## [1.15.0] - 2026-11-24

### Added
- **One run at a time per site.** Two Claude runs on the same site shared Chrome, the test users and the data, and got in each other's way. Now each QA site is a lane: a run asked for while its site is busy (another ticket, a smoke test or the regression) waits in that site's queue and starts on its own 30 s after the site is free. QA and STG still run in parallel. The ticket card or suite button shows **Queued · #N**, and the header how many are queued.
- **Validate all.** A **Validate all (N)** button next to **Refresh from Jira** lists the tickets ready for the orchestrator, per site (STG first) and in the order they would run: most urgent Jira priority first, then the oldest ticket. Tickets never validated, or last BLOCKED, are checked by default; nothing starts until you confirm.
- **Run queue card** on the dashboard: what is running and waiting on each site, with buttons to move a run up or down or take it out.
- The queue is saved and survives closing the app. When its turn comes, a ticket that left its Jira status is taken out of the queue saying why; if Claude Code cannot start, that site's queue pauses with a **Resume** button.
- Jira tickets now carry their priority and creation date (used to order the queue).

### Development
- **CI on GitHub Actions**: every push to `main` and every pull request runs lint, typecheck, the tests with a coverage floor, and the build.
- **Lint** with Oxlint (`npm run lint`, rules in `.oxlintrc.json`) and **coverage** with `npm run test:coverage` (floor just under today's 75% of statements).
- **README**: the API table lists every route (9 were missing), and a test keeps it in sync with the server. The opening instructions say how to allow the unsigned app on current macOS (**Privacy & Security → Open Anyway**; right-click → Open no longer does it) and that it runs on Apple Silicon only.

## [1.14.1] - 2026-11-24

Interface fixes from the code review.

### Fixed
- **Unsaved edits in Sites & skills are kept.** Saving any other setting (the theme, the language, a test type) wiped what you had typed in **Sites & skills** but not saved yet. Now the draft only follows the saved sites when those change.
- **A background refresh can no longer undo what you just did.** While Claude runs something, the app refreshes every 10 s; an answer that arrived after you deleted a run could bring it back, and one that arrived late could undo a finished run and announce its result twice. Now a refresh that was asked before a change is dropped, and the next one brings the news. Posting the Jira comment or editing a report's bugs no longer overwrites a refresh that arrived meanwhile.
- **Stop does not stay on "Stopping…".** If stopping failed (for example, the app could not be reached), the button stayed disabled until the report was reopened. Now it goes back to **Stop**, and the report always reloads, so a run that reported just before shows its result.
- **Retry in the assistant asks once.** It sent the failed question twice in the conversation Claude received.
- **Focus returns after a dialog.** Closing the run form, the regression dialog or a QA report (with the button or Esc) puts focus back on the button that opened it, instead of the top of the page.
- **Spanish**: a run in progress says **En curso** in the header, the cards and the report (it said "Running"), and counts read naturally in the singular ("1 ticket cargado", "Respaldo importado: 1 registro", "1 reportado").

## [1.14.0] - 2026-11-24

Security and data fixes from a code review.

### Security
- **Only the app's own page can use the local API.** Before, any page on `localhost` (any port, for example a dev server) could launch a real regression with a single request. Now the `Origin` must be the app's own, every change must be sent as JSON (which a browser cannot do across origins without a preflight the server never approves), and the app cannot be framed (`X-Frame-Options: DENY` and a Content-Security-Policy).
- **Results need the run's report key.** Each Claude run gets a secret key in its report URL (`…/result/<key>`, in the path so an unquoted curl in zsh still works). A result without it is refused, so another program cannot post a fake verdict or a Jira comment for you to publish. The key is stored only as a hash and never reaches the UI.
- **The Jira token stays with its site.** Changing the Jira site drops the saved token unless you enter a new one, and the site must be `https://`.
- **Desktop app**: a link that only looks like the app's address (`http://127.0.0.1:8765@other.site`) is no longer opened inside the app, and only `http(s)` links go to the browser.
- **CSV export**: text that a spreadsheet would run as a formula (starting with `=`, `+`, `-` or `@`, for example a title copied from Jira) is exported as text.

### Fixed
- **QA reports are no longer deleted.** Only the last 30 were kept; older ones disappeared without notice. Now every report is kept, and **Export backup (JSON)** includes them (importing an older backup without reports keeps the current ones).
- **Runs left "in progress" close on their own.** If the app was closed or crashed while Claude ran, the run stayed in progress forever and blocked new runs on the same site or ticket. Now the app checks those runs at startup and every 30 s: if Claude is gone, the run is closed as BLOCKED saying why, and one past the 4-hour limit is stopped.
- **Stop is safer and final.** A saved process id is only signaled if it is still a Claude process (ids get reused after a restart), and a run that ignores the stop is killed after 10 s, so it cannot keep working after it shows BLOCKED.
- **Translations no longer get stuck.** If Claude Code was not found, the translation queue stopped for good and "Translating…" never ended; a failed translation now only affects its own report. An early exit of `claude` can no longer crash the server.
- Importing a backup in another language translates its texts like a language change does.

## [1.13.8] - 2026-11-23

### Changed
- **Runs stays fast with thousands of runs**: the list draws the first 100 runs and **Show 100 more** adds the next ones, with "Showing 100 of …" next to it. Search and filters still look at every run, and changing a filter starts again from the first 100. With 5,000 runs, opening Runs went from ~600 ms to ~25 ms, and the list no longer freezes the window for ~70 ms every 10 s while Claude runs something.

## [1.13.7] - 2026-11-23

### Fixed
- **Runs with filters that match nothing** now say "No runs match the filters." instead of "No runs yet…".
- **Test type colors are readable in both themes**: type names and tags are lightened in dark mode and darkened in light mode, so every color reaches at least 4.5:1 contrast (Accessibility and UAT were nearly invisible in dark mode).
- **Run regression dialog**: the subtitle wraps instead of being cut off, and names the site set in **The regression runs on** (for example "STG (staging.alpinevm.com)") instead of always saying staging. The test run example now shows a `/launch/` link, like testomat.io's.
- **Web version at narrow widths**: below 820px the header drops the title and the DEMO badge, so **New run** no longer goes off-screen.
- **Types & settings**: each test type's run count and "in use" line up with its name, and the hint under **Test run domains** is no longer bold.
- **Dashboard**: **Activity per day** and **By test type** have the same height.

## [1.13.6] - 2026-11-20

### Added
- **Regression in test mode**: the Run regression dialog has a **Test mode: read-only in Jira and testomat.io** checkbox. Claude validates the test cases in the browser as usual, but creates nothing in Jira (no epic, suite tasks, bugs or comment) and marks no results in testomat.io; it notes in the report what it would have created. The run is titled "Regression … (test mode)", the report shows a test-mode notice, and a Jira comment Claude prepared anyway is never offered for posting.

## [1.13.5] - 2026-11-20

### Changed
- **A bug found on more than one site counts once**: the dashboard's **Bugs found** counts each Jira key once, even when several reports list it (for example, the same bug on QA and on STG, or a repeated smoke). Bugs without a key are counted as each run reports them, and each run keeps its own count in Runs.
- In a QA report, a bug that another report also lists shows **Also in Smoke QA · 11/19**.
- Smoke, regression and orchestrator runs are asked to report a bug that is already in Jira with its existing key and link instead of as a new one.

## [1.13.4] - 2026-11-20

### Added
- **Edit the bugs of a QA report**: once a run has finished, **Edit** in "Bugs found" lets you change each bug's Jira key, severity, module, title and link, and add or remove bugs. With only a key, the link is built from your Jira site; changing the key updates a link that pointed to the old one, and a link typed by hand is kept. The original report and its translation get the same bugs (untouched texts keep each language's wording), and the run's bug count follows the list unless it had been changed by hand.

## [1.13.3] - 2026-11-19

### Fixed
- **Sites & skills table** in a half-width card: the "Environment" and "Jira status" headers overlapped and "Remove" was cut to "Remov". Columns are now sized for their headers in both languages, headers shrink a little when the window is narrow, and removing a site is a trash icon (with its name in the tooltip), like the actions in Runs.
- **Claude Code skill fields** no longer cut long names such as `/avm-qa-skills:avm-regression-runner`: they are laid out at most two per row, so the whole name fits.
- **Header at narrow windows**: in Spanish, at the app's minimum width (900 px), the "Nuevo registro" button stuck out of the header. Below 1080 px it now shows only its + icon (same name for screen readers and in its tooltip).

## [1.13.2] - 2026-11-19

### Changed
- **The whole project is written in English**: code, comments, tests, server messages, internal prompts, documentation and file names (`docs/USER-GUIDE.md`, `docs/DEMO.md`, `docs/NEW-QA-ONBOARDING.md`, `Start QA Dashboard.command`, the screenshots in `docs/img/`). The app still works in English and Spanish: Spanish lives only in the UI translations.
- Server error messages are written in English and translated to Spanish when the app is in Spanish; users see the same messages as before.

## [1.13.1] - 2026-11-19

### Added
- **Checklist for onboarding a new QA** in `docs/NEW-QA-ONBOARDING.md`: what the person inviting prepares, what the new QA installs and sets up (Claude Code, Claude in Chrome, skills, their QA profile, Jira and sites) and a final check.

### Changed
- The dashboard section **Claude runs** is renamed **Automated QA runs**: the name says what they are (smoke, regression and ticket validation), not which tool runs them.

## [1.13.0] - 2026-11-19

### Added
- **Configurable sites and skills** in **Types & settings → Sites & skills**: the sites where you test (name, URL, environment and the Jira status whose tickets are validated there), the regression site, the accepted test run domains and the Claude Code skills for the orchestrator, the smoke test and the regression. They used to be hard-coded (QA and STG on alpinevm.com, On QA / On Staging, testomat.io and the AVM skills); those are now the defaults. The smoke test shows one button per site, and the assistant knows the configured sites.

### Changed
- Runs of a smoke test or a regression on STG take the site's environment (**STG**); before, they were saved as "Staging" even when that environment was not in the list.
- In **Runs**, the row actions are icons (report, edit, duplicate, delete) with their name on hover; they no longer get cut off at narrow widths.

### Fixed
- Visual review of the UI at 1100, 1320 and 1600 px:
  - Cards no longer stretch to the height of their neighbor (Test types in settings, By test type on the dashboard).
  - The rows of **Claude runs** are aligned.
  - Run notes use the width of their column, and long URLs wrap.
  - The header no longer overflows at 1100 px.

## [1.12.0] - 2026-11-19

### Added
- **Claude assistant.** A chat panel (**Assistant** button in the header, `⌘K` or **View → Claude assistant**) that answers questions about your runs, Jira tickets and Claude run reports, and proposes actions: launch the smoke test or the regression, run the orchestrator on a ticket, create a run, post the pending Jira comment or open a report. Each action runs only after you confirm it. It uses Claude Code with your session (no API key), without tools, and never receives the Jira token or email. Actions the app could not perform (a ticket that is not loaded, a comment already posted…) are discarded before they are shown. In the demo, the assistant is simulated.

### Fixed
- The header no longer splits "QA Dashboard" or the tabs over two lines while a run is in progress; at narrow widths, the assistant button shows only its icon.

## [1.11.1] - 2026-11-19

### Changed
- **Claude's report is no longer rejected over formatting details.** Text over the limit (summary, notes, modules, steps, bugs, Jira comment) is trimmed with "…"; numbers sent as text (`"7"`, `"12.4"`) are accepted, and an empty text counts as no data; very long lists are shortened (up to 100 modules, 500 steps per module and 200 bugs). Values that are not numbers, negative values, links that are not http(s) and verdicts that do not apply are still rejected. The run form keeps its validations.

### Fixed
- A long summary made the run notes (verdict + summary + link) go over the limit, and the result was rejected.

## [1.11.0] - 2026-11-19

### Added
- **Dark mode on demand.** **Automatic** (follows macOS), **Light** or **Dark** theme, from the header button, **Types & settings → Appearance** or the **View → Appearance** menu of the desktop app. It is saved with the settings, applied on launch without a light flash, and the app window follows it. Before, dark mode was only enabled with the macOS one.

### Fixed
- In dark mode, the orchestrator button text on hover and the DEMO badge text had low contrast.
- Cases the API accepted when it should not have (found with edge case tests):
  - Dates that do not exist (`2026-02-30`), which ended up on another day in the charts.
  - Runs with a test type that does not exist, also inside an imported backup.
  - Removing a type that has runs, or repeating a type id, through the API (the UI already prevented it).
  - A verdict that does not apply to the run, for example PASSED on a smoke test.
  - Two simultaneous clicks on **Post on Jira** posted the comment twice.
  - Launching the same smoke test, regression or ticket orchestrator while it was already running started another Claude on the same thing; now it responds "There is already a run in progress". Another site or another ticket can still run at the same time.
  - In the Jira comment, a stray asterisk (`2*3*4`) turned into bold, and Markdown `*italics*` were not converted.

## [1.10.0] - 2026-11-18

### Added
- **Demo mode.** `npm run demo` (or **Help → Open demo (sample data)** in the desktop app) opens the app with sample data: Jira tickets, a month of runs and Claude runs with their QA report, in English and Spanish. Jira, Claude and translation are simulated: a smoke, regression or orchestrator launched in the demo runs for about 40 seconds with its Running indicator, its live activity and its report, without touching real data or posting anything. The header shows the **DEMO** badge.
- **Demo script** in `docs/DEMO.md`, to present the tool in about 10 minutes.

### Fixed
- The errors "Claude Code was not found" and "Could not start Claude Code" now also appear in English.

## [1.9.3] - 2026-11-18

### Added
- **Already posted / Dismiss** on a report's Jira comment: marks the draft as dismissed when another comment was already posted on the ticket, so it is not posted twice. **Restore** makes it pending again.

## [1.9.2] - 2026-11-18

### Added
- **One-click QA comment for Jira.** If Claude writes the QA comment but cannot post it (for example, because the Jira tool asks for approval and nobody can give it in the background), it leaves it in the report. There you can review it, edit it and post it with **Post on AVM-…**, using the configured Jira email and API token.

### Fixed
- **Switching to English switches everything to English.** The titles and notes the app generates (such as "Smoke STG with Claude · GO" and "Verdict GO.") and the default test types that were not renamed are translated. Reports Claude wrote in the other language (summary, modules, steps, bugs and notes) are translated in the background with Claude Haiku, once per report. The same happens when switching back to Spanish.

## [1.9.1] - 2026-11-18

### Fixed
- If Claude reports minutes with decimals (for example `4.5`), the app rounds them instead of rejecting the report; before, Claude had to fix it and send it again.

## [1.9.0] - 2026-11-18

### Added
- **QA report for each Claude run.** Clicking a run in "Claude runs" (or "Report" in Runs) opens a window with the verdict, start, end and duration, the passed/failed/blocked cases, the summary, each tested module with its steps and status, the bugs found (key, severity, module and link) and the notes. Claude sends those details in the `details` field when it finishes.
- **The app works in English or Spanish.** Switch with the EN / ES selector in the header or in Types & settings → Language. The UI, dates, error messages, the desktop app menu, the exported CSV and the runs the app creates are translated; Claude writes its reports in the chosen language.
- **"Running" on the dashboard.** While a run is in progress, the header shows **Running · Smoke STG · 6 min** (or how many are in progress), the Smoke or Regression card shows **Running** on the site button, and the ticket card shows **Running · validating**. Clicking them opens the run with its **Live activity** and a **Stop** button.

### Changed
- **Claude runs execute on their own, in the background.** Terminal no longer opens and there is no need to trust the folder or approve steps: the app launches `claude -p --chrome --permission-mode auto` in `~/qa-dashboard-runs` and saves the log in `~/qa-dashboard-runs/logs/`. If Claude finishes without reporting, the run is closed as **BLOCKED** with its last message; a run longer than 4 hours stops on its own. Dismissing a run in progress also stops it.

## [1.8.3] - 2026-11-18

### Fixed
- Claude runs open in `~/qa-dashboard-runs` instead of the home folder, where Claude Code asked to confirm trust on every run and left it stuck.

## [1.8.2] - 2026-11-18

### Fixed
- The orchestrator, the smoke test and the regression open with `claude --chrome`, so the Terminal session uses Claude in Chrome and can test in the browser. Before, it started without a browser and the run ended in BLOCKED.

## [1.8.1] - 2026-11-18

### Changed
- The header shows the RAVN logo next to "QA Dashboard", in light and dark mode.

## [1.8.0] - 2026-11-18

### Added
- Every run launched with Claude (QA orchestrator, smoke and regression) is logged in **Runs** as soon as it is launched, as "In progress", and that run is completed with the verdict, the cases and the summary when Claude reports them.
- The QA orchestrator also reports its result (PASSED, PASSED W/F, FAILED, BLOCKED) and is logged as a Functional test of the ticket.
- Smoke and regression can report **BLOCKED** when testing was not possible (for example, without a browser); before, there was only GO or NO-GO, and an untested run ended up as NO-GO.

### Changed
- The dashboard section is renamed **Claude runs** and includes the orchestrator. Dismissing an unfinished run also removes its "In progress" run.

## [1.7.0] - 2026-11-18

### Added
- Smoke and regression results reach the dashboard on their own: when it finishes, Claude reports the verdict (GO / NO-GO), the cases, the bugs and a summary to the local API, and the app creates the run. New **Smoke and regression with Claude** section with the runs in progress and finished, and a notice when a result arrives.

### Changed
- The app icon is now the RAVN logo.

## [1.6.1] - 2026-11-18

### Fixed
- **Smoke on STG** pointed to stg.alpinevm.com; it now uses the correct domain, staging.alpinevm.com.

## [1.6.0] - 2026-11-18

### Added
- **Smoke on QA** and **Smoke on STG** buttons on the Smoke suite card: they open Terminal with Claude Code running `/avm-qa-skills:avm-smoke-tester` on qa.alpinevm.com or stg.alpinevm.com.
- Jira tickets refresh on their own every 5 minutes and when you return to the window, and the app notifies you (also with a system notification) when a new ticket lands in On QA or On Staging.

## [1.5.0] - 2026-11-18

### Added
- **Run regression** button on the Regression suite card: it asks for the testomat.io test run (link or ID, optional) and opens Terminal with Claude Code running `/avm-qa-skills:avm-regression-runner`.

## [1.4.0] - 2026-11-18

### Added
- **Run QA orchestrator** button on On QA and On Staging tickets: it opens Terminal with Claude Code running `/avm-qa-orchestrator` on that ticket, in interactive mode to approve each change in Jira.

## [1.3.0] - 2026-11-18

### Changed
- Redesigned desktop experience: integrated macOS title bar, custom icon, menu with keyboard shortcuts (⌘N, ⌘1-3, ⌘F, ⌘R), and the window remembers its size and position.
- The dashboard opens with a greeting and today's summary, and puts the tickets to test first: cards with a colored status, a run counter, a direct link to Jira and a search box.
- Run form: result with colored buttons that is set automatically from the cases (failed → Failed, blocked → Blocked), ticket context, ⌘↵ to save.
- Typed notices (success or error; errors stay longer), relative dates ("updated 5 min ago"), dates in dd/mm/yyyy format, getting-started steps when there are no runs, and a revised dark mode.

## [1.2.0] - 2026-11-18

### Added
- Jira connection status on the tickets card (Not connected, Not tested, Connecting, Connected, Connection error) and a notice when the connection is established; in the desktop app, also as a system notification.
- Tickets from a Jira board: paste the board link (with its people filter) in *Types & settings → Jira connection* and the app loads its open tickets with the Agile API. The JQL becomes an extra filter.

## [1.1.0] - 2026-11-17

### Added
- Electron desktop app: `npm run desktop` opens it in its own window and `npm run desktop:pack` generates `QA Dashboard.app`.
- If an app server is already running on the port, the desktop app reuses it.

### Changed
- Data is stored in the system user data folder (macOS: `~/Library/Application Support/QA Dashboard`) instead of `./data`, so the browser and the desktop app share the same file. `QA_DASH_DATA` still allows another path.

## [1.0.0] - 2026-11-17

### Added
- Initial version: QA test logging (daily, Smoke, Regression), metrics dashboard and Jira tickets.

[1.3.0]: https://github.com/pitermontesc/QADashboardTool/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/pitermontesc/QADashboardTool/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/pitermontesc/QADashboardTool/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/pitermontesc/QADashboardTool/releases/tag/v1.0.0
