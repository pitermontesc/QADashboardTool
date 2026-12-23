import { VERDICT_TRANSITION, isRegressionType, isSmokeType, withCommentVerdict } from '../shared/orchestrator.js';
import { toYmd } from '../shared/dates.js';
import type { Automation, AutomationKind, JiraComment, JiraStep, Lang, QaPerson, Result, Settings, TestRunInput, Verdict } from '../shared/types.js';
import type { AutomationResult } from './schemas.js';

/** What the dashboard did in Jira before launching an orchestrator run, for its prompt. */
export interface JiraLaunch {
  key: string;
  /** The ticket is now assigned to this person (the QA running it); null if the dashboard could not assign it. */
  tester: QaPerson | null;
  /** Who had it before; null if nobody. */
  previous: QaPerson | null;
  /** Why it could not be assigned. */
  error: string;
  /** Who runs the TCs (the QA profile's TC executor): the [TC] items go to them when the ticket passes. Null: they stay with the tester. */
  tcExecutor: QaPerson | null;
  /** Jira status the [TC] items go to when the ticket passes (Sites and skills → [TC] items). */
  tcStatus: string;
}

/** No single quotes: the prompt text must survive any quoting. */
const plain = (text: string): string => text.replace(/'/g, '');
const who = (p: QaPerson | null, nobody: string): string => (p ? `${plain(p.name)} (${p.accountId})` : nobody);

/**
 * Orchestrator: Jira writes are prepared, never made. In an unattended run the Jira tool's writes wait
 * for an approval nobody can give (the organization requires it), so Claude puts them in the report
 * and the QA publishes them from the dashboard, with their own Jira token, in one click.
 */
export function jiraInstruction(jira: JiraLaunch, lang: Lang): string {
  const { key, tester, previous } = jira;
  const tcStatus = plain(jira.tcStatus);
  if (lang === 'en') {
    const assigned = !tester
      ? `The dashboard could not assign ${key} to the tester (${plain(jira.error)}): make {op: assign, key: ${key}, accountId: <tester>} the first step.`
      : previous?.accountId === tester.accountId
        ? `${key} was already assigned to the tester, ${who(tester, '')}, before this run: skip the assignment and find the previous holder in its changelog as the skill says.`
        : `The dashboard assigned ${key} to the tester, ${who(tester, '')}, before launching you: skip the assignment. Before, it was assigned to ${who(previous, 'nobody')}: that is the previous holder to give it back to.`;
    const handOff = jira.tcExecutor
      ? `move every [TC] item of ${key} (the new ones and those of an earlier run) to ${tcStatus} and assign it to the TC executor, ${who(jira.tcExecutor, '')}`
      : `leave every [TC] item of ${key} with the tester and move it to ${tcStatus}: the QA profile has no TC executor`;
    const tcItems =
      ` [TC] ITEMS, on every ticket: each TC you create or reuse in testomat.io has one [TC] item on the board (issue type Tests, summary "[TC] ${key} <TC title>", linked to ${key}).` +
      ` Find the existing ones in Jira (linked to ${key}) and reuse them by their key; create only the missing ones, assigned to the tester, and move them to In Progress.` +
      ` If the verdict is PASSED or PASSED W/F, then ${handOff}. With any other verdict they stay In Progress with the tester.` +
      ` If the verdict passes and a [TC] item made by a create step has no assignment to the TC executor, the dashboard adds it.`;
    return (
      ` -- JIRA WRITES: in this unattended run the Jira tools that change something (assign, comment, transition, create, edit, link) need an approval nobody can give, so do not call them.` +
      ` Prepare them instead: the tester publishes them from the QA Dashboard with one click, with their Jira token. ${assigned}` +
      ` Put the QA comment in details.jiraComment (posted false) and, in details.jiraComment.steps, every Jira change the skill makes after the comment, in the skill order:` +
      ` {op: transition, key, to} (transition id or name, or the target status), {op: assign, key, accountId, name},` +
      ` and for each issue to create (for example the TC board items) {op: create, ref: $tc1, project, issueType, summary, description (Markdown), assignee (accountId), fields ({customfield_N: value}, e.g. the active sprint id as a number), relatesTo (the key to link it to), linkType (Relates)}.` +
      ` In later steps use the ref ($tc1) as the key of the issue it creates. The dashboard sets the description again after creating it and makes the link.` +
      ` Steps may change ${key}, the issues made by earlier steps and the existing issues linked to ${key}, such as the [TC] items of an earlier run (to move them or assign them to the TC executor as the skill says, use their key: AVM-123); new issues only in its project. Read Jira as usual; testomat.io and the browser you do yourself, as the skill says.` +
      tcItems
    );
  }
  const assigned = !tester
    ? `El dashboard no pudo asignar ${key} al tester (${plain(jira.error)}): pon {op: assign, key: ${key}, accountId: <tester>} como primer paso.`
    : previous?.accountId === tester.accountId
      ? `${key} ya estaba asignado al tester, ${who(tester, '')}, antes de esta corrida: salta la asignacion y busca al responsable anterior en su changelog como dice el skill.`
      : `El dashboard asigno ${key} al tester, ${who(tester, '')}, antes de lanzarte: salta la asignacion. Antes lo tenia ${who(previous, 'nadie')}: es el responsable anterior al que se devuelve.`;
  const handOff = jira.tcExecutor
    ? `pasa cada item [TC] de ${key} (los nuevos y los de una corrida anterior) a ${tcStatus} y asignalo al ejecutor de TCs, ${who(jira.tcExecutor, '')}`
    : `deja cada item [TC] de ${key} con el tester y pasalo a ${tcStatus}: el perfil de QA no tiene ejecutor de TCs`;
  const tcItems =
    ` ITEMS [TC], en todo ticket: cada TC que creas o reutilizas en testomat.io tiene un item [TC] en el board (tipo Tests, resumen "[TC] ${key} <titulo del TC>", enlazado a ${key}).` +
    ` Busca en Jira los que ya existen (enlazados a ${key}) y reutilizalos por su key; crea solo los que faltan, asignados al tester, y pasalos a In Progress.` +
    ` Si el veredicto es PASSED o PASSED W/F, ${handOff}. Con cualquier otro veredicto se quedan In Progress con el tester.` +
    ` Si el veredicto pasa y un item [TC] creado por un paso create no tiene la asignacion al ejecutor de TCs, el dashboard la agrega.`;
  return (
    ` -- ESCRITURAS EN JIRA: en esta corrida sin supervision las herramientas de Jira que cambian algo (asignar, comentar, transicionar, crear, editar, enlazar) piden una aprobacion que nadie puede dar, asi que no las llames.` +
    ` Preparalas: el tester las publica desde el QA Dashboard con un clic, con su token de Jira. ${assigned}` +
    ` Pon el comentario de QA en details.jiraComment (posted false) y, en details.jiraComment.steps, cada cambio de Jira que el skill hace despues del comentario, en el orden del skill:` +
    ` {op: transition, key, to} (id o nombre de la transicion, o el estado destino), {op: assign, key, accountId, name},` +
    ` y por cada issue a crear (por ejemplo los items [TC] del board) {op: create, ref: $tc1, project, issueType, summary, description (Markdown), assignee (accountId), fields ({customfield_N: valor}, p. ej. el id del sprint activo como numero), relatesTo (la key a la que se enlaza), linkType (Relates)}.` +
    ` En los pasos siguientes usa el ref ($tc1) como key del issue que crea. El dashboard vuelve a poner la descripcion despues de crearlo y hace el enlace.` +
    ` Los pasos pueden cambiar ${key}, los issues creados por pasos anteriores y los issues que ya existen enlazados a ${key}, como los items [TC] de una corrida anterior (para moverlos o asignarlos al ejecutor de TCs como dice el skill, usa su key: AVM-123); los issues nuevos, solo en su proyecto. Lee Jira como siempre; testomat.io y el navegador los haces tu, como dice el skill.` +
    tcItems
  );
}

/** A `create` step that makes a [TC] board item. */
const isTcItem = (step: JiraStep): step is Extract<JiraStep, { op: 'create' }> =>
  step.op === 'create' && (/^\[TC\]/i.test(step.summary) || /^tests?$/i.test(step.issueType));

/**
 * When the ticket passes (PASSED or PASSED W/F), each [TC] item goes to the TC executor, in the
 * [TC] status of the settings (On Develop). Claude is asked to prepare that; if a [TC] item made by this run, or by an earlier
 * run of the same ticket, has no assignment to the executor among the steps, the dashboard adds the
 * transition and the assignment at the end, so the QA sees and publishes them with the rest.
 */
export function handOffTcItems(comment: JiraComment, verdict: Verdict, executor: QaPerson | null, earlier: Automation[], tcStatus: string): JiraComment {
  if (!executor || (verdict !== 'PASSED' && verdict !== 'PASSED W/F')) return comment;
  const items: string[] = [];
  // Handed to the executor already (in this run's steps, or published by an earlier run): it may be further along the board.
  const handedOff = new Set<string>();
  for (const a of earlier) {
    if (a.kind !== 'orchestrator' || a.target !== comment.key) continue;
    const steps = a.details?.jiraComment?.steps ?? [];
    const made = new Map(steps.flatMap((s) => (s.op === 'create' && s.done && s.result ? [[s.ref, s.result] as const] : [])));
    for (const s of steps) {
      if (isTcItem(s) && s.done && s.result) items.push(s.result);
      if (s.op === 'assign' && s.done && s.accountId === executor.accountId) handedOff.add(made.get(s.key) ?? s.key);
    }
  }
  items.push(...comment.steps.filter(isTcItem).map((s) => s.ref));
  for (const s of comment.steps) if (s.op === 'assign' && s.accountId === executor.accountId) handedOff.add(s.key);
  const added = [...new Set(items)]
    .filter((key) => !handedOff.has(key))
    .flatMap((key): JiraStep[] => [
      { op: 'transition', key, to: tcStatus, done: false, result: '', error: '' },
      { op: 'assign', key, accountId: executor.accountId, name: executor.name, done: false, result: '', error: '' },
    ]);
  return added.length ? { ...comment, steps: [...comment.steps, ...added] } : comment;
}

const passes = (v: Verdict | null): boolean => v === 'PASSED' || v === 'PASSED W/F';
const sameText = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The QA comment once the tester changes the verdict or the developer before publishing (v1.44.0):
 * the verdict line's icon and word, the ticket's transition (Passed QA 81, In Progress 21, Blocked 51)
 * and its assignment to the developer. A verdict that no longer passes drops the steps that hand the
 * [TC] items to the TC executor; one that passes now gets them (as when Claude reports).
 */
export function reviseComment(
  comment: JiraComment, verdict: Verdict, dev: QaPerson | null, executor: QaPerson | null, earlier: Automation[], tcStatus: string,
): JiraComment {
  const { key } = comment;
  const to = VERDICT_TRANSITION[verdict] ?? '';
  let steps: JiraStep[] = comment.steps.map((s) => (s.op === 'transition' && s.key === key && to ? { ...s, to, error: '' } : s));
  if (to && !steps.some((s) => s.op === 'transition' && s.key === key)) {
    steps = [{ op: 'transition', key, to, done: false, result: '', error: '' }, ...steps];
  }
  if (dev) {
    const assign = steps.findIndex((s) => s.op === 'assign' && s.key === key);
    const step: JiraStep = { op: 'assign', key, accountId: dev.accountId, name: dev.name, done: false, result: '', error: '' };
    if (assign >= 0) steps[assign] = step;
    else {
      const after = steps.findIndex((s) => s.op === 'transition' && s.key === key);
      steps.splice(after + 1, 0, step);
    }
  }
  if (!passes(verdict)) {
    steps = steps.filter(
      (s) => s.op === 'create' || s.key === key ||
        !((s.op === 'transition' && sameText(s.to, tcStatus)) || (s.op === 'assign' && executor !== null && s.accountId === executor.accountId)),
    );
  }
  const revised = { ...comment, body: withCommentVerdict(comment.body, verdict), steps };
  return passes(verdict) ? handOffTcItems(revised, verdict, executor, earlier, tcStatus) : revised;
}

/** The test run of a run whose verdict changed: its result and, where the app wrote them, its title and notes. */
export function runWithVerdict(run: TestRunInput, before: Verdict | null, verdict: Verdict): TestRunInput {
  const was = before ?? '';
  return {
    ...run,
    result: RESULT_BY_VERDICT[verdict],
    title: was && run.title.endsWith(` · ${was}`) ? `${run.title.slice(0, -was.length)}${verdict}` : run.title,
    notes: was ? run.notes.replace(new RegExp(`^(Veredicto|Verdict) ${was.replace(/[/]/g, '\\/')}\\.`), `$1 ${verdict}.`) : run.notes,
  };
}

export const VERDICTS_BY_KIND: Record<AutomationKind, Verdict[]> = {
  smoke: ['GO', 'GO W/C', 'NO-GO', 'BLOCKED'],
  regression: ['GO', 'GO W/C', 'NO-GO', 'BLOCKED'],
  orchestrator: ['PASSED', 'PASSED W/F', 'FAILED', 'BLOCKED'],
};
const DETAILS_SHAPE =
  '{build, notes, modules: [{name, status, minutes, notes, steps: [{name, status, notes}]}], bugs: [{title, severity, key, link, module}], jiraComment: {key, body, posted, steps}}';
/** The orchestrator also returns the PASSED W/F bugs A8 prepared (v1.44.0). */
const ORCHESTRATOR_DETAILS_SHAPE = DETAILS_SHAPE.replace(
  /\}$/,
  ', preparedBugs: [{finding, repro, summary, assigneeAccountId, assigneeName, descriptionMd, gifFile, sourceKey}]}',
);

/** What the orchestrator does with PASSED W/F bugs in a run from the dashboard: prepares them, the tester creates them. */
const PREPARED_BUGS = {
  en:
    ' PASSED W/F BUGS: with a PASSED W/F verdict, run A8 on every High, Medium and Low finding (never an Observation) without asking which ones,' +
    ' and put in details.preparedBugs one payload per finding A8 re-reproduced (none for a finding that did not reproduce):' +
    ' finding (F-n), repro (CONFIRMED (n/n) or INTERMITTENT (n/m)), summary, assigneeAccountId and assigneeName (the developer to return the ticket to),' +
    ' descriptionMd (the full Markdown description), gifFile (the GIF file name in the Downloads folder, no path) and sourceKey (the ticket).' +
    ' Do not create those bugs and do not send their Slack notice: the tester picks and creates them from the dashboard, which sends the notice.',
  es:
    ' BUGS DE PASSED W/F: con veredicto PASSED W/F, corre A8 sobre cada hallazgo High, Medium y Low (nunca una Observation) sin preguntar cuales,' +
    ' y pon en details.preparedBugs un payload por hallazgo que A8 re-reprodujo (ninguno para un hallazgo que no se reprodujo):' +
    ' finding (F-n), repro (CONFIRMED (n/n) o INTERMITTENT (n/m)), summary, assigneeAccountId y assigneeName (el developer al que se devuelve el ticket),' +
    ' descriptionMd (la descripcion completa en Markdown), gifFile (el nombre del GIF en la carpeta Descargas, sin ruta) y sourceKey (el ticket).' +
    ' No crees esos bugs ni mandes su aviso de Slack: el tester los elige y los crea desde el dashboard, que manda el aviso.',
} as const;

/**
 * Instruction appended to Claude's prompt so that, when it finishes, it reports the
 * result to the local API. No single quotes: it goes inside the command line.
 * Written in the app language, since Claude writes the report in the language it is addressed in.
 */
export function reportInstruction(kind: AutomationKind, port: number, id: string, lang: Lang = 'es', reportKey = ''): string {
  // The key proves the result comes from the process this run launched; the server refuses it without the key.
  // It goes in the path, not as ?key=: an unquoted "?" is a glob in zsh and would break Claude's curl.
  const url = `http://127.0.0.1:${port}/api/automation/${id}/result${reportKey ? `/${reportKey}` : ''}`;
  const verdicts = VERDICTS_BY_KIND[kind];
  const shape = kind === 'orchestrator' ? ORCHESTRATOR_DETAILS_SHAPE : DETAILS_SHAPE;
  const bugs = kind === 'orchestrator' ? PREPARED_BUGS[lang] : '';
  if (lang === 'en') {
    return (
      ` -- You are running unattended in the background: nobody will answer questions, so decide with the skill's own criteria and keep going, and note any decision you made in details.notes.` +
      ` When you finish, report the result to the QA Dashboard with a JSON POST (header Content-Type: application/json) to ${url}` +
      ` with the fields verdict (${verdicts.slice(0, -1).join(', ')} or BLOCKED; use BLOCKED if it could not be tested, for example no browser or no access${verdicts.includes('GO W/C') ? '; GO W/C is GO WITH CAVEATS: nothing failed, but warnings or skipped areas need a look before the release, so never send it as GO' : ''}), passed, failed, blocked, bugs and minutes (numbers), summary (short summary), link (URL of the report, test run, epic or comment, if any)` +
      ` and details, the full QA report: ${shape}` +
      ` with one module per tested area and every executed step; status is passed, failed, blocked or skipped, and a module that works but has a caveat to review (a WARN) is warning, never passed: the dashboard compares each module with the previous run on the same site.` +
      ` If a bug you find is already in Jira (for example, it was found before on another site), put its existing key and link in the bug instead of reporting it as new: the dashboard counts a bug with the same key once.` +
      ` If you write a QA comment for Jira, put it in details.jiraComment (key of the ticket, body in Markdown, posted true only if you published it); if the Jira tool asks for approval or fails, do not try another way: the dashboard publishes it with one click.` +
      bugs +
      ` Write summary and details in English.`
    );
  }
  return (
    ` -- Corres sin supervision en segundo plano: nadie respondera preguntas, asi que decide con el criterio del skill y continua, y anota en details.notes las decisiones que tomaste.` +
    ` Al terminar, reporta el resultado al QA Dashboard con un POST JSON (cabecera Content-Type: application/json) a ${url}` +
    ` con los campos verdict (${verdicts.slice(0, -1).join(', ')} o BLOCKED; usa BLOCKED si no se pudo probar, por ejemplo sin navegador o sin acceso${verdicts.includes('GO W/C') ? '; GO W/C es GO WITH CAVEATS: nada fallo, pero hay avisos o areas saltadas que revisar antes del release, asi que nunca lo mandes como GO' : ''}), passed, failed, blocked, bugs y minutes (numeros), summary (resumen corto), link (URL del reporte, test run, epic o comentario, si hay)` +
    ` y details, el reporte QA completo: ${shape}` +
    ` con un modulo por area probada y cada paso ejecutado; status es passed, failed, blocked o skipped, y un modulo que funciona pero tiene un aviso que revisar (un WARN) es warning, nunca passed: el dashboard compara cada modulo con la corrida anterior del mismo sitio.` +
    ` Si un bug que encuentras ya existe en Jira (por ejemplo, se encontro antes en otro sitio), pon su key y su link en el bug en vez de reportarlo como nuevo: el dashboard cuenta una sola vez los bugs con la misma key.` +
    ` Si redactas un comentario de QA para Jira, ponlo en details.jiraComment (key del ticket, body en Markdown, posted true solo si lo publicaste); si la herramienta de Jira pide aprobacion o falla, no lo intentes por otra via: el dashboard lo publica con un clic.` +
    bugs +
    ` Escribe summary y details en espanol.`
  );
}

const RESULT_BY_VERDICT: Record<Verdict, Result> = {
  GO: 'passed',
  'GO W/C': 'passed',
  'NO-GO': 'failed',
  PASSED: 'passed',
  'PASSED W/F': 'passed',
  FAILED: 'failed',
  BLOCKED: 'blocked',
};

/** Test type of the test run: Smoke, Regression or Functional (orchestrator), per the settings. */
function typeFor(kind: AutomationKind, settings: Settings): string {
  const match =
    kind === 'smoke' ? isSmokeType : kind === 'regression' ? isRegressionType : (name: string) => /funcional|functional/i.test(name);
  return (settings.types.find((t) => match(t.name)) ?? settings.types[0]!).id;
}

const TITLE_TEXT = {
  es: { orchestrator: 'Orquestador QA', withClaude: 'con Claude', testMode: 'modo prueba', running: 'en curso', verdict: 'Veredicto',
    launched: 'Lanzado con Claude Code desde QA Dashboard; el resultado se completa cuando Claude lo reporte.' },
  en: { orchestrator: 'QA orchestrator', withClaude: 'with Claude', testMode: 'test mode', running: 'running', verdict: 'Verdict',
    launched: 'Launched with Claude Code from QA Dashboard; the result is filled in when Claude reports it.' },
} as const;

/** A run's title in the requested language; `subject` is the ticket summary (orchestrator). */
export function automationTitle(kind: AutomationKind, target: string, lang: Lang, subject = '', dryRun = false): string {
  const t = TITLE_TEXT[lang];
  if (kind === 'orchestrator') return `${t.orchestrator}: ${subject}`.slice(0, 250);
  if (kind === 'smoke') return `Smoke ${target} ${t.withClaude}`;
  return `Regression ${target || 'testomat.io'} ${t.withClaude}${dryRun ? ` (${t.testMode})` : ''}`;
}

/** The ticket summary inside an orchestrator title, whatever its language. */
export function titleSubject(title: string): string {
  for (const t of Object.values(TITLE_TEXT)) if (title.startsWith(`${t.orchestrator}: `)) return title.slice(t.orchestrator.length + 2);
  return title;
}

/** A test run's notes allow 5000 characters; verdict + long summary + link can exceed that. */
const NOTES_MAX = 5000;
const clipNotes = (notes: string): string => (notes.length > NOTES_MAX ? `${notes.slice(0, NOTES_MAX - 1)}…` : notes);

/** Title and notes of the test run that reflects the run, in the requested language. */
export function runText(
  automation: Pick<Automation, 'title' | 'verdict' | 'link'>,
  lang: Lang,
  summary: string,
  finished: boolean,
): { title: string; notes: string } {
  const t = TITLE_TEXT[lang];
  if (!finished) return { title: `${automation.title} · ${t.running}`, notes: t.launched };
  return {
    title: `${automation.title} · ${automation.verdict}`,
    notes: clipNotes([`${t.verdict} ${automation.verdict}.`, summary, automation.link].filter(Boolean).join('\n')),
  };
}

/**
 * Test run (in Runs) that reflects the run: "In progress" while Claude works, and
 * with the verdict, case counts and summary once it reports.
 */
export function runForAutomation(automation: Automation, settings: Settings, result?: AutomationResult): TestRunInput {
  const base = {
    date: toYmd(new Date(automation.startedAt)),
    typeId: typeFor(automation.kind, settings),
    ticket: automation.kind === 'orchestrator' ? automation.target : '',
    env: automation.env,
    // A regression in test mode is a rehearsal: its record stays out of the dashboard's numbers.
    testMode: automation.dryRun,
  };
  if (!result) {
    return {
      ...base,
      ...runText(automation, settings.language, '', false),
      result: 'progress',
      passed: null, failed: null, blocked: null, bugs: null, minutes: null,
    };
  }
  return {
    ...base,
    ...runText({ title: automation.title, verdict: result.verdict, link: result.link }, settings.language, result.summary, true),
    result: RESULT_BY_VERDICT[result.verdict],
    passed: result.passed,
    failed: result.failed,
    blocked: result.blocked,
    bugs: result.bugs,
    minutes: result.minutes ?? Math.max(1, Math.round((Date.now() - automation.startedAt) / 60_000)),
  };
}
