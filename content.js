/*
 * Sakari Bulk Archive
 * Click a contact picture in the Sakari Hub inbox list to select that conversation.
 * Use the "Select all" box to select every loaded conversation, then "Archive All".
 *
 * Archiving drives Sakari's own UI for each conversation (open it, menu,
 * "Archive Conversation", "Confirm"), so it uses the signed-in user's normal
 * permissions and never touches the group dropdown or the filter button.
 */
(function () {
  'use strict';
  if (window.__sakariBulkArchive) return;

  var ORANGE = '#F97316';
  var ORANGE_DARK = '#EA580C';

  var state = {
    selected: new Set(),   // conversation ids
    lastIndex: null,       // for shift-click ranges
    running: false,
    stopRequested: false,
    dryRun: false          // debug: walk the whole flow but click Cancel instead of Confirm
  };

  /* ---------- styles ---------- */

  var css = [
    '.sba-toolbar{display:flex;align-items:center;gap:8px;min-height:38px;padding:0 12px;',
    '  border-bottom:1px solid rgba(0,0,0,.08);font:inherit;font-size:13px;color:inherit;box-sizing:border-box;flex:0 0 auto;}',
    '.sba-toolbar label{display:flex;align-items:center;gap:8px;cursor:pointer;user-select:none;}',
    '.sba-toolbar input.sba-all{-webkit-appearance:none;appearance:none;width:16px;height:16px;margin:0;flex:0 0 auto;cursor:pointer;',
    '  border:1.5px solid #9CA3AF;border-radius:4px;background:#fff;display:inline-grid;place-content:center;box-sizing:border-box;}',
    '.sba-toolbar input.sba-all:hover{border-color:' + ORANGE + ';}',
    '.sba-toolbar input.sba-all:checked,.sba-toolbar input.sba-all:indeterminate{background:' + ORANGE + ';border-color:' + ORANGE + ';}',
    '.sba-toolbar input.sba-all:checked::before{content:"";width:4px;height:8px;border:solid #fff;border-width:0 2px 2px 0;',
    '  transform:translateY(-1px) rotate(45deg);}',
    '.sba-toolbar input.sba-all:indeterminate::before{content:"";width:8px;height:2px;background:#fff;border-radius:1px;}',
    '.sba-toolbar input.sba-all:disabled{opacity:.5;cursor:default;}',
    '.sba-toolbar input.sba-all:focus-visible{outline:2px solid ' + ORANGE_DARK + ';outline-offset:2px;}',
    '.sba-count{opacity:.75;}',
    '.sba-clear{background:none;border:0;padding:0;font:inherit;font-size:12px;color:' + ORANGE_DARK + ';cursor:pointer;text-decoration:underline;}',
    '.sba-archive{margin-left:auto;background:' + ORANGE + ';color:#fff;border:0;border-radius:6px;padding:6px 12px;',
    '  font:inherit;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap;box-shadow:0 1px 2px rgba(0,0,0,.15);}',
    '.sba-archive:hover{background:' + ORANGE_DARK + ';}',
    '.sba-archive:focus-visible{outline:2px solid ' + ORANGE_DARK + ';outline-offset:2px;}',
    '.sba-archive[hidden],.sba-clear[hidden]{display:none;}',
    '.sba-archive.sba-running{background:#6B7280;}',
    '.sba-pick .MuiAvatar-root{cursor:pointer;position:relative;transition:box-shadow .12s ease;}',
    '.sba-pick:hover .MuiAvatar-root{box-shadow:0 0 0 2px ' + ORANGE + ';}',
    'li.sba-selected > [role=button]{outline:2px solid ' + ORANGE + ';outline-offset:-2px;border-radius:8px;',
    '  background-color:rgba(249,115,22,.08) !important;}',
    'li.sba-selected .sba-pick .MuiAvatar-root{background:' + ORANGE + ' !important;color:#fff !important;}',
    'li.sba-selected .sba-pick .MuiAvatar-root > *{opacity:0;}',
    'li.sba-selected .sba-pick .MuiAvatar-root::after{content:"";position:absolute;left:50%;top:45%;width:7px;height:13px;',
    '  border:solid #fff;border-width:0 2.5px 2.5px 0;transform:translate(-50%,-50%) rotate(45deg);}',
    'li.sba-working > [role=button]{opacity:.55;}',
    '.sba-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;background:#111827;color:#fff;',
    '  padding:10px 16px;border-radius:8px;font:13px/1.4 Inter,-apple-system,"Segoe UI",Roboto,sans-serif;',
    '  box-shadow:0 6px 20px rgba(0,0,0,.25);max-width:80vw;}'
  ].join('\n');

  function injectStyle() {
    if (document.getElementById('sba-style')) return;
    var s = document.createElement('style');
    s.id = 'sba-style';
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }

  /* ---------- DOM helpers ---------- */

  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  async function waitFor(fn, ms) {
    var t = Date.now();
    while (Date.now() - t < ms) {
      var v = fn();
      if (v) return v;
      await sleep(80);
    }
    return null;
  }

  function listRoot() { return document.querySelector('ul .infinite-scroll-component'); }
  function listUl() { var r = listRoot(); return r ? r.closest('ul') : null; }
  function rows() {
    var r = listRoot();
    return r ? Array.prototype.slice.call(r.querySelectorAll(':scope > li')) : [];
  }

  function nameOf(li) {
    var p = li.querySelector('p');
    return p ? p.textContent.trim() : '';
  }

  // The list rows are React components keyed "conversation-<id>"; read that id
  // from React's fiber so selection survives re-renders and duplicate names.
  function convIdOf(li) {
    var key = Object.keys(li).find(function (k) { return k.indexOf('__reactFiber') === 0; });
    var f = key ? li[key] : null;
    for (var i = 0; f && i < 15; i++, f = f.return) {
      if (f.key && String(f.key).indexOf('conversation-') === 0) return String(f.key).slice(13);
      var c = f.memoizedProps && f.memoizedProps.conversation;
      if (c && c.id) return String(c.id);
    }
    return null;
  }

  function idOf(li) {
    return convIdOf(li) || ('name:' + nameOf(li));
  }

  function findRow(id) {
    var r = rows();
    for (var i = 0; i < r.length; i++) if (idOf(r[i]) === id) return r[i];
    return null;
  }

  function decoratorOf(li) { return li.querySelector('.MuiListItemDecorator-root'); }

  // Header name of the open conversation (outside the list).
  function headerName() {
    var ps = Array.prototype.slice.call(document.querySelectorAll('p.MuiTypography-body-md')).filter(function (p) {
      return !p.closest('li') && !p.closest('[class*="_root_"]');
    });
    return ps.length ? ps[0].textContent.trim() : '';
  }

  // The "⋮" conversation menu button in the open conversation's header.
  // Explicitly ignores anything inside the inbox list column (that's where the
  // filter button lives) and only matches the ellipsis-vertical icon.
  function conversationMenuButton() {
    var col = listUl() ? listUl().parentElement : null;
    var btns = Array.prototype.slice.call(document.querySelectorAll('button[aria-haspopup="menu"]')).filter(function (b) {
      var svg = b.querySelector('svg');
      if (!svg || svg.getAttribute('data-icon') !== 'ellipsis-vertical') return false;
      if (col && col.contains(b)) return false;
      var r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    return btns.length ? btns[btns.length - 1] : null;
  }

  function menuItem(text) {
    var re = new RegExp('^\\s*' + text + '\\s*$', 'i');
    return Array.prototype.slice.call(document.querySelectorAll('[role="menuitem"]')).find(function (m) {
      return re.test(m.textContent || '');
    }) || null;
  }

  function dialogButton(text) {
    var dlg = Array.prototype.slice.call(document.querySelectorAll('.MuiModalDialog-root,[role="dialog"]')).find(function (d) {
      return /archive conversation/i.test(d.textContent || '');
    });
    if (!dlg) return null;
    return Array.prototype.slice.call(dlg.querySelectorAll('button')).find(function (b) {
      return (b.textContent || '').trim().toLowerCase() === text.toLowerCase();
    }) || null;
  }

  async function dismissPopups() {
    var cancel = dialogButton('Cancel');
    if (cancel) { cancel.click(); await sleep(250); }
    if (document.querySelector('[role="menu"]')) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.body.click();
      await sleep(250);
    }
  }

  /* ---------- toolbar ---------- */

  var toolbar, allBox, countEl, clearBtn, archiveBtn;

  function buildToolbar() {
    toolbar = document.createElement('div');
    toolbar.className = 'sba-toolbar';
    toolbar.setAttribute('data-sba', '1');

    var label = document.createElement('label');
    label.title = 'Select every conversation loaded in the list';
    allBox = document.createElement('input');
    allBox.type = 'checkbox';
    allBox.className = 'sba-all';
    allBox.setAttribute('aria-label', 'Select all conversations');
    countEl = document.createElement('span');
    countEl.className = 'sba-count';
    label.appendChild(allBox);
    label.appendChild(countEl);

    clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'sba-clear';
    clearBtn.textContent = 'Clear';

    archiveBtn = document.createElement('button');
    archiveBtn.type = 'button';
    archiveBtn.className = 'sba-archive';
    archiveBtn.textContent = 'Archive All';

    toolbar.appendChild(label);
    toolbar.appendChild(clearBtn);
    toolbar.appendChild(archiveBtn);

    allBox.addEventListener('change', function () {
      if (state.running) { render(); return; }
      if (allBox.checked) rows().forEach(function (li) { state.selected.add(idOf(li)); });
      else state.selected.clear();
      state.lastIndex = null;
      render();
    });
    clearBtn.addEventListener('click', function () {
      if (state.running) return;
      state.selected.clear();
      state.lastIndex = null;
      render();
    });
    archiveBtn.addEventListener('click', function () {
      if (state.running) { state.stopRequested = true; archiveBtn.textContent = 'Stopping…'; return; }
      startArchive();
    });
  }

  function ensureToolbar() {
    var ul = listUl();
    if (!ul) return false;
    if (!toolbar) buildToolbar();
    if (toolbar.parentElement !== ul.parentElement || toolbar.nextElementSibling !== ul) {
      ul.parentElement.insertBefore(toolbar, ul);
    }
    return true;
  }

  /* ---------- render ---------- */

  function render() {
    if (!ensureToolbar()) return;
    var r = rows();
    var visibleSelected = 0;
    r.forEach(function (li) {
      var dec = decoratorOf(li);
      if (dec && !dec.classList.contains('sba-pick')) {
        dec.classList.add('sba-pick');
        dec.title = 'Click to select';
      }
      var on = state.selected.has(idOf(li));
      if (on) visibleSelected++;
      if (li.classList.contains('sba-selected') !== on) li.classList.toggle('sba-selected', on);
    });

    var n = state.selected.size;
    allBox.checked = r.length > 0 && visibleSelected === r.length;
    allBox.indeterminate = visibleSelected > 0 && visibleSelected < r.length;
    allBox.disabled = state.running || r.length === 0;

    if (!state.running) {
      setText(countEl, n ? n + ' selected' : 'Select all');
      clearBtn.hidden = n === 0;
      archiveBtn.hidden = n === 0;
      archiveBtn.classList.remove('sba-running');
      setText(archiveBtn, 'Archive All');
    }
  }

  function setText(el, t) { if (el.textContent !== t) el.textContent = t; }

  var renderQueued = false;
  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(function () { renderQueued = false; render(); });
  }

  /* ---------- selection by clicking the picture ---------- */

  window.addEventListener('click', function (e) {
    if (!e.isTrusted) return; // let our own programmatic clicks through
    var t = e.target;
    if (!t || !t.closest) return;
    var dec = t.closest('.MuiListItemDecorator-root');
    if (!dec) return;
    var li = dec.closest('li');
    var root = listRoot();
    if (!li || !root || li.parentElement !== root) return;

    // Stop Sakari from opening the conversation; this click only selects.
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (state.running) return;

    var r = rows();
    var idx = r.indexOf(li);
    var id = idOf(li);
    var turnOn = !state.selected.has(id);

    if (e.shiftKey && state.lastIndex !== null && state.lastIndex < r.length) {
      var a = Math.min(state.lastIndex, idx), b = Math.max(state.lastIndex, idx);
      for (var i = a; i <= b; i++) {
        var rid = idOf(r[i]);
        if (turnOn) state.selected.add(rid); else state.selected.delete(rid);
      }
    } else {
      if (turnOn) state.selected.add(id); else state.selected.delete(id);
    }
    state.lastIndex = idx;
    render();
  }, true);

  // Keyboard: Escape clears the selection (when no Sakari dialog/menu is open).
  window.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || state.running || !state.selected.size) return;
    if (document.querySelector('[role="menu"],.MuiModalDialog-root')) return;
    // Don't steal Escape from the search box or the message composer.
    var el = e.target;
    var typing = el && (el.isContentEditable || el.tagName === 'TEXTAREA' ||
      (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit)$/i.test(el.type)));
    if (typing) return;
    state.selected.clear();
    state.lastIndex = null;
    render();
  }, true);

  /* ---------- archiving ---------- */

  async function archiveOne(id) {
    var li = findRow(id);
    if (!li) throw new Error('not in the loaded list');
    li.classList.add('sba-working');

    var isRealId = id.indexOf('name:') !== 0;
    var name = nameOf(li);
    var isOpen = function () {
      if (isRealId) return location.pathname.indexOf(id) !== -1;
      return headerName() === name;
    };

    if (!isOpen()) {
      var btn = li.querySelector('[role="button"]');
      if (!btn) throw new Error('row not clickable');
      btn.click();
    }
    var ready = await waitFor(function () {
      return isOpen() && conversationMenuButton() && !document.querySelector('.MuiSkeleton-root');
    }, 8000);
    if (!ready) throw new Error('conversation did not open');

    // Re-check right before acting so we never archive the wrong conversation.
    if (!isOpen()) throw new Error('a different conversation is open');

    conversationMenuButton().click();
    var item = await waitFor(function () { return menuItem('Archive Conversation'); }, 4000);
    if (!item) throw new Error('"Archive Conversation" menu item not found');
    item.click();

    var confirmBtn = await waitFor(function () { return dialogButton('Confirm'); }, 4000);
    if (!confirmBtn) throw new Error('confirm dialog not found');

    if (state.dryRun) {
      var cancel = dialogButton('Cancel');
      if (cancel) cancel.click();
      await waitFor(function () { return !dialogButton('Cancel'); }, 3000);
      li.classList.remove('sba-working');
      return 'dry-run';
    }

    confirmBtn.click();
    var gone = await waitFor(function () { return !findRow(id); }, 10000);
    if (!gone) throw new Error('still in the list after confirming');
    await sleep(150);
    return 'archived';
  }

  async function startArchive() {
    // Archive in list order; anything selected but no longer in the list is reported.
    var order = rows().map(idOf).filter(function (id) { return state.selected.has(id); });
    var missing = Array.from(state.selected).filter(function (id) { return order.indexOf(id) === -1; });
    var total = order.length;
    if (!total) {
      toast('None of the selected conversations are in the list right now.');
      state.selected.clear();
      render();
      return;
    }
    var msg = 'Archive ' + total + ' conversation' + (total === 1 ? '' : 's') + '?';
    if (state.dryRun) msg += '\n\n(Dry run: nothing will actually be archived.)';
    if (!window.confirm(msg)) return;

    state.running = true;
    state.stopRequested = false;
    archiveBtn.classList.add('sba-running');
    clearBtn.hidden = true;
    allBox.disabled = true;

    var done = 0, failed = [];
    for (var i = 0; i < order.length; i++) {
      if (state.stopRequested) break;
      var id = order[i];
      setText(countEl, 'Archiving ' + (i + 1) + ' of ' + total + '…');
      setText(archiveBtn, 'Stop');
      try {
        await archiveOne(id);
        done++;
        if (!state.dryRun) state.selected.delete(id);
      } catch (err) {
        var li = findRow(id);
        if (li) li.classList.remove('sba-working');
        failed.push((li ? nameOf(li) : id) + ' (' + err.message + ')');
        await dismissPopups();
      }
    }

    missing.forEach(function (id) { state.selected.delete(id); });
    state.running = false;
    state.stopRequested = false;
    state.lastIndex = null;
    render();

    var verb = state.dryRun ? 'Dry run walked through' : 'Archived';
    var text = verb + ' ' + done + ' of ' + total + '.';
    if (i < order.length) text += ' Stopped early.';
    if (failed.length) text += ' Could not archive: ' + failed.join('; ') + '. They are still selected.';
    toast(text, failed.length ? 12000 : 5000);
    if (failed.length) console.warn('[Sakari Bulk Archive] failures:', failed);
  }

  /* ---------- toast ---------- */

  var toastTimer;
  function toast(text, ms) {
    var el = document.querySelector('.sba-toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'sba-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.remove(); }, ms || 5000);
  }

  /* ---------- boot ---------- */

  injectStyle();
  var observer = new MutationObserver(function (muts) {
    for (var i = 0; i < muts.length; i++) {
      var t = muts[i].target;
      if (toolbar && (t === toolbar || toolbar.contains(t))) continue;
      queueRender();
      return;
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  render();

  // Small debug handle (e.g. __sakariBulkArchive.dryRun = true in the console).
  window.__sakariBulkArchive = {
    get dryRun() { return state.dryRun; },
    set dryRun(v) { state.dryRun = !!v; },
    selected: function () { return Array.from(state.selected); },
    render: render
  };
})();
