(() => {
  // ---------- Per-site details: fix these first if a site redesign breaks something ----------
  const SITES = {
    'claude.ai': {
      key: 'claude',
      composer: '[data-testid="chat-input"], div.ProseMirror[contenteditable="true"]',
      send: 'button[data-testid="send-button"], button[aria-label="Send message" i]',
      chatId: /\/chat\/([\w-]{8,})/,
    },
    'chatgpt.com': {
      key: 'chatgpt',
      composer: '#prompt-textarea, #mobile-composer-prompt',
      send: 'button[data-testid="send-button"], button[data-composer-submit]',
      chatId: /\/c\/([\w-]{8,})/,
    },
    'gemini.google.com': {
      key: 'gemini',
      composer: '.ql-editor[contenteditable="true"]',
      send: 'button.send-button, button[aria-label="Send message" i]',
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
  const textOf = (el) => (el.value !== undefined ? el.value : el.textContent) || '';
  const isStop = (b) => b.classList.contains('stop') || /stop/i.test(b.getAttribute('aria-label') || '');
  const isOff = (b) => b.disabled || b.getAttribute('aria-disabled') === 'true';
  const canSend = () => [...document.querySelectorAll(site.send)].some((b) => visible(b) && !isStop(b) && !isOff(b));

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
      if (!node.data.includes(NOTE_START)) continue;
      if ((box && box.contains(node)) || node.parentElement?.closest('nav, a, script, style, textarea')) continue;
      const match = [...node.data.matchAll(NOTE_RE)].pop();
      if (!match) continue;
      let seen = firstSeenIn.get(node);
      if (!seen?.key || seen.text !== node.data) firstSeenIn.set(node, seen = { key, text: node.data });
      if (seen.key !== key) continue;
      found = match[1];
    }
    return found && currentName(found);
  }
  const chatRole = () => roleOnPage() || chatRoles[chatKey()] || null;

  // ---------- Adding the note when a message is sent ----------
  // The note goes in while your key press or click is still on its way to the site, so your own
  // action is what sends the message. Nothing in this extension ever presses Send.
  let remindNext = false;
  let skipOnce = false; // the note couldn't be added, so the next try goes through without it

  function insertAtStart(el, text) {
    el.focus();
    if (el.setSelectionRange) {
      el.setSelectionRange(0, 0);
      document.execCommand('insertText', false, text);
      el.setSelectionRange(el.value.length, el.value.length);
      return;
    }
    const sel = getSelection();
    sel.collapse(el.firstElementChild || el, 0);
    document.execCommand('insertText', false, text);
    sel.selectAllChildren(el);
    sel.collapseToEnd();
  }

  const hasNote = (el) => textOf(el).includes(NOTE_START);

  function onSend(event, el) {
    const role = active();
    if (!role || hasNote(el)) return;
    const previous = chatRole();
    if (previous === role.name && !remindNext) return;
    if (skipOnce) {
      skipOnce = false;
      return;
    }
    insertAtStart(el, buildNote(role, previous));
    if (hasNote(el)) {
      remindNext = false;
      toastUntil = 0;
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    skipOnce = true;
    toast("Couldn't add your role note, so nothing was sent. Send again to go without it.");
  }

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing) return;
    const el = composer();
    if (!el || !el.contains(e.target)) return;
    // Enter is choosing from a / or @ menu, not sending
    if (el.getAttribute('aria-expanded') === 'true' || el.getAttribute('aria-activedescendant')) return;
    if (!textOf(el).trim() && !canSend()) return;
    onSend(e, el);
  }, true);

  window.addEventListener('click', (e) => {
    const button = e.target.closest?.(site.send);
    if (!button || isStop(button) || isOff(button)) return;
    const el = composer();
    if (el) onSend(e, el);
  }, true);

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
      closeMenu();
      toast(`Your next message will include your ${activeName} note.`);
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
    card.querySelector('p').textContent = `This chat is in your ${chat} role. If you send a message, the AI will be told you switched to ${role.name}.`;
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
  }

  chrome.storage.onChanged.addListener(() => chrome.storage.local.get(null).then((all) => { load(all); tick(); }));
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
