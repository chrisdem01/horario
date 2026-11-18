// Toolbar popup: opens the panel on the Odoo tab, or explains what is stopping it.
const ext = globalThis.browser || globalThis.chrome;
// The addresses Odoo is reached on. Keep in sync with manifest.json.
const ODOO_ORIGINS = ['https://odoo.marlow-navigation.com', 'https://marlow-navigation.odoo.com'];
const msg = document.getElementById('msg');
const btn = document.getElementById('action');

function show(text, label, onClick) {
  msg.textContent = text;
  btn.hidden = !label;
  if (label) { btn.textContent = label; btn.onclick = onClick; }
}

(async () => {
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  const origin = ODOO_ORIGINS.find((o) => tab && tab.url && tab.url.startsWith(o + '/'));

  if (!origin) {
    show('Open Odoo to see your hours.', 'Open Odoo attendance', () => {
      ext.tabs.create({ url: ODOO_ORIGINS[0] + '/odoo/action-755' });
      window.close();
    });
    return;
  }

  const match = origin + '/*';
  const allowed = await ext.permissions.contains({ origins: [match] });
  if (!allowed) {
    show('Horario needs permission to read Odoo pages.', 'Allow access to Odoo', async () => {
      const ok = await ext.permissions.request({ origins: [match] });
      if (ok) { await ext.tabs.reload(tab.id); window.close(); }
      else show('Permission was not granted, so Horario cannot run on Odoo.');
    });
    return;
  }

  try {
    await ext.tabs.sendMessage(tab.id, { type: 'horario:toggle' });
    window.close();
  } catch (e) {
    // No content script in this tab: usually it was open before the extension was installed.
    show('Horario is not running in this tab yet. Reload the page to start it.', 'Reload Odoo tab', async () => {
      await ext.tabs.reload(tab.id);
      window.close();
    });
  }
})().catch((e) => show('Something went wrong: ' + (e && e.message ? e.message : e)));
