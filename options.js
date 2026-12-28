const $ = (id) => document.getElementById(id);
const COLORS = ['#2f6fdb', '#d9582b', '#1d8a5b', '#a23fb3', '#b8860b', '#c22f5a', '#0f8795', '#6b6f76'];
const MAX = 800; // characters each for "about you" and "how you want answers"
const store = chrome.storage.local;

let roles = [];
let active = null;
let editing = null; // the role in the form, as it was when you opened it, or null for a new one

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const nextColor = (list) => COLORS.find((c) => !list.some((r) => r.color === c)) || COLORS[list.length % COLORS.length];
const formerNames = (...lists) => [...new Set(lists.flat())];
function formRole() {
  const name = cleanName($('name').value);
  const skill = saved()?.name === name ? saved().skill : undefined; // a new name gets a new command
  return { name, about: $('about').value.trim(), style: $('style').value.trim(), skill };
}
const sameText = (a, b) => ['name', 'about', 'style'].every((f) => (a[f] || '') === (b[f] || ''));
const unsaved = () => !sameText(formRole(), editing || {});
// The role in the form as it is saved now. Another window may have changed, renamed or deleted it.
const saved = () => editing && (roles.find((r) => r.name === editing.name) || roles.find((r) => r.aka?.includes(editing.name)));
// All your roles, with the one in the form replaced by this version of it
const rolesWith = (role) => (saved() ? roles.map((r) => (r === saved() ? role : r)) : [...roles, role]);

function status(text, bad) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', Boolean(bad));
}
function preview() {
  const role = formRole();
  const named = { ...role, name: role.name || 'Role name' };
  $('preview').textContent = buildNote(named);
  const all = rolesWith(named);
  const { skill } = withCommands(all)[all.indexOf(named)];
  for (const el of document.querySelectorAll('.skill')) el.textContent = skill;
  for (const f of ['about', 'style']) {
    const over = role[f].length - MAX;
    $(f).setCustomValidity(over > 0 ? `Shorten this by ${over} ${over === 1 ? 'character' : 'characters'}. The limit is ${MAX}.` : '');
  }
}
function drawList() {
  const focused = $('list').contains(document.activeElement);
  const open = saved();
  $('list').replaceChildren(...roles.map((role) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-current', String(role === open));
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
  editing = roles.find((r) => r.name === name) || null;
  for (const f of ['name', 'about', 'style']) $(f).value = editing?.[f] || '';
  $('remove').hidden = !editing;
  status('');
  redraw();
}
function redraw() {
  preview();
  drawList();
}
const mayLeave = () => !unsaved() || confirm('Leave this role without saving your changes?');

// The chats of a renamed role move along with it, so that a new role can use the old name
async function relabel(from, to) {
  if (from === to) return {};
  const all = await store.get(null);
  return Object.fromEntries(Object.keys(all).filter((k) => k.startsWith('chat:') && all[k] === from).map((k) => [k, to]));
}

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

$('form').oninput = () => { status(''); preview(); };
$('add').onclick = () => { if (mayLeave()) { edit(null); $('name').focus(); } };

$('form').onsubmit = async (e) => {
  e.preventDefault();
  const role = formRole();
  const old = saved();
  if (!role.name) return status('Enter a name for this role.', true);
  if (roles.some((r) => r !== old && same(r.name, role.name))) return status(`You already have a role called ${role.name}. Use a different name.`, true);
  if (old && !sameText(old, editing) && !confirm(`Your ${old.name} role was changed in another window. Replace that version with this one?`)) return;
  role.color = old ? old.color : nextColor(roles);
  role.aka = old ? formerNames(old.aka || [], old.name).filter((n) => n !== role.name) : [];
  const changes = { roles: withCommands(rolesWith(role)), ...(old && await relabel(old.name, role.name)) };
  if (!roles.length || (old && active === old.name)) changes.active = role.name;
  if (!await save(changes)) return;
  edit(role.name);
  status('Saved');
};

$('remove').onclick = async () => {
  const role = saved();
  if (role) {
    if (!confirm(`Delete your ${role.name} role? The chats you had in it stay where they are.`)) return;
    if (!await save({ roles: roles.filter((r) => r.name !== role.name), active: active === role.name ? null : active })) return;
  }
  edit(roles[0]?.name);
  status(role ? `Deleted ${role.name}.` : 'That role was already deleted.');
  if (!roles.length) $('name').focus();
};

$('fade').onchange = () => store.set({ fade: $('fade').checked });

function download(name, type, content) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('export').onclick = () => download('role-divided-roles.json', 'application/json', JSON.stringify({ roles }, null, 2));
$('get-skill').onclick = () => {
  const role = saved();
  if (!role || !sameText(role, formRole())) return status('Save this role first, then download it.', true);
  download(`${role.skill}-skill.zip`, 'application/zip', skillZip(role));
};

// Reads the roles in an exported file, leaving out anything that isn't one
function rolesIn(text) {
  let shortened = false;
  const words = (value) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '');
  const fit = (value) => {
    if (words(value).length > MAX) shortened = true;
    return words(value).slice(0, MAX).trim();
  };
  const all = JSON.parse(text).roles.map((raw) => ({
    name: cleanName(words(raw?.name)),
    about: fit(raw?.about),
    style: fit(raw?.style),
    color: raw?.color,
    aka: (Array.isArray(raw?.aka) ? raw.aka : []).map((n) => cleanName(words(n))).filter(Boolean),
    skill: words(raw?.skill).match(/^(?=.{1,64}$)[a-z0-9]+(-[a-z0-9]+)*$/)?.[0],
  }));
  return { incoming: all.filter((role, i) => role.name && all.findIndex((r) => same(r.name, role.name)) === i), shortened };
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
  let shortened;
  try {
    ({ incoming, shortened } = rolesIn(await file.text()));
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
  const labels = {};
  let nowActive = roles.length ? active : added[0].name;
  for (const [role, mine] of replace ? changed : []) {
    const aka = formerNames(mine.aka || [], role.aka, mine.name).filter((n) => n !== role.name);
    next[next.indexOf(mine)] = { ...role, color: mine.color, aka, skill: role.name === mine.name ? mine.skill : undefined };
    if (active === mine.name) nowActive = role.name;
    Object.assign(labels, await relabel(mine.name, role.name));
  }
  for (const role of added) {
    const skill = next.some((r) => r.skill === role.skill) ? undefined : role.skill;
    next.push({ ...role, color: COLORS.includes(role.color) ? role.color : nextColor(next), skill });
  }

  const typed = unsaved(); // keep what you are still writing in the form
  if (!await save({ roles: withCommands(next), active: nowActive, ...labels })) return;
  if (typed) redraw();
  else edit((saved() || roles.find((r) => r.name === active) || roles[0]).name);
  status([
    added.length && `Added ${added.length}.`,
    replace && `Replaced ${changed.length}.`,
    changed.length && !replace && `Left as they were: ${names}.`,
    shortened && `Text over ${MAX} characters was cut short.`,
  ].filter(Boolean).join(' '));
};

window.onbeforeunload = (e) => { if (unsaved()) e.preventDefault(); };

store.get(null).then((all) => {
  roles = withCommands(all.roles || []);
  active = all.active || null;
  $('fade').checked = all.fade === true;
  edit(active || roles[0]?.name);
  document.querySelector('main').inert = false; // nothing can be typed or saved before your roles are here
});

// Keep up with changes made elsewhere while this page is open
chrome.storage.onChanged.addListener((changes) => {
  if (changes.active) active = changes.active.newValue || null;
  if (changes.fade) $('fade').checked = changes.fade.newValue === true;
  if (!changes.roles) return;
  const typed = unsaved();
  roles = withCommands(changes.roles.newValue || []);
  const now = saved();
  if (typed || !editing || (now && sameText(now, editing))) redraw();
  else edit((now || roles[0])?.name); // you hadn't typed anything, so show the newer version
});
