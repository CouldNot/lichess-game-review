const fields = document.querySelector('fieldset');
const status = document.querySelector('[role="status"]');
const settings = globalThis.lgrSettings;

function showValues(values) {
  for (const [key, value] of Object.entries(values)) {
    const field = fields.elements.namedItem(key);
    if (field.type === 'checkbox') field.checked = value;
    else field.value = value;
  }
}

function showError(message) {
  status.textContent = message;
  status.hidden = false;
}

settings.read().then((values) => {
  showValues(values);
  fields.disabled = false;
  settings.subscribe(showValues);
}, () => showError('Could not load settings.'));

fields.addEventListener('change', async ({ target: field }) => {
  try {
    await settings.write(field.name, field.type === 'checkbox' ? field.checked : field.value);
    status.hidden = true;
  } catch {
    showError('Could not save the setting.');
    settings.read().then(showValues, () => {});
  }
});
