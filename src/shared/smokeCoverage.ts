/**
 * What the smoke test (the avm-smoke-tester skill, plugin 2.6.0) covers: its 22 areas, what it leaves
 * out and how QA differs from STG. The Smoke card's "What it covers" dialog and the demo's smoke
 * reports read it, so the app describes the same smoke the skill runs. Keep it in step with the skill.
 */
import type { Lang } from './types.js';

export type Bi = Record<Lang, string>;
const bi = (es: string, en: string): Bi => ({ es, en });

export type SmokePriority = 'core' | 'critical' | 'high' | 'medium';

export interface SmokeArea {
  /** Its number in the skill: the report names each module "<n>. <name>". */
  n: number;
  /** The AVM menu name, the same in every language. */
  name: string;
  priority: SmokePriority;
  /** Part of the Fast mode (the dashboard always runs Full). */
  fast: boolean;
  /** What is checked, one item per checklist bullet group. */
  checks: Bi[];
}

/** A failure on these priorities makes the run NO-GO; on the others, GO WITH CAVEATS. */
export const NO_GO_PRIORITIES: readonly SmokePriority[] = ['core', 'critical'];

export const SMOKE_PRIORITY_LABEL: Record<SmokePriority, Bi> = {
  core: bi('Núcleo', 'Core'),
  critical: bi('Crítica', 'Critical'),
  high: bi('Alta', 'High'),
  medium: bi('Media', 'Medium'),
};

export const SMOKE_AREAS: readonly SmokeArea[] = [
  { n: 1, name: 'Login + Dashboard', priority: 'core', fast: true, checks: [
    bi('La página de login carga', 'Login page loads'),
    bi('El dashboard carga sin errores de consola', 'Dashboard loads with no console errors'),
    bi('El selector de tiendas lista y cambia de tienda', 'Shop selector lists and switches shops'),
  ] },
  { n: 2, name: 'Navigation', priority: 'core', fast: true, checks: [
    bi('El menú lateral abre y cierra', 'Sidebar opens and closes'),
    bi('Cada sección del menú abre con su URL', 'Every sidebar item opens with its URL'),
  ] },
  { n: 3, name: 'Work Orders', priority: 'core', fast: true, checks: [
    bi('La lista de WO carga con filas', 'WO list loads with rows'),
    bi('Abrir el detalle de un WO', 'Open a WO detail'),
    bi('Volver a la lista conserva el filtro', 'Going back keeps the filter'),
  ] },
  { n: 4, name: 'Purchase Orders', priority: 'core', fast: false, checks: [
    bi('La lista de PO carga', 'PO list loads'),
    bi('Abrir el detalle de un PO', 'Open a PO detail'),
  ] },
  { n: 5, name: 'Vendors / Customers', priority: 'core', fast: false, checks: [
    bi('Las listas de Vendors y Customers cargan y paginan', 'Vendors and Customers lists load and page'),
    bi('La búsqueda filtra ambas listas', 'Search filters both lists'),
  ] },
  { n: 6, name: 'Reports', priority: 'core', fast: true, checks: [
    bi('Se ven las categorías de reportes', 'Report categories are visible'),
    bi('2 o 3 reportes cargan con columnas (1 en modo Fast)', '2-3 reports load with columns (1 in Fast mode)'),
  ] },
  { n: 7, name: 'Mass Upload / Update', priority: 'core', fast: false, checks: [
    bi('El paso 1 de ambos wizards abre (no se sube nada)', 'Step 1 of both wizards opens (nothing is uploaded)'),
  ] },
  { n: 8, name: 'Admin', priority: 'core', fast: false, checks: [
    bi('Una sección de Admin abre', 'One Admin section opens'),
    bi('Employee Management lista y busca', 'Employee Management lists and searches'),
  ] },
  { n: 9, name: 'Assets', priority: 'critical', fast: true, checks: [
    bi('La lista de Assets carga con filas', 'Assets list loads with rows'),
    bi('El detalle abre con sus pestañas clave', 'Detail opens with its key tabs'),
  ] },
  { n: 10, name: 'Parts', priority: 'critical', fast: false, checks: [
    bi('La lista de Parts carga con filas', 'Parts list loads with rows'),
    bi('El detalle muestra nombre, número, existencias y costo', 'Detail shows name, number, quantity on hand and unit cost'),
  ] },
  { n: 11, name: 'Accounting', priority: 'critical', fast: false, checks: [
    bi('Una subsección abre (Events, Export Management o Accounts)', 'One sub-section opens (Events, Export Management or Accounts)'),
    bi('La lista de archivos LME de Export Management se ve', 'The Export Management LME file list renders'),
  ] },
  { n: 12, name: 'Estimates', priority: 'high', fast: false, checks: [bi('Lista, y el detalle si hay filas', 'List, and a detail if there are rows')] },
  { n: 13, name: 'Inventory Counts', priority: 'high', fast: false, checks: [bi('Lista o su estado vacío', 'List or its empty state')] },
  { n: 14, name: 'Services', priority: 'high', fast: false, checks: [bi('Lista y detalle con sus campos clave', 'List and a detail with its key fields')] },
  { n: 15, name: 'Issues', priority: 'high', fast: false, checks: [bi('Lista, y el detalle si hay filas', 'List, and a detail if there are rows')] },
  { n: 16, name: 'Part Requisitions', priority: 'high', fast: false, checks: [bi('Lista, y el detalle si hay filas', 'List, and a detail if there are rows')] },
  { n: 17, name: 'Warranties', priority: 'medium', fast: false, checks: [bi('Lista con las etiquetas OEM y Extended', 'List with the OEM and Extended labels')] },
  { n: 18, name: 'Warranty Claims', priority: 'medium', fast: false, checks: [bi('Tabla con fila de totales y botones Create Claim y Export', 'Grid with its totals row and the Create Claim and Export buttons')] },
  { n: 19, name: 'Fuel', priority: 'medium', fast: false, checks: [bi('Lista en /fuels con sus tipos de carga', 'List at /fuels with its type badges')] },
  { n: 20, name: 'Road Calls', priority: 'medium', fast: false, checks: [bi('Vistas de mapa y lista', 'Map and list views')] },
  { n: 21, name: 'Sales', priority: 'medium', fast: false, checks: [bi('Lista con estados y clientes', 'List with statuses and customers')] },
  { n: 22, name: 'Tools', priority: 'medium', fast: false, checks: [bi('Lista con existencias y fabricante', 'List with On Hand and Manufacturer')] },
];

/** The module name a smoke report gives an area. */
export const smokeModuleName = (area: SmokeArea): string => `${area.n}. ${area.name}`;

/** What a smoke never checks: it belongs to ticket validation, regression or the performance checks. */
export const SMOKE_NOT_COVERED: readonly Bi[] = [
  bi('Crear, editar, borrar, cerrar o recibir registros: el smoke no crea datos', 'Creating, editing, deleting, closing or receiving records: the smoke creates no data'),
  bi('Cálculos, totales y redondeos de dinero', 'Calculations, totals and money rounding'),
  bi('Permisos por rol: corre con un solo usuario', 'Permissions per role: it runs with one user'),
  bi('Integraciones: el contenido del export LME, los correos, Google Maps más allá de que se vea', 'Integrations: LME export contents, emails, Google Maps beyond rendering'),
  bi('Cargas más allá del paso 1 de Mass Upload y Mass Update', 'Uploads beyond Step 1 of Mass Upload and Mass Update'),
  bi('Pantallas móviles y rendimiento más allá del aviso de 10 s', 'Mobile layouts, and performance beyond the 10-second warning'),
];

export interface SmokeEnvRow { label: Bi; qa: Bi; stg: Bi }

/** How the same checklist reads on each environment. */
export const SMOKE_ENVIRONMENTS: readonly SmokeEnvRow[] = [
  { label: bi('Cuándo', 'When'),
    qa: bi('Tras un deploy a QA, antes de validar tickets en On Develop', 'After a deploy to QA, before validating tickets in On Develop'),
    stg: bi('Tras un deploy a staging, antes de ir a producción', 'After a deploy to staging, before production') },
  { label: bi('GO significa', 'GO means'),
    qa: bi('Se pueden validar tickets en esta build', 'Ticket validation can go ahead on this build'),
    stg: bi('El release puede avanzar a producción', 'The release can move toward production') },
  { label: bi('Decide', 'Owns the call'),
    qa: bi('El QA lead', 'The QA lead'),
    stg: bi('El release manager', 'The release manager') },
  { label: bi('Datos', 'Data'),
    qa: bi('Tiendas de prueba: una lista vacía bien mostrada pasa', 'Test shops: a correct empty state passes'),
    stg: bi('Parecidos a producción: las listas deben tener filas', 'Close to production: lists should have rows') },
];
