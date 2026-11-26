const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../js/script.js'), 'utf8');
const start = source.indexOf('const ritCertificateTaxes');
const end = source.indexOf('const myVehicle', start);
const certificationSource = source.slice(start, end);

function setup() {
	const listeners = {};
	const downloads = [];
	const vehicleLists = [];
	const type = {
		value: 'inscripcion',
		addEventListener(name, callback) { this.handler = callback; },
	};
	const tax = {
		value: '',
		disabled: false,
		checkValidity() { return !this.disabled && Boolean(this.value); },
		addEventListener(name, callback) { this.handler = callback; },
	};
	const taxGroup = { hidden: true };
	const submit = { disabled: false };
	const status = { classList: { add() {} } };
	const form = {
		classList: { add() {} },
		addEventListener(name, callback) { this.submitHandler = callback; },
		checkValidity() { return type.value !== 'impuesto' || tax.checkValidity(); },
		querySelector() { return tax; },
	};
	const modalListeners = {};
	const modal = {
		querySelector(selector) {
			return {
				'#ritCertificateModalForm': form,
				'#ritCertificateType': type,
				'#ritCertificateTaxGroup': taxGroup,
				'#ritCertificateTax': tax,
				'[type="submit"]': submit,
				'#ritCertificateDownloadStatus': status,
			}[selector];
		},
		addEventListener(name, callback) { modalListeners[name] = callback; },
	};
	const instance = { hide() { modalListeners['hidden.bs.modal']?.(); } };
	const context = vm.createContext({
		document: { addEventListener(name, callback) { listeners[name] = callback; } },
		registeredTaxAvailability: () => ({ vehicles: true, ica: true, reteica: false }),
		renderSelect: () => '<select></select>',
		showDetailModal: () => ({ modal, instance }),
		downloadRitCertificate: (...args) => downloads.push(args),
		showRitCertificateList: taxId => vehicleLists.push(taxId),
	});
	vm.runInContext(certificationSource, context);
	vm.runInContext('showRitCertificateModal(null)', context);
	return { context, downloads, form, instance, listeners, submit, tax, taxGroup, type, vehicleLists };
}

test('la certificación abre en inscripción al RIT y permite elegir un impuesto', () => {
	const app = setup();
	assert.equal(app.type.value, 'inscripcion');
	assert.equal(app.tax.disabled, true);
	app.form.submitHandler({ preventDefault() {} });
	assert.equal(app.downloads[0][1], true);

	app.type.value = 'impuesto';
	app.type.handler();
	assert.equal(app.taxGroup.hidden, false);
	assert.equal(app.tax.disabled, false);
	assert.equal(app.submit.disabled, true);

	app.tax.value = 'ica';
	app.tax.handler();
	assert.equal(app.submit.disabled, false);
	app.form.submitHandler({ preventDefault() {} });
	assert.deepEqual(app.downloads[1], [undefined, false, 'ica']);
});

test('la certificación de vehículos abre la selección de vehículos antes de generar', () => {
	const app = setup();
	app.type.value = 'impuesto';
	app.type.handler();
	app.tax.value = 'vehiculos';
	app.tax.handler();
	app.form.submitHandler({ preventDefault() {} });
	assert.deepEqual(app.vehicleLists, ['vehiculos']);
	assert.deepEqual(app.downloads, []);
});
