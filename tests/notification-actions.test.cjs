const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../js/script.js'), 'utf8');
const start = source.indexOf('function notificationTable(items)');
const end = source.indexOf("\ndocument.addEventListener('click', event => {", start);
const notificationTableSource = source.slice(start, end);

function renderNotification(items) {
	const context = vm.createContext({
		table: (headers, rows, options) => ({ headers, rows, options }),
		tableBadge: label => label,
	});
	vm.runInContext(notificationTableSource, context);
	context.items = items;
	return vm.runInContext('notificationTable(items)', context);
}

test('notification rows render one detail action whether attachments are present or not', () => {
	const withAttachments = renderNotification([{
		row: ['', 'Oficina', 'Asunto', '01.02.2026', '<ul><li class="attachment">PDF</li><li class="attachment">Soporte</li></ul>', '', 'Detalle'],
		type: 'Notificación',
		read: false,
		key: 'notice-1',
	}]);
	const actions = withAttachments.rows[0][4];

	assert.equal(withAttachments.headers[4], 'Acciones');
	assert.match(actions, /Ver detalle/);
	assert.doesNotMatch(actions, /Ver anexos/);
	assert.equal((actions.match(/data-inbox-detail="notice-1"/g) || []).length, 1);

	const withoutAttachments = renderNotification([{
		row: ['', 'Oficina', 'Asunto', '01.02.2026', '', '', 'Detalle'],
		type: 'Mensaje',
		read: true,
		key: 'message-1',
	}]);

	assert.match(withoutAttachments.rows[0][4], /Ver detalle/);
	assert.doesNotMatch(withoutAttachments.rows[0][4], /Ver anexos/);
	assert.equal((withoutAttachments.rows[0][4].match(/data-inbox-detail=/g) || []).length, 1);
});
