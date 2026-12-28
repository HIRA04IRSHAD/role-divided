(() => {
  // ---------- Per-site details: fix these first if a site redesign breaks something ----------
  // box: the message box. Pages without one get no role button and no notes.
  // chatId: where a chat's id sits in the address. A new ChatGPT chat starts at a temporary
  //   /c/local-chatgpt:... address, which must not match.
  // skip: pages with a look-alike box that isn't for messages.
  const SITES = {
    'claude.ai': {
      key: 'claude',
      box: '[data-testid="chat-input"]',
      chatId: /\/chat\/([\w-]{8,})(?=\/|$)/,
    },
    'chatgpt.com': {
      key: 'chatgpt',
      box: 'form:is([data-chatgpt-composer], [data-thread-find-composer]) [data-composer-markdown], #prompt-textarea, #mobile-composer-prompt',
      chatId: /\/c\/([\w-]{8,})(?=\/|$)/,
    },
    'gemini.google.com': {
      key: 'gemini',
      box: '[data-test-id="prompt-input"][contenteditable="true"], rich-textarea .ql-editor[contenteditable="true"]',
      chatId: /\/(?:app|gem\/[^/]+)\/([\w-]{8,})(?=\/|$)/,
      skip: /\/gems\//,
    },
  };
  const site = SITES[location.hostname];
  if (!site) return;

  // ---------- Saved data ----------
  let roles = [];
  let activeName = null;
  let fade = false;
  let chatRoles = {}; // "chat:claude:<id>" -> role name
  const isMine = (name) => roles.some((r) => r.name === name);
  const active = () => roles.find((r) => r.name === activeName) || null;
  // Old chats still carry the name a role had before it was renamed
  const currentName = (name) => (isMine(name) ? name : roles.find((r) => r.aka?.includes(name))?.name || name);

  function load(all) {
    roles = all.roles || [];
    activeName = all.active || null;
    fade = all.fade === true;
    chatRoles = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('chat:')).map(([k, v]) => [k, currentName(v)]));
  }

  // ---------- Reading the page ----------
  // The sites keep pages you have left in place, hidden, so everything read here must be showing
  const shown = (el) => Boolean(el?.checkVisibility({ visibilityProperty: true }));
  const messageBox = () => (site.skip?.test(location.pathname) ? null : [...document.querySelectorAll(site.box)].findLast(shown) || null);

  const chatKey = () => {
    const m = location.pathname.match(site.chatId);
    return m ? `chat:${site.key}:${m[1]}` : null;
  };

  let path = '';
  let arrived = 0;
  function address() {
    if (location.pathname !== path) {
      path = location.pathname;
      arrived = Date.now();
    }
    return path;
  }

  // The role notes in the transcript, oldest first, with the time this tab first saw each
  const firstSeen = new WeakMap();
  const meant = new Map(); // a message whose note you had edited -> the role you were in
  function notesOnPage() {
    const notes = [];
    if (!document.body) return notes;
    const key = chatKey();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.data.includes(NOTE_START)) continue;
      const text = node.parentElement.textContent; // the site may have made part of it a link
      const match = text.match(NOTE_IN_CHAT);
      if (!match || node.parentElement.closest('nav, a, script, style, textarea, [contenteditable="true"], [role="dialog"]') || !shown(node.parentElement)) continue;
      const before = firstSeen.get(node)?.text === text ? firstSeen.get(node) : null;
      const seen = { text, key: before?.key || key, at: before?.at || Date.now() };
      firstSeen.set(node, seen);
      if (seen.key === key) notes.push({ role: meant.get(text) || currentName(match[1]), at: seen.at, text }); // else the last chat is still on screen
    }
    return notes;
  }

  // ---------- Which role a chat is in ----------
  // The latest note in the transcript says so, even if the chat was started on another device. It is
  // read when you open a chat and when a note is sent. In between the saved label counts, because the
  // page may be showing an older part of the chat, or a quote of an old note.
  let readChat = ''; // the chat whose role has been read from the page
  let sighting = '';
  let drafted = null; // the note last seen in the message box, and the role it stands for, until it turns up in the chat

  function remember(key, role) {
    if (!key) return;
    readChat = key;
    if (chatRoles[key] === role) return;
    chatRoles[key] = role;
    chrome.storage.local.set({ [key]: role });
  }

  // The message with the note failed, and the site has put it back in the box
  function forget(key) {
    readChat = '';
    delete chatRoles[key];
    if (key) chrome.storage.local.remove(key);
  }

  function latestRole(key) {
    const role = notesOnPage().at(-1)?.role;
    const saved = roles.find((r) => r.name === chatRoles[key]);
    if (saved?.aka?.includes(role)) return null; // an old name of the role it is saved as, even if a new role has that name
    return role && (isMine(role) || !saved) ? role : null;
  }

  function chatRole() {
    const key = chatKey();
    const waiting = NOTE_IN_CHAT.test(textOf(messageBox())); // still in the box, so not sent
    const last = drafted && !waiting && notesOnPage().at(-1);
    const sent = last && last.role === drafted.shown && last.at > drafted.at ? last : null;
    if (sent) {
      const { role } = drafted;
      if (role !== sent.role) meant.set(sent.text, role);
      drafted = null;
      remindNext = false;
      remember(key, role);
      return role;
    }
    return (!key || key !== readChat ? latestRole(key) : null) || chatRoles[key] || null;
  }

  function readRole() {
    const key = chatKey();
    if (!key || key === readChat) return;
    const role = latestRole(key);
    const now = role ? `${key}|${role}` : '';
    if (now && now === sighting) remember(key, role); // seen twice, so it isn't a page on its way out
    else if (!now && Date.now() - arrived > 10000) readChat = key;
    sighting = now;
  }

  // ---------- Editing the draft ----------
  // Works for plain boxes and rich editors alike. Positions count characters of the draft's text.
  const isPlain = (el) => el.value !== undefined;
  const textOf = (el) => el?.value ?? el?.textContent ?? '';
  const blank = (text) => !/[^\s\u200b]/.test(text); // some editors leave an invisible character behind

  let typing = false;
  // Replaces what is selected, the way typing does, so the site's editor takes it in
  function type(el, text) {
    typing = true;
    // Lexical editors, such as Gemini's newer one, make the change themselves when told about it
    const change = { inputType: text ? 'insertReplacementText' : 'deleteContentBackward', data: text || null, bubbles: true, cancelable: true };
    const handled = el.matches('[data-lexical-editor]') && !el.dispatchEvent(new InputEvent('beforeinput', change));
    if (!handled) document.execCommand(text ? 'insertText' : 'delete', false, text);
    typing = false;
  }

  // Between two lines, a start belongs to the later line and an end to the earlier one
  function pointAt(el, position, isStart) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let left = position;
    while (walker.nextNode()) {
      const { length } = walker.currentNode;
      if (left < length || (left === length && !isStart)) return [walker.currentNode, left];
      left -= length;
    }
    return [el, el.childNodes.length];
  }

  function charsBefore(el, node, offset) {
    const range = document.createRange();
    range.setStart(el, 0);
    range.setEnd(node, offset);
    return range.toString().length;
  }

  function charsSelected(el) {
    if (isPlain(el)) return el.selectionEnd - el.selectionStart;
    const sel = getSelection();
    return el.contains(sel.focusNode) ? sel.getRangeAt(0).toString().length : 0;
  }

  // A new note goes in front of your first line that isn't code. Null if there is only code so far.
  function noteLine(el) {
    const lines = [...el.children];
    const isCode = (line) => line.matches('pre, code, :has(pre), .ql-code-block-container');
    return lines.find((line) => !isCode(line) && !blank(line.textContent)) || (lines.some(isCode) ? null : lines[0] || el);
  }

  // Remembers the cursor or selection, to put it back after the characters from `from` to `to` have been
  // replaced by `length` others. That happens in `spot`, so places outside it don't move.
  function holdSelection(el, spot, from, to, length) {
    const moved = (p) => (p >= to ? p + length - (to - from) : Math.min(p, from));
    if (isPlain(el)) {
      const { selectionStart, selectionEnd } = el;
      return () => el.setSelectionRange(moved(selectionStart), moved(selectionEnd));
    }
    const sel = getSelection();
    const range = document.createRange();
    range.selectNodeContents(spot);
    const hold = (node, offset) => {
      if (!el.contains(node)) return () => [el, el.childNodes.length];
      const position = charsBefore(el, node, offset);
      const side = range.comparePoint(node, offset);
      const stays = side > 0 || (side < 0 && !node.contains(spot));
      return () => (stays && node.isConnected ? [node, offset] : pointAt(el, moved(position)));
    };
    const anchor = hold(sel.anchorNode, sel.anchorOffset);
    const focus = hold(sel.focusNode, sel.focusOffset);
    return () => sel.setBaseAndExtent(...anchor(), ...focus());
  }

  // Swaps the old note in the draft, if any, for a new one, or for nothing.
  // Leaves the focus and your cursor where they were.
  let replacing = false; // some editors take a moment to show a change
  function replaceNote(el, old, note) {
    const plain = isPlain(el);
    let start; // the place on the page where the old note starts, or the new one goes
    if (old && !plain) start = pointAt(el, old.index, true);
    else if (!plain) {
      const line = noteLine(el);
      const words = document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode();
      start = [words?.parentElement.isContentEditable ? words : line, 0];
    }
    const from = old ? old.index : plain ? 0 : charsBefore(el, ...start);
    const to = from + (old ? old[0].length : 0);
    const restore = holdSelection(el, start?.[0], from, to, note.length);
    const expected = textOf(el).length + note.length - (to - from);
    const settle = () => { if (textOf(el).length === expected) restore(); };
    const focused = document.activeElement;
    replacing = true;
    el.focus({ preventScroll: true });
    if (plain) el.setSelectionRange(from, to);
    else getSelection().setBaseAndExtent(...start, ...(old ? pointAt(el, to) : start));
    type(el, note);
    settle();
    setTimeout(() => {
      settle();
      replacing = false;
      if (el.contains(focused)) return;
      el.blur();
      if (focused !== document.body) focused?.focus({ preventScroll: true });
    });
  }

  // ---------- Adding the note ----------
  // The note goes into the box as you start typing, so you can read, change or delete it before
  // you send. This extension never sends anything and never touches Enter or the Send button.
  let settled = null; // address whose draft has had its note or needs none; left alone from then on
  let remindNext = false;
  let composing = false; // an input method (Hindi, Japanese and so on) is still building a word
  let undoing = false; // adding or removing a note in between would keep Undo from getting your text back

  // Just after opening a chat its messages may still be loading, so its role isn't known yet
  const stillLoading = () => address() && Date.now() - arrived < 2000 && chatKey() && !chatRole();

  let lastNote = ''; // as it was put in, to tell whether you have changed it
  function added(el, role, note) {
    lastNote = note;
    notesOnPage(); // so that only a note you send from now on counts as new
    drafted = { shown: role.name, role: role.name, at: Date.now() };
    setTimeout(() => { // some editors take the text and then drop it again
      const text = textOf(el);
      if (!blank(text) && !text.includes(NOTE_START)) toast("Couldn't add your role note here, so this message will go without it.");
    }, 100);
  }

  // An empty box, or everything in it about to be replaced
  function startingOver(target) {
    const el = messageBox();
    if (!el?.contains(target) || !(blank(textOf(el)) || charsSelected(el) === textOf(el).length)) return null;
    settled = null;
    return el;
  }

  // The usual way in: just ahead of the first letter you type in an empty box
  function beforeKey(e) {
    composing = e.isComposing;
    const command = (e.ctrlKey || e.metaKey) && !e.getModifierState('AltGraph');
    if (!/^(Control|Meta|Shift|Alt)/.test(e.key)) undoing = command && (/^[zy]$/i.test(e.key) || /^Key[ZY]$/.test(e.code));
    if (e.key.length !== 1 || command) return;
    const el = startingOver(e.target);
    if (!el || !blank(textOf(el)) || e.keyCode === 229 || ' /@'.includes(e.key) || stillLoading()) return;
    const role = active();
    const chat = chatRole();
    if (!role || (chat === role.name && !remindNext)) return;
    const note = buildNote(role, chat);
    type(el, note);
    added(el, role, note);
  }

  function beforeInsert(e) {
    undoing = false;
    startingOver(e.target);
  }

  // You are typing in another field, choosing a role, or have selected something to copy
  const busyElsewhere = (el) => !el.contains(document.activeElement)
    && (!menu.hidden || !getSelection().isCollapsed || document.activeElement?.matches('input, textarea, select, iframe, [contenteditable="true"]'));

  // Every other way: pasted, dictated or restored text, input methods, and switching roles with a
  // draft open. Also takes the note out again once your own text is gone.
  function checkDraft(roleChanged) {
    const el = messageBox();
    if (!el) return;
    const text = textOf(el);
    const role = active();
    const inBox = text.match(NOTE_IN_CHAT); // looks the same there as it will in the chat
    if (inBox) {
      const shown = currentName(inBox[1]);
      drafted = { shown, role: isMine(shown) || !role ? shown : role.name, at: Date.now() };
    }
    if (composing || replacing || (!roleChanged && (undoing || busyElsewhere(el)))) return;
    const found = text.match(NOTE_IN_DRAFT);
    if (!found && text.includes(NOTE_START)) { // you cut its end off, so it isn't clear where it stops
      settled = address();
      if (roleChanged) toast('Your draft still has part of a role note. Check it before you send.');
      return;
    }
    const note = found ? found[0] : '';
    const own = text.replace(note, '');
    const name = found && currentName(found[1]);
    // A name that isn't one of your roles is your own edit, so it stays until you change role
    const wrongRole = found && name !== role?.name && (roleChanged || isMine(name));
    const edited = found && !wrongRole && oneLine(note) !== oneLine(lastNote);
    if (roleChanged || wrongRole || blank(own)) settled = null;
    if (settled === address() || /^\s*(\/|@\S*$)/.test(own) || stillLoading()) return; // a / command or an @ menu
    let chat = chatRole();
    if (found && !wrongRole && chat === role?.name && notesOnPage().at(-1)?.role !== chat) {
      forget(chatKey());
      chat = chatRole();
    }
    const wanted = !blank(own) && (edited || (role && (chat !== role.name || remindNext)));
    if (wanted && !found && !isPlain(el) && !noteLine(el)) {
      toast('Your role note will go in front of the first line you write outside the code.');
      return;
    }
    if (!blank(own)) settled = address();
    if (wanted && edited && !roleChanged) return;
    const next = wanted ? buildNote(role, chat) : '';
    if (oneLine(next) === oneLine(note)) return;
    replaceNote(el, found, next);
    if (next) added(el, role, next);
    else drafted = null;
  }

  let editBox = null; // where you are editing an earlier message; what came after it may be gone afterwards
  let pending = 0;
  function checkSoon(e) {
    const box = e.target.closest?.('textarea, [contenteditable="true"]');
    if (e.type === 'input' && box && !messageBox()?.contains(box)) editBox = box;
    if (e.type.startsWith('composition')) composing = e.type === 'compositionstart';
    if (e.inputType?.startsWith('history')) undoing = true;
    if (typing) return;
    clearTimeout(pending);
    pending = setTimeout(checkDraft, 30);
  }
  const running = new AbortController();
  const whileRunning = { capture: true, signal: running.signal };
  window.addEventListener('keydown', beforeKey, whileRunning);
  window.addEventListener('click', (e) => { if (!messageBox()?.contains(e.target)) undoing = false; }, whileRunning); // Send, for one
  for (const name of ['paste', 'drop']) window.addEventListener(name, beforeInsert, whileRunning);
  for (const name of ['keyup', 'beforeinput', 'input', 'paste', 'drop', 'compositionstart', 'compositionend']) window.addEventListener(name, checkSoon, whileRunning);

  // ---------- The role switcher ----------
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { all: initial; position: fixed; right: 16px; bottom: 88px; z-index: 2147483000;
        --bg: #fff; --ink: #1d2126; --soft: #5c6570; --line: #d8dde3; --hover: #f1f3f6; color-scheme: light; }
      @media (prefers-color-scheme: dark) { :host { --bg: #24272c; --ink: #eef0f3; --soft: #a9b1bb; --line: #41464e; --hover: #30343b; color-scheme: dark; } }
      :host([hidden]) { display: none; }
      * { box-sizing: border-box; }
      .wrap { font: 14px/1.4 system-ui, sans-serif; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; color: var(--ink); }
      button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; text-align: left; border-radius: 8px; padding: 8px 10px; }
      button:hover { background: var(--hover); }
      button:focus-visible { outline: 2px solid #2f6fdb; outline-offset: 1px; }
      .pill, .menu, .card { background: var(--bg); border: 1px solid var(--line); box-shadow: 0 3px 14px rgb(0 0 0 / .16); }
      .pill { display: flex; align-items: center; gap: 8px; border-radius: 99px; font-weight: 600; max-width: 200px; }
      .dot { width: 12px; height: 12px; border-radius: 50%; flex: none; background: var(--soft); }
      .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .menu, .card { border-radius: 12px; padding: 6px; width: 250px; }
      .menu button { display: flex; align-items: center; gap: 10px; width: 100%; }
      .menu [aria-pressed=true] { font-weight: 600; background: var(--hover); }
      .roles { max-height: 40vh; overflow: auto; }
      hr { border: 0; border-top: 1px solid var(--line); margin: 6px 0; }
      .card { padding: 12px; overflow-wrap: anywhere; }
      .card p { margin: 0; }
      .card div:not(:empty) { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
      .card div button { font-weight: 600; border: 1px solid var(--line); padding: 6px 10px; }
      .card .name { white-space: normal; }
      [hidden] { display: none !important; }
    </style>
    <div class="wrap">
      <div class="card" role="status" hidden><p></p><div></div></div>
      <div class="menu" hidden></div>
      <button class="pill" title="Role Divided" aria-expanded="false"><span class="dot"></span><span class="name"></span></button>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const pill = $('.pill'), menu = $('.menu'), card = $('.card');

  function button(label, onClick, color) {
    const b = document.createElement('button');
    if (color !== undefined) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = color;
      b.append(dot);
    }
    const text = document.createElement('span');
    text.className = 'name';
    text.textContent = label;
    b.append(text);
    b.addEventListener('click', onClick);
    return b;
  }

  function closeMenu() {
    menu.hidden = true;
    pill.setAttribute('aria-expanded', 'false');
  }
  function switchTo(name) {
    chrome.storage.local.set({ active: name });
    closeMenu();
    messageBox()?.focus({ preventScroll: true });
  }

  function openMenu() {
    const list = document.createElement('div');
    list.className = 'roles';
    for (const r of [...roles, { name: null, color: '' }]) {
      const b = button(r.name || 'No role', () => switchTo(r.name), r.color);
      b.setAttribute('aria-pressed', String(r.name === (active()?.name || null)));
      list.append(b);
    }
    const actions = [];
    if (active()) actions.push(button('Remind the AI on next message', () => {
      remindNext = true;
      closeMenu();
      toast(`Your ${activeName} note will be in your next message.`);
      messageBox()?.focus({ preventScroll: true });
      undoing = false;
      settled = null;
      checkDraft();
    }));
    actions.push(button('Edit roles', () => { chrome.runtime.sendMessage('edit-roles'); closeMenu(); }));
    menu.replaceChildren(list, document.createElement('hr'), ...actions);
    card.hidden = true;
    menu.hidden = false;
    pill.setAttribute('aria-expanded', 'true');
    place();
    menu.querySelector('button').focus();
  }

  pill.addEventListener('click', () => {
    if (!roles.length) chrome.runtime.sendMessage('edit-roles');
    else if (menu.hidden) openMenu();
    else closeMenu();
  });
  root.addEventListener('keydown', (e) => {
    e.stopPropagation(); // keep the site's shortcuts out of the menu
    if (e.key === 'Escape') { closeMenu(); pill.focus(); }
  });
  window.addEventListener('pointerdown', (e) => { if (!e.composedPath().includes(host)) closeMenu(); }, whileRunning);

  let toastUntil = 0;
  function toast(text) {
    toastUntil = Date.now() + 6000;
    if (!card.hidden && card.querySelector('p').textContent === text) return;
    card.querySelector('p').textContent = text;
    card.querySelector('div').replaceChildren();
    card.dataset.state = '';
    card.hidden = false;
    place();
  }

  let dismissed = '';
  function showSwitch(chat) {
    if (Date.now() < toastUntil || !menu.hidden) return;
    const role = active();
    const state = `${chatKey()}|${chat}|${activeName}`;
    if (!role || !chat || chat === role.name || dismissed === state) {
      card.hidden = true;
      card.dataset.state = '';
      return;
    }
    if (card.dataset.state === state && !card.hidden) return;
    card.dataset.state = state;
    card.querySelector('p').textContent = `This chat is in your ${chat} role. If you write here, the AI will be told you switched to ${role.name}.`;
    const buttons = [button(`Keep ${role.name}`, () => { dismissed = state; card.hidden = true; })];
    if (roles.some((r) => r.name === chat)) buttons.unshift(button(`Switch to ${chat}`, () => switchTo(chat)));
    card.querySelector('div').replaceChildren(...buttons);
    card.hidden = false;
  }

  // Beside the message box if there is room, else just above it, so it doesn't cover your text
  function place() {
    const box = messageBox();
    host.hidden = !box;
    if (!box) return;
    const { right, top } = box.getBoundingClientRect();
    const beside = innerWidth - right > host.offsetWidth + 40;
    host.style.bottom = `${beside ? 88 : Math.max(16, Math.min(innerHeight - top + 28, innerHeight - host.offsetHeight - 8))}px`;
  }

  function fadeOthers() {
    for (const link of document.querySelectorAll('a[href]')) {
      const m = link.pathname?.match(site.chatId);
      const chat = m && link.hostname === location.hostname && chatRoles[`chat:${site.key}:${m[1]}`];
      const other = Boolean(fade && activeName && chat && chat !== activeName);
      if (other !== link.hasAttribute('data-role-divided-other')) link.toggleAttribute('data-role-divided-other', other);
    }
  }

  const pageStyle = document.createElement('style');
  pageStyle.textContent = 'a[data-role-divided-other]:not(:hover, :focus-visible) { opacity: .35; }';

  function tick(roleChanged) {
    if (!document.body || (document.hidden && !roleChanged)) return;
    if (!host.isConnected) document.body.append(host);
    if (!pageStyle.isConnected) document.head.append(pageStyle);
    address();
    const role = active();
    pill.querySelector('.name').textContent = role ? role.name : roles.length ? 'No role' : 'Add a role';
    pill.querySelector('.dot').style.background = role ? role.color : '';

    if (editBox && !shown(editBox)) {
      editBox = null;
      readChat = '';
    }
    readRole();
    showSwitch(chatRole());
    if (drafted && Date.now() - drafted.at > 15000) drafted = null; // deleted, or sent without it
    fadeOthers();
    if (menu.hidden) place();
    checkDraft(roleChanged);
  }

  const noteNow = () => active() && buildNote(active());
  chrome.storage.onChanged.addListener(() => chrome.storage.local.get(null).then((all) => {
    const before = noteNow();
    load(all);
    tick(noteNow() !== before);
  }));
  chrome.storage.local.get(null).then((all) => {
    load(all);
    tick();
    const timer = setInterval(() => {
      if (chrome.runtime?.id) return tick();
      // The extension was updated or removed. Leave drafts alone from here on; a page reload brings it back.
      clearInterval(timer);
      clearTimeout(pending);
      running.abort();
      host.remove();
      pageStyle.remove();
    }, 1000);
  });
})();
