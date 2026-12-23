import type { Lang } from '../shared/types.js';

/** Turns the " or " joiner of a list built with `orList` into the Spanish " o ". */
const orToSpanish = (list: string): string => {
  const at = list.lastIndexOf(' or ');
  return at === -1 ? list : `${list.slice(0, at)} o ${list.slice(at + 4)}`;
};

/**
 * Error messages are written in English in the code and translated when replying
 * if the app is in Spanish. A message without a translation is returned as is.
 */
const ES: ReadonlyArray<[RegExp, (...groups: string[]) => string]> = [
  [/^Invalid data( \((.+?)\))?: (.*)$/s, (_, field, message) => `Datos inválidos${field ? ` (${field})` : ''}: ${toSpanish(message ?? '')}`],
  [/^Local access only$/, () => 'Solo acceso local'],
  [/^Changes must be sent as JSON$/, () => 'Los cambios se envían como JSON'],
  [/^Invalid or missing report key$/, () => 'Falta la clave del reporte o no es válida'],
  [/^Invalid JSON$/, () => 'JSON inválido'],
  [/^Internal app error$/, () => 'Error interno de la app'],
  [/^Not found$/, () => 'No encontrado'],
  [/^That scenario no longer exists$/, () => 'Ese escenario ya no existe'],
  [/^Only a read scenario with its JMeter script in performance\/ can be checked$/, () => 'Solo se puede comprobar un escenario de lectura con su script de JMeter en performance/'],
  [/^Another scenario is being checked: wait for it or stop it$/, () => 'Ya se está comprobando otro escenario: espera a que termine o detenlo'],
  [/^That test run no longer exists$/, () => 'El registro ya no existe'],
  [/^Invalid ticket: (.*)$/s, (key) => `Ticket inválido: ${key}`],
  [/^(.+) is not among the loaded Jira tickets$/, (key) => `${key} no está entre los tickets cargados de Jira`],
  [/^That run does not exist or was dismissed$/, () => 'Esa ejecución no existe o se descartó'],
  [/^That run already has a result$/, () => 'Esa ejecución ya tiene resultado'],
  [/^That run no longer exists$/, () => 'Esa ejecución ya no existe'],
  [/^That run is still in progress$/, () => 'Esa ejecución todavía está en curso'],
  [/^Each bug needs a title$/, () => 'Cada bug necesita un título'],
  [/^Connect Jira \(site, email and API token\) in Types & settings first$/, () => 'Primero conecta Jira (sitio, email y API token) en Tipos y ajustes'],
  [/^Connect Jira with a board link in Types & settings to report by sprint$/, () => 'Conecta Jira con el link de un board en Tipos y ajustes para el informe por sprint'],
  [/^The Jira board has no such sprint$/, () => 'El board de Jira no tiene ese sprint'],
  [/^Jira did not find your user$/, () => 'Jira no encontró tu usuario'],
  [/^Jira did not return your accountId$/, () => 'Jira no devolvió tu accountId'],
  [/^Jira did not find users$/, () => 'Jira no encontró usuarios'],
  [/^The team folder must be a full path \(it can start with ~\/\)$/, () => 'La carpeta del equipo tiene que ser una ruta completa (puede empezar con ~/)'],
  [/^The folder (.+) does not exist$/, (f) => `La carpeta ${f} no existe`],
  [/^(.+) is not a folder$/, (f) => `${f} no es una carpeta`],
  [/^Your name in the team is needed$/, () => 'Falta tu nombre en el equipo'],
  [/^(.+) is already validating (.+)$/, (who, key) => `${who} ya está validando ${key}`],
  [/^(.+) validated (.+) after it was queued: (.+)$/, (who, key, verdict) => `${who} validó ${key} después de que entró en la cola: ${verdict}`],
  [/^The team folder (.+) is not there \(is the sync app running\?\)$/, (f) => `La carpeta del equipo ${f} no está (¿está abierta la app que la sincroniza?)`],
  [/^The file is too big$/, () => 'El archivo es demasiado grande'],
  [/^Not valid JSON \(it may still be syncing\)$/, () => 'No es JSON válido (puede que todavía se esté sincronizando)'],
  [/^Not a QA Dashboard team file(.*)$/s, (detail) => `No es un archivo de equipo de QA Dashboard${detail}`],
  [/^Claude Code is not installed on this Mac\. See Types & settings → Set up this Mac$/, () => 'Claude Code no está instalado en esta Mac. Mira Tipos y ajustes → Preparar esta Mac'],
  [/^Claude Code is not signed in on this Mac\. See Types & settings → Set up this Mac$/, () => 'Claude Code no tiene la sesión iniciada en esta Mac. Mira Tipos y ajustes → Preparar esta Mac'],
  [/^Claude Code does not have the skill (.+)\. See Types & settings → Set up this Mac$/, (skill) => `Claude Code no tiene la skill ${skill}. Mira Tipos y ajustes → Preparar esta Mac`],
  [/^Claude Code \(claude\) was not found on this Mac$/, () => 'No se encontró Claude Code (claude) en esta Mac'],
  [/^Could not start Claude Code: (.*)$/s, (why) => `No se pudo iniciar Claude Code: ${why}`],
  [/^Set up Jira \(site, email and API token\) in Types & settings to post comments$/, () => 'Configura Jira (sitio, email y API token) en Tipos y ajustes para publicar comentarios'],
  [/^Jira did not find ticket (.+) \(or you have no access\)$/, (key) => `Jira no encontró el ticket ${key} (o no tienes acceso)`],
  [/^This run has no Jira comment$/, () => 'Esta ejecución no tiene comentario para Jira'],
  [/^That comment is already posted on Jira$/, () => 'Ese comentario ya está publicado en Jira'],
  [/^That comment is dismissed; restore it to post it$/, () => 'Ese comentario está descartado; recupéralo para publicarlo'],
  [/^Could not translate the report: (.*)$/s, (why) => `No se pudo traducir el reporte: ${why}`],
  [/^The Jira ticket key is not valid \(e\.g\. AVM-123\)$/, () => 'La clave del ticket de Jira no es válida (p. ej. AVM-123)'],
  [/^The prompt cannot contain single quotes$/, () => 'El prompt no puede contener comillas simples'],
  [/^Open a terminal and run: (.*)$/s, (command) => `Abre una terminal y ejecuta: ${command}`],
  [/^Could not open Terminal: (.*)$/s, (detail) => `No se pudo abrir Terminal: ${detail}`],
  [/^Set up the Jira site \(https:\/\/your-site\.atlassian\.net\)$/, () => 'Configura el sitio de Jira (https://tu-sitio.atlassian.net)'],
  [/^The Jira email or API token is missing$/, () => 'Falta el email o el API token de Jira'],
  [/^Could not connect to Jira \(check the site and your connection\)$/, () => 'No se pudo conectar con Jira (revisa el sitio y tu conexión)'],
  [/^Jira rejected the credentials \(check the email and API token\)$/, () => 'Jira rechazó las credenciales (revisa email y API token)'],
  [/^Jira could not find the board \(check the link and that you have access\)$/, () => 'Jira no encontró el board (revisa el link y que tengas acceso)'],
  [/^Jira responded (.*)$/s, (rest) => `Jira respondió ${rest}`],
  [/^Must start with http:\/\/ or https:\/\/$/, () => 'Debe empezar con http:// o https://'],
  [/^Invalid date$/, () => 'Fecha inválida'],
  [/^Title is required$/, () => 'El título es obligatorio'],
  [/^Invalid color$/, () => 'Color inválido'],
  [/^At least one test type must remain$/, () => 'Debe quedar al menos un tipo de test'],
  [/^There are repeated test types$/, () => 'Hay tipos de test repetidos'],
  [/^The site id only allows lowercase letters, numbers and hyphens \(e\.g\. stg\)$/, () => 'El id del sitio solo admite minúsculas, números y guiones (p. ej. stg)'],
  [/^The site needs a name$/, () => 'El sitio necesita un nombre'],
  [/^The site name only allows letters, numbers, spaces, dots and hyphens$/, () => 'El nombre del sitio solo admite letras, números, espacios, puntos y guiones'],
  [/^The site URL must be http\(s\):\/\/domain$/, () => 'La URL del sitio tiene que ser http(s)://dominio'],
  [/^The site needs an environment$/, () => 'El sitio necesita un ambiente'],
  [/^A skill starts with \/ and only allows letters, numbers, “:”, “\.”, “_” and “-”$/, () => 'Un skill empieza con / y solo admite letras, números, «:», «.», «_» y «-»'],
  [/^There must be at least one site$/, () => 'Tiene que haber al menos un sitio'],
  [/^Invalid test run domain \(e\.g\. testomat\.io\)$/, () => 'Dominio de test runs inválido (p. ej. testomat.io)'],
  [/^Several sites have the same id$/, () => 'Hay sitios con el mismo id'],
  [/^Two sites cannot use the same Jira status$/, () => 'Dos sitios no pueden usar el mismo estado de Jira'],
  [/^The regression site must be one of the sites$/, () => 'El sitio de la regresión tiene que ser uno de los sitios'],
  [/^That site does not exist: choose (.+)$/, (names) => `Ese sitio no existe: elige ${orToSpanish(names)}`],
  [/^That site does not exist$/, () => 'Ese sitio no existe'],
  [/^The username is missing$/, () => 'Falta el usuario'],
  [/^The password is missing$/, () => 'Falta la contraseña'],
  [/^Saving passwords only works in the desktop app \(it encrypts them with the macOS Keychain\)$/, () => 'Guardar contraseñas solo funciona en la app de escritorio (las cifra con el Llavero de macOS)'],
  [/^This site has no saved sign-in$/, () => 'Este sitio no tiene inicio de sesión guardado'],
  [/^A run is using this site right now: try when it finishes$/, () => 'Hay una ejecución usando este sitio: inténtalo cuando termine'],
  [
    /^Invalid test run: paste its link \((.+)\) or its ID \(e\.g\. #b333fb92\)$/,
    (hosts) => `Test run inválido: pega el link (${hosts === 'no domains configured' ? 'sin dominios configurados' : hosts}) o su ID (p. ej. #b333fb92)`,
  ],
  [/^(.+) is in "(.*)"; the orchestrator is for tickets in (.+)$/, (key, status, ready) => `${key} está en "${status}"; el orquestador es para tickets en ${orToSpanish(ready)}`],
  [/^The backup has runs of test types that do not exist$/, () => 'El respaldo tiene registros de tipos de test que no existen'],
  [/^There is already a run in progress for (.+)$/, (what) => `Ya hay una ejecución en curso de ${what}`],
  [/^The assistant could not answer: (.*)$/s, (why) => `El asistente no pudo responder: ${why === 'empty answer' ? 'respuesta vacía' : why}`],
  [/^The last message must be from the user$/, () => 'El último mensaje tiene que ser del usuario'],
  [/^That test type does not exist$/, () => 'Ese tipo de test no existe'],
  [/^The type “(.+)” has runs and cannot be removed$/, (name) => `El tipo «${name}» tiene registros y no se puede quitar`],
  [/^Verdict (.+) is not valid for this run: use (.+)$/, (v, valid) => `Veredicto ${v} no válido para esta ejecución: usa ${valid}`],
  [/^Not a Jira board link \(…\/boards\/<number>\)$/, () => 'No es un link de board de Jira (…/boards/<número>)'],
  [/^The verdict must be one of: (.*)$/, (list) => `El veredicto debe ser uno de: ${list}`],
  [/^The status must be one of: (.*)$/, (list) => `El status debe ser uno de: ${list}`],
  [
    /^Wait until no run is in progress or queued \(or stop them\) before replacing the data$/,
    () => 'Espera a que no haya ejecuciones en curso ni en cola (o detenlas) antes de reemplazar los datos',
  ],
  [/^not a Jira accountId$/, () => 'no es un accountId de Jira'],
  [/^not a Jira key$/, () => 'no es una clave de Jira'],
  [/^not a Slack member ID$/, () => 'no es un ID de miembro de Slack'],
  [/^not a Jira project key$/, () => 'no es una clave de proyecto de Jira'],
  [/^The issue needs a summary$/, () => 'El issue necesita un título'],
  [/^That scenario has no check to report$/, () => 'Ese escenario no tiene una comprobación que reportar'],
  [/^This check was already reported in (\S+)$/, (key) => `Esta comprobación ya se reportó en ${key}`],
  [
    /^Checks on (Test|Stage) are in progress: wait for them, or stop them, to check on (Test|Stage)$/,
    (now, next) => `Hay comprobaciones en curso en ${now}: espera a que terminen, o detenlas, para comprobar en ${next}`,
  ],
  [
    /^(\S+) is not linked to (\S+): the dashboard only changes/,
    (key, ticket) => `${key} no está enlazado a ${ticket}: el dashboard solo cambia ${ticket}, los issues enlazados a él y los que crean sus pasos`,
  ],
  [/^There is no data to back up yet$/, () => 'Todavía no hay datos que respaldar'],
  [/^That backup cannot be read$/, () => 'Ese respaldo no se puede leer'],
  [/^That backup does not exist$/, () => 'Ese respaldo no existe'],
];

function toSpanish(message: string): string {
  for (const [pattern, spanish] of ES) {
    const match = pattern.exec(message);
    if (match) return spanish(...match.slice(1).map((g) => g ?? ''));
  }
  return message;
}

export function translateError(message: string, lang: Lang): string {
  return lang === 'es' ? toSpanish(message) : message;
}
