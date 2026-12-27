const $ = (id) => document.getElementById(id);
const COLORS = ['#2f6fdb', '#d9582b', '#1d8a5b', '#a23fb3', '#b8860b', '#c22f5a', '#0f8795', '#6b6f76'];
const MAX = 800; // characters each for "about you" and "how you want answers"
const store = chrome.storage.local;

let roles = [];
let active = null;
let editing = null; // name of the role in the form, or null for a new one

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const nextColor = (list) => COLORS.find((c) => !list.some((r) => r.color === c)) || COLORS[list.length % COLORS.length];
const formerNames = (...lists) => [...new Set(lists.flat())];
const formRole = () => ({ name: cleanName($('name').value), about: $('about').value.trim(), style: $('style').value.trim() });
const sameText = (a, b) => ['name', 'about', 'style'].every((f) => (a[f] || '') === (b[f] || ''));
const unsaved = () => !sameText(formRole(), roles.find((r) => r.name === editing) || {});

function status(text, bad) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', Boolean(bad));
}
function preview() {
  const role = formRole();
  $('preview').textContent = buildNote({ ...role, name: role.name || 'Role name' });
  for (const f of ['about', 'style']) {
    const over = role[f].length - MAX;
    $(f).setCustomValidity(over > 0 ? `Shorten this by ${over} ${over === 1 ? 'character' : 'characters'}. The limit is ${MAX}.` : '');
  }
}
function drawList() {
  const focused = $('list').contains(document.activeElement);
  $('list').replaceChildren(...roles.map((role) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-current', String(role.name === editing));
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = role.color;
    b.append(dot, role.name);
    b.onclick = () => { if (mayLeave()) edit(role.name); };
    return b;
  }));
  if (focused) $('list').querySelector('[aria-current=true]')?.focus();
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
const mayLeave = () => !unsaved() || confirm('Leave this role without saving your changes?');

// Shows a change only once the browser has really saved it
async function save(changes) {
  try {
    await store.set(changes);
  } catch {
    status("Your browser couldn't save that. Nothing was changed.", true);
    return false;
  }
  roles = changes.roles;
  if (changes.active !== undefined) active = changes.active;
  return true;
}

$('form').oninput = preview;
$('add').onclick = () => { if (mayLeave()) { edit(null); $('name').focus(); } };

$('form').onsubmit = async (e) => {
  e.preventDefault();
  const role = formRole();
  if (!role.name) return status('Enter a name for this role.', true);
  if (roles.some((r) => r.name !== editing && same(r.name, role.name))) return status(`You already have a role called ${role.name}. Use a different name.`, true);
  const old = roles.find((r) => r.name === editing);
  role.color = old ? old.color : nextColor(roles);
  role.aka = old ? formerNames(old.aka || [], old.name).filter((n) => n !== role.name) : [];
  const changes = { roles: old ? roles.map((r) => (r === old ? role : r)) : [...roles, role] };
  if (!roles.length || (old && active === old.name)) changes.active = role.name;
  if (!await save(changes)) return;
  edit(role.name);
  status('Saved');
};

$('remove').onclick = async () => {
  if (!confirm(`Delete your ${editing} role? The chats you had in it stay where they are.`)) return;
  const name = editing;
  if (!await save({ roles: roles.filter((r) => r.name !== name), active: active === name ? null : active })) return;
  edit(roles[0]?.name);
  status(`Deleted ${name}.`);
  if (!roles.length) $('name').focus();
};

$('fade').onchange = () => store.set({ fade: $('fade').checked });

$('export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ roles }, null, 2)], { type: 'application/json' }));
  a.download = 'role-divided-roles.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// Reads the roles in an exported file, leaving out anything that isn't one
function rolesIn(text) {
  const words = (value) => (typeof value === 'string' ? value : '');
  return JSON.parse(text).roles.map((raw) => ({
    name: cleanName(words(raw?.name)).slice(0, 40).trim(),
    about: words(raw?.about).trim().slice(0, MAX),
    style: words(raw?.style).trim().slice(0, MAX),
    color: raw?.color,
    aka: (Array.isArray(raw?.aka) ? raw.aka : []).map((n) => cleanName(words(n))).filter(Boolean),
  })).filter((role, i, all) => role.name && all.findIndex((r) => same(r.name, role.name)) === i);
}
// Pairs each role in the file with yours. A role renamed on one device is still the same role.
function matchRoles(incoming) {
  const pairs = new Map();
  const pair = (isMatch) => {
    for (const role of incoming) {
      const mine = !pairs.has(role) && roles.find((r) => ![...pairs.values()].includes(r) && isMatch(r, role));
      if (mine) pairs.set(role, mine);
    }
  };
  pair((mine, role) => same(mine.name, role.name));
  pair((mine, role) => mine.aka?.some((n) => same(n, role.name)) || role.aka.some((n) => same(n, mine.name)));
  return pairs;
}

$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  let incoming;
  try {
    incoming = rolesIn(await file.text());
  } catch {
    return status("That file couldn't be read. Choose one exported from Role Divided.", true);
  }
  if (!incoming.length) return status('There are no roles in that file.', true);

  const pairs = matchRoles(incoming);
  const changed = [...pairs].filter(([role, mine]) => !sameText(mine, role));
  const added = incoming.filter((role) => !pairs.has(role));
  if (!added.length && !changed.length) return status('You already have every role in that file.');
  const names = changed.map(([, mine]) => mine.name).join(', ');
  const replace = changed.length > 0 && confirm(`The file has a different version of: ${names}. Replace yours with the file's version?`);

  const next = [...roles];
  let nowActive = roles.length ? active : added[0].name;
  let nowEditing = editing;
  for (const [role, mine] of replace ? changed : []) {
    const aka = formerNames(mine.aka || [], role.aka, mine.name).filter((n) => n !== role.name);
    next[next.indexOf(mine)] = { ...role, color: mine.color, aka };
    if (active === mine.name) nowActive = role.name;
    if (editing === mine.name) nowEditing = role.name;
  }
  for (const role of added) next.push({ ...role, color: COLORS.includes(role.color) ? role.color : nextColor(next) });

  const typing = unsaved(); // keep what you are still writing in the form
  if (!await save({ roles: next, active: nowActive })) return;
  editing = nowEditing;
  if (typing) drawList();
  else edit(editing || active || roles[0].name);
  status([
    added.length && `Added ${added.length}.`,
    replace && `Replaced ${changed.length}.`,
    changed.length && !replace && `Left as they were: ${names}.`,
  ].filter(Boolean).join(' '));
};

window.onbeforeunload = (e) => { if (unsaved()) e.preventDefault(); };

store.get(null).then((all) => {
  roles = all.roles || [];
  active = all.active || null;
  $('fade').checked = all.fade === true;
  edit(active || roles[0]?.name);
});

// Keep up with changes made elsewhere while this page is open
chrome.storage.onChanged.addListener((changes) => {
  if (changes.active) active = changes.active.newValue || null;
  if (changes.roles) { roles = changes.roles.newValue || []; drawList(); }
});
