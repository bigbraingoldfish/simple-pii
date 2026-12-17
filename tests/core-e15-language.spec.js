// CORE-E15: the language note looks only at long free-text columns, so English
// tables of names, emails, phone numbers and IDs no longer trigger it.
//
// Audit of earlier specs for assertions on the replaced behaviour:
// - tests/core-e5-scan.spec.js tests looksNonEnglish directly and expects the
//   four samples to have nonEnglish: false, which this phase preserves.
// - tests/ui-e5-export.spec.js loads a Spanish plain-text file, so it is
//   unaffected (plain text files are still checked in full).
// - No other spec asserts nonEnglish / language-warning for tables.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset, scanAsync } from '../src/engine/scan.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
const R = compileRules(readJson('rules-v1.json'), readJson('lexicon-en.json'));
const reference = readJson('reference-values.json');

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-02-02T09:00:00.000Z';
const encode = (s) => new TextEncoder().encode(s);

const HEADER = 'ticket_id,created,customer_name,email,phone,order_number,store,status,notes';
const PEOPLE = [
  ['T-48201', '2026-11-02 09:14', 'Dana Whitfield', 'dana.whitfield@example.com', '312-555-0101', '100245'],
  ['T-48202', '2026-11-02 09:20', 'Kevin Walsh', 'kevin.walsh@example.com', '312-555-0102', '100246'],
  ['T-48203', '2026-11-02 09:31', 'Maria Gonzalez', 'maria.gonzalez@example.com', '312-555-0103', '100247'],
  ['T-48204', '2026-11-02 09:44', 'Sam Rivera', 'sam.rivera@example.com', '312-555-0104', '100248'],
  ['T-48205', '2026-11-02 09:52', 'Leah Kim', 'leah.kim@example.com', '312-555-0105', '100249'],
  ['T-48206', '2026-11-02 10:03', 'Robert Singh', 'robert.singh@example.com', '312-555-0106', '100250'],
];

const ENGLISH_NOTES = [
  'Customer reports the package arrived late and asks if we can send a replacement to the address on file before Friday.',
  'Customer asks for a new invoice because the previous copy was lost and the document is needed for an expense claim.',
  'Customer wonders about the status of the refund and asks us to confirm by email as soon as the money is returned.',
  'User says the login page does not work on a phone and needs help resetting the password for the account today.',
  'Customer wants to change the delivery address because they moved last week and the order has not shipped yet.',
  'Customer thanks the team for the quick help and confirms the issue was resolved after the replacement arrived.',
];

const SPANISH_NOTES = [
  'El cliente informa que el paquete llegó tarde y pregunta si podemos enviar un reemplazo a la dirección antes del viernes.',
  'El cliente pide una factura nueva porque la copia anterior se perdió y necesita el documento para el reclamo.',
  'La clienta pregunta por el estado de su devolución y pide que le confirmemos por correo cuando el reembolso esté listo.',
  'El usuario dice que la página de acceso no funciona en el teléfono y necesita ayuda para cambiar la contraseña.',
  'El cliente quiere cambiar la dirección de entrega porque se mudó la semana pasada y el pedido aún no salió.',
  'La clienta agradece la ayuda del equipo y confirma que el problema quedó resuelto con el producto nuevo.',
];

function buildTable({ notes }) {
  const lines = [HEADER];
  PEOPLE.forEach(([id, created, name, email, phone, order], i) => {
    const note = notes[i] || notes[0];
    lines.push(
      [id, created, name, email, phone, order, 'Chicago', 'Open', '"' + note + '"'].join(',')
    );
  });
  return lines.join('\n') + '\n';
}

function shortTableCsv() {
  const lines = ['col_name,col_contact,col_ref,col_place,col_state'];
  const names = ['Dana Whitfield', 'Kevin Walsh', 'Maria Gonzalez', 'Sam Rivera'];
  for (let i = 0; i < 24; i += 1) {
    const n = i + 1;
    lines.push(
      [
        names[i % names.length],
        'person' + n + '@example.com',
        'CUST-' + (10000 + n),
        'Springfield',
        'Active',
      ].join(',')
    );
  }
  return lines.join('\n') + '\n';
}

function columnCsv(cell, rows = 30) {
  return 'notes\n' + Array.from({ length: rows }, () => cell).join('\n') + '\n';
}

const loadCsv = (text, name = 'table.csv') => {
  const loaded = loadDataset(name, encode(text), R);
  expect(loaded.error).toBeUndefined();
  return loaded.dataset;
};

test('English names, emails and IDs with English notes are not flagged', async () => {
  const ds = loadCsv(buildTable({ notes: ENGLISH_NOTES }), 'english-table.csv');
  const columns = scanDataset(ds, {}, R).columns;
  const byName = new Map(columns.map((c) => [c.name, c]));
  expect(byName.get('customer_name').mode).toBe('NAME');
  expect(byName.get('email').mode).toBe('EMAIL');
  expect(byName.get('phone').mode).toBe('PHONE');
  expect(byName.get('notes').mode).toBe('TEXT');
  expect(byName.get('ticket_id').mode).toBe('TEXT');
  expect(scanDataset(ds, {}, R).nonEnglish).toBe(false);
  expect((await scanAsync(ds, {}, R)).nonEnglish).toBe(false);
});

test('Spanish notes of the same length are flagged', async () => {
  const ds = loadCsv(buildTable({ notes: SPANISH_NOTES }), 'spanish-table.csv');
  expect(scanDataset(ds, {}, R).nonEnglish).toBe(true);
  expect((await scanAsync(ds, {}, R)).nonEnglish).toBe(true);
});

test('a table with no long text column is not flagged', async () => {
  const ds = loadCsv(shortTableCsv());
  const result = scanDataset(ds, {}, R);
  expect(result.columns.length).toBe(5);
  expect(result.nonEnglish).toBe(false);
  expect((await scanAsync(ds, {}, R)).nonEnglish).toBe(false);
});

test('the threshold is strictly greater than 40 characters', async () => {
  const EN_40 = 'The customer wants a refund for the item';
  const EN_41 = 'The customer wants a refund for the item.';
  const ES_40 = 'El cliente pide reembolso por el pedido!';
  const ES_41 = 'El cliente pide reembolsos por el pedido!';
  expect(EN_40.length).toBe(40);
  expect(EN_41.length).toBe(41);
  expect(ES_40.length).toBe(40);
  expect(ES_41.length).toBe(41);

  // English content is detected as English by looksNonEnglish either way.
  const en40 = loadCsv(columnCsv(EN_40), 'en40.csv');
  expect(scanDataset(en40, {}, R).nonEnglish).toBe(false);
  expect((await scanAsync(en40, {}, R)).nonEnglish).toBe(false);
  const en41 = loadCsv(columnCsv(EN_41), 'en41.csv');
  expect(scanDataset(en41, {}, R).nonEnglish).toBe(false);
  expect((await scanAsync(en41, {}, R)).nonEnglish).toBe(false);

  // A 40-character Spanish cell is below the cutoff, so the column does not
  // qualify and the table is not flagged; 41-character cells do qualify.
  const es40 = loadCsv(columnCsv(ES_40), 'es40.csv');
  expect(scanDataset(es40, {}, R).nonEnglish).toBe(false);
  expect((await scanAsync(es40, {}, R)).nonEnglish).toBe(false);
  const es41 = loadCsv(columnCsv(ES_41), 'es41.csv');
  expect(scanDataset(es41, {}, R).nonEnglish).toBe(true);
  expect((await scanAsync(es41, {}, R)).nonEnglish).toBe(true);
});

test('english table hides the language note and samples match the reference', async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);

  const loadTable = async (name, text) => {
    const before = await page.evaluate(async () => window.__pii.datasets().length);
    await page.getByTestId('file-input').setInputFiles({
      name,
      mimeType: 'text/csv',
      buffer: Buffer.from(text, 'utf8'),
    });
    await page.waitForFunction((n) => window.__pii.datasets().length > n, before);
    await expect(page.getByTestId('review-step')).toBeVisible();
  };

  await loadTable('english-table.csv', buildTable({ notes: ENGLISH_NOTES }));
  await expect(page.getByTestId('language-warning')).toBeHidden();
  expect(await page.evaluate(async () => window.__pii.summary().nonEnglish)).toBe(false);

  await loadTable('spanish-table.csv', buildTable({ notes: SPANISH_NOTES }));
  await expect(page.getByTestId('language-warning')).toBeVisible();
  await expect(page.getByTestId('language-warning')).toHaveText(R.notices.languageWarning);
  expect(await page.evaluate(async () => window.__pii.summary().nonEnglish)).toBe(true);

  for (const key of ['tickets', 'customers', 'email', 'chats']) {
    await page.evaluate(async (k) => window.__pii.loadSample(k), key);
    const expected = reference.samples[key].nonEnglish;
    expect(await page.evaluate(async () => window.__pii.summary().nonEnglish), key).toBe(expected);
    if (expected) {
      await expect(page.getByTestId('language-warning'), key).toBeVisible();
    } else {
      await expect(page.getByTestId('language-warning'), key).toBeHidden();
    }
  }

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});
