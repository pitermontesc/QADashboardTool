/**
 * What the Regression, Functional and Performance suites cover (v1.50.0), for the "What it covers"
 * dialog of their cards, as the smoke has its own in smokeCoverage.ts. Regression follows the
 * avm-regression-runner skill, Functional the avm-qa-orchestrator skill (plugin 2.6.1), Performance the
 * 1-user checks of the critical scenarios and the avm-perf JMeter plans. Keep it in step with them.
 */
import type { Bi } from './smokeCoverage.js';

const bi = (es: string, en: string): Bi => ({ es, en });

export type SuiteKind = 'regression' | 'functional' | 'performance';

/** One block of the dialog: a list, or a table whose first column names the row. */
export interface CoverageSection {
  title: Bi;
  items?: Bi[];
  /** Table rows: [label, text]. */
  rows?: Array<[Bi, Bi]>;
  /** Headers of the table's two columns. */
  head?: [Bi, Bi];
  hint?: Bi;
}

export interface SuiteCoverage {
  title: Bi;
  /** The card's one line. Performance adds the scenario count in front. */
  about: Bi;
  sections: CoverageSection[];
}

/** The 18 sections the regression opens before its first TC (the skill's "Sections to Verify on Staging"). */
export const REGRESSION_SECTIONS: readonly string[] = [
  'Dashboard', 'Work Orders', 'Purchase Orders', 'Assets', 'Issues', 'Customers', 'Vendors', 'Parts', 'Reports',
  'Admin', 'Accounting', 'Services', 'Estimates', 'Inventory Counts', 'Sales', 'Warranties', 'Fuels', 'Part Requisitions',
];

const NOT_COVERED = bi('Lo que no cubre', 'What it does not cover');
const VERDICTS = bi('Veredictos', 'Verdicts');

export const SUITE_COVERAGE: Record<SuiteKind, SuiteCoverage> = {
  regression: {
    title: bi('Qué cubre la regresión', 'What the regression covers'),
    about: bi('Más de 1000 TCs de testomat.io · en STG · puede necesitar varias sesiones', '1000+ testomat.io TCs · on STG · may take several sessions'),
    sections: [
      {
        title: bi('Qué corre', 'What it runs'),
        items: [
          bi('La suite Regression Test de testomat.io: más de 1000 TCs en 23 suites (18 funcionales y 5 temáticas).', 'The Regression Test suite of testomat.io: 1000+ TCs in 23 suites (18 functional and 5 thematic).'),
          bi('Sin test run, crea el del mes con todos los casos de la suite; con el ID de un run, lo retoma desde sus TCs Pending.', 'Without a test run, it creates the month’s run with every case of the suite; given a run ID, it resumes it from its Pending TCs.'),
          bi('En el sitio de regresión de Sitios y skills (STG por defecto).', 'On the regression site of Sites & skills (STG by default).'),
          bi('Antes del primer TC abre las 18 secciones de abajo para saber qué carga. Eso no es el resultado de ningún TC.', 'Before the first TC it opens the 18 sections below to know what loads. That is not the result of any TC.'),
        ],
      },
      {
        title: bi('Cómo trabaja', 'How it works'),
        items: [
          bi('Un TC pasa solo si se ejecutaron sus pasos en esta corrida y se vio su resultado esperado. Lo que no se ejecutó queda Pending, nunca PASSED.', 'A TC passes only if its steps ran in this run and its expected result was seen. What was not run stays Pending, never PASSED.'),
          bi('Orden: primero los TCs @smoke o de prioridad critical/high, después las suites que tocó el release y luego el resto, una suite a la vez.', 'Order: first the TCs tagged @smoke or with critical/high priority, then the suites the release touched, then the rest, one suite at a time.'),
          bi('Marca cada resultado en testomat.io con lo que se vio, documenta cada bug en Jira y crea el epic [QA] [Regression Test] con una tarea por suite y un comentario de resumen.', 'It marks each result in testomat.io with what was seen, files each bug in Jira and creates the [QA] [Regression Test] epic with one task per suite and a summary comment.'),
        ],
      },
      {
        title: VERDICTS,
        rows: [
          [bi('GO', 'GO'), bi('Sin bugs Blocker ni Critical y todos los TCs ejecutados.', 'No Blocker or Critical bugs, and every TC run.')],
          [bi('GO W/C', 'GO W/C'), bi('Sin Blocker ni Critical, pero con bugs Major o cobertura saltada.', 'No Blocker or Critical, but Major bugs or skipped coverage.')],
          [bi('NO-GO', 'NO-GO'), bi('Al menos un bug Blocker o Critical, aunque la corrida no haya terminado.', 'At least one Blocker or Critical bug, even if the run did not finish.')],
          [bi('BLOCKED', 'BLOCKED'), bi('INCOMPLETE para el skill: quedan TCs Pending sin bugs Blocker ni Critical. Se retoma con el mismo run.', 'INCOMPLETE for the skill: TCs left Pending and no Blocker or Critical bug. Resume it with the same run.')],
        ],
        hint: bi('Manda la gravedad de los bugs, no cuántos fallan: un Blocker pesa más que 200 aprobados.', 'Bug severity decides, not how many fail: one Blocker outweighs 200 passes.'),
      },
      {
        title: NOT_COVERED,
        items: [
          bi('Los flujos que no tienen un TC en la suite.', 'Flows that have no TC in the suite.'),
          bi('Los criterios de un ticket en particular: eso es Funcional.', 'A given ticket’s criteria: that is Functional.'),
          bi('Tiempos de respuesta y carga: eso es Performance.', 'Response times and load: that is Performance.'),
          bi('QA (test.alpinedatasolutions.com), salvo que cambies el sitio de regresión.', 'QA (test.alpinedatasolutions.com), unless you change the regression site.'),
        ],
      },
    ],
  },
  functional: {
    title: bi('Qué cubre Funcional', 'What Functional covers'),
    about: bi('Un ticket a la vez · sus criterios y lo que lo rodea · QA o STG según su estado', 'One ticket at a time · its criteria and what is around it · QA or STG by its status'),
    sections: [
      {
        title: bi('Qué valida', 'What it validates'),
        items: [
          bi('Los criterios de aceptación del ticket, en el sitio que marca su estado en Jira: On Develop en QA, On Staging en STG.', 'The ticket’s acceptance criteria, on the site its Jira status points to: On Develop on QA, On Staging on STG.'),
          bi('Se lanza con Ejecutar orquestador QA o Completa en la tarjeta del ticket, o con Validar todos. La corrida se registra con el tipo Funcional.', 'It is launched with Run QA orchestrator or Full on the ticket card, or with Validate all. The run is logged with the Functional type.'),
        ],
      },
      {
        title: bi('El equipo de agentes', 'The team of agents'),
        rows: [
          [bi('Analista', 'Analyst'), bi('Audita los criterios: huecos, contradicciones, números.', 'Audits the criteria: gaps, contradictions, numbers.')],
          [bi('Estratega', 'Strategist'), bi('Planea los flujos: camino feliz, negativos, límites, permisos, persistencia, idioma y estados.', 'Plans the flows: happy path, negative, boundaries, permissions, persistence, language and states.')],
          [bi('Impacto', 'Impact'), bi('Mira más allá del ticket: pantallas vecinas, componentes compartidos, tickets relacionados.', 'Looks beyond the ticket: neighbouring screens, shared components, related tickets.')],
          [bi('Ejecutores', 'Executors'), bi('Corren los flujos en el navegador.', 'Run the flows in the browser.')],
          [bi('Regresión', 'Regression'), bi('Revisa otra vez las áreas junto al cambio.', 'Re-checks the areas next to the change.')],
          [bi('Casos borde', 'Edge cases'), bi('Prueba los bordes que los criterios no dicen.', 'Tries the edges the criteria do not spell out.')],
          [bi('Autor de TCs', 'TC author'), bi('Escribe los TCs en testomat.io y los items [TC] del board.', 'Writes the TCs in testomat.io and the board’s [TC] items.')],
          [bi('Bugs', 'Bugs'), bi('Reproduce cada fallo otra vez y prepara el bug.', 'Reproduces each failure again and drafts the bug.')],
        ],
      },
      {
        title: bi('Cuántos agentes trabajan', 'How many agents work'),
        head: [bi('Tamaño', 'Size'), bi('Agentes', 'Agents')],
        rows: [
          [bi('S · hasta 5 criterios, una pantalla', 'S · up to 5 criteria, one screen'), bi('Análisis y plan en un agente, un ejecutor que también hace la regresión, casos borde como guía para tu prueba manual, TCs, y bugs si algo falló. Sin revisión de impacto.', 'Analysis and plan in one agent, one executor that also does the regression, edge cases as a guide for your manual testing, TCs, and bugs if something failed. No impact review.')],
          [bi('M · 6 a 19 criterios o varias pantallas', 'M · 6 to 19 criteria or several screens'), bi('Todos los agentes.', 'Every agent.')],
          [bi('L · 20 criterios o más', 'L · 20 criteria or more'), bi('Primero acota el alcance; después corre la parte elegida como una M.', 'Scoping first; then the chosen part runs as an M.')],
        ],
        hint: bi('Completa corre todos los agentes sea cual sea el tamaño: tarda más y usa más tokens.', 'Full runs every agent whatever the size: it takes longer and uses more tokens.'),
      },
      {
        title: bi('Datos que cambia', 'Data it changes'),
        items: [
          bi('Solo lo que aprobaste antes de lanzar: datos de prueba PIT, recibir o cerrar POs y WOs PIT, mass upload con archivos PIT, un ajuste en un solo shop. Lo demás termina BLOCKED con el paso para destrabarlo.', 'Only what you approved before launch: PIT test data, receiving or closing PIT POs and WOs, mass upload with PIT files, one setting in one shop. Anything else ends BLOCKED with the step to unblock it.'),
          bi('Nunca envía emails ni imprime.', 'It never sends email or prints.'),
        ],
      },
      {
        title: VERDICTS,
        rows: [
          [bi('PASSED', 'PASSED'), bi('El ticket cumple sus criterios.', 'The ticket meets its criteria.')],
          [bi('PASSED W/F', 'PASSED W/F'), bi('Pasa, con hallazgos o con algo que no se pudo probar; los bugs quedan listos para crear desde el reporte.', 'It passes, with findings or with something that could not be tested; the bugs are ready to create from the report.')],
          [bi('FAILED', 'FAILED'), bi('El ticket no cumple sus criterios.', 'The ticket does not meet its criteria.')],
          [bi('BLOCKED', 'BLOCKED'), bi('No se pudo probar: sin acceso, sesión vencida o algo sin aprobar.', 'It could not be tested: no access, an expired session or something not approved.')],
        ],
      },
      {
        title: NOT_COVERED,
        items: [
          bi('El resto de la app, más allá del ticket y su zona de impacto: eso es la regresión.', 'The rest of the app beyond the ticket and its impact zone: that is the regression.'),
          bi('Tiempos de respuesta y carga: eso es Performance.', 'Response times and load: that is Performance.'),
          bi('Producción.', 'Production.'),
        ],
      },
    ],
  },
  performance: {
    title: bi('Qué cubre Performance', 'What Performance covers'),
    about: bi('escenarios críticos · 1 usuario · Test y Stage', 'critical scenarios · 1 user · Test and Stage'),
    sections: [
      {
        title: bi('Qué mide la comprobación con 1 usuario', 'What the 1-user check measures'),
        items: [
          bi('Corre las llamadas de cada escenario (las peticiones de la app a su API) con un usuario y compara el tiempo de cada una con su SLA.', 'It runs each scenario’s calls (the app’s requests to its API) with one user and compares each call’s time with its SLA.'),
          bi('Dice qué llamadas fallan y por qué, cuáles van lentas y si una respuesta cambió de forma (un campo que ya no está, otro nombre u otro tipo).', 'It says which calls fail and why, which are slow, and whether an answer changed its shape (a field gone, renamed or of another type).'),
          bi('El inicio de sesión va primero: si falla, se detiene ahí, para no bloquear al usuario con una contraseña equivocada.', 'Sign-in goes first: if it fails, it stops there, so a wrong password does not lock the user.'),
          bi('Test (test.alpinedatasolutions.com) y Stage (staging.alpinevm.com) guardan cada uno sus resultados; el sitio se elige en Escenarios.', 'Test (test.alpinedatasolutions.com) and Stage (staging.alpinevm.com) keep their own results; the site is chosen in Scenarios.'),
        ],
      },
      {
        title: bi('Pruebas de carga', 'Load tests'),
        items: [
          bi('Los planes de JMeter del repo avm-perf (la carpeta performance/) corren muchos usuarios a la vez. Se lanzan desde Terminal y solo cuando se piden; Preparar esta Mac revisa que JMeter esté instalado.', 'The JMeter plans of the avm-perf repo (the performance/ folder) run many users at once. They are launched from Terminal and only when asked for; Set up this Mac checks that JMeter is installed.'),
        ],
      },
      {
        title: NOT_COVERED,
        items: [
          bi('Carga y concurrencia, si no corres una prueba de carga.', 'Load and concurrency, unless you run a load test.'),
          bi('Cuánto tarda la página en dibujarse en el navegador: mide las llamadas a la API.', 'How long the page takes to draw in the browser: it times the API calls.'),
          bi('Si los datos que vuelven son correctos: eso es Funcional y la regresión.', 'Whether the data that comes back is right: that is Functional and the regression.'),
          bi('Producción.', 'Production.'),
        ],
      },
    ],
  },
};

/** The suite whose coverage a highlighted type shows, by its name; null for the others (smoke has its own). */
export const suiteKind = (name: string): SuiteKind | null =>
  /regres/i.test(name) ? 'regression' : /funcional|functional/i.test(name) ? 'functional' : /performance|rendimiento/i.test(name) ? 'performance' : null;
