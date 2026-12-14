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
	const status = { textContent: '', classList: { add() {}, remove() {} }, setAttribute() {} };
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
	});
	vm.runInContext(certificationSource, context);
	vm.runInContext('showRitCertificateModal(null)', context);
	return { context, downloads, form, instance, listeners, submit, tax, taxGroup, type };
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

test('el certificado de vehículos se genera para todos los objetos al seleccionar el impuesto', () => {
	const app = setup();
	app.type.value = 'impuesto';
	app.type.handler();
	app.tax.value = 'vehiculos';
	app.tax.handler();
	app.form.submitHandler({ preventDefault() {} });
	assert.deepEqual(app.downloads, [[undefined, false, 'vehiculos']]);
});

test('el PDF general de vehículos incluye todos los objetos consultables del contribuyente', () => {
	const start = source.indexOf('function ritCertificateVehicleObjects()');
	const end = source.indexOf('function downloadLocalPdf', start);
	const certificateSource = source.slice(start, end);
	const download = {};
	const taxpayerObjects = { vehiculos: new Map([
		['JWT71D', ['demo-contribuyente']],
		['MCU235', ['demo-contribuyente']],
		['DZS117', ['demo-gran-contribuyente']],
	]) };
	const context = vm.createContext({
		ritCertificateTaxes: [['vehiculos', 'Impuestos de Vehículos', 'vehicles']],
		registeredTaxAvailability: () => ({ vehicles: true }),
		ritCertificateIcaFailurePending: false,
		taxpayerSession: { id: 'demo-contribuyente' },
		taxpayerObjects,
		taxpayerCanConsult: (session, tax, plate) => taxpayerObjects.vehiculos.get(plate)?.includes(session.id),
		myVehicles: [
			{ plate: 'JWT71D', brand: 'Ducati' },
			{ plate: 'MCU235', brand: 'BMW' },
		],
		paymentHistoryExamples: { vehiculos: { rows: [] } },
		getTaxpayerIdentity: () => ({ documentType: 'CC', documentNumber: '123', fullName: 'Contribuyente' }),
		corporateRitFields: () => [],
		document: { getElementById: () => ({ classList: { remove() {} } }) },
		setRitCertificateStatus() {},
		downloadLocalPdf: (filename, lines) => Object.assign(download, { filename, lines }),
	});
	vm.runInContext(certificateSource, context);
	vm.runInContext("downloadRitCertificate(undefined, false, 'vehiculos')", context);

	assert.equal(download.filename, 'certificado-rit-vehiculos.pdf');
	assert.ok(download.lines.includes('Placa: JWT71D · Ducati'));
	assert.ok(download.lines.includes('Placa: MCU235 · BMW'));
	assert.ok(!download.lines.some(line => line.includes('DZS117')));
});

test('el primer intento de ICA muestra error y el reintento descarga el certificado', () => {
	const start = source.indexOf('function ritCertificateVehicleObjects()');
	const end = source.indexOf('function downloadLocalPdf', start);
	const certificateSource = source.slice(start, end);
	const downloads = [];
	const status = { message: '', isError: false };
	const context = vm.createContext({
		ritCertificateTaxes: [['ica', 'ICA', 'ica']],
		registeredTaxAvailability: () => ({ ica: true }),
		ritCertificateIcaFailurePending: true,
		taxpayerSession: null,
		getTaxpayerIdentity: () => ({ documentType: 'CC', documentNumber: '123', fullName: 'Contribuyente' }),
		corporateRitFields: () => [],
		document: { getElementById: () => status },
		setRitCertificateStatus: (message, isError = false) => Object.assign(status, { message, isError }),
		downloadLocalPdf: (...args) => downloads.push(args),
	});
	vm.runInContext(certificateSource, context);

	vm.runInContext("downloadRitCertificate(undefined, false, 'ica')", context);
	assert.equal(status.isError, true);
	assert.match(status.message, /No fue posible descargar/);
	assert.equal(downloads.length, 0);

	vm.runInContext("downloadRitCertificate(undefined, false, 'ica')", context);
	assert.equal(status.isError, false);
	assert.equal(downloads[0][0], 'certificado-rit-ica.pdf');
});
