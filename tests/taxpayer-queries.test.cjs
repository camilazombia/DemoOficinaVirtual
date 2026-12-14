const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../js/taxpayer-queries.js'), 'utf8');
const fuelSource = readFileSync(resolve(__dirname, '../js/fuel-surtax.js'), 'utf8');

function mountQuery(role, search = '', fuel = false, certificates = false) {
 const classes = () => {
  const values = new Set();
  return {
   contains: key => values.has(key),
   remove: key => values.delete(key),
   toggle: (key, enabled) => enabled ? values.add(key) : values.delete(key),
  };
 };
 const status = { innerHTML: '' };
 const results = { rows: [], innerHTML: '', replaceChildren() { this.rows = []; this.innerHTML = ''; } };
 if (fuel) status.parentElement = { nextElementSibling: results };
 else status.nextElementSibling = results;
 const handlers = {};
 const object = {
  value: '', classList: classes(), validity: { valid: true },
  setCustomValidity(message) { this.validationMessage = message; this.validity.valid = !message; },
  setSelectionRange() {}, removeAttribute() {},
  addEventListener(name, handle) { handlers[name] = handle; },
 };
 const tax = { value: fuel ? 'sobretasa' : 'predial' };
 const year = { value: '' };
 const propertySearch = { classList: classes() };
 const propertyType = { name: 'propertyType', value: 'chip' };
 const period = { value: '', options: [{}], parentElement: { classList: classes() }, add(option) { this.options.push(option); } };
 const button = {};
 const elements = {
  '.invalid-feedback': {}, '[data-taxpayer-label]': {}, '.form-text': {},
 };
 const field = { querySelector: selector => elements[selector], classList: classes() };
 const form = {
  isConnected: true, elements: { tax, object, year, period, propertySearch, propertyType }, classList: classes(), nextElementSibling: status,
  querySelector: selector => selector === '[data-taxpayer-field]' ? field : button,
  checkValidity: () => object.validity.valid && (!fuel || Boolean(year.value && period.value)),
  addEventListener(name, handle) { handlers[name] = handle; },
 };
 const timers = new Map();
 const stored = new Map();
 let nextTimer = 0;
 const window = {
  location: { search },
  setTimeout(callback) { timers.set(++nextTimer, callback); return nextTimer; },
  clearTimeout: id => timers.delete(id),
 };
 const context = vm.createContext({
  window, URLSearchParams, document: {
   getElementById: id => id === 'fuel-surtax-year' ? year : form,
   addEventListener() {},
  }, role,
  location: window.location, Option: function Option(label, value) { this.label = label; this.value = value; },
  getTaxpayerIdentity: () => role === 'Gran contribuyente'
   ? ({ documentType: 'NIT', documentNumber: '860032115', fullName: 'Centro Diesel' })
   : ({ documentType: 'CC', documentNumber: '123' }),
  localStorage: {
   getItem(key) { return stored.get(key) ?? null; },
   setItem(key, value) { stored.set(key, value); },
  },
  yearOptions: (firstYear, lastYear) => Array.from({ length: lastYear - firstYear + 1 }, (_, index) => String(lastYear - index)),
  taxDetailGroup: (title, fields) => JSON.stringify({ title, fields }),
  renderQueryResults: (target, { rows }) => { target.rows = rows; },
  paymentHistoryExamples: { predial: { rows: [] } },
  emptyState: message => message, statusAlert: (_, message) => message, loadingState: message => message,
 });
 if (certificates) {
  const billing = readFileSync(resolve(__dirname, '../js/taxpayer-billing.js'), 'utf8');
  const publicity = readFileSync(resolve(__dirname, '../js/publicity-tax.js'), 'utf8');
  const downloadStatus = { dataset: {}, isConnected: true };
  results.lastElementChild = {
   insertAdjacentHTML() {},
   querySelector: () => downloadStatus,
   addEventListener(name, handle) { handlers[name] = handle; },
  };
  context.renderQueryResults = (target, options) => Object.assign(target, options);
  context.icaEscape = String;
  context.downloadLocalPdf = (name, lines) => { results.pdf = { name, lines }; };
  vm.runInContext([source, billing, publicity, "taxpayerSession = taxpayerSessions[role]; mountTaxpayerDocuments('documentos-pago');"].join('\n'), context);
 } else vm.runInContext(fuel ? source + fuelSource + 'taxpayerSession = taxpayerSessions[role]; mountFuelSurtax();' : source + `
  taxpayerSession = taxpayerSessions[role];
  mountTaxpayerQuery('test', query => [
   ['predial', 'AAA0012MOYN'], ['predial', 'AAA0000XRYX'], ['vehiculos', 'JWT71D'],
   ['delineacion', 'CDU1121621'], ['delineacion', 'CDU1121703']
  ].filter(([tax, object]) => matchesTaxpayerQuery(query, tax, object)),
  (target, rows) => { target.rows = rows; });
 `, context);
 return {
  field, button, object, status, results, year, period, propertySearch,
  choose(value) { propertyType.value = value; handlers.input({ target: propertyType }); },
  changeYear(value) { year.value = value; handlers.input({ target: year }); },
  changePeriod(value) { period.value = value; handlers.input({ target: period }); },
  type(value) { object.value = value; handlers.input({ target: object }); },
  changeTax(value) { tax.value = value; handlers.input({ target: tax }); },
  submit() { handlers.submit({ preventDefault() {} }); },
  download(reference) { handlers.click({ target: { closest: () => ({ dataset: { certPayment: reference } }) } }); },
  flush() {
   for (const [id, callback] of timers) {
    timers.delete(id);
    callback();
   }
  },
  registerFuelSurtax(yearValue, periodValue, basic) {
   vm.runInContext(`saveFuelSurtaxRecord(${JSON.stringify(yearValue)}, ${JSON.stringify(periodValue)}, ${JSON.stringify(basic)})`, context);
  },
  storedFuelSurtax() {
   return JSON.parse(stored.get('hacienda-sobretasa-v1:860032115') || '{}');
  },
 };
}

for (const role of ['Contribuyente', 'Gran contribuyente']) {
 test('Certificaciones de pago cambia filtros, columnas y PDF para ' + role, () => {
  const query = mountQuery(role, '', false, true);
  const results = query.results;
  function verify(headers, first, reference) {
   query.submit();
   query.flush();
   assert.equal(results.headers.join('|'), headers + '|Acciones');
   assert.equal(results.rows[0][0], first);
   for (const row of results.rows) {
    assert.equal(row.length, results.headers.length);
    assert.match(results.formatCell(row.at(-1), row.length - 1), />Descargar<\/button>/);
   }
   query.download(reference);
   query.flush();
   assert.ok(results.pdf.name.includes(reference));
   assert.ok(results.pdf.lines.some(line => line.includes(first)));
  }
  query.changeYear('2026');
  query.changeTax('predial');
  const large = role === 'Gran contribuyente';
  assert.equal(query.propertySearch.disabled, !large);
  assert.equal(query.propertySearch.classList.contains('d-none'), !large);
  assert.equal(query.field.classList.contains('d-none'), !large);
  assert.equal(query.object.required, large);
  assert.equal(query.button.disabled, large);
  const property = 'CHIP|Matrícula inmobiliaria|Referencia de pago|Dirección del predio|Año gravable|Fecha de pago|Total del pago';
  if (large) {
   query.type('AAA0012MOYN');
   verify(property, 'AAA0012MOYN', '100000047309');
   query.choose('registration');
   query.type('050S-40156590');
  }
  verify(property, 'AAA0012MOYN', '100000047309');
  query.changeTax('vehiculos');
  assert.equal(results.rows.length, 0);
  assert.equal(query.propertySearch.disabled, true);
  assert.equal(query.object.disabled, role === 'Contribuyente');
  assert.equal(query.button.disabled, role === 'Gran contribuyente');
  if (role === 'Gran contribuyente') query.type('MCU235');
  verify('Placa|Marca|Periodo|Referencia|Valor del pago|Moneda', 'MCU235', '0000026031822608');
  assert.equal(results.rows.length, role === 'Contribuyente' ? 2 : 1);
  query.changeTax('publicidad');
  assert.equal(query.year.value, '2026');
  assert.equal(query.object.disabled, true);
  verify('Número de resolución|Tipo de valla|Periodo|Referencia|Valor del pago|Moneda', 'RES202101843', 'PEV202600001');
  assert.equal(results.rows[0][1], 'Valla Tubular Comercial');
  assert.equal(results.rows[2][1], 'Valla Vehículos');
  query.changeYear('2019');
  query.submit();
  query.flush();
  assert.equal(results.rows.length, 0);
  assert.match(query.status.innerHTML, /No se encontraron pagos/);
 });
}

test('Sobretasa inicia en octubre de 2026 y descarta resultados al cambiar la vigencia', () => {
 const query = mountQuery('Gran contribuyente', '?perfil=sobretasa', true);
 assert.equal(query.year.value, '2026');
 assert.equal(query.period.value, '10');
 assert.equal(query.period.options.length, 13);
 query.flush();
 assert.equal(query.results.rows.length, 15);
 assert.match(query.results.innerHTML, /"Número de tanques",0/);
 query.changeYear('2025');
 assert.equal(query.results.rows.length, 0);
 assert.equal(query.results.innerHTML, '');
 assert.equal(query.period.value, '');
 assert.equal(query.period.options.length, 5);
 assert.equal(query.button.disabled, true);
 query.changePeriod('09');
 query.submit();
 query.flush();
 assert.match(query.status.innerHTML, /No se encontró información tributaria/);
});

test('Sobretasa conserva aislados los registros del escenario de consulta', () => {
 const query = mountQuery('Contribuyente', '', true);
 assert.equal(query.year.value, '');
 assert.equal(query.period.disabled, true);
 assert.equal(query.button.disabled, true);
 assert.match(query.status.innerHTML, /No hay vigencias disponibles/);
 assert.equal(query.results.rows.length, 0);
});

test('Gran contribuyente puede registrar periodos de ACPM y el almacenamiento evita duplicados', () => {
 const query = mountQuery('Gran contribuyente', '', true);
 query.registerFuelSurtax('2026', '02', { address: 'CL 1 2 3', tanks: 2 });
 const stored = query.storedFuelSurtax();
 assert.deepEqual(stored.years['2026'], [['02', 'Febrero']]);
 assert.equal(stored.periods['2026-02'].basic.address, 'CL 1 2 3');
 assert.deepEqual(stored.periods['2026-02'].representatives, []);
 assert.throws(() => query.registerFuelSurtax('2026', '02', {}), /Ya existe información registrada/);
});

test('Gran contribuyente alterna entre CHIP y matrícula sin perder la vigencia', () => {
 const query = mountQuery('Gran contribuyente');
 query.changeYear('2026');
 query.type('AAA0012MOYN');
 query.submit();
 query.choose('registration');
 query.flush();
 assert.equal(query.results.rows.length, 0);
 assert.equal(query.year.value, '2026');
 assert.equal(query.object.value, '');
 query.type('AAA0012MOYN');
 assert.equal(query.button.disabled, true);
 query.type('050s-40156590');
 assert.equal(query.button.disabled, false);
 query.submit();
 query.flush();
 assert.equal(query.results.rows[0][1], 'AAA0012MOYN');
 query.type('050S99999999');
 query.submit();
 query.flush();
 assert.equal(query.results.rows.length, 0);
 query.choose('chip');
 assert.equal(query.button.disabled, true);
 query.changeTax('vehiculos');
 assert.equal(query.propertySearch.disabled, true);
 assert.equal(mountQuery('Contribuyente').propertySearch.disabled, true);
});

test('Contribuyente consulta todos sus predios coincidentes sin ingresar un CHIP', () => {
 const query = mountQuery('Contribuyente');
 assert.equal(query.field.classList.contains('d-none'), true);
 assert.equal(query.button.disabled, false);
 query.submit();
 assert.match(query.status.innerHTML, /Consultando/);
 query.flush();
 assert.equal(query.results.rows.map(row => row[1]).join(','), 'AAA0012MOYN,AAA0000XRYX');
});

test('Gran contribuyente normaliza la identificación, filtra por objeto y limpia al cambiar el impuesto', () => {
 const query = mountQuery('Gran contribuyente');
 assert.equal(query.object.placeholder, 'Ingresa el chip del predio.');
 assert.equal(query.button.disabled, true);
 query.type('abc');
 assert.equal(query.object.validationMessage, 'Ingresa un CHIP válido.');
 query.type(' aaa0012moyn ');
 assert.equal(query.button.disabled, false);
 assert.equal(query.results.rows.length, 0);
 query.submit();
 assert.equal(query.object.value, 'AAA0012MOYN');
 query.flush();
 assert.equal(query.results.rows.map(row => row[1]).join(','), 'AAA0012MOYN');
 query.changeTax('vehiculos');
 assert.equal(query.object.placeholder, 'Ingresa la placa del vehículo.');
 assert.equal(query.object.value, '');
 assert.equal(query.results.rows.length, 0);
 assert.equal(query.button.disabled, true);
 query.type('jwt71d');
 query.submit();
 query.flush();
 assert.equal(query.results.rows.map(row => row[1]).join(','), 'JWT71D');
 query.changeTax('ica');
 assert.equal(query.object.disabled, true);
 assert.equal(query.button.disabled, false);
});

test('la consulta diferencia falta de autorización, ausencia de resultados y error recuperable', () => {
 const query = mountQuery('Gran contribuyente', '?demo=error');
 query.type('aaa0000xryx');
 query.submit();
 query.flush();
 assert.match(query.status.innerHTML, /No fue posible realizar la consulta/);
 query.submit();
 query.flush();
 assert.match(query.status.innerHTML, /No encontramos un objeto disponible/);
 query.type('aaa0000xpt0');
 query.submit();
 query.flush();
 assert.match(query.status.innerHTML, /No se encontraron resultados/);
});

test('Delineación usa el CDU autorizado y solo Gran contribuyente debe ingresarlo', () => {
 const contributor = mountQuery('Contribuyente');
 contributor.changeTax('delineacion');
 assert.equal(contributor.object.disabled, true);
 contributor.submit();
 contributor.flush();
 assert.equal(contributor.results.rows.map(row => row[1]).join(','), 'CDU1121621,CDU1121703');
 const large = mountQuery('Gran contribuyente');
 large.changeTax('delineacion');
 assert.equal(large.object.placeholder, 'Ingresa el CDU de la obra.');
 large.type('cdu12');
 assert.equal(large.object.validationMessage, 'Ingresa un CDU válido.');
 large.type(' cdu1121621 ');
 large.submit();
 large.flush();
 assert.equal(large.results.rows.map(row => row[1]).join(','), 'CDU1121621');
 large.type('CDU1121703');
 large.submit();
 large.flush();
 assert.match(large.status.innerHTML, /No encontramos un objeto disponible/);
});
