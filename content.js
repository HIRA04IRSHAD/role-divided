(() => {
  // ---------- Per-site details: fix these first if a site redesign breaks something ----------
  const SITES = {
    'claude.ai': {
      key: 'claude',
      composer: '[data-testid="chat-input"], div.ProseMirror[contenteditable="true"]',
      chatId: /\/chat\/([\w-]{8,})/,
    },
    'chatgpt.com': {
      key: 'chatgpt',
      composer: '#prompt-textarea, #mobile-composer-prompt',
      chatId: /\/c\/([\w-]{8,})/,
    },
    'gemini.google.com': {
      key: 'gemini',
      composer: '.ql-editor[contenteditable="true"]',
      chatId: /\/(?:app|gem\/[^/]+)\/([\w-]{8,})/,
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
  const visible = (el) => el.getClientRects().length > 0;
  const composer = () => [...document.querySelectorAll(site.composer)].find(visible) || null;

  const chatKey = () => {
    const m = location.pathname.match(site.chatId);
    return m ? `chat:${site.key}:${m[1]}` : null;
  };

  // The latest note in the transcript says which role the chat is in. That works even if
  // the chat was started on another device.
  const firstSeenIn = new WeakMap(); // guards against the old chat lingering during navigation
  function roleOnPage() {
    if (!document.body) return null;
    const box = composer();
    const key = chatKey();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let found = null;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const match = node.data.includes(NOTE_START) && [...node.data.matchAll(NOTE_IN_CHAT)].pop();
      if (!match || box?.contains(node) || node.parentElement?.closest('nav, a, script, style, textarea')) continue;
      let seen = firstSeenIn.get(node);
      if (!seen?.key || seen.text !== node.data) firstSeenIn.set(node, seen = { key, text: node.data });
      if (seen.key !== key) continue;
      found = match[1];
    }
    return found && currentName(found);
  }
  const chatRole = () => roleOnPage() || chatRoles[chatKey()] || null;

  // ---------- The draft in the message box ----------
  // Works for plain boxes and rich editors alike. Positions count characters of the draft's text.
  const isPlain = (el) => el.value !== undefined;
  const textOf = (el) => (isPlain(el) ? el.value : el.textContent) || '';

  function pointAt(el, position) {
    if (!position) return [el.firstElementChild || el, 0];
    if (position >= textOf(el).length) return [el, el.childNodes.length];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let left = position;
    while (walker.nextNode()) {
      if (left <= walker.currentNode.length) return [walker.currentNode, left];
      left -= walker.currentNode.length;
    }
  }

  function select(el, from, to) {
    if (isPlain(el)) el.setSelectionRange(from, to);
    else getSelection().setBaseAndExtent(...pointAt(el, from), ...pointAt(el, to));
  }

  function charsAfterCursor(el) {
    if (isPlain(el)) return el.value.length - el.selectionEnd;
    const sel = getSelection();
    if (!el.contains(sel.focusNode)) return 0;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.setStart(sel.focusNode, sel.focusOffset);
    return range.toString().length;
  }

  // Changes the draft the way typing does, so the site notices, and leaves the cursor where it was
  function editDraft(el, from, to, text) {
    const after = charsAfterCursor(el);
    el.focus();
    select(el, from, to);
    document.execCommand(text ? 'insertText' : 'delete', false, text);
    const cursor = textOf(el).length - after;
    select(el, cursor, cursor);
  }

  // ---------- Adding the note ----------
  // The note goes into the box when you start typing, so you can read, change or delete it before
  // you send. This extension never sends anything and does not react to Enter or the Send button.
  let settled = false; // this draft has had its note; leave it alone, even if you deleted the note
  let remindNext = false;
  let composing = false; // an input method (Hindi, Japanese and so on) is still building a word

  function checkDraft() {
    const el = composer();
    const text = el ? textOf(el) : '';
    if (text.trim().length < 2) settled = false; // empty, or the first letter of a new draft
    if (composing || settled || !text.trim()) return;
    if (/^\s*(\/|@\S*$)/.test(text)) return; // a / command, or still choosing from an @ menu
    const role = active();
    const chat = chatRole();
    if (!role || (chat === role.name && !remindNext)) return;
    settled = true;
    remindNext = false;
    if (NOTE_IN_DRAFT.test(text)) return;
    editDraft(el, 0, 0, buildNote(role, chat));
    setTimeout(() => { // some editors take the text and then drop it again
      const left = textOf(el);
      if (left.trim() && !NOTE_IN_DRAFT.test(left)) toast("Couldn't add your role note here, so this message will go without it.");
    }, 300);
  }

  // A role was picked or edited while a draft is open: bring the note in it up to date
  function refreshDraft() {
    const el = composer();
    const note = el && textOf(el).match(NOTE_IN_DRAFT);
    settled = false;
    if (!note) return;
    const role = active();
    const chat = chatRole();
    const reminder = currentName(note[1]) === role?.name; // a note asked for by hand stays
    const wanted = role && (chat !== role.name || reminder) ? buildNote(role, chat) : '';
    if (note[0] !== wanted) editDraft(el, note.index, note.index + note[0].length, wanted);
  }

  const inComposer = (node) => Boolean(composer()?.contains(node));
  document.addEventListener('compositionstart', () => { composing = true; }, true);
  document.addEventListener('compositionend', (e) => { composing = false; if (inComposer(e.target)) setTimeout(checkDraft); }, true);
  document.addEventListener('input', (e) => { if (inComposer(e.target)) setTimeout(checkDraft); }, true);

  // ---------- The role switcher ----------
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { all: initial; position: fixed; right: 16px; bottom: 88px; z-index: 2147483000;
        --bg: #fff; --ink: #1d2126; --soft: #5c6570; --line: #d8dde3; --hover: #f1f3f6; color-scheme: light; }
      @media (prefers-color-scheme: dark) { :host { --bg: #24272c; --ink: #eef0f3; --soft: #a9b1bb; --line: #41464e; --hover: #30343b; color-scheme: dark; } }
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
      .menu [aria-checked=true] { font-weight: 600; background: var(--hover); }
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
      <div class="menu" role="menu" hidden></div>
      <button class="pill" title="Role Divided" aria-haspopup="menu" aria-expanded="false"><span class="dot"></span><span class="name"></span></button>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const pill = $('.pill'), menu = $('.menu'), card = $('.card');

  function button(label, onClick, color) {
    const b = document.createElement('button');
    if (color) {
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
    for (const r of roles) {
      const b = button(r.name, () => switchTo(r.name), r.color);
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(r.name === activeName));
      list.append(b);
    }
    const actions = [];
    if (active()) actions.push(button('Remind the AI on next message', () => {
      remindNext = true;
      settled = false;
      closeMenu();
      toast(`Your ${activeName} note will be added to your next message.`);
      checkDraft();
    }));
    actions.push(button('Edit roles', () => { chrome.runtime.sendMessage('edit-roles'); closeMenu(); }));
    actions.forEach((b) => b.setAttribute('role', 'menuitem'));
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
  window.addEventListener('pointerdown', (e) => { if (!e.composedPath().includes(host)) closeMenu(); }, true);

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

  function tick() {
    if (document.hidden || !document.body) return;
    if (!host.isConnected) document.body.append(host);
    if (!pageStyle.isConnected) document.head.append(pageStyle);
    const role = active();
    pill.querySelector('.name').textContent = role ? role.name : roles.length ? 'Pick a role' : 'Add a role';
    pill.querySelector('.dot').style.background = role ? role.color : '';

    const key = chatKey();
    const onPage = roleOnPage();
    if (key && onPage && chatRoles[key] !== onPage) {
      chatRoles[key] = onPage;
      chrome.storage.local.set({ [key]: onPage });
    }
    showSwitch(onPage || chatRoles[key] || null);
    fadeOthers();
    const box = composer();
    if (box && (inComposer(document.activeElement) || !textOf(box).trim())) checkDraft(); // catches dictated text and sent drafts
  }

  chrome.storage.onChanged.addListener((changes) => chrome.storage.local.get(null).then((all) => {
    load(all);
    if (changes.active || changes.roles) refreshDraft();
    tick();
  }));
  chrome.storage.local.get(null).then((all) => {
    load(all);
    tick();
    const timer = setInterval(() => {
      if (chrome.runtime?.id) return tick();
      // The extension was updated or removed. Stop adding notes; a page reload brings it back.
      clearInterval(timer);
      roles = [];
      host.remove();
      pageStyle.remove();
    }, 1000);
  });
})();
