# Checklist: onboarding a new QA

For another team member to use QA Dashboard and the AVM QA skills with their own account. There are two parts: what the person inviting them prepares, and what the new QA does on their Mac. At the end, a check confirms that everything is set up correctly.

## 1. The person inviting

- [ ] **Skills published in the organization.** The `avm-qa-skills` plugin, 2.5.0 or later (it includes the orchestrator with its edge-case explorer and PASSED W/F bug filer, and reads the approvals the app sends), is already in the organization library and is not tied to anyone: each QA uses their own profile. Send them the link: <https://claude.ai/customize/plugins/plugin_01W7CGiL5o3doWhowWcddeqT>.
- [ ] **App.** Send them the [latest release](https://github.com/pitermontesc/QADashboardTool/releases/latest): the `arm64` installer for an Apple Silicon Mac, `x64` for an Intel Mac.
- [ ] **User guide.** Share the published guide from its **Share** menu. The app and the guide are available in English and Spanish.
- [ ] **Information they will need:**
  - the link to the team's Jira board;
  - who runs the TCs when a ticket passes QA (the "TC executor", currently Paulo Sanchez), with their Jira accountId;
  - the QA and STG test users they can use;
  - the user guide's section **Skills and agents behind each button**, so they know which skill and agents each button runs.
  - the team's shared folder for the **Team** view (for example `QA Team` in a Google Drive shared drive), shared with them.

## 2. The new QA, on their Mac

### Installation

- [ ] **App.** Open the `.dmg` for your Mac (`arm64` for Apple Silicon, `x64` for Intel), drag **QA Dashboard** to **Applications** and open it. It is not signed, so the first time macOS blocks it: in **System Settings → Privacy & Security**, click **Open Anyway**.
- [ ] **Claude Code.** Install it, run `claude` once in Terminal and sign in with your account. Runs use **your** plan.
- [ ] **Chrome and Claude in Chrome.** Install the extension, connect it to your Claude account and sign in with **your user** on the sites in **Types & settings → Sites & skills** (by default `test.alpinedatasolutions.com` for QA and `staging.alpinevm.com` for STG) and on `app.testomat.io`. Without this, runs end in BLOCKED.
- [ ] **Skills.** Install the `avm-qa-skills` plugin from the organization library in one of these ways:
  - on claude.ai: <https://claude.ai/customize/plugins/plugin_01W7CGiL5o3doWhowWcddeqT>;
  - in Claude Code: add the organization library under `/plugin` → **Marketplaces** and run `/plugin install avm-qa-skills@claudeai-organization-library`.

  The app needs **2.5.0 or later**: **Set up this Mac** shows the installed version and warns about an older one.

  Check with `/skills` in Claude Code that `avm-qa-orchestrator`, `avm-smoke-tester`, `avm-regression-runner`, `avm-qa-validator` and the rest are listed. The app checks it too, in **Types & settings → Set up this Mac**.

  What each skill does:

  | Skill | When it runs |
  | --- | --- |
  | `avm-qa-orchestrator` | **Run QA orchestrator** / **Full** on a ticket: validates it with a team of agents (analyst, strategist, impact, executors, regression, edge-case explorer, TC author, bug reporters) |
  | `avm-smoke-tester` | **Smoke on QA / STG**: 22 areas on the happy path after a deploy, no data created; GO, GO W/C, NO-GO or BLOCKED. The Smoke card's **What it covers** lists them |
  | `avm-regression-runner` | **Run regression**: a testomat.io test run against staging |
  | `avm-test-run-creator` | The regression, when no test run is given |
  | `avm-tc-creator`, `avm-tc-board-sync` | The orchestrator, to write the TCs and their `[TC]` items |
  | `avm-bug-reporter` | The orchestrator, or you: a bug with its reproduction verdict |
  | `avm-qa-validator` | You, in Claude Code: the simpler validation with three agents |
  | `avm-edge-case-tester` | You, for your manual session: edge cases of a ticket or screen, the safe ones run, the rest as a checklist |

  What each one does, which button uses it and the orchestrator's agents are in the user guide (**Skills and agents behind each button**).
- [ ] **JMeter, for performance scripts** (recommended). In Terminal: `brew install jmeter` (needs [Homebrew](https://brew.sh); it brings Java). Only the performance scripts of the **Scenarios** view need it; **Types & settings → Set up this Mac** says whether it is installed. The scripts are in the private `avm-perf` repository (the `performance/` folder of this project): ask for access, then `git clone --recurse-submodules` this repository. To check a scenario from the app (**Check with 1 user**), also write a test user in `performance/work-orders/users.csv`, like the `users.csv.example` next to it; that file never leaves your Mac.
- [ ] **Atlassian connector in Claude.** Connect it in claude.ai → Connectors. If the organization requires approval to post to Jira, Claude cannot comment from a background run; the app keeps the comment ready to post in one click.

### Set up the app

- [ ] **Jira.** In **Types & settings → Jira connection**: your email, **your own API token** and the board link. If the board has a people filter, check that it includes you.
- [ ] **Your QA profile.** The skills assign tickets and sign reports with the name of the person running them, and hand the `[TC]` items to the TC executor. In **Types & settings → My QA profile**:
  1. **Use my Jira account** fills in your name and accountId (Jira must be connected first).
  2. Optional: your **Slack member ID**, so the orchestrator (`avm-qa-skills` 2.3.0 or later) sends you a one-line Slack notice for each bug it creates. In Slack: your profile → **⋮** → **Copy member ID** (it looks like `U0123ABCD45`). Leave it empty and you get no notices.
  3. **Search Jira by name** for the TC executor (currently Paulo Sanchez) and choose them.
  4. **Save profile**. It is saved to `~/.config/avm-qa/profile.json`, the file the skills read.

  Without a profile, the skills use the account you are signed in to Jira with, and the `[TC]` items stay with you (the report says so). The file can also be written by hand:

  ```json
  {
    "tester": { "name": "Your Name", "accountId": "<your Jira accountId>", "slackUserId": "<your Slack member ID, optional>" },
    "tcExecutor": { "name": "Paulo Sanchez", "accountId": "712020:7439f202-d2d1-4c3e-ad76-338d4b912816" }
  }
  ```
- [ ] **Bug notices in Slack.** For the bugs you create from the app, create a Slack **Incoming Webhook** to your own DM or a private channel (api.slack.com/apps → Create New App → From scratch → Incoming Webhooks → Add New Webhook to Workspace), paste its URL in **Types & settings → Bug notices in Slack**, **Save** and **Send test**. The URL stays on your Mac like the Jira token. Steps in the user guide (**Bug notices in Slack**).
- [ ] **Team.** In the **Team** tab (`⌘4`), choose the team's shared folder (the person inviting tells you which one; it must be synced on your Mac) and join. Your runs and reports then show up for the others, and theirs for you. A ticket card says when a teammate is already validating it.
- [ ] **Sites & skills.** In **Types & settings → Sites & skills**, check:
  - The QA and STG sites, their Jira statuses and the test run domains. The defaults are the AVM ones.
  - The skill names. If you installed the plugin from the organization, Claude Code shows them with their prefix (for example `/avm-qa-skills:avm-qa-orchestrator`); use exactly the name you see in `/skills`.
- [ ] **Language and appearance** as you prefer. The UI can be switched between English and Spanish.

## 3. Good to know before you start

- **You answer the orchestrator's questions before it starts.** **Run QA orchestrator** and **Full** open a dialog: which data it may change on the site (PIT data, receiving or closing PIT POs and WOs, mass upload, one setting in one shop), anything else you allow, and who to return the ticket to (filled in from Jira). After that, runs execute on their own in `auto` mode: nothing you did not approve is changed (those flows end BLOCKED with the step to unblock them). The app never asks whether Chrome is free: it runs one run at a time per site.
- **You publish.** The QA comment, the transition, giving the ticket back and the `[TC]` items wait in the report for **Publish on Jira**; before that you can change the verdict and the developer. On PASSED W/F, the bugs the orchestrator prepared wait under **Bugs to create (PASSED W/F)**: pick them, adjust title or assignee, and **Create N bugs on Jira** (sprint, link, GIF and one Slack line each). Review Claude's decisions in the notes of each report.
- **Your data is yours.** It stays on your Mac (`~/Library/Application Support/QA Dashboard/`). Only if you join a team, your runs, reports and queue go to the team folder (never your Jira token or settings), and the dashboard tells you which tickets the others are validating, so nobody runs one twice.
  - To pass runs to someone else, use **Export backup (JSON)**. Importing **replaces** the data of the person importing.
  - Never share `qa-tests.json`: it contains your Jira API token.
- **To practice without risk:** **Help → Open demo (sample data)** has sample data, and Jira and Claude are simulated there.
- **Updates.** When there is a new version, the app says so in its header; **Types & settings → App version** has the installer for your Mac and the steps. Your data is kept.

## 4. Final check

- [ ] **Set up this Mac:** in **Types & settings → Set up this Mac**, everything is **Ready** (Claude Code, its sign-in, the QA skills, the avm-qa-skills version, Claude in Chrome, the QA profile and Jira). What is missing says how to fix it.
- [ ] **Demo:** open **Help → Open demo (sample data)**, launch the smoke on QA and open its report.
- [ ] **Real app:** click **Refresh from Jira** and check that your tickets appear.
- [ ] **Real smoke on QA:** launch it from the Smoke card and check that:
  - **Running** appears with the live activity;
  - it ends in GO, GO W/C, NO-GO or BLOCKED, with one module per area (**1. Login + Dashboard** … **22. Tools**);
  - the report says **Tester: your name**.
- [ ] **Orchestrator on one of your tickets in On Develop:** check that:
  - the first time, the approvals dialog opens, with the ticket's developer filled in from Jira; on the next ticket ▷ Run launches straight away, and ⚙ opens the dialog;
  - the ticket is assigned to you, not to someone else;
  - the QA comment is signed with your name;
  - the `[TC]` items move to the TC executor when the ticket passes QA.
