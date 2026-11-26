const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(require('node:path').join(__dirname, '../js/script.js'), 'utf8');
const start = source.indexOf('function renderCorporateRit() {');
const end = source.indexOf('const ritCertificateTaxes', start);
const corporateRitRenderer = source.slice(start, end);

test('Mi RIT de Gran contribuyente conserva el resto de la página y solo sustituye datos básicos', () => {
	const before = '<form><section aria-labelledby="basic-personal-data"><h2>Datos personales y de identificación</h2><div class="row g-3">';
	const after = '</div></section><section id="contact">Sección de contacto existente</section></form>';
	const context = vm.createContext({
		existingRitPage: before + '<div>Datos de persona natural</div>' + after,
		corporateRitFields: () => [['Tipo de documento', 'NIT'], ['Número de documento', '860032115']],
		icaEscape: value => String(value).replace(/[&<>"']/g, character => ({
			'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
		}[character])),
	});
	vm.runInContext(corporateRitRenderer, context);
	const rendered = vm.runInContext('renderCorporateRit()', context);
	assert.ok(rendered.startsWith(before));
	assert.ok(rendered.endsWith(after));
	assert.doesNotMatch(rendered, /Datos de persona natural/);
	assert.match(rendered, /Tipo de documento/);
	assert.match(rendered, /value="860032115" disabled/);
	assert.equal((rendered.match(/<section\b/g) || []).length, (context.existingRitPage.match(/<section\b/g) || []).length);
});
