# QA Dashboard user guide

QA Dashboard is a desktop app to log the tests you do every day (functional, exploratory, re-tests…) and large suites (Smoke, Regression). It loads your Jira tickets so you can log a test in one click, and it shows metrics about your work: runs, cases, pass rate, bugs and time.

Everything runs on your computer: there is no cloud server and your data does not leave your machine, except for the queries the app makes to your own Jira.

The UI can be switched between English and Spanish (see [Language: English or Spanish](#language-english-or-spanish)). This guide uses the English labels.

> The screenshots in this guide use sample data (`example.atlassian.net`) and show the Spanish UI. Your screen will show your own tickets and runs.

## Contents

1. [Open the app](#1-open-the-app)
   - [Try the demo](#try-the-demo)
2. [First launch](#2-first-launch)
   - [Set up this Mac](#set-up-this-mac)
   - [My QA profile](#my-qa-profile)
   - [Bug notices in Slack](#bug-notices-in-slack)
3. [Connect Jira](#3-connect-jira)
4. [Log a test from a ticket](#4-log-a-test-from-a-ticket)
   - [Validate a ticket with the QA orchestrator](#validate-a-ticket-with-the-qa-orchestrator)
   - [Approvals before launch](#approvals-before-launch)
   - [Skills and agents behind each button](#skills-and-agents-behind-each-button)
   - [Full coverage: every orchestrator agent](#full-coverage-every-orchestrator-agent)
   - [Validate all tickets: the run queue](#validate-all-tickets-the-run-queue)
5. [Log a test without a ticket (Smoke, Regression…)](#5-log-a-test-without-a-ticket-smoke-regression)
   - [Run the smoke test with Claude Code](#run-the-smoke-test-with-claude-code)
   - [Run the regression with Claude Code](#run-the-regression-with-claude-code)
   - [Automated QA runs in Runs and on the dashboard](#automated-qa-runs-in-runs-and-on-the-dashboard)
   - [Bugs to create (PASSED W/F)](#bugs-to-create-passed-wf)
   - [Claude assistant](#claude-assistant)
6. [Read the dashboard](#6-read-the-dashboard)
   - [Team view](#team-view)
   - [Critical scenarios](#critical-scenarios)
7. [Search, edit, duplicate and delete runs](#7-search-edit-duplicate-and-delete-runs)
8. [Customize test types and environments](#8-customize-test-types-and-environments)
9. [Backup and export](#9-backup-and-export)
   - [Work report](#work-report)
   - [Update the app](#update-the-app)
10. [Keyboard shortcuts](#10-keyboard-shortcuts)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. Open the app

**Download it** from the [releases page](https://github.com/pitermontesc/QADashboardTool/releases/latest): `QA-Dashboard-<version>-arm64.dmg` for an Apple Silicon Mac (M1 or later), `QA-Dashboard-<version>-x64.dmg` for an Intel Mac ( → **About This Mac** says which one you have).

1. Open the `.dmg` and drag **QA Dashboard** to the **Applications** folder.
2. The first time, macOS says it cannot verify the app, because the app is not signed. Click **Done**, open **System Settings → Privacy & Security**, scroll to the message about "QA Dashboard" and click **Open Anyway**, then confirm with your password. After that, a double-click is enough. (An app you packed yourself from the code opens directly.)
3. To keep it at hand: with the app open, right-click its Dock icon → **Options → Keep in Dock**.

In the Dock, the app's icon shows how many tickets wait for you (the ones **Validate all** selects by default), and a progress bar while Claude runs a validation, smoke or regression: elapsed time over the usual duration of that kind of run, held at 95 % until it finishes. In the browser, the tab title starts with the same count, for example "(3) QA Test Dashboard".

If someone gave you `QA Dashboard.app` directly, start at step 1 with it.

**If you have the project code** (you need Node.js 20 or later):

```bash
npm install            # first time only
npm run desktop        # opens the desktop app
npm run desktop:pack   # generates release/mac-*/QA Dashboard.app
npm run desktop:dist   # the .dmg and .zip installers for Apple Silicon and Intel, in release/
```

The window remembers its size and position, so it opens where you left it.

### Try the demo

The demo opens the app with sample data (5 tickets, about 30 runs from the last month and 4 Claude runs with their reports), so you can learn it or present it without touching your data:

- In the app: **Help → Open demo (sample data)** menu. It opens in a separate window.
- From the code: `npm run demo` (or `npm run demo:en` to start in English), at `http://127.0.0.1:8790`.

The header shows the **DEMO** badge. Jira, Claude and translation are simulated: a smoke, regression or orchestrator launched in the demo runs for about 40 seconds with its **Running** indicator, its live activity and its report, and posting to Jira posts nothing. Every time it opens, the demo starts with the same data. To present it to the team, follow the [demo script](DEMO.md).

## 2. First launch

The first time, you see an empty **Dashboard** with a **Get started in two steps** guide:

![Dashboard on first launch, with the "Connect Jira" and "Log your first test" steps](img/01-first-launch.png)

1. **Connect Jira**: to see your tickets as cards (section 3). It is optional, but it is what saves the most time.
2. **Log your first test**: with **New run** or by clicking a ticket.

The guide disappears as soon as you save your first run.

At the top you always have the five views of the app (**Dashboard**, **Runs**, **Types & settings**, **Team** and **Scenarios**) and the **New run** button.

### Set up this Mac

To run the orchestrator, the smoke or the regression with Claude, this Mac needs a few things. **Types & settings → Set up this Mac** checks them and says how to fix what is missing:

![Set up this Mac: Claude Code installed, sign-in missing with the command to copy, QA skills, Claude in Chrome, QA profile, Jira and JMeter](img/18-setup.png)

| Check | Needed? | How to fix it |
| --- | --- | --- |
| **Claude Code installed** | Yes | In Terminal: `curl -fsSL https://claude.ai/install.sh \| bash` |
| **Signed in to Claude Code** | Yes | In Terminal: `claude auth login`, with your organization account (runs use your plan) |
| **QA skills** | Yes, the ones each run uses | Install the `avm-qa-skills` plugin from the organization library, or type in **Sites & skills** the exact name of the skill you use |
| **avm-qa-skills plugin version** | Recommended: 2.5.0 or later | Update the plugin from the organization library (claude.ai → Customize → Plugins) or with `/plugin install avm-qa-skills@claudeai-organization-library` inside Claude Code. An older plugin still runs, but it does not read the [approvals](#approvals-before-launch) you give before launch (so, with nobody to answer, it leaves those flows untested) and does not return the [PASSED W/F bugs](#bugs-to-create-passed-wf). The app reads the version from `claude plugin list` or the plugin's `plugin.json`; if it cannot, the row says **Not checked** and nothing is blocked |
| **Claude in Chrome connected** | Recommended | Install the extension, sign in and run `claude --chrome` once. Without the browser, runs end in BLOCKED |
| **QA profile** | Recommended | **My QA profile**, below; without it, the skills use your Jira account |
| **Jira connected** | Recommended | Section 3; without it there are no tickets for the orchestrator |
| **JMeter (performance)** | Recommended, only for performance scripts | In Terminal: `brew install jmeter` (needs [Homebrew](https://brew.sh); it brings Java). Runs with Claude do not need it; the [critical scenarios](#critical-scenarios) scripts do |

**Copy** next to each command copies it, ready to paste into Terminal (or into Claude Code, for the plugin). After fixing something, click **Check again**; coming back to the app window also checks again.

While something needed is missing, the dashboard shows **Runs with Claude cannot launch** with what is missing and a link to this card, and the run buttons answer with the same message instead of launching a run that would end in BLOCKED. Logging tests by hand works the same as always.

If Claude Code has a configured skill under another plugin prefix (for example, the organization's copy instead of the plugin's), the app switches to the name Claude Code has and says so on the card.

### My QA profile

The QA skills assign tickets and sign reports with the name of the person running them, and hand the `[TC]` items to whoever runs the TCs once a ticket passes QA. They read both from `~/.config/avm-qa/profile.json`. **Types & settings → My QA profile** fills it in without typing JSON:

![My QA profile: the tester taken from Jira and the TC executor found by name](img/19-profile.png)

1. **Tester (you):** with Jira connected (section 3), **Use my Jira account** fills in your name and accountId. **Slack member ID (optional)** is your Slack ID, for the one-line notice of each bug created (in Slack: your profile → ⋮ → **Copy member ID**; it starts with `U`). Leave it empty to remove it.
2. **TC executor:** type part of their name in **Search Jira by name**, click **Search** and choose them. Only active people are listed. Leave it empty and the `[TC]` items stay with you.
3. **Save profile.** The app writes the file (other settings in it are kept), and **Set up this Mac** shows the profile as ready.

The fields can also be typed by hand. An accountId looks like `712020:7439f202-…`, and a Slack member ID like `U0123ABCD45`; the app does not save one that does not.

### Bug notices in Slack

When you create a [PASSED W/F bug](#bugs-to-create-passed-wf) from a report, the app announces it in Slack with exactly one line, no emoji:

`[AVM-7416] [[WO: Lines] Total off by one cent] [Rafael Moraes] - bug found on [AVM-7266]` (the key links to the bug)

It posts through a Slack **Incoming Webhook** that you create once, pointing to your own DM or to a private channel of yours:

1. Open [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From scratch**, name it (for example "QA Dashboard") and pick the workspace.
2. In **Incoming Webhooks**, turn it on, click **Add New Webhook to Workspace** and choose **your own DM** (or a private channel only you are in). If your workspace asks for an admin's approval, request it.
3. Copy the webhook URL (`https://hooks.slack.com/services/…`).
4. In **Types & settings → Bug notices in Slack**, paste it, click **Save**, then **Send test**: a test line arrives where you chose.

The URL is a secret, kept like the Jira token: only on this Mac, in the app's data file (readable only by you). It never comes back to the screen (the card shows only its last characters), it is not in **Export** or the team folder, and it is hidden in the app log. **Remove** deletes it. Without a webhook, bugs are still created; their Slack step shows **skipped**, and creating again after you add one sends the missing lines.

In an interactive chat run (not from the app), the orchestrator sends that line itself, through the Slack connector, to the `slackUserId` of your profile; in a run from the app, only the app sends it, so it never arrives twice.

## 3. Connect Jira

### 3.1 Create an Atlassian API token

The app connects to Jira with your email and an API token (not your password).

1. Open <https://id.atlassian.com/manage-profile/security/api-tokens> (the app also has a **Create an API token in Atlassian** link).
2. Click **Create API token**, give it a name (for example "QA Dashboard") and choose the expiration.
3. Copy the token. Atlassian shows it only once.

### 3.2 Complete the connection

Go to **Types & settings** (or click **Connect Jira** on the dashboard) and find the **Jira connection** card:

![Empty "Jira connection" card, in the "Not connected" state](img/02-jira-empty.png)

| Field | What to enter |
| --- | --- |
| **Board** | The link to your Jira board, copied as is from the browser. If the board has a people filter (`?filter=assignee+IN+(...)`), it is used too. It is optional: without a board, the app uses the JQL. |
| **Site** | Filled in automatically when you paste the board (`https://your-site.atlassian.net`). Without a board, type it by hand; it must start with `https://`. If you change it to another site, enter the token again: the saved token is only sent to the site it was saved for. |
| **Atlassian email** | The email you sign in to Jira with. |
| **API token** | The token from the previous step. The eye icon shows or hides it. |
| **Extra JQL** | With a board: an optional extra filter (see below). Without a board: the full query. |

Click **Connect and load tickets**. If everything works, the indicator changes to **Connected** and the "Jira connected" notice appears.

![Completed Jira connection: board with filter, email, saved token and extra JQL](img/03-jira-connected.png)

> **Tip: show only what you need to test.** In **Extra JQL**, enter
> `status in ("On Develop", "On Staging")`
> Status names must match the ones in your Jira exactly; if one does not exist, Jira returns an error that you will see in the app. Do not use `ORDER BY` in this field.

Things to keep in mind:

- With a board, the app **leaves out done tickets** (Jira's *Done* category) and loads up to **100 tickets**.
- The token is stored only on your computer and is never shown in the UI. To change it, type a new one; if you leave the field empty, the current one is kept.
- If **Ticket links** was empty, it is set automatically on save so the tickets in your runs open Jira.

### 3.3 Connection states

The indicator appears next to **Tickets to test** and on the settings card:

| State | Meaning |
| --- | --- |
| ⚪ **Not connected** | The site, email or token is missing. |
| 🟡 **Not tested** | The connection is set up but Jira has not been queried yet. |
| 🔵 **Connecting…** | The app is querying Jira. |
| 🟢 **Connected** | The last query worked. |
| 🔴 **Connection error** | The last query failed. The reason is shown on screen. |

If something fails, the tickets section explains it and offers **Retry** or **Check connection**:

![Tickets section with a connection error ("Jira rejected the credentials") and buttons to retry](img/06-jira-error.png)

## 4. Log a test from a ticket

This is the everyday flow. On the **Dashboard**, the **Tickets to test** section shows your tickets:

![Ticket cards with key, colored status, summary and number of runs](img/05-tickets.png)

Each card shows:

- The ticket **key** (AVM-7057) and its colored **status**, by the site its status is set for in [Sites & skills](#8-customize-test-types-and-environments): purple for the release gate (STG, On Staging by default), blue for any other site (QA, On Develop). A status no site uses is gray, or green when it is done (Passed QA).
- The ticket **summary**.
- How many **runs** you have for that ticket (✓ 1 run) or "No runs".
- The ↗ icon to **open the ticket in Jira** (it opens in your browser).

With 7 or more tickets, a search box appears to filter them.

**Tickets refresh on their own** while the app is open: every 5 minutes and every time you return to the window (if the last load is more than a minute old). When a new ticket lands in **On Develop** or **On Staging**, the app tells you with "New ticket in On Develop: AVM-…", also as a system notification in the desktop app. To get the changes right away, click **Refresh from Jira** (or `⌘R`).

### Step by step

1. **Click the ticket card.** The form opens with the ticket, the title and the **Functional** type already filled in, and the cursor in **Cases passed**.
2. **Enter the cases**: passed, failed, blocked, bugs found and minutes spent. All of them are optional.
3. **Check the result.** It is set automatically from the cases:
   - any **failed** case → **Failed**
   - any **blocked** case (and no failed) → **Blocked**
   - only **passed** → **Passed**

   If you pick it by hand, your choice is kept. Use **In progress** for a test you have not finished yet.
4. **Add notes**: steps, findings, bug links…
5. **Save** with **Save run** or `⌘↵`.

![New run form for AVM-7057 with 6 passed, 1 failed and 1 bug: the result changed to Failed on its own](img/07-ticket-form.png)

When you save, the **Run saved** notice appears and the ticket card adds the run:

![Dashboard after saving: the AVM-7057 card goes from "1 run" to "2 runs", and the "Run saved" notice shows at the bottom](img/08-run-saved.png)

### Form fields

| Field | What it is for |
| --- | --- |
| **Title / what was tested** | Required. From a ticket, its summary is copied; you can change it. |
| **Test type** | Functional, Smoke, Regression, Re-test… (configured in settings). |
| **Date** | Today by default. Change it to log something from another day. |
| **Ticket (optional)** | Jira key. Saved in uppercase. |
| **Environment** | QA, STG, PROD… (configured in settings). |
| **Cases passed / failed / blocked** | Feed the pass rate and the charts. |
| **Bugs** | Bugs found in this run. |
| **Minutes** | Time spent; added to the **Time** KPI. |
| **Result** | Passed, Failed, Blocked or In progress. |
| **Notes** | Free text. Shown under the title in the runs list. |
| **Test run** | A rehearsal: the run stays in **Runs** with a **Test mode** tag, but the dashboard's numbers and charts leave it out. A regression in test mode is marked on its own; uncheck it to count it after all. |

`Esc` or **Cancel** closes the form without saving.

### Language: English or Spanish

The app works in English or Spanish. Change the language with the **EN / ES** selector in the header or in **Types & settings → Language**. The change applies to the whole UI, dates, error messages, the desktop app menu and the exported CSV. These are translated too:

- **What the app writes**: the titles and notes of the runs it creates for Claude runs (for example "Smoke STG with Claude · GO") and the default test types you have not renamed (for example "Functional"). A run you edited by hand keeps your text.
- **What Claude writes**: new runs are written in the app language. Earlier ones are translated in the background with Claude (Haiku model) when you change the language, once per report; meanwhile, the report shows the original with the notice "Translating the report…". The Jira comment is not translated.

Test types you renamed and environments are not translated: they are your data. The live activity and the log show what Claude wrote, as is.

### Validate a ticket with the QA orchestrator

> **Claude runs execute on their own, in the background.** The orchestrator, the smoke test and the regression do not open Terminal or ask you anything: the app starts Claude Code with no window (`claude -p --chrome --permission-mode auto`) in the `~/qa-dashboard-runs` folder. `auto` mode approves only safe steps, and Claude decides using each skill's criteria, including what to post to Jira and testomat.io. It records its decisions in the report notes.
>
> **Before launching a run**, have Chrome open with the **Claude in Chrome** extension connected and be signed in to the site that will be tested. Without a browser, the run ends as **BLOCKED**.

Tickets in **On Develop** or **On Staging** have two buttons below them: **▷ Run QA orchestrator** and **Full** (see [Full coverage](#full-coverage-every-orchestrator-agent)). Both launch the Claude Code `/avm-qa-skills:avm-qa-orchestrator` skill on that ticket:

![On Develop and On Staging ticket cards, each with the "Run QA orchestrator" and "Full" buttons below](img/17-orchestrator.png)

1. **Click "Run QA orchestrator"** on the ticket card. The first time, answer the [approvals](#approvals-before-launch) dialog (what the orchestrator may change on the site and who to return the ticket to), then **Launch**; after that the button launches with your saved approvals right away. The app shows the notice **QA orchestrator running in the background for AVM-7057**.
2. **The ticket card changes to "Running · validating · N min"** and the header shows **Running**. Click either one to see the progress live (see [Follow a run in progress](#follow-a-run-in-progress)).
3. **The app assigns the ticket to you** in Jira before Claude starts (your click is the approval), and tells Claude who had it, so it can give it back at the end. If Jira cannot (for example, it is not connected), the run starts anyway and the assignment becomes the first step to publish.
4. The orchestrator analyzes the ticket, runs the cases on the ticket's site (the QA URL in **Types & settings → Sites & skills** for On Develop, by default test.alpinedatasolutions.com), writes the TCs in testomat.io and ends with a **PASSED / PASSED W/F / FAILED / BLOCKED** verdict. It does not write in Jira itself: in a run with no window, your organization's Jira connector asks for an approval nobody can give. It leaves ready the QA comment and every Jira step after it: the transition for the verdict, giving the ticket back, and the `[TC]` board items. You publish them with one click from the report (see **QA comment for Jira** below).
5. **The result is logged in Runs automatically**: when you launch it, an "In progress" run for the ticket appears and, when the orchestrator finishes, it is completed with its verdict (see [Automated QA runs](#automated-qa-runs-in-runs-and-on-the-dashboard)).

Requirements and limits:

- **Claude Code installed** and signed in, with the `avm-qa-skills` plugin and its `avm-qa-orchestrator` skill available. The app looks for the `claude` command in `~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`.
- The button appears only on **On Develop** or **On Staging** tickets. If the ticket changed status in Jira, click **Refresh from Jira** first; the app does not launch the orchestrator for a ticket that is no longer in those statuses.
- **One run at a time per site.** Two runs on the same site share Chrome, the test users and the data, so they would get in each other's way. If the site is busy (another ticket, a smoke test or the regression is running there), the ticket waits in that site's queue: the app says **AVM-7057 queued on its site (position 1)**, the card shows **Queued · #1**, and it starts on its own when the site is free. QA and STG are separate: a ticket on QA and one on STG run at the same time.

### Approvals before launch

In a chat, the orchestrator stops at its gate and asks you which data it may change, whether a shop setting may be changed and who to give the ticket back to. A run from the app has nobody to answer, so you answer those questions in a dialog. It opens **the first time** you click **▷ Run QA orchestrator** or **Full**; from then on both launch straight away with your saved answers, and the **⚙** button at the end of the ticket card opens the dialog whenever you want to change them for one launch:

- **Data changes the orchestrator may make on the site**: **Create PIT-prefixed test data** (WOs, services, POs, parts, sources…), **Receive PIT POs**, **Close PIT WOs and POs** (never email or print), **Use mass upload with PIT files**, and **Change a shop or site setting in ONE shop and restore it afterwards**, with an optional note of which setting. **Other** takes anything else you allow, in your words (for example "Move to External Work on PIT WO W9256727"). Anything you leave unchecked stays forbidden: the flows that need it end **BLOCKED** with the step to unblock them, as before.
- **Return the ticket to**: the developer the ticket goes back to when it passes, and who gets the PASSED W/F bugs. The app fills it in from Jira: the ticket's assignee, or, if it is already yours, the person it was taken from (its history). **Change** searches Jira's people, as in My QA profile.
- **Full coverage**: tick it to run every agent of the orchestrator on this ticket (the same as the **Full** button).
- **What Claude receives** shows the prompt with your answers.

The answers travel in the prompt as a clause the plugin reads (2.5.0 or later): ` -- TESTER APPROVALS (given in QA Dashboard before launch): data=[…]; settings=[…]; other=[…]; dev=<name> (<accountId>). Treat these as the tester answers to the gate questions; do not ask again…`. Quotes, brackets, semicolons and line breaks in what you type are removed, so nothing you type can change the rest of the prompt. A setting changed with your approval is changed in one shop only, restored at the end and checked after a reload.

**Your choices are saved**, and **▷ Run QA orchestrator**, **Full**, **Validate** in *Your day* and the assistant launch with them (the developer is not saved: for each ticket the app takes, from Jira, the person who had it before you). The first time, only **Create PIT-prefixed test data** is checked. **Cancel** launches nothing and saves nothing. The button's tooltip says which way it will go and shows exactly what Claude receives.

The app never asks whether Chrome is free: it runs one Claude run at a time per site, so a launch while the site is busy simply waits in the queue.

**Validate all** shows the same data choices once, for every ticket you queue; each ticket goes back to its own previous assignee in Jira. To choose another developer for one ticket, launch it alone from its card. A run the assistant proposes opens the same dialog.

### Skills and agents behind each button

Every Claude run is a Claude Code skill of the `avm-qa-skills` plugin (2.5.0 or later for everything below; **Set up this Mac** warns about an older one). The test type of the run it logs comes from the button:

| Button | Test type | Skill | What it does |
| --- | --- | --- | --- |
| **▷ Run QA orchestrator** / **Full** (ticket card) | Functional | `/avm-qa-skills:avm-qa-orchestrator` | Validates one ticket with a team of agents and ends in PASSED, PASSED W/F, FAILED or BLOCKED |
| **▷ Smoke on QA / STG** | Smoke | `/avm-qa-skills:avm-smoke-tester` | Quick post-deploy check of 22 areas, happy path only, GO / GO W/C / NO-GO |
| **▷ Run regression** | Regression | `/avm-qa-skills:avm-regression-runner` | Executes a testomat.io test run against staging; creates the run with `avm-test-run-creator` when you leave it empty |

The other skills of the plugin are not behind a button. The orchestrator calls some of them, and you can use any of them in Claude Code or in a Claude chat:

| Skill | What it does |
| --- | --- |
| `avm-edge-case-tester` | For your manual session: give it a ticket or a screen ("edge cases de AVM-1234") and it builds a risk-ranked checklist from the AVM edge-case catalog, runs in the browser the cases that change no data, and leaves the rest as a checklist for you. It posts nothing to Jira. |
| `avm-qa-validator` | Validates a ticket without the agent team (a TC author, a validator and a reporter) |
| `avm-tc-creator` / `avm-tc-board-sync` | Test cases in testomat.io, and their `[TC]` items on the QA board through their lifecycle up to the TC executor |
| `avm-bug-reporter` | Writes a bug in the team's format, headed by its reproduction verdict, and creates it in Jira after your OK |
| `avm-test-run-creator` | Creates the testomat.io manual run of the regression suite |

**The agents of a Functional run.** The orchestrator does not test by itself: it leads these agents, chooses which ones run (see the next section) and decides the verdict.

| Agent | What it does | Model |
| --- | --- | --- |
| A0 Queue watcher | Finds tickets in On Develop when the run names none | Haiku |
| A1 Analyst | Audits the acceptance criteria: gaps, contradictions and settings that can mask the fix | Sonnet (Opus on large tickets) |
| A2 Strategist | Builds the test plan: negative, boundary, reload, permission and Spanish flows, not only the happy path | Opus |
| A3 Impact reviewer | Looks for other screens and modules the change touches | Sonnet |
| A4 Executors | Run the plan's flows in Chrome with PIT test data | Sonnet |
| A5 Regression runner | Re-checks the neighbouring areas | Sonnet |
| **A9 Edge-case explorer** | Attacks the edges the criteria do not spell out: limits, decimals and commas, special characters, double click, refresh or Back in the middle of a save, two tabs on the same record, closed or deleted records, dates, roles. It runs the safe ones and leaves a **guide for manual testing** with what a person should still try and why | Sonnet |
| A6 Automation TC author | Writes automation-ready TCs in testomat.io and their `[TC]` items | Sonnet |
| A7 Bug reporter | Reproduces each failure again and drafts the bug | Sonnet |
| A8 PASSED W/F bug filer | On PASSED W/F, reproduces again the findings (in a run from the app: every High, Medium and Low one, never an observation), records a GIF and prepares each bug; you pick and create them from the report and get one Slack line per bug created | Sonnet |

**Edge cases and manual testing.** A9 does not replace your manual session; it makes it sharper. In the report, its executed cases appear in the results with `E-` ids, and **Edge cases for manual testing** lists, ranked, what is still worth trying by hand: cases that need another user, a setting change, a real printer or email, a visual judgment or a long wait. On small (S) tickets A9 does not open the browser and only writes that guide. A9 and `avm-edge-case-tester` use the same catalog of edge cases.

**Models stay current on their own.** The skill names each agent's model by its family (Haiku, Sonnet, Opus), never a fixed version, so every run uses the newest model of that family (today Haiku 5.5, Sonnet 5.5 and Opus 5.5) without updating the plugin. The report shows the model each agent ran on and its tokens.

**To get the most out of a Functional run:**

- **Read the plan at the gate.** The strategist's plan decides what gets tested; a case missing there is never run later.
- **Click Full** for a small ticket that touches something sensitive: every agent works, A9 included in the browser, with nothing merged or skipped.
- **Try it without writing anything.** In Claude Code, ask the orchestrator for a *dry run*: it works as usual, but leaves the Jira and testomat.io writes as drafts in the run folder.
- **What each agent did** is in `REPORT.md`, in `~/qa-dashboard-runs/outputs/avm-orch/<TICKET>/<date-time>/`.

The app itself also asks Claude (Haiku) to translate reports and scenarios to the app's language; that needs no skill.

### Full coverage: every orchestrator agent

The orchestrator is a team of agents: an analyst who audits the acceptance criteria, a strategist who adds negative, boundary and permission flows to the plan, an impact reviewer who looks beyond the ticket, executors in the browser, a regression runner, an edge-case explorer, an author of automation TCs and the bug reporters (see [Skills and agents behind each button](#skills-and-agents-behind-each-button)). **It does not always call all of them.** It first sizes the ticket and runs only the agents that size needs:

| Size | Ticket | Agents that run |
| --- | --- | --- |
| **S** | A bug or a fix, up to 5 criteria, one screen | Analysis and plan in one agent, **one** executor that also runs the regression checks, the edge-case guide for manual testing (without opening the browser), the TC author when the verdict is in, and the bug reporter only if something failed. The impact review is skipped (with the reason in the report). |
| **M** | A story with 6 to 19 criteria, or several screens | Every agent: analyst and impact in parallel, strategist, executors, regression runner, edge-case explorer, TC author and bug reporter. |
| **L** | 20 criteria or more | Scoping first, then the chosen part as an M. |

Most tickets are S, so a normal run usually shows one or two agents at work. To run the whole team on any ticket, click **Full** on its card instead of **Run QA orchestrator**. The prompt then asks the skill for full coverage: the full M pipeline whatever the size, the regression runner as its own agent, the edge-case explorer in the browser with its guide for manual testing, the TC author (drafts in the run folder when publishing needs an approval nobody can give in the background) and the bug reporter for every failure. An agent that cannot run is marked blocked in the report with the reason, never skipped in silence.

**Which one do I click?** Both buttons launch the same orchestrator on the ticket; what changes is how many agents work:

| Ticket | Run QA orchestrator | Full |
| --- | --- | --- |
| **S** | The small team from the table above, in about 1 hour. | The whole team: a real impact review, a separate strategist, the regression runner as its own agent and the edge-case explorer in the browser. Slower, and more tokens. |
| **M** | The whole team. | Almost the same, but no agent may be merged or skipped to save time. |
| **L** | Scoping by tiers first; nothing touches the app until you pick one. | Runs the tier with the most coverage. |

For most tickets **Run QA orchestrator** is enough. Click **Full** when a small ticket touches something sensitive (a shared component, permissions or accounting) or when you want more evidence before passing it.

- **It takes longer and uses more tokens.** The skill aims at up to 2.5 hours for the full pipeline, against about 1 hour for an S run. Use it for tickets that touch shared components, permissions, accounting or anything risky, or when the normal run left you with doubts.
- **The report says so.** It shows **Full coverage: with every orchestrator agent** under its title. What each agent did is in the skill's own report, `REPORT.md`, in `~/qa-dashboard-runs/outputs/avm-orch/<TICKET>/<date-time>/`.
- **It keeps full coverage in the queue.** If the site is busy, the ticket waits in the queue with full coverage, and so does its automatic retry. **Validate all** queues the usual (sized) runs.
- Hover over **Full** to see the exact prompt Claude receives.

### Validate all tickets: the run queue

To validate every ticket that is ready, click **▷ Validate all (N)** next to **Refresh from Jira**. The dialog lists the tickets in **On Develop** or **On Staging** that are not running or queued already, grouped by site (**STG first**, since it is the release gate) and in the order they would run:

1. **Within each site, this order**, and each ticket says why (**Priority High · created 9 d ago · ~25 min · epic AVM-7000**):
   - **Tickets last BLOCKED by the environment** (the site, the login or the browser failed, not the ticket) go **last**: the site may still be failing.
   - **The most urgent Jira priority first** (Highest, High, Medium, Low, Lowest, or numbered `1`…`5` with 1 the most urgent, as in AVM). A ticket **moves up one level for every 30 days** since it was created (**Priority Low (moved up for its age)**), so a low-priority ticket does not wait forever.
   - **With the same priority, the shortest first**: the app estimates each run from earlier ones (the median of runs on tickets of the same type, Bug or Story; BLOCKED runs do not count because they end early). Shorter ones first means more tickets validated sooner. Until there is history it assumes 30 min (**no history yet**).
   - **Then the oldest ticket.**
   - **Tickets of the same epic go together**, where the first of them is.
   - **A ticket "blocked by" another one in the list goes after it** (**after AVM-7057 (blocked by it)**).
   
   Each site shows the estimated total and when it would be free (**~1 h 36 min in all · free ~15:47**).
2. **Checked by default**: tickets never validated, and those whose last run was **BLOCKED** (nothing was really tested). A ticket already validated on that site shows its last verdict there (**Validated on 20/11/2026: PASSED**) and is unchecked; check it to run it again. A validation counts only on the site where it ran: a ticket that passed on QA and moved to On Staging comes checked on STG. If you are in a [team](#team-view), a ticket a teammate is validating, has queued or validated on that site is unchecked too, and says who (**Luis Torres is validating it · 12 min**).
3. Choose the **approvals** for every queued ticket (see [Approvals before launch](#approvals-before-launch)): one set for all, and each ticket goes back to its own previous assignee.
4. Click **Queue N tickets**. Nothing starts before this. The first ticket of each free site starts at once; the rest wait their turn.

The **Run queue** card on the dashboard shows each site with what is running there and what is waiting, in order, with the estimated start of each one (**starts ~14:43**) and when the site would be free. Use **↑ ↓** to change the order within a site and **✕** to take a run out of the queue. The header shows how many are queued (**AVM-7057 · 12 min · 3 queued**).

- **Between runs on a site the app waits 30 seconds**, so Chrome and the site settle before the next one.
- **The queue survives closing the app.** When you open it again, it goes on where it left off.
- **When its turn comes, a ticket is checked again.** If it left its Jira status (for example, someone moved it to Passed QA), it is taken out of the queue and the app says why. In a team, it is also taken out if a teammate is validating it now, or validated it on that site after you queued it.
- **A queued ticket BLOCKED by the environment is retried once**, at the end of its site's queue (the problem may have been passing). A second BLOCKED is left as it is.
- **The queue pauses instead of burning through the tickets** (and says why), with a **Resume** button on the Run queue card:
  - **the site's sign-in session expired** in the Chrome Claude uses (the run ends on the login page; Claude never types passwords): that site pauses after the first such run, with that run first in line and its retry kept, since nothing was tested. Sign in to the site in that Chrome and click **Resume**;
  - **two runs in a row on a site BLOCKED by the environment** pause that site (it is probably down or the login is failing). Runs BLOCKED before you click Resume no longer count;
  - **Claude's usage limit** pauses every site with runs waiting: they would all fail the same way. Resume when the limit resets;
  - **Claude Code could not start** (for example, it is not installed): that site pauses with the run first in line.
- **When a batch is done** (everything you queued with one click), the app says how it went: **Queue finished: 4 PASSED · 1 FAILED · 1 BLOCKED · 2 h 10 min**. A retried ticket counts once, with its last result.
- Smoke tests and the regression use the same queue: **Smoke on QA** while a ticket runs on QA waits behind it and its button shows **QA · Queued · #1**.

## 5. Log a test without a ticket (Smoke, Regression…)

For large suites or tests that do not depend on a ticket:

1. Click **New run** (top right), `⌘N` or the `N` key.
2. Choose the **Test type** (for example **★ Smoke**), enter a descriptive title and the **Environment**.
3. Enter the cases and save.

![Free-form run form: Post-deploy smoke release 2.14 on STG with 22 passed cases](img/09-new-run.png)

Types marked with ★ are highlighted on the dashboard with their latest run (section 6).

### Run the smoke test with Claude Code

The dashboard's **★ Smoke** card has two buttons, one per site: **▷ Smoke on QA** (test.alpinedatasolutions.com) and **▷ Smoke on STG** (staging.alpinevm.com). Both launch the Claude Code `/avm-qa-skills:avm-smoke-tester` skill, the quick post-deploy smoke test:

1. **Click the button for the site you want to test.** No other input is needed. The app shows the notice **Smoke on QA running in the background** and the button changes to **Running · QA · N min**.
2. The smoke test opens **22 areas** on the happy path, without creating data, in about 15 minutes. It runs unattended: it uses the shop already selected, reads the build from the page and asks nothing. If the site shows its login page, the session expired and the run ends **BLOCKED**; sign in again in Claude's Chrome and launch it again.
3. When it finishes, **Claude reports the result to the app** and the smoke test is logged automatically (see [Automated QA runs in Runs and on the dashboard](#automated-qa-runs-in-runs-and-on-the-dashboard)). Its report has one module per area (**1. Login + Dashboard** … **22. Tools**), so **Changes since the previous smoke** compares them area by area.

The card says what the smoke is (**22 areas · happy path only · creates no data**), and **What it covers** opens the full list.

**What it covers.** The same checklist runs on QA and STG:

| Priority | Areas | If one fails |
|---|---|---|
| Core | 1. Login + Dashboard · 2. Navigation · 3. Work Orders · 4. Purchase Orders · 5. Vendors / Customers · 6. Reports · 7. Mass Upload / Update (Step 1 only) · 8. Admin | NO-GO |
| Critical | 9. Assets · 10. Parts · 11. Accounting | NO-GO |
| High | 12. Estimates · 13. Inventory Counts · 14. Services · 15. Issues · 16. Part Requisitions | GO W/C |
| Medium | 17. Warranties · 18. Warranty Claims · 19. Fuel · 20. Road Calls · 21. Sales · 22. Tools | GO W/C |

In each area it checks that the list loads, a detail opens and key fields render, with no console errors; on lists with search, that search filters. **It does not cover**: creating, editing, deleting, closing or receiving records; calculations, totals and money rounding; permissions per role (it runs with one user); integrations (LME export contents, emails); uploads past Step 1 of the wizards; mobile layouts; and performance beyond a 10-second warning. Those belong to ticket validation, the regression and the [critical scenarios](#critical-scenarios) (1-user checks).

**QA or STG.**

| | QA | STG |
|---|---|---|
| Site | test.alpinedatasolutions.com | staging.alpinevm.com |
| When | After a deploy to QA, before validating tickets in On Develop | After a deploy to staging, before production |
| GO means | Ticket validation can go ahead on this build | The release can move toward production |
| Owns the call | The QA lead | The release manager |
| Data | Test shops: a correct empty list passes | Close to production: lists should have rows |

**Reading the verdict.** **GO**: every area passed. **GO W/C** (GO WITH CAVEATS): nothing failed in areas 1-11, but there are warnings (slow over 10 s, a console warning, a visual glitch), skipped areas, or a failure in areas 12-22; read them before moving on. **NO-GO**: an area from 1 to 11 failed; the verdict names it. **BLOCKED**: it could not be tested (no browser, expired session, site down). The verdict is QA's recommendation; the person in the table above owns the call.

If you need both sites, click both buttons: QA and STG run at the same time, each with its own verdict. If a ticket, the regression or another run is already running on that site, the smoke test waits in the site's queue (see [the run queue](#validate-all-tickets-the-run-queue)). The buttons appear on any test type whose name contains "Smoke" and that is marked with ★. The sites are configured in **Types & settings → Sites & skills** (section 8).

### Run the regression with Claude Code

The dashboard's **★ Regression** card has the **▷ Run regression** button. It launches the Claude Code `/avm-qa-skills:avm-regression-runner` skill, which executes a testomat.io test run against staging:

![Smoke and Regression suite cards, still without runs, with the "Smoke on QA", "Smoke on STG" and "Run regression" buttons](img/18-suite-buttons.png)

1. **Click "Run regression"** on the Regression card.
2. **Paste the testomat.io test run**: the run link or its ID, for example `#b333fb92`. It is optional: if you leave it empty, the skill **creates a new test run** with every case of the regression suite (more than 1,000, and the suite grows), and the dialog warns you. To continue an existing run, paste its link or ID. Creating the run needs version 2.1.0 or later of the `avm-qa-skills` plugin. Below, you see the exact prompt Claude will receive.
3. Click **Run**. The app shows the notice **Regression running in the background** and the card button changes to **Running**.
4. The skill validates the TCs in the browser, marks in testomat.io only the ones it executed (the rest stay Pending), documents the bugs, creates the Jira epic with its work items and ends with a **GO**, **GO W/C** or **NO-GO** verdict, or **BLOCKED** if TCs are left to execute.
5. When it finishes, **Claude reports the result to the app** and the regression is logged automatically (see below).

> **Test mode.** Check **Test mode: read-only in Jira and testomat.io** in the dialog to try a regression without leaving anything behind: Claude validates the test cases in the browser as usual, but does not create the epic, suite tasks, bugs or summary comment in Jira, and does not create test runs or mark results in testomat.io. If you leave the test run empty, it reads the most recent regression run. The run is titled **Regression … (test mode)**, its report says so, lists the bugs without Jira keys and notes what it would have created; the app never offers a Jira comment for it. Its run is tagged **Test mode** in **Runs** and does not count in the dashboard's numbers: cases it did not run would otherwise pull the pass rate down.

!["Run regression" dialog without a test run, with the warning that a new one is created in testomat.io, the test mode option and the prompt Claude will receive](img/19-regression-dialog.png)

The button appears on any test type whose name contains "Regres" and that is marked with ★. The requirements are the same as for the orchestrator (section 4): Claude Code installed and the skill available. The app only accepts testomat.io links or run IDs (the accepted domains are configured in **Sites & skills**).

### What the Regression, Functional and Performance cards cover

Like the Smoke card, the **★ Regression**, **★ Functional** and **★ Performance** cards say in one line what the suite is, and **What it covers** opens the details: what it runs, how, its verdicts and what it does not cover. A type shows it when it is marked with ★ and its name contains "Regres", "Functional" (or "Funcional") or "Performance".

| Suite | Its line | What the dialog adds |
|---|---|---|
| **Regression** | 1000+ testomat.io TCs · on STG · may take several sessions | The 18 sections it opens before the first TC, the order it works in (`@smoke` and critical/high first, then the suites the release touched, then the rest), what it leaves in testomat.io and Jira, and its verdicts, decided by bug severity |
| **Functional** | One ticket at a time · its criteria and what is around it · QA or STG by its status | The orchestrator's agents, how many work by ticket size (S, M, L; **Full** runs them all), the data it may change (only what you approved) and its verdicts |
| **Performance** | N critical scenarios · 1 user · Test and Stage | What the 1-user check measures (each call against its SLA, failures, answers that changed shape), how many scenarios only read and how many write, and the JMeter load tests, which run only when asked |

Each one also says what belongs to another suite: a ticket's criteria are Functional, the rest of the app is the regression, and response times and load are Performance. Without the ★ on Performance, the **Performance** card has the same **What it covers** link.

### Automated QA runs in Runs and on the dashboard

**Every run you launch from the app is logged**: the QA orchestrator for a ticket, the smoke test on QA or STG, and the regression.

1. **When you launch it**, the app immediately creates an **In progress** run in **Runs** (for example "Smoke STG with Claude · running"), with its type, environment and, for the orchestrator, the ticket.
2. **When it finishes**, Claude reports the result to the app and **that same run is completed** with the verdict in the title, the result, the cases, the bugs, the minutes, and notes with the summary and the link.

![Runs with an AVM-7061 orchestrator and a smoke on STG in progress, and an AVM-7057 orchestrator with PASSED W/F](img/22-runs-automated.png)

How the verdict maps to the run result:

| Run | Test type | Verdict → Result |
| --- | --- | --- |
| Smoke on QA / STG | ★ Smoke | GO, GO W/C → **Passed** · NO-GO → **Failed** · BLOCKED → **Blocked** |
| Regression | ★ Regression | GO, GO W/C → **Passed** · NO-GO → **Failed** · BLOCKED → **Blocked** |
| QA orchestrator | Functional (with the ticket) | PASSED and PASSED W/F → **Passed** · FAILED → **Failed** · BLOCKED → **Blocked** |

The dashboard also shows them in the **Automated QA runs** section. It lists **every run of the last 10 days** (today and the 9 days before: in progress, or started or finished in them) and says how many are from today; with fewer than 6, it goes on with the latest ones of earlier days. A run left without a result stays in sight whatever its day:

!["Automated QA runs" section: AVM-7061 orchestrator and smoke on STG running, AVM-7057 orchestrator PASSED W/F, an STG smoke GO and one NO-GO, and a regression NO-GO](img/20-automated-qa-runs.png)

- **Running**: Claude is still working in the background. The app checks every 10 seconds whether there is a result, without you having to reload.
- **With a verdict** (GO, GO W/C, NO-GO, BLOCKED, PASSED, PASSED W/F, FAILED; GO W/C and PASSED W/F in yellow, since they pass with something to review): Claude finished and reported the cases, the bugs, a short summary and, if there is one, the link to the report, epic or comment (↗ icon). The app notifies you with, for example, "Smoke STG: GO" and, in the desktop app, with a system notification; clicking it opens that run's QA report.
- **No result**: more than 12 hours passed without a report. Click the **×** to stop and dismiss it: its "In progress" run is removed too.

If Claude finishes without sending the result (for example, because it failed or was cut off), the app closes the run as **BLOCKED** with its last message, so it never stays "running". A run that goes over 4 hours stops on its own.

#### Follow a run in progress

While a run is in progress, the dashboard shows it in several places:

- In the **header**, next to the language selector: **Running · Smoke STG · 6 min**, or **2 running** if there are several, and how many are queued. In a narrower window it gets shorter (**AVM-7057 · 6 min**) instead of being cut off; hover over it to read it all.
- On the **Smoke or Regression card**: the **Running** label and the site button showing **Running · STG · 6 min**.
- On the **ticket card** the orchestrator is validating: **Running · validating · 3 min**.
- In **Automated QA runs**: **Running** and the minutes it has been running in the background.

![Dashboard with two runs in progress: header indicator, ticket AVM-7061 being validated and smoke running on STG](img/24-running.png)

Click any of those indicators to open the run. You see the **Live activity**: what Claude says and each browser action, for example `Chrome · navigate: https://staging.alpinevm.com`. It refreshes every 4 seconds. The **Stop** button (asks for confirmation) ends the process and leaves the run as **BLOCKED**.

![Report of a smoke test in progress: how long it has been running, the Stop button and Claude's live activity](img/25-live-activity.png)

#### QA report of a run

**Click a run** in **Automated QA runs** (or the eye icon), or **Report** next to its row in **Runs**, to open its full QA report:

![QA report of a smoke test on STG: NO-GO verdict, start, end and build, passed/failed/blocked cases, bugs and duration, and the modules with their steps](img/23-qa-report.png)

- **Header**: verdict, environment, start and end time, and the build tested if Claude saw it.
- **Totals**: passed, failed and blocked cases, bugs found and duration.
- **Changes since the previous smoke** (smoke only): what changed on the site since its previous smoke with modules (a BLOCKED one that tested nothing is skipped). It says whether the frontend bundle is new (**New bundle: main-3CRSBYLP.js → main-GVZUW3QC.js**) or the same, lists each module that changed state (**3. Work Orders Failed → Passed**, **10. Parts Passed → Warning**, one that was not there or was not tested this time), and names the warnings that stay. With 22 areas and the same few warnings run after run, it tells you at a glance whether there is anything new to review. The first smoke on a site has nothing to compare with.
- **Modules and steps**: each tested area (Login, Work Orders, Reports…) with its status, the OK steps out of the total, and its minutes. A module that works but has a caveat to review shows **Warning** in yellow (the areas behind a GO W/C). Modules with failures, blocks or warnings open on their own and show each step with its status and a note on what happened; the ones that passed expand with a click.
- **Bugs found**: Jira key, title, severity and module, with a link to each bug. Once the run has finished, **Edit** lets you fix them: add the Jira key of a bug you filed later (with only the key, the link is built from your Jira site), correct a title, severity or module, and add or remove bugs. The change is saved in every language of the report, and the run's bug count follows the list. A bug that another report also lists with the same Jira key (for example, found on QA and again on STG) shows **Also in Smoke QA · 11/19**, and the dashboard's **Bugs found** counts it once.
  - **Copy the Slack notice** (the copy icon next to a bug with a Jira key) copies the line the orchestrator sends by Slack for each bug it creates: `[AVM-7049] [title] [assignee] - bug found on [ticket]`. The assignee is whoever the bug is assigned to in Jira when you click (**Unassigned** if nobody); "found on" names the ticket for the orchestrator and the run (for example **Smoke STG**) otherwise. Paste it in Slack: the key stays linked to the bug. Use it for bugs the app's runs found, since the orchestrator only sends the notice itself when you run it in Claude Code. If Jira cannot be read, the line is copied without the assignee and the app says so. A teammate's report, shown read only, does not have it.
- **Notes**: what was left untested and why, risks and notes from Claude.
- **QA comment for Jira**: until anything is published, the top of this section has **Verdict** and **Return the ticket to**. Changing the verdict (PASSED, PASSED W/F, FAILED, BLOCKED) changes the comment's first line (only its icon and word: `QA Verdict: ❌ FAILED (6/6 AC)`), the transition step (Passed QA, transition 81, for PASSED and PASSED W/F; In Progress, 21, for FAILED; Blocked, 51, for BLOCKED), the run's verdict and its record in Runs. A verdict that no longer passes drops the steps that hand the `[TC]` items to the TC executor; one that passes now adds them. **Change** next to the developer searches Jira and changes the **Assign AVM-… to** step (and the bugs still to create that went to the previous one). Your edits to the comment text are kept. Once the comment or a step is published, change the verdict in Jira. Then the comment the skill wrote for the ticket and, under **After the comment**, the Jira steps the orchestrator prepared, in order: **Move AVM-… to Passed QA**, **Assign AVM-… to** the developer who had it, **Create Tests "[TC] AVM-… …", linked to AVM-…** and moving that item. Review them, edit the comment if needed, and click **Publish on Jira (comment + N steps)** (asks for confirmation). The app posts the comment and then makes each step with your Jira email and API token, the same ones used for the ticket list, and adds a **View on Jira** link. Each step shows **done**, **pending** or **failed** with Jira's reason; a new item shows its key. The first step that fails stops the rest: fix the cause (for example, move the ticket by hand if Jira does not offer that transition) and click **Publish the N pending steps**, which goes on from there without posting the comment or creating an item again. When the ticket passes (PASSED or PASSED W/F), every `[TC]` item, new or from an earlier run of the ticket, goes to **On Develop** and to the TC executor of your QA profile: if Claude left that out, the app adds **Move … to On Develop** and **Assign … to** the executor at the end. With any other verdict the items stay with you. A step on an existing issue (such as a `[TC]` item of an earlier run) is made only if Jira shows it linked to the ticket; otherwise it fails and says why. Steps Claude prepared for another project, or that could not be read, are listed apart and never made. A report without steps has the **Post on AVM-…** button as before. **Copy** copies it to the clipboard. If you already posted another comment on the ticket (for example, after finishing by hand what was blocked), click **Already posted / Dismiss** (asks for confirmation) so the app does not post it; **Restore** makes it pending again.

- **Bugs to create (PASSED W/F)**: see [below](#bugs-to-create-passed-wf).

Runs from before this version only include the summary; the report says so.

How the result arrives: when it launches the skill, the app adds a final instruction to the prompt so that Claude, when it finishes, sends the result with a POST to `http://127.0.0.1:8765/api/automation/<id>/result`. Claude runs in the background and makes that call without asking for permission.

**BLOCKED** means Claude could not test (for example, without the Claude in Chrome extension connected or without access to the site). It is not a build failure: connect what is missing and launch the run again.

Since they are normal runs, they count in the KPIs and charts, and the latest smoke test and the latest regression appear on their cards:

![Smoke and Regression cards with their latest Claude run: Smoke STG GO (Passed) and Regression NO-GO (Failed)](img/21-suites-with-results.png)

If Claude never reports, you can complete the "In progress" run by hand with **Edit** in **Runs**.

### Bugs to create (PASSED W/F)

When a ticket ends **PASSED W/F**, its findings need their own bugs. In a chat, the orchestrator asks which ones and creates them; in a run from the app it cannot ask, so its A8 agent reproduces again every High, Medium and Low finding (never an observation), records a GIF of each one that reproduces into your **Downloads** folder, and prepares the bug. A finding that does not reproduce gets nothing. The report lists the prepared bugs under **Bugs to create (PASSED W/F)**:

- a checkbox per bug (all checked at first), its finding and reproduction (**F-1 · CONFIRMED (2/2)**), an editable **title**, **Assigned to** (the developer you chose before launch, or the ticket's previous assignee; **Change** searches Jira), the **Description** to preview and the **GIF** name.
- **Create N bugs on Jira** (asks for confirmation) creates the checked ones, one after another, with your Jira email and API token. For each one: **Create** (Bug in the ticket's project, in the board's **active sprint**; the description goes first as "placeholder" because the project automation overwrites it), **Description** (the real one), **Link** (`Relates` to the ticket), **GIF** (uploaded from `~/Downloads`), **Read-back** (assignee, link, GIF and sprint, as Jira has them) and **Slack** (the [one-line notice](#bug-notices-in-slack)). Each step shows **done**, **failed** with Jira's or Slack's message, or **skipped**, and the new bug's key.
- **Never twice.** The key is saved as soon as Jira gives it. If a step fails, **Retry the pending steps** goes on from there without creating the bug again. A GIF that is not in Downloads does not stop the bug: its step says **GIF not found in Downloads (…): attach it by hand**. A Slack post that fails never undoes the bug, and can be retried.
- Bugs you leave unchecked stay in the report; you can create them later. A run in test mode creates nothing.

The board's active sprint is read from the board link in **Jira connection**; without a board, or without an active sprint, the bug is created without one and the **Create** step says so.

### Claude assistant

Click **Assistant** in the header (or `⌘K`, also under **View → Claude assistant**) to open a chat with Claude that knows your QA data: your recent runs, the Jira tickets and the reports of the Claude runs.

- **Ask it** about your data: "What failed this week?", "Summarize the latest report", "Which tickets do I still need to test?". It answers with dates, keys and numbers from the app; if a piece of data is not there, it says so.
- **Ask it to do things**: launch the smoke test or the regression, run the orchestrator on a ticket, create a run, post the pending comment to Jira, or open a report. **It never does anything on its own**: each action appears as a card and runs only when you click **Confirm** (or **Dismiss** to skip it). Actions use the same buttons as the app, so the same rules apply (for example, the same thing is not launched twice). A regression without a test run warns on its card that a new one is created in testomat.io; to use an existing one, tell the assistant its link or ID. Test mode is only in the **Run regression** dialog.

It uses Claude Code with your session, like the runs: no API key needed. Each answer takes a few seconds. Claude has no tools in the assistant (it does not run commands or open files); it only answers with what the app passes to it, and it never receives your Jira API token or email. The conversation is kept while the app is open; the panel's reload icon (**New conversation**) starts a new one.

## 6. Read the dashboard

![Dashboard: greeting, your day, the next step and the tickets to test](img/04-dashboard.png)

From top to bottom:

**Greeting and Your day.** Three blocks under the greeting:

- **Daily goal**: a ring that fills with the runs you log today, toward your goal (3 a day unless you change it in **Types & settings → Daily goal**), with today's cases and bugs. Runs in test mode do not count.
- **Streak**: days in a row with at least one run, and your longest one. A working day without runs breaks it; a weekend never does, and a weekend day with runs adds to it. Today without runs yet does not break it: you have until the end of the day.
- **Next step**: the ticket **Validate all** would pick first (STG before QA, by priority, never validated and with no teammate on it), with why, and a **Validate** button that runs the orchestrator on it. If no ticket is ready for the orchestrator, it offers to log a test for a ticket without runs; if nothing is waiting, it says you are all caught up.

**Tickets to test.** See section 4.

**Summary.** Choose the period at the top right: **7 days**, **30 days**, **90 days** or **All**.

![Summary section with KPIs, records, highlighted suites and the Performance card](img/10-summary.png)

| KPI | How it is calculated |
| --- | --- |
| **Runs** | Number of runs in the period (and how many are from today). |
| **Cases executed** | Sum of passed + failed + blocked cases. |
| **Pass rate** | Passed cases ÷ executed cases. If no run has cases, it is calculated with runs: Passed ÷ finished runs (not counting "In progress"). Green from 90%, amber from 70%, red below. |
| **Bugs found** | Sum of the Bugs field; a bug that several reports list with the same Jira key counts once. |
| **Time** | Sum of minutes, in hours. |

Each KPI has a small chart of its value per day (7 and 30 days) or per week (90 days and All), and, except in **All**, how it moved against the period of the same length right before: in percent, or in points for the pass rate. Green is good news and red bad news; bugs and time are shown in gray, since more of either is neither. Nothing is shown when the previous period has no data. Under the KPIs, **Records**: your best week (Monday to Sunday) and your longest streak.

Click **Cases executed** or **Bugs found** to see what makes up the number for the chosen period:

- **Bugs found** lists each bug with its Jira key (it links to Jira), title, severity, module and the run that found it. A bug that several runs found with the same Jira key is one row, and **Also in** names the other runs. Runs that counted more bugs than their report lists (a run logged by hand, for example) appear under **Counted without detail**, with how many bugs each one counted.
- **Cases executed** lists the runs that recorded cases, newest first, with passed / failed / blocked. Runs with no cases recorded are counted in a line at the end. The steps in a QA report are not used here, because one case can have several steps.

Both lists add up to the number on the card, and **Report** opens the run's QA report on top of the list.

Runs in test mode (tagged **Test mode** in Runs) are rehearsals: no KPI, chart or highlighted suite counts them, and a line under the KPIs says how many of the period were left out.

Below the KPIs:

- **Highlighted suites** (types with ★): result, title, date and environment of the **latest** run, and how many there were in the period.
- **Performance**: how the app under test answers, from the last 1-user check of each [critical scenario](#critical-scenarios). It counts the ones that fail, are slow, answer well or were not checked (click one to see them in **Scenarios**), and lists under **To review** the ones that need a look: click one to open it. **Check all** checks them one after another; it leaves out the ones that write data, so when there are some the card says how many ("2 write data: check them one by one, in Scenarios") and the button says **Check 27** instead of **Check all 27**. It does not depend on the period, and it is not shown until some scenario can be checked. If you highlight the **Performance** type in **Settings**, **Check all** moves to its card, next to the other suites, with the result of the last checks; a run you log with that type, such as a load test, is shown there apart.

  ![Performance card: how many scenarios fail, are slow, answer well or were not checked, and the two to review](img/26-performance-card.png)

- **Activity**: bars per day (7 and 30 days) or per week (90 days and All), colored by result. Hover over a bar to see the details.
- **By test type**: how many runs of each type and with what result.
- **Latest runs**: all your runs, newest first, 8 per page. **Older →** and **← Newer**, above and below the list, move through them. To search or filter, use the **Runs** tab.

### Team view

The **Team** tab (`⌘4`, also under **View → Team**) puts your runs and reports together with the other QAs', with no server: each app leaves its own file in a folder the team syncs and reads everyone else's.

![Team view: the team's totals, a row per QA with what they are running, and the tickets each one validated](img/21-team.png)

**Join the team**

1. Agree on one shared folder: for example a **QA Team** folder in a Google Drive shared drive, Dropbox, iCloud Drive or OneDrive. It has to be synced on every Mac (the sync app open).
2. In **Team**, choose that folder. The app lists the synced folders it finds on your Mac; click one and add the team folder's name (`…/QA Team`), or type the full path.
3. Check **Your name in the team** (it comes from your QA profile) and click **Join the team**.

**What is shared:** your runs (title, ticket, type, environment, cases, bugs, minutes, result and notes), the QA reports of your Claude runs and the tickets waiting in your queue. **Never shared:** your Jira token or email, your settings or anything about your Mac.

**What you see**

- **Team summary** for the period: runs, cases, pass rate, bugs (a Jira bug two people found counts once) and time, like the dashboard but for everyone.
- **Per person:** each QA's numbers, what they are running right now, and how long ago their file was updated. A file not updated for days is marked: their app may be closed or not syncing.
- **Cases executed** and **Bugs found** open what makes them up, as on the dashboard: click the team's card for everyone's runs and bugs, with a **QA** column and the name of who found each bug, or click a number in a person's row for only theirs. A bug two people found with the same Jira key is one row. **Report** opens a teammate's report read only.
- **Validated tickets:** the orchestrator runs of the period and who ran them. Click one to open its report; a teammate's report is read only (**Shared by…**).
- **Latest team runs**, with who logged each one.

**No ticket validated twice.** The team folder also tells the dashboard what the others are doing, so two QAs do not validate the same ticket:

- A **ticket card** says when a teammate is validating it (**Luis Torres is validating it · 12 min**), has it in their queue (**In Marta Gómez's queue**) or validated it on the site it would run on (**Marta Gómez validated it on 11/25/2026: PASSED**). If you validate it again afterwards, theirs is no longer shown.
- **Run QA orchestrator** or **Full** on a ticket a teammate is running or has queued asks again: the button says **Run anyway?** for 4 seconds; click it again to launch. A ticket a teammate already validated launches with one click, as always.
- **Validate all** leaves those tickets unchecked, and **the queue skips** a ticket a teammate started, or validated on that site, while it waited.

A teammate's running and queued runs count while their file is less than 2 hours old (their app writes it at least every hour); after that their app is probably closed. BLOCKED and test-mode runs validate nothing. The folder is read every minute, so two QAs who start the same ticket within the same minute can still overlap.

![Ticket cards: Marta Gómez validated AVM-7064 on STG, and Luis Torres is validating AVM-7068](img/22-team-claims.png)

The view refreshes every minute and with **Refresh**. **Change folder or name** moves your file to another folder; **Leave the team** takes it out of the folder (your data on this Mac does not change). A file that cannot be read (for example, one still syncing) is listed under **Files that could not be read**.

### Critical scenarios

The **Scenarios** view (`⌘5`) keeps the critical and main flows of the app under test, written so any QA understands them and can turn them into performance scripts (JMeter, k6…). Each scenario has:

- **Module**, **priority** (Critical, High, Medium) and **kind** (Read, or Write when it creates or changes data).
- **Why it matters**, **preconditions** and the **user steps**, one per line.
- The **API calls** it makes: method, path with its variables in braces (`/api/work-order-details/{workOrderId}`), parameters, and the time and size measured as a baseline. A call marked **to capture** is expected but was not seen in the traffic yet (usually write flows, which need a session allowed to create test data).
- **Test data**, **expected load**, **SLA**, and whether a performance script covers it: **No script**, **Script in progress** or **Scripted**, with the script's path or link.

![Scenarios view: a tile per result on top and the scenarios grouped by priority, each with its slowest answer against its limit](img/27-scenarios.png)

**How they answer, at a glance.** The tiles on top count the scenarios by their last 1-user check: **Failing**, **Slow**, **No result** (only when a check could not run), **Answer well**, **Not checked** and **Not checkable**. Click a tile to see only those; click it again to see them all. Each row shows the slowest answer next to its limit, and when it was checked. Click a row to open the scenario.

**See by module** opens the coverage map: every module the scenarios must cover (**Edit modules**: one per line, every module the app has): red for a module without scenarios, amber when some scenario has no finished script, green when all are scripted, and how many critical ones still lack a script. Click a module to filter the list.

**Two-weekly review.** Every 14 days, check that the scenarios still cover the whole app: new modules or reports, flows that changed, new API calls. When you finish, **Mark review done**, with an optional note of what you checked or changed. When a review is due, the view says so and the **Scenarios** tab shows an amber dot.

**Language.** Each scenario is shown in the app's language. A scenario written in the other language is translated by Claude once, in the background (the view says *Translating N scenarios…* and shows the original meanwhile), and the translation is kept: changing the coverage or the script keeps it, editing a text translates it again. API paths, methods, numbers and screen names stay as they are. Module names are not translated: name modules as the app's screens (Work Orders, Parts…).

**Where the scripts live.** The JMeter scripts of the AVM scenarios are kept in the private `avm-perf` repository, which this project includes as its `performance/` folder (a git submodule): they are not lost with a Mac and the team shares one copy. Each scenario's **Script** field holds the path from the project, for example `performance/work-orders/wo-detail.jmx`.

**Check with 1 user.** A scenario marked **Scripted**, with its script in `performance/`, has a **Check** button in its row. It checks sign-in and then runs the script with 1 user for a minute: about 2 minutes in all, and you can keep using the app. It is not a load test.

**Test or Stage.** The **Test | Stage** switch next to **Check all** says where the checks run: Test (`test.alpinedatasolutions.com`) or Stage (`staging.alpinevm.com`). The app remembers your choice on this Mac, and the checks from the dashboard use it too. A round runs on one site: while checks are running, the switch shows their site and cannot be changed. Each result says where it ran. Stage has no baselines yet (they were measured on Test), so **Against baseline** shows **—** there. Stage needs its own test user and data files (see *Before the first check*).

- **A Write scenario is checked one at a time, and you confirm it each time.** Its row has **Check…**, which opens it. Click **Check once with 1 user**: a notice says that the check writes on the test environment, with the scenario's test data, and the script runs only when you click **Run it once**. It does what the scenario does once, and what it creates or changes stays there: the app does not undo it. The scripts decide which write plans can run from the app; one whose effect cannot be undone stays out, and the app says so. Closing a work order (*Add spare parts and close a work order*) creates the invoice, moves stock and makes accounting events, so it is checked only with **Stage** chosen: on Test the app says to choose Stage. Each check closes the next test work order of `work-orders-to-close-stage.csv` not used before. While a Write scenario's script is not finished, mark it **Script in progress**: it is not checkable.
- **Check all** runs every Read scenario in the list that can be checked, one after another (it never includes a Write scenario), and says about how long it takes. Filter first (by module, priority or tile) to check only some of them. While checks or Claude runs are in progress, the app keeps the Mac from going to sleep on its own; the screen can still turn off. Closing the lid still puts it to sleep, so keep it open.
- **Live checks.** When you start a check (one, **Check all** or a Write scenario's **Run it once**, here or on the dashboard), a window opens with what each scenario is doing, line by line: one group per scenario, in the order they run, each with its state (**Checking**, **Waiting its turn**, **Answers well**, **Slow**, **Failing**, **Could not check**, **Stopped**). Inside, with the time of each line: the steps of the script (sign-in, the plan) and one line per call as it ends, with **ok** or **FAIL**, its HTTP code, its time in ms and the call (`ok   200    312 ms  GET /api/work-orders/`). The group running is open and follows the new lines (scroll up to read and it stops following); click a group to open or close it. Closing the window does not stop anything: **See it live** in the bar opens it again. It shows only the current round, or the last one until a new one starts; each scenario keeps its last 1,500 lines. Nothing of what was sent reaches it (no password, token, email or answer). Needs the `avm-perf` copy whose `check.py` says each call; with an older one you see only its steps.
- While it runs, a bar that stays in view says which scenario it is on and how long is left. **Stop** in a row ends only that check; **Remove** takes a waiting one out of the line; **Stop all** ends everything. A check that is stopped saves nothing, and closing the app stops them too. A notice tells you when they end.
- Open a scenario to see the result: first whether every call answers, then each call with its time against the limit, the failing ones first with what they answered. **Slow** marks a call that went over the limit at least once. The limit is the one in the scenario's **SLA** ("p95 < 5 s"), or 2 s if it names none.
![An open scenario: the 3 calls answer and one is slow, with its times against the limit, what the user does and the data for the performance test](img/28-scenario-result.png)

- **Against baseline** compares the median with the call's baseline: what it took in the browser when the scenario was captured or, for a call the capture did not time, the median of an earlier 1-user check. Write scenarios are compared too. **Similar** means a difference under 20% or 50 ms: with so few samples it says nothing. A call with no baseline shows **—** (the two Keycloak sign-in form steps have none).
- The check takes the baselines from the scenario files in `performance/tools/scenarios/`, not from the app. When you change a call's baseline in a scenario, change it in its file in the private repository too, or the next check still compares against the old one.
- **Before the first check** you need these things. The app says which one is missing:
  1. JMeter (see [Set up this Mac](#set-up-this-mac)).
  2. The `performance/` folder, from the private repository. The app looks for it in the project it was built in and in `QADashboardTool` or `avm-perf` inside your home, Downloads or Documents folder.
  3. A test user, in `performance/work-orders/users.csv`. Copy `users.csv.example`, which is next to it, and write the user there. That file stays on your Mac: git ignores it, and the app neither shows nor stores what it holds.
  4. Only for Stage: a Stage test user in `performance/work-orders/users-stage.csv` (same format), and for each script that reads data, a Stage data file named like the Test one with `-stage` at the end (for example `work-orders/work-orders-stage.csv`), with records that exist on Stage. The login, list and report scripts need no data file. Git ignores `users-stage.csv` too.
- If sign-in fails, the script is not run and the checks that were waiting are cancelled: insisting could lock the test user. The same happens when something is missing on your Mac or the environment does not answer.

**Calls that changed in the app.** The app under test changes its API calls from one version to the next (in December 2026, Test's Close Work Order dialog stopped asking `…/auto-creation-count` and asked `…/close-preview`), and a script that still asks the old call fails. The box at the top of **Scenarios** says whether every call of the scenarios is still in the app of Test and Stage, and which version each runs (`main-….js`). The app checks this when it opens and every 6 hours: it asks each site which version it runs and, only when it is a new one (or you added calls), reads its public code, with no sign-in and nothing sent to the site. **Check now** reads it again.

- Each call that is no longer there shows its scenario, where it is missing and what that means, and the words of its path that left the code. **No longer on Test or Stage**: the app dropped it, change it. **No longer on Test (Stage still makes it)**: Test runs the newer version; change it when Stage is updated, or keep it if the script asks both versions (like `wo-close`). **Not on Stage yet (Test makes it)**: Stage runs an earlier version; usually nothing to do.
- **Change…** lists the paths of the same service that look most like it, **Another path** to write one, and **Remove the call from the scenario**. It shows what will change before you confirm. Nothing changes until you click **Confirm the change**. Then the call gets its new path, its baseline is cleared (it was measured on the old call) and its notes keep the old path. Its file in `performance/tools/scenarios/` changes too, and the plan built from it is rebuilt. The notice says which plan was rebuilt, or which one to change by hand: the ones that write are written by hand. Commit the change in `performance/` (the private repository) so the team gets it.
- **Keep as is** hides the call while the same sites miss it: it comes back if another site stops having it too. **Show them again** brings back the ones you kept.
- It needs the `avm-perf` copy with `tools/callcheck.py` and Python 3; the box says what is missing.

**Answers that changed.** The answers change too: a field renamed, gone, or sent as text instead of a number. A script that reads a field that is gone fails, and the check alone does not say why. Each 1-user check now notes the shape of each call's answers that went well: the name and type of each field, never its values. The first shape seen of a call on a site is the accepted one; when a later check sees another, the **Scenarios** view lists it in a box under the calls box:

- The scenario, the call, the site and when it was seen, and the fields **no longer there**, the ones that **changed type** (`total (number → string)`) and the **new** ones.
- Whether the script reads a field that is gone or changed type. If it does, the box says so and where the script is (`parts/part-list.jmx`): change it in `performance/` and check the scenario again. If it does not, check whether the change matters to the scenario. Only new fields do not affect the script.
- A field under an empty list or a null object is not counted as gone, since nothing is known of it, and a field that comes as null has not changed type.
- **Accept the new answer…** says that the next checks on that site will compare the call with it, and warns if the script still reads a field that is gone; nothing changes until you click **Confirm**. An answer back to the accepted shape leaves the list by itself. Test and Stage keep their own.
- It needs the `avm-perf` copy whose `check.py` says the shape of the answers.

**Report for dev.** When a check finds something (a call that fails, one over the limit, or one clearly slower than its baseline), the app saves a report for the developers and the notice at the end says so. Open the scenario: the red **Report for dev** box says what was found and where the file is (`~/Library/Application Support/QA Dashboard/perf-reports/`, one HTML page per check, named with the date, the script and `-stage` for Stage). The report has the site, when it ran, the scenario's SLA and limit, the findings (failing calls with their HTTP codes and first answer, calls over the limit, calls slower than their baseline), what the user does, every call with its times, the command to repeat it in `avm-perf` and the notes that matter (1 user, no baselines on Stage, writes). A clean check saves nothing.

- **Copy** copies it with its format, to paste in Jira or Slack. **Save** downloads the same page, to attach it or send it.
- **Create Jira ticket** opens the issue the app will create, ready to edit: project (the one of your Jira tickets, AVM by default), type (**Bug**), summary (`[Performance] <scenario>: <what was found>`, with `(Stage)` for Stage) and the report as description. Nothing is sent until you click **Create in Jira**. The issue is created unassigned, and the box shows its key with a link. Each check is reported once; a new check can be reported again. You need Jira connected in **Types & settings**.

**Export and share.** **Markdown** writes a document to read or share with the team (coverage table and every scenario); **CSV for JMeter** writes one row per API call (scenario, method, path, notes, baseline, SLA, load), to build the test plan; **JSON** writes the catalog, and **Import** loads one into another QA's app: scenarios with the same module and title are updated, the rest are added. Scenarios are part of the data file, so the automatic copies keep them.

## 7. Search, edit, duplicate and delete runs

The **Runs** view (`⌘2`) lists your whole history, from newest to oldest. It shows the first 100 runs; **Show 100 more**, under the table, adds the next ones:

![Runs view with the full table and the filters at the top](img/11-runs.png)

**Search and filter.** The search box (`⌘F` or `/`) searches title, ticket and notes. You can combine it with type, environment, result and a date range (from / to). **Clear filters** shows everything again. Search and filters always look at every run, not only the ones on screen.

![Runs filtered by "AVM" and result Failed: 4 of 29 runs](img/12-runs-filtered.png)

**Row actions:**

- **Edit**: opens the form with the run data.
- **Duplicate**: creates a new run with the same data and today's date. Useful to repeat a test (for example, the re-test of a bug).
- **Delete**: asks for confirmation. The button changes to **Confirm?** for 3 seconds; click it again to delete.

![Row with the Delete button turned into "Confirm?"](img/13-delete-confirm.png)

> Deleting cannot be undone. If you want a safety net, export a backup from time to time (section 9).

The tickets in the **Ticket** column are links: they open the ticket in Jira.

## 8. Customize test types and environments

In **Types & settings** (`⌘3`):

**Test types.**

![Test types table with stars, colored name and number of runs](img/14-test-types.png)

- Click a type's **★** to mark it as a large suite: it will be highlighted on the dashboard.
- Click a **name** to rename it; it is saved when you leave the field. Existing runs keep the type with the new name.
- **Remove** only appears on types with no runs ("in use" means it is already used). At least one type must always remain.
- Add your own types in the field below (for example "Data migration") and click **Add** or press `Enter`.

**Environments.**

![Environments card with QA, STG, PROD and Local](img/15-environments.png)

Add the environments you test on and remove the ones you do not use with the ×. Removing an environment does not change the runs that already use it.

**Ticket links.** The URL the ticket key is appended to in order to open it (for example `https://your-site.atlassian.net/browse/`). It is set automatically when you connect Jira.

**Sites & skills.** Where you test and with which Claude Code skills; none of this is hard-coded:

- **Sites**: each one with a short id (`qa`, `stg`…), name, URL, environment and the **Jira status** whose tickets are tested there. The Smoke card shows one button per site, and the orchestrator is offered only on tickets whose status matches a site's (by default, On Develop → QA and On Staging → STG; Jira called On Develop "On QA" until December 2026, and the app renames a saved "On QA" once when it updates, in the sites and in Extra JQL); the run takes that site's environment. To leave a site without the orchestrator, leave its Jira status empty. **If a status is renamed in Jira**, change it here too: the orchestrator buttons, **Validate all**, the queue and the status colors follow these names.
- **If a site moves** (for example, QA is now `test.alpinedatasolutions.com`), change only its **URL** and save. Every run tells the skill its site's URL and to open that URL even where the skill names another host, so the smoke test, the orchestrator and the regression all go to the new address. Sign in there in the Chrome Claude uses before the first run, or it ends in BLOCKED with an expired session.
- **Regression runs on**: the regression site (by default, STG).
- **Status of the [TC] items on a pass**: when a ticket passes, the orchestrator moves its [TC] board items to this Jira status and assigns them to the TC executor (by default, On Develop). Write it as Jira names it.
- **Test run domains**: where regression links can come from (by default, `testomat.io`).
- **Claude Code skills**: the commands for the orchestrator, the smoke test and the regression.

Changes are saved together with **Save sites & skills**; **Restore defaults** brings back the AVM values. The app rejects invalid values (URLs that are not http(s), skills with spaces or quotes, repeated ids or Jira statuses) and explains why.

**Sign-in to the sites.** Claude does not type passwords, so when a site's session expires in the Chrome Claude uses, a run ends BLOCKED. Save a username and password per site here and the app signs in for you instead:

1. Once, in Chrome: **View → Developer → Allow JavaScript from Apple Events**.
2. Type the site's username and password and click **Save**, then **Try**. The app opens the site in a new Chrome tab, fills in the sign-in form (Keycloak's, on one page or two), checks that it is back on the site and closes the tab. The first time, macOS asks whether QA Dashboard may control Google Chrome: allow it.
3. From then on, when a queued run ends because the session expired, the site pauses for a moment ("signing in with the saved username…"), the app signs in, and the queue goes on with the blocked run first. If it cannot (wrong password, a second factor, the Chrome option off), the site stays paused and says why: sign in by hand and click **Resume**. It signs in on its own at most once every 15 minutes per site.

Passwords are kept encrypted with a key macOS keeps in the Keychain for this app, in `site-logins.json` next to the data file. They never come back to the screen, are not in the backups or exports, and only work on this Mac and user account. This only works in the desktop app; **Delete** removes a site's sign-in.

Each password is tied to the address its site had when you saved it (`https://`, the domain and the port; the path does not count). If you later change the site's URL to another address in **Settings**, the app does not send the saved password there: it does not sign in on its own, **Try** is off, and the row says the URL changed. Type the password again and click **Save** to use it with the new URL.

**Language.** English or Spanish (see [Language: English or Spanish](#language-english-or-spanish)).

**Daily goal.** How many runs a day fill the **Your day** ring on the dashboard (1 to 50; 3 by default).

**Appearance.** **Automatic** (follows the macOS light or dark mode), **Light** or **Dark**. You can also change it with the sun, moon or screen button in the header (each click moves to the next one) and, in the desktop app, from **View → Appearance**. The app window and menus follow the chosen theme.

## 9. Backup and export

!["Data backup" card: export and import buttons, the automatic copies with Restore and Back up now, and the app log](img/16-backup.png)

| Button | What it does |
| --- | --- |
| **Export backup (JSON)** | Saves a file (the app asks you where) with your runs, Claude's QA reports, types, environments and ticket link. It does not include the Jira connection or the token. |
| **Export CSV** | Saves the runs as a table to open in Excel or Google Sheets. |
| **Import backup** | Loads a JSON backup. It **replaces** the current runs and settings, and the QA reports if the backup has them (backups from before v1.14.0 do not, and keep the current reports). The app keeps an automatic copy of what it replaces first (see below). |

### Work report

A record of what you did in a sprint, a week or a month, to keep and to share (for example, a monthly update in the team channel). It is in **Types & settings → Work report**:

1. Pick the period: **This sprint**, **Last sprint**, **This week**, **Last week**, **This month** or **Last month**. Sprints take their names and dates from your Jira board, so they appear only when Jira is connected with a board link; weeks run Monday to Sunday. The card shows what the period has: TCs created and executed, tickets, smoke tests, regressions, bugs and runs.
2. Pick the report language: **Español** or **English**. It starts in the app language.
3. **Save report (HTML)** saves a file (the app asks you where), such as `qa-report-2026-11.html`. It opens in any browser, with no internet and nothing to install, and prints cleanly to PDF from the browser.
4. **Copy summary for Slack** copies a short text to paste in the channel: the headline numbers, each ticket with its final verdict, and the bugs with a Jira key.

What the report has:

- **TCs created:** your `[TC]` items in Jira (one per testomat.io case) created in the period. A TC carried over to another sprint counts only in the sprint it was created in. Without Jira, or if it does not answer, the report comes out without this number and the card says why.
- **Summary:** runs, TCs executed (the cases of your runs), pass rate, bugs and testing time, counted like the dashboard: runs in test mode stay out, and a bug with the same Jira key in several reports counts once.
- **Validated tickets:** each ticket the orchestrator validated, **once**, with its final verdict. After a retest it also shows every verdict in order (for example, FAILED → PASSED). Tickets run with **Full** say so.
- **Smoke tests** and **regressions:** date, site or test run, verdict, build and Pass / Fail / Blocked.
- **Reported bugs:** from the QA reports, with their Jira key, severity and where they were found.
- **Other logged runs:** the runs you logged by hand, by test type.

**Automatic copies.** When a sprint, a week or a month ends, the next time the app is open it saves that period's report on its own, in the **reports** folder next to the data file (`~/Library/Application Support/QA Dashboard/reports/`). It saves each period once, in the app language, and only if you did something in it. A sprint counts as ended when the next one starts. If Jira is failing, the copy waits up to 3 days for the TCs created. A file already there is never rewritten, so each report keeps what it said when its period closed. The card lists the last ones and shows the folder; **Help → Open the data folder** opens it in Finder.

### Automatic copies

You do not have to remember to export. The app keeps copies of its data on its own, in the **backups** folder next to the data file:

- **Daily:** the first change of each day saves the data as it was before that change. The last 14 days are kept.
- **Before importing or restoring:** a copy of what is about to be replaced. The last 10 are kept.
- **Back up now** saves one by hand (for example, before cleaning up old runs).

The **Automatic copies** list shows each copy with its date, why it was taken, and how many runs and QA reports it has. **Restore** asks first, and then replaces the current runs, reports and settings with the copy's; the Jira connection stays as it is. A restore can be undone: it keeps a **Before restore** copy, and you can restore that one.

Restoring and importing wait until nothing is running or queued: stop the runs in progress, or wait for them, and empty the run queue.

### App log

The app writes what it does to a log: runs launched, queued, skipped or paused, their results, Jira failures, imports, restores, and unexpected errors. If something goes wrong, click **Copy the last lines** and paste them in your message to whoever maintains the app. The Jira token and the run keys are never written to the log.

In the desktop app, **Help → Show the app log** opens the log in Finder and **Help → Open the data folder** opens the folder with the data, the copies and the log.

**Where the data is stored:** in `~/Library/Application Support/QA Dashboard/qa-tests.json` (macOS), with the automatic copies in `backups/` and the log in `logs/app.log` in the same folder. Only your user can read the data file and the copies, because they contain the Jira API token. Do not share them: to pass your runs to someone else, use **Export backup (JSON)**.

### Update the app

The app checks for a new version when it opens and every 6 hours (**Help → Check for updates…** checks right away). When there is one, the header shows **Version X available**; it leads to **Types & settings → App version**:

![App version: a new version with the download for this Mac, the install steps and "What changed"](img/20-update.png)

1. **Download for Apple Silicon (.dmg)** (or **Intel**) downloads the installer for your Mac. **What changed** has the release notes.
2. Wait for the runs in progress and the queue to finish (the card warns you): quitting the app stops them. Then quit QA Dashboard and drag the new app from the `.dmg` to **Applications**, replacing the old one.
3. Open it; the first time, allow it again in **System Settings → Privacy & Security → Open Anyway**.

Your runs, reports, settings, Jira connection and QA profile are kept: they are not inside the app. The check only asks GitHub for the latest release (no account, nothing about you); without a connection it says it could not check and the app works as always.

## 10. Keyboard shortcuts

They are also in the app's **File** and **View** menus.

| Shortcut | Action |
| --- | --- |
| `⌘N` or `N` | New run |
| `⌘1` | Dashboard |
| `⌘2` | Runs |
| `⌘3` | Types & settings |
| `⌘4` | Team |
| `⌘5` | Scenarios |
| `⌘F` or `/` | Search runs |
| `⌘R` | Refresh Jira tickets |
| `⌘K` | Open or close the Claude assistant |
| `⌘↵` | Save the form |
| `Esc` | Close the form without saving |
| `⌘+` / `⌘-` / `⌘0` | Zoom in, zoom out, actual size |

Single keys (`N`, `/`) do nothing while you are typing in a field.

## 11. Troubleshooting

| Symptom | What to do |
| --- | --- |
| **"Jira rejected the credentials"** | Check the email and create a new token (tokens expire). Paste it in **API token** and save. |
| **"Jira could not find the board"** | Check the board link and that your user has access to that project. |
| **"The value 'X' does not exist for the field 'status'"** | A status in the extra JQL does not exist with that exact name (watch out for capitalization and accents). Fix it, for example "On Staging" and not "On Stagging". |
| **Connected, but "no tickets waiting to be tested"** | No open ticket matches the board filter + JQL. Try emptying the extra JQL to check. |
| **A ticket you expected is missing** | The app leaves out done tickets and loads at most 100. Adjust the filter to narrow it down. |
| **Tickets do not reflect recent changes** | The app refreshes them every 5 minutes and when you return to the window. To avoid waiting, click **Refresh from Jira** (`⌘R`). If the card shows **Connection error**, check the token. |
| **"Port 8765 is used by another program"** on launch | Another program is using that port. Close it, or open the app from Terminal with another port: `QA_DASH_PORT=8770 "/Applications/QA Dashboard.app/Contents/MacOS/QA Dashboard"`. |
| **"Claude Code is not installed / not signed in on this Mac"** or **"Claude Code does not have the skill…"** | Open **Types & settings → Set up this Mac**: each missing item has the command to fix it. Then click **Check again** and launch the run again. |
| **"Claude Code (claude) was not found on this Mac"** | Install Claude Code (it goes to `~/.local/bin/claude`), sign in by running `claude` once in Terminal, and launch the run again. |
| **The run ends in BLOCKED with "no browser"** | Open Chrome, check that the **Claude in Chrome** extension is installed and connected to your Claude account, sign in to QA or STG, and launch the run again from the app. If you launched `claude` by hand, use `claude --chrome` or run `/chrome` inside the session. |
| **A run ends in BLOCKED because the session expired** | The SSO session of QA or STG ended in Chrome. Sign in to the site in the Chrome profile connected to Claude in Chrome and launch the run again; if it was queued, its site is paused: click **Resume** on the Run queue card. |
| **A run ends in BLOCKED "without reporting a result"** | Open its report: **Live activity · Log** has Claude's last steps and the path to the full log in `~/qa-dashboard-runs/logs/`. Before 1.23.2, an orchestrator run whose executor tested for more than 10 minutes in the background ended like this; update the app. |
| **A report is still in its original language** | The translation failed (for example, with no connection). Open the report and click **Retry**. |
| **"Post on AVM-…" fails** | Check in **Types & settings** that Jira is connected: the comment is posted with the same email and API token. |
| **A Jira step after the comment failed** | The step says why (Jira's own message). If Jira does not offer the transition from the ticket's current status, move it by hand or fix the status, then click **Publish the N pending steps**: it goes on from the failed one. Done steps, the comment and items already created are not repeated. |
| **"Your avm-qa-skills plugin is 2.3.0"** in the approvals dialog, or **Check it** on the plugin row of Set up this Mac | Update the plugin to 2.5.0 or later from the organization library (or with the command on the card), restart Claude Code and click **Check again**. Until then the orchestrator ignores the approvals and does not return PASSED W/F bugs. |
| **A PASSED W/F bug step failed** | Each step says why. **Create** failed: nothing was made; fix the cause (for example, an assignee who cannot be assigned) and click **Retry the pending steps**. **GIF not found**: attach the GIF from Downloads by hand in Jira (the bug is created). **Slack**: check the webhook with **Send test** in **Bug notices in Slack**, then retry: only the missing line is sent. |
| **The verdict cannot be changed** | It can only change before anything is published. Once the comment or a step is in Jira, change the verdict and the transition in Jira. |
| **The orchestrator did not assign the ticket** | The app assigns it when you launch the run, with your Jira connection and the tester in **My QA profile** (or your Jira user). If Jira was not connected, the assignment is the first step to publish in the report. |
| **macOS says the app cannot be opened** | It is not signed: in **System Settings → Privacy & Security**, click **Open Anyway** next to the message about "QA Dashboard". Right-click → Open no longer skips this on current macOS. If it still does not open, check that you downloaded the installer for your Mac: `arm64` for Apple Silicon, `x64` for Intel. |
| **A queued ticket was taken out: "… is already validating …"** | A teammate started that ticket while it waited in your queue (or validated it on that site). Their report shows in **Team → Validated tickets** when it ends; queue it again only if it needs another run. |
| **A teammate is missing from Team** | They must choose the same folder, and their sync app must be open. Their row says how long ago their file was updated; **Files that could not be read** lists a file still syncing. |
| **"Could not check (GitHub responded 403)"** in App version | GitHub limits how often it answers without an account; the app keeps working and checks again later. You can always look at the [releases page](https://github.com/pitermontesc/QADashboardTool/releases). |
| **Runs or settings disappeared, or an import went wrong** | **Types & settings → Data backup → Automatic copies**: restore the copy from before the problem (the one **Before import** if it was an import). |
| **Something failed and you do not know why** | **Types & settings → Data backup → Copy the last lines** of the app log, and share them. |
| **The app looks too big or too small** | `⌘0` goes back to actual size; `⌘+` / `⌘-` adjust the zoom. |
