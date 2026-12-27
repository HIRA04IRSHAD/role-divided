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
  let fade = true;
  let chatRoles = {}; // "chat:claude:<id>" -> role name
  const active = () => roles.find((r) => r.name === activeName) || null;
  // Old chats still carry the name a role had before it was renamed
  const currentName = (name) => (roles.some((r) => r.name === name) ? name : roles.find((r) => r.aka?.includes(name))?.name || name);

  function load(all) {
    roles = all.roles || [];
    activeName = all.active || null;
    fade = all.fade !== false;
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

  // The latest note in the transcript says which role the chat is in. That works even if
  // the chat was started on another device.
  const firstSeenIn = new WeakMap(); // guards against the old chat lingering during navigation
  function roleOnPage() {
    if (!document.body) return null;
    const key = chatKey();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let found = null;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const match = node.data.includes(NOTE_START) && [...node.data.matchAll(NOTE_IN_CHAT)].pop();
      if (!match || node.parentElement?.closest('nav, a, script, style, textarea, [contenteditable="true"]') || !shown(node.parentElement)) continue;
      let seen = firstSeenIn.get(node);
      if (!seen?.key || seen.text !== node.data) firstSeenIn.set(node, seen = { key, text: node.data });
      if (seen.key !== key) continue;
      found = match[1];
    }
    return found && currentName(found);
  }
  const chatRole = () => roleOnPage() || chatRoles[chatKey()] || null;

  // ---------- Editing the draft ----------
  // Works for plain boxes and rich editors alike. Positions count characters of the draft's text.
  const isPlain = (el) => el.value !== undefined;
  const textOf = (el) => (isPlain(el) ? el.value : el.textContent) || '';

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

  function pointAt(el, position, nextLine) {
    if (!position) return [el.firstElementChild || el, 0];
    if (position >= textOf(el).length) return [el, el.childNodes.length];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let left = position;
    while (walker.nextNode()) {
      const { length } = walker.currentNode;
      if (left < length || (left === length && !nextLine)) return [walker.currentNode, left];
      left -= length;
    }
  }

  function select(el, from, to, nextLine) {
    if (isPlain(el)) el.setSelectionRange(from, to);
    else getSelection().setBaseAndExtent(...pointAt(el, from, nextLine), ...pointAt(el, to, nextLine));
  }

  function charsAfterCursor(el) {
    if (isPlain(el)) return el.value.length - el.selectionEnd;
    const { focusNode, focusOffset } = getSelection();
    if (!el.contains(focusNode)) return 0;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.setStart(focusNode, focusOffset);
    return range.toString().length;
  }

  function charsSelected(el) {
    if (isPlain(el)) return el.selectionEnd - el.selectionStart;
    const sel = getSelection();
    return el.contains(sel.focusNode) ? sel.getRangeAt(0).toString().length : 0;
  }

  // Swaps the note at the front of the draft and leaves your cursor where it was in your text
  let replacing = false; // some editors take a moment to show a change
  function replaceNote(el, from, to, note) {
    replacing = true;
    const after = charsAfterCursor(el);
    const nextLine = !isPlain(el) && getSelection().focusOffset === 0;
    const restore = () => {
      const cursor = textOf(el).length - after;
      if (charsAfterCursor(el) !== after) select(el, cursor, cursor, nextLine);
    };
    el.focus({ preventScroll: true });
    select(el, from, to);
    type(el, note);
    restore();
    setTimeout(() => { restore(); replacing = false; });
  }

  // ---------- Adding the note ----------
  // The note goes into the box as you start typing, so you can read, change or delete it before
  // you send. This extension never sends anything and never touches Enter or the Send button.
  let settled = null; // address whose draft has had its note or needs none; left alone from then on
  let remindNext = false;
  let composing = false; // an input method (Hindi, Japanese and so on) is still building a word

  // Just after opening a chat its messages may still be loading, so its role isn't known yet
  const stillLoading = () => address() && Date.now() - arrived < 2000 && chatKey() && !chatRole();

  function added(el) {
    remindNext = false;
    setTimeout(() => { // some editors take the text and then drop it again
      const text = textOf(el);
      if (!blank(text) && !NOTE_IN_DRAFT.test(text)) toast("Couldn't add your role note here, so this message will go without it.");
    }, 300);
  }

  // The usual way in: the first key you press in an empty box
  function beforeFirstKey(e) {
    composing = e.isComposing;
    const el = messageBox();
    const shortcut = (e.ctrlKey || e.metaKey) && !e.getModifierState('AltGraph');
    if (!el?.contains(e.target) || e.key.length !== 1 || shortcut) return;
    const text = textOf(el);
    const empty = blank(text);
    if (empty || charsSelected(el) === text.length) settled = null; // a new draft, or typing over the whole old one
    if (!empty || e.keyCode === 229 || ' /@'.includes(e.key) || stillLoading()) return;
    const role = active();
    const chat = chatRole();
    if (!role) return;
    settled = address();
    if (chat === role.name && !remindNext) return;
    type(el, buildNote(role, chat));
    added(el);
  }

  // Every other way: pasted, dictated or restored text, input methods, and switching roles with a
  // draft open. Also takes the note out again once your own text is gone.
  function checkDraft(roleChanged) {
    const el = messageBox();
    if (!el || composing || replacing || (!roleChanged && !el.contains(document.activeElement))) return;
    const text = textOf(el);
    const found = text.match(NOTE_IN_DRAFT);
    const note = found ? found[0] : '';
    const own = text.replace(note, '');
    const role = active();
    const wrongRole = found && currentName(found[1]) !== role?.name;
    if (roleChanged || wrongRole || blank(own)) settled = null;
    if (settled === address() || /^\s*(\/|@\S*$)/.test(own) || stillLoading()) return; // a / command or an @ menu
    const chat = role && chatRole();
    const wanted = role && !blank(own) && (chat !== role.name || remindNext || (found && !wrongRole));
    if (!blank(own)) settled = address();
    if (wanted && found && !wrongRole && !roleChanged) return; // it may have your own changes in it
    const next = wanted ? buildNote(role, chat) : '';
    if (next === note) return;
    replaceNote(el, found ? found.index : 0, found ? found.index + note.length : 0, next);
    if (next) added(el);
  }

  let pending = 0;
  function checkSoon(e) {
    if (e.type.startsWith('composition')) composing = e.type === 'compositionstart';
    if (typing) return;
    clearTimeout(pending);
    pending = setTimeout(checkDraft, 30);
  }
  const running = new AbortController();
  const whileRunning = { capture: true, signal: running.signal };
  window.addEventListener('keydown', beforeFirstKey, whileRunning);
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
  const switchTo = (name) => { chrome.storage.local.set({ active: name }); closeMenu(); };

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
      checkDraft(true);
    }));
    actions.push(button('Edit roles', () => { chrome.runtime.sendMessage('edit-roles'); closeMenu(); }));
    menu.replaceChildren(list, document.createElement('hr'), ...actions);
    card.hidden = true;
    menu.hidden = false;
    pill.setAttribute('aria-expanded', 'true');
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
    card.querySelector('p').textContent = text;
    card.querySelector('div').replaceChildren();
    card.dataset.state = '';
    card.hidden = false;
    toastUntil = Date.now() + 6000;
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

  // Beside the message box if there is room, else just above it, so it never covers your text
  function place(box) {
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

  let lastSighting = '';
  function tick(roleChanged) {
    if (!document.body || (document.hidden && !roleChanged)) return;
    if (!host.isConnected) document.body.append(host);
    if (!pageStyle.isConnected) document.head.append(pageStyle);
    address();
    const role = active();
    pill.querySelector('.name').textContent = role ? role.name : roles.length ? 'No role' : 'Add a role';
    pill.querySelector('.dot').style.background = role ? role.color : '';

    const key = chatKey();
    const onPage = roleOnPage();
    const sighting = key && onPage ? `${key}|${onPage}` : '';
    if (sighting && sighting === lastSighting && chatRoles[key] !== onPage) { // seen twice, so not a page on its way out
      chatRoles[key] = onPage;
      chrome.storage.local.set({ [key]: onPage });
    }
    lastSighting = sighting;
    showSwitch(onPage || chatRoles[key] || null);
    fadeOthers();

    const box = messageBox();
    host.hidden = !box;
    if (box && menu.hidden) place(box);
    checkDraft(roleChanged);
  }

  chrome.storage.onChanged.addListener((changes) => chrome.storage.local.get(null).then((all) => {
    load(all);
    tick(Boolean(changes.active || changes.roles));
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
