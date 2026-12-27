const $ = (id) => document.getElementById(id);
const COLORS = ['#2f6fdb', '#d9582b', '#1d8a5b', '#a23fb3', '#b8860b', '#c22f5a', '#0f8795', '#6b6f76'];
const store = chrome.storage.local;

let roles = [];
let active = null;
let editing = null; // name of the role in the form, or null for a new one

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const nextColor = (list) => COLORS.find((c) => !list.some((r) => r.color === c)) || COLORS[list.length % COLORS.length];
const formRole = () => ({ name: cleanName($('name').value), about: $('about').value.trim(), style: $('style').value.trim() });

function status(text, bad) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', Boolean(bad));
}
function preview() {
  const role = formRole();
  $('preview').textContent = buildNote({ ...role, name: role.name || 'Role name' });
}
function drawList() {
  $('list').replaceChildren(...roles.map((role) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-current', String(role.name === editing));
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = role.color;
    b.append(dot, role.name);
    b.onclick = () => edit(role.name);
    return b;
  }));
}
function edit(name) {
  const role = roles.find((r) => r.name === name);
  editing = role ? role.name : null;
  for (const f of ['name', 'about', 'style']) $(f).value = role ? role[f] || '' : '';
  $('remove').hidden = !role;
  status('');
  preview();
  drawList();
}

$('form').oninput = preview;
$('add').onclick = () => { edit(null); $('name').focus(); };

$('form').onsubmit = async (e) => {
  e.preventDefault();
  const role = formRole();
  if (!role.name) return status('Enter a name for this role.', true);
  if (roles.some((r) => r.name !== editing && same(r.name, role.name))) return status(`You already have a role called ${role.name}. Use a different name.`, true);
  const old = roles.find((r) => r.name === editing);
  role.color = old ? old.color : nextColor(roles);
  role.aka = old ? [...new Set([...(old.aka || []), old.name])].filter((n) => n !== role.name) : [];
  roles = old ? roles.map((r) => (r === old ? role : r)) : [...roles, role];
  const changes = { roles };
  if (!active || active === editing) active = changes.active = role.name;
  await store.set(changes);
  edit(role.name);
  status('Saved');
};

$('remove').onclick = async () => {
  if (!confirm(`Delete your ${editing} role? The chats you had in it stay where they are.`)) return;
  roles = roles.filter((r) => r.name !== editing);
  if (active === editing) active = null;
  await store.set({ roles, active });
  edit(roles[0]?.name);
};

$('fade').onchange = () => store.set({ fade: $('fade').checked });

$('export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ roles }, null, 2)], { type: 'application/json' }));
  a.download = 'role-divided-roles.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  try {
    const merged = [...roles];
    for (const raw of JSON.parse(await file.text()).roles) {
      const name = cleanName(String(raw.name || '')).slice(0, 40).trim();
      if (!name || merged.some((r) => same(r.name, name))) continue;
      merged.push({
        name,
        about: String(raw.about || '').slice(0, 800),
        style: String(raw.style || '').slice(0, 800),
        color: COLORS.includes(raw.color) ? raw.color : nextColor(merged),
        aka: Array.isArray(raw.aka) ? raw.aka.map((n) => cleanName(String(n))).filter(Boolean) : [],
      });
    }
    const added = merged.length - roles.length;
    roles = merged;
    await store.set({ roles });
    edit(editing || roles[0]?.name);
    status(added ? `Added ${added}. Roles you already had were left as they are.` : 'You already have every role in that file.');
  } catch {
    status("That file couldn't be read. Choose one exported from Role Divided.", true);
  }
};

store.get(null).then((all) => {
  roles = all.roles || [];
  active = all.active || null;
  $('fade').checked = all.fade !== false;
  edit(active || roles[0]?.name);
});

// Keep up with switches made from a chat page while this page is open
chrome.storage.onChanged.addListener((changes) => {
  if (changes.active) active = changes.active.newValue || null;
  if (changes.roles) { roles = changes.roles.newValue || []; drawList(); }
});
