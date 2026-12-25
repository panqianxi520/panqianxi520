/* ==========================================================================
   community.js — 社区帖子列表 / 发帖 / 删除（账号与云端调用复用 auth.js）
   ========================================================================== */
(function () {
  'use strict';

  var api = window.GameWikiAuth;
  var listEl = document.getElementById('postList');
  if (!api || !listEl) return;

  var countEl = document.getElementById('postCount');
  var emptyEl = document.getElementById('postEmpty');
  var newBtn = document.getElementById('newPostBtn');
  var modal = document.getElementById('postModal');
  var form = document.getElementById('postForm');
  var errEl = document.getElementById('postError');
  var counter = document.getElementById('postContentCount');
  var loadSeq = 0;

  var ERR_TEXT = {
    invalid_post_title: '帖子标题请填写 2–60 个字',
    invalid_post_content: '帖子正文请填写 5–2000 个字',
    too_many_posts: '今天发帖有点多，明天再试吧',
    forbidden: '只能删除自己的帖子',
    not_found: '这条帖子已不存在',
    unauthenticated: '登录状态已失效，请重新登录'
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(tag, cls) { var n = document.createElement(tag); if (cls) n.className = cls; return n; }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }
  function firstChar(s) { s = String(s || '').trim(); return s ? s.charAt(0).toUpperCase() : '?'; }
  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function errText(code) { return ERR_TEXT[code] || '操作失败，请稍后再试'; }
  function setErr(msg) {
    if (!errEl) return;
    errEl.textContent = msg || '';
    errEl.hidden = !msg;
  }
  function setBusy(btn, busy, text) {
    if (!btn) return;
    if (busy) {
      if (!btn.getAttribute('data-label')) btn.setAttribute('data-label', btn.textContent);
      btn.disabled = true;
      btn.textContent = text || '请稍候…';
    } else {
      btn.disabled = false;
      btn.textContent = btn.getAttribute('data-label') || btn.textContent;
    }
  }

  /* ---------- 发帖弹窗 ---------- */
  function openPostModal() {
    if (!api.getUser()) {
      api.toast('请先登录后再发帖');
      api.openAuth('login');
      return;
    }
    if (form) form.reset();
    if (counter) counter.textContent = '0 / 2000';
    setErr('');
    closeAllMenus();
    if (modal) {
      modal.hidden = false;
      document.documentElement.classList.add('modal-open');
      var first = modal.querySelector('input:not([type="hidden"]), textarea');
      if (first) setTimeout(function () { try { first.focus(); } catch (e) { /* ignore */ } }, 50);
    }
  }

  function closePostModal() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    if (!document.querySelector('.modal:not([hidden])')) {
      document.documentElement.classList.remove('modal-open');
    }
  }

  document.addEventListener('click', function (e) {
    var closer = e.target.closest ? e.target.closest('[data-modal-close]') : null;
    if (!closer) return;
    var m = closer.closest('.modal');
    if (m && m.id === 'postModal') closePostModal();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modal && !modal.hidden) closePostModal();
  });

  /* ---------- 帖子渲染 ---------- */
  function makeAvatar(item) {
    var wrap = el('span', 'post-avatar');
    wrap.setAttribute('aria-hidden', 'true');
    if (typeof item.author_avatar === 'string' && /^data:image\/(png|jpeg|webp);base64,/i.test(item.author_avatar)) {
      var img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = item.author_avatar;
      img.addEventListener('error', function () {
        img.remove();
        var fb = el('span', 'post-avatar-fallback');
        fb.textContent = firstChar(item.author_name || item.author_username);
        wrap.appendChild(fb);
      });
      wrap.appendChild(img);
    } else {
      var fb0 = el('span', 'post-avatar-fallback');
      fb0.textContent = firstChar(item.author_name || item.author_username);
      wrap.appendChild(fb0);
    }
    return wrap;
  }

  function canDeletePost(item) {
    var u = api.getUser();
    if (!u) return false;
    return u.role === 'admin' || (item.author_username && u.username === item.author_username);
  }

  function renderPosts(items) {
    clear(listEl);
    if (countEl) countEl.textContent = '共 ' + items.length + ' 条帖子';
    if (emptyEl) emptyEl.hidden = items.length !== 0;
    if (!items.length) return;

    var frag = document.createDocumentFragment();
    items.forEach(function (item) {
      var card = el('article', 'post-card');
      card.setAttribute('data-post-id', String(item.id));

      var head = el('div', 'post-head');
      head.appendChild(makeAvatar(item));
      var author = el('div', 'post-author');
      var name = el('strong');
      name.textContent = String(item.author_name || item.author_username || '匿名玩家');
      var meta = el('span');
      meta.textContent = (item.author_username ? '@' + item.author_username + ' · ' : '') + fmtTime(item.created_at);
      author.appendChild(name);
      author.appendChild(meta);
      head.appendChild(author);

      if (canDeletePost(item)) {
        var actions = el('div', 'post-actions');
        var more = el('button', 'post-more');
        more.type = 'button';
        more.textContent = '⋯';
        more.title = '更多操作';
        more.setAttribute('aria-label', '更多操作');
        more.setAttribute('aria-haspopup', 'true');
        more.setAttribute('data-post-more', String(item.id));

        var menu = el('div', 'post-menu');
        menu.hidden = true;
        var del = el('button', 'post-delete');
        del.type = 'button';
        del.textContent = '删除帖子';
        del.setAttribute('data-post-delete', String(item.id));
        menu.appendChild(del);

        actions.appendChild(more);
        actions.appendChild(menu);
        head.appendChild(actions);
      }
      card.appendChild(head);

      var title = el('h3', 'post-title');
      title.textContent = String(item.title || '');
      card.appendChild(title);

      var content = el('p', 'post-content');
      content.textContent = String(item.content || '');
      card.appendChild(content);

      frag.appendChild(card);
    });
    listEl.appendChild(frag);
  }

  function loadPosts() {
    var seq = ++loadSeq;
    return api.rpc('api_list_posts', {}).then(function (res) {
      if (seq !== loadSeq) return;
      if (!Array.isArray(res)) {
        if (countEl) countEl.textContent = '';
        clear(listEl);
        var box = el('div', 'review-empty');
        var p = el('p');
        p.textContent = '读取失败，请刷新页面重试。';
        box.appendChild(p);
        listEl.appendChild(box);
        return;
      }
      renderPosts(res);
    }).catch(function () {
      if (seq !== loadSeq) return;
      if (countEl) countEl.textContent = '';
      clear(listEl);
      var box = el('div', 'review-empty');
      var p = el('p');
      p.textContent = '读取失败，请检查网络后刷新页面。';
      box.appendChild(p);
      listEl.appendChild(box);
    });
  }

  /* ---------- 右上角 ⋯ 菜单与删除 ---------- */
  function resetDeleteBtn(btn) {
    if (!btn) return;
    clearTimeout(btn._resetTimer);
    btn._armed = false;
    btn.classList.remove('is-armed');
    btn.textContent = '删除帖子';
  }

  function closeAllMenus() {
    $$('.post-menu', listEl).forEach(function (m) {
      m.hidden = true;
      resetDeleteBtn($('button[data-post-delete]', m));
    });
  }

  function onListClick(e) {
    var more = e.target.closest ? e.target.closest('button[data-post-more]') : null;
    if (more) {
      var menu = more.parentNode ? more.parentNode.querySelector('.post-menu') : null;
      var wasOpen = menu && !menu.hidden;
      closeAllMenus();
      if (menu && !wasOpen) menu.hidden = false;
      return;
    }

    var del = e.target.closest ? e.target.closest('button[data-post-delete]') : null;
    if (!del || del.disabled) return;
    var id = Number(del.getAttribute('data-post-delete'));
    if (!id) return;

    if (!del._armed) {
      del._armed = true;
      del.classList.add('is-armed');
      del.textContent = '确认删除';
      del._resetTimer = setTimeout(function () {
        if (!del.isConnected) return;
        resetDeleteBtn(del);
      }, 4000);
      return;
    }
    clearTimeout(del._resetTimer);
    del.disabled = true;
    del.textContent = '删除中…';

    api.rpc('api_delete_post', { p_token: api.getToken(), p_id: id }).then(function (res) {
      if (res && res.ok) {
        api.toast('帖子已删除', 'ok');
        closeAllMenus();
        loadPosts();
        return;
      }
      if (res && res.error === 'unauthenticated') {
        api.openAuth('login');
        closeAllMenus();
        return;
      }
      del.disabled = false;
      resetDeleteBtn(del);
      api.toast(errText(res && res.error));
    }).catch(function () {
      del.disabled = false;
      resetDeleteBtn(del);
      api.toast('操作失败，请检查网络后重试');
    });
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('.post-actions')) closeAllMenus();
  });

  /* ---------- 发帖提交 ---------- */
  function onPostSubmit(e) {
    e.preventDefault();
    var title = (form.elements.title.value || '').trim();
    var content = (form.elements.content.value || '').trim();
    if (title.length < 2 || title.length > 60) { setErr('帖子标题请填写 2–60 个字'); form.elements.title.focus(); return; }
    if (content.length < 5 || content.length > 2000) { setErr('帖子正文请填写 5–2000 个字'); form.elements.content.focus(); return; }
    if (!api.getUser()) { closePostModal(); api.openAuth('login'); return; }

    var btn = form.querySelector('button[type="submit"]');
    setErr('');
    setBusy(btn, true, '发布中…');
    api.rpc('api_create_post', {
      p_token: api.getToken(),
      p_title: title,
      p_content: content
    }).then(function (res) {
      if (res && res.ok) {
        closePostModal();
        api.toast('帖子已发布', 'ok');
        loadPosts();
        return;
      }
      if (res && res.error === 'unauthenticated') {
        closePostModal();
        api.openAuth('login');
        return;
      }
      setErr(errText(res && res.error));
    }).catch(function () {
      setErr('提交失败，请检查网络后重试');
    }).then(function () {
      setBusy(btn, false);
    });
  }

  /* ---------- 事件绑定与启动 ---------- */
  if (newBtn) newBtn.addEventListener('click', openPostModal);
  if (form) {
    form.addEventListener('submit', onPostSubmit);
    var contentEl = form.elements.content;
    if (contentEl && counter) {
      contentEl.addEventListener('input', function () {
        counter.textContent = contentEl.value.length + ' / 2000';
      });
    }
  }
  listEl.addEventListener('click', onListClick);

  api.onChange(function (user) {
    if (!user) closePostModal();
    loadPosts();
  });
  loadPosts();
})();
