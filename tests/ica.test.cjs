const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../js/ica.js'), 'utf8');

function setup() {
	const handlers = {};
	const saved = new Map();
	const status = { textContent: '', classList: { remove() {} } };
	const context = vm.createContext({
		document: {
			addEventListener(name, callback) { handlers[name] = callback; },
			getElementById: id => id === 'ica-status' ? status : null,
		},
		localStorage: {
			getItem: key => saved.get(key) ?? null,
			setItem: (key, value) => saved.set(key, value),
		},
		taxpayerSession: { requiresObject: true },
		pageTitle: () => '',
		tableBadge: label => label,
		registeredTaxTable: (key, title, headers, rows) => rows.map(row => row.join(' ')).join(' '),
		renderRoute() {},
	});
	vm.runInContext(source, context);
	vm.runInContext('selectIcaProfile()', context);

	let modalState;
	context.icaModal = (title, content, onReady) => {
		const modalHandlers = {};
		const fields = {
			'#ica-activity-end': {
				value: '', min: content.match(/min="([^"]*)"/)?.[1] || '', readOnly: false, handlers: {},
				checkValidity() { return Boolean(this.value && this.value >= this.min); },
				addEventListener(name, callback) { this.handlers[name] = callback; },
			},
			'#ica-end-today': { checked: false, disabled: false, handlers: {}, addEventListener(name, callback) { this.handlers[name] = callback; } },
			'[type="submit"]': { disabled: true, textContent: '' },
			'[data-ica-finish-error]': { classList: { remove() {} } },
		};
		const formHandlers = {};
		const form = {
			querySelector: selector => fields[selector],
			addEventListener(name, callback) { formHandlers[name] = callback; },
		};
		const modal = {
			querySelector: selector => selector === 'form' ? form : fields[selector],
			addEventListener(name, callback) { modalHandlers[name] = callback; },
		};
		const instance = { hide() { modalHandlers['hidden.bs.modal']?.(); } };
		modalState = { title, content, fields, formHandlers, instance };
		onReady(modal, instance);
	};

	return {
		context, handlers, saved, get modal() { return modalState; },
		render() { return vm.runInContext('renderIca()', context); },
		finish(index) { vm.runInContext(`finishIcaActivity(${index})`, context); },
	};
}

test('todas las actividades vigentes, incluida la principal, muestran la acción para finalizar', () => {
	const app = setup();
	const html = app.render();
	assert.match(html, /data-ica-finish="0"/);
	assert.match(html, /Finalizar actividad económica/);
	assert.doesNotMatch(html, /No se puede finalizar la actividad principal/);
});

test('finalizar actividad exige fecha igual o posterior al inicio y persiste el cambio', () => {
	const app = setup();
	app.finish(0);
	assert.match(app.modal.content, /Fecha de finalización de la actividad/);
	const { fields, formHandlers } = app.modal;
	const date = fields['#ica-activity-end'];
	const submit = fields['[type="submit"]'];
	assert.equal(date.min, '2022-01-01');
	date.value = '2021-12-31';
	date.handlers.input();
	assert.equal(submit.disabled, true);
	date.value = '2022-01-01';
	date.handlers.input();
	assert.equal(submit.disabled, false);
	formHandlers.submit({ preventDefault() {} });
	assert.equal(app.saved.get('hacienda-ica-corporate-v1').includes('"end":"2022-01-01"'), true);
});
