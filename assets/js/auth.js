/* ==========================================================================
   auth.js — 站点账号系统、投稿与站长审核（基于 WorkBuddy 云服务数据库函数）
   - 所有账号 / 投稿数据都存在云端，所有校验都在数据库函数（SECURITY DEFINER）里
   - 浏览器只持有登录后由服务端签发的随机会话令牌（30 天有效），不接触密码哈希
   - 对外 API：无（IIFE），只在 DOM 上绑定 #authBar、#addSiteCard 及三个弹窗
   ========================================================================== */
(function () {
  'use strict';

  var cfg = window.GAME_WIKI_CLOUD_CONFIG;
  if (!cfg || !document.getElementById('siteGrid')) return;

  var TOKEN_KEY = 'gw_auth_token_v1';
  var SDK_URLS = [
    'assets/vendor/workbuddy-cloud-sdk.global.js',
    'https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js'
  ];

  var CAT_LABEL = {
    general: '综合站',
    mc: '我的世界',
    game: '单游戏专区',
    tool: '工具与整合',
    cn: '中文站',
    adult: '成人向'
  };

  var ERROR_TEXT = {
    invalid_username: '用户名需为 3–20 位字母、数字或下划线',
    username_taken: '这个用户名已经被使用，换一个试试',
    invalid_display_name: '昵称请填写 1–20 个字符',
    invalid_password: '密码长度需在 6–64 位之间',
    invalid_credentials: '用户名或密码不对，请重新输入',
    unauthenticated: '登录状态已失效，请重新登录',
    forbidden: '没有权限执行这个操作',
    invalid_name: '站点名称请控制在 1–30 个字符',
    invalid_url: '网址需为 http:// 或 https:// 开头的正常域名（不能填本页或 IP）',
    invalid_desc: '站点简介请控制在 8–300 个字符',
    invalid_category: '请选择一个有效的分类',
    invalid_tags: '每个标签最多 12 个字符，最多 4 个',
    duplicate_domain: '这个站点已经在列表里，或正在审核中',
    too_many_pending: '你同时待审核的站点最多 10 个，等管理员处理后再提交',
    not_found_or_processed: '这条投稿已被处理或不存在',
    not_found: '这条投稿不存在或已被删除',
    invalid_action: '无效的操作',
    invalid_status: '无效的筛选条件'
  };

  var cloud = null;
  var cloudLoading = null;
  var state = { token: '', user: null, pending: null, reviewStatus: 'pending' };

  /* ---------- 小工具 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(tag, cls) { var n = document.createElement(tag); if (cls) n.className = cls; return n; }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }
  function firstChar(s) { s = String(s || '').trim(); return s ? s.charAt(0).toUpperCase() : '?'; }
  function errText(code, fallback) { return ERROR_TEXT[code] || fallback || '操作失败，请稍后再试'; }
  function cloudFailText(err) {
    if (err && err.cloudError) return '服务暂时不可用，请稍后再试';
    return '云端连接失败，请检查网络后重试';
  }
  function safeUrl(u) {
    try {
      var x = new URL(String(u));
      if (x.protocol === 'http:' || x.protocol === 'https:') return x.href;
    } catch (e) { /* ignore */ }
    return '';
  }
  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ---------- 提示条 ---------- */
  var toastTimer = null;
  var toastHideTimer = null;
  function toast(msg, kind) {
    var t = document.getElementById('toast');
    if (!t) return;
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    t.textContent = msg;
    t.className = 'toast' + (kind ? ' toast-' + kind : '');
    t.hidden = false;
    void t.offsetWidth;
    t.classList.add('is-show');
    toastTimer = setTimeout(function () {
      t.classList.remove('is-show');
      toastHideTimer = setTimeout(function () { t.hidden = true; }, 260);
    }, 2800);
  }

  /* ---------- 弹窗 ---------- */
  var MODAL_IDS = ['authModal', 'submitModal', 'reviewModal'];
  function openModal(id) {
    var m = document.getElementById(id);
    if (!m) return;
    MODAL_IDS.forEach(function (other) { if (other !== id) closeModal(other); });
    m.hidden = false;
    document.documentElement.classList.add('modal-open');
    var first = m.querySelector('input:not([type="hidden"]), select, textarea, button, a');
    if (first && first.tagName !== 'BUTTON') {
      setTimeout(function () { try { first.focus(); } catch (e) { /* ignore */ } }, 60);
    }
  }
  function closeModal(id) {
    var m = document.getElementById(id);
    if (!m || m.hidden) return;
    m.hidden = true;
    var anyOpen = MODAL_IDS.some(function (x) {
      var node = document.getElementById(x);
      return node && !node.hidden;
    });
    if (!anyOpen) document.documentElement.classList.remove('modal-open');
  }

  document.addEventListener('click', function (e) {
    var closer = e.target.closest ? e.target.closest('[data-modal-close]') : null;
    if (!closer) return;
    var modal = closer.closest('.modal');
    if (modal) closeModal(modal.id);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    MODAL_IDS.forEach(function (id) { closeModal(id); });
  });

  /* ---------- 云端 SDK 加载 ---------- */
  function loadScript(src, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (s.parentNode) s.parentNode.removeChild(s);
        reject(new Error('timeout'));
      }, timeoutMs);
      s.src = src;
      s.async = true;
      s.onload = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      s.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error('load failed'));
      };
      document.head.appendChild(s);
    });
  }

  function loadSdk() {
    if (window.WorkBuddyCloud) return Promise.resolve(window.WorkBuddyCloud);
    function attempt(i) {
      if (i >= SDK_URLS.length) return Promise.reject(new Error('SDK unavailable'));
      return loadScript(SDK_URLS[i], i === 0 ? 8000 : 12000).then(function () {
        if (!window.WorkBuddyCloud) throw new Error('SDK missing global');
        return window.WorkBuddyCloud;
      }).catch(function () {
        return attempt(i + 1);
      });
    }
    return attempt(0);
  }

  function initCloud() {
    if (cloud) return Promise.resolve(cloud);
    if (cloudLoading) return cloudLoading;
    cloudLoading = loadSdk().then(function (sdk) {
      if (!sdk || typeof sdk.createWorkBuddyCloud !== 'function') throw new Error('SDK init failed');
      cloud = sdk.createWorkBuddyCloud({
        endpoint: cfg.endpoint,
        oauthRelayBaseUrl: cfg.oauthRelayBaseUrl || '',
        publishableKey: cfg.publishableKey
      });
      document.documentElement.setAttribute('data-cloud-ready', '1');
      return cloud;
    }).catch(function (err) {
      cloudLoading = null;
      document.documentElement.setAttribute('data-cloud-ready', '0');
      throw err;
    });
    return cloudLoading;
  }

  function unwrapRpc(res) {
    res = res || {};
    if (res.error) {
      var err = new Error(res.error.message || 'request failed');
      err.cloudError = res.error;
      throw err;
    }
    return res.data;
  }

  /* ---------- 跨域桥：GitHub Pages 域名不在云服务 Origin 白名单内 ----------
     - 本地开发（localhost / 127.0.0.1）与 WorkBuddy 已发布域名：直接用 SDK 调云数据库
     - 其它来源（qixuesuwangui.dpdns.org）：嵌入部署在 WorkBuddy 域名下的
       cloud-bridge.html，经 postMessage 转发 RPC（iframe 内的 Origin 在白名单里） */
  var bridgeOrigin = '';
  try { bridgeOrigin = new URL(cfg.endpoint).origin; } catch (e) { bridgeOrigin = ''; }
  var bridgeFrame = null;
  var bridgeReady = null;
  var bridgeSeq = 0;
  var bridgePending = {};

  function useBridge() {
    var h = location.hostname;
    if (h === 'localhost' || h === '127.0.0.1' || h === '') return false;
    return location.origin !== bridgeOrigin;
  }

  function ensureBridge() {
    if (bridgeReady) return bridgeReady;
    bridgeReady = new Promise(function (resolve, reject) {
      if (!bridgeOrigin) { reject(new Error('missing endpoint')); return; }
      var iframe = document.createElement('iframe');
      iframe.src = bridgeOrigin + '/cloud-bridge.html' + (cfg.bridgeSharecode ? '?sharecode=' + encodeURIComponent(cfg.bridgeSharecode) : '');
      iframe.title = 'cloud-bridge';
      iframe.setAttribute('aria-hidden', 'true');
      iframe.setAttribute('tabindex', '-1');
      iframe.style.cssText = 'position:absolute;width:0;height:0;border:0;left:-9999px;top:-9999px;';
      document.body.appendChild(iframe);
      bridgeFrame = iframe;

      var timer = setTimeout(function () {
        window.removeEventListener('message', onReady);
        reject(new Error('bridge timeout'));
      }, 15000);

      function onReady(ev) {
        if (!ev.source || ev.source !== iframe.contentWindow) return;
        var d = ev.data;
        if (!d || d.type !== 'gw-bridge-ready') return;
        clearTimeout(timer);
        window.removeEventListener('message', onReady);
        document.documentElement.setAttribute('data-cloud-ready', '1');
        resolve();
      }
      window.addEventListener('message', onReady);
    }).catch(function (err) {
      bridgeReady = null;
      document.documentElement.setAttribute('data-cloud-ready', '0');
      throw err;
    });
    return bridgeReady;
  }

  window.addEventListener('message', function (ev) {
    if (!bridgeFrame || !ev.source || ev.source !== bridgeFrame.contentWindow) return;
    var d = ev.data;
    if (!d || d.type !== 'gw-rpc-result') return;
    var p = bridgePending[d.id];
    if (!p) return;
    delete bridgePending[d.id];
    clearTimeout(p.timer);
    if (d.ok) {
      p.resolve(d.data);
      return;
    }
    var err = new Error((d.error && d.error.message) || 'request failed');
    err.cloudError = d.error || {};
    p.reject(err);
  });

  function callViaBridge(name, args) {
    return ensureBridge().then(function () {
      return new Promise(function (resolve, reject) {
        var id = ++bridgeSeq;
        var timer = setTimeout(function () {
          delete bridgePending[id];
          reject(new Error('bridge timeout'));
        }, 25000);
        bridgePending[id] = { resolve: resolve, reject: reject, timer: timer };
        bridgeFrame.contentWindow.postMessage({ type: 'gw-rpc', id: id, name: name, args: args || {} }, bridgeOrigin);
      });
    });
  }

  function rpc(name, args) {
    args = args || {};
    if (useBridge()) return callViaBridge(name, args);
    return initCloud().then(function (c) {
      return c.database.rpc(name, args);
    }).then(unwrapRpc);
  }

  /* ---------- 本地会话 ---------- */
  function readToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  }
  function writeToken(t) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* ignore */ }
  }

  function applySession(token, user) {
    state.token = token;
    state.user = user;
    writeToken(token);
    updateAuthUI();
  }

  function clearSession() {
    state.token = '';
    state.user = null;
    state.pending = null;
    writeToken('');
    closeModal('reviewModal');
    updateAuthUI();
  }

  function sessionExpired() {
    clearSession();
    toast('登录状态已失效，请重新登录');
    openAuth('login');
  }

  /* ---------- 页头账号区 + “收录更多”卡片 ---------- */
  function updateAuthUI() {
    var bar = document.getElementById('authBar');
    if (bar) {
      clear(bar);
      if (state.user) {
        var chip = el('span', 'auth-user');
        chip.title = state.user.username || '';
        var av = el('span', 'auth-avatar');
        av.setAttribute('aria-hidden', 'true');
        av.textContent = firstChar(state.user.display_name || state.user.username);
        var nm = el('span', 'auth-name');
        nm.textContent = state.user.display_name || state.user.username;
        chip.appendChild(av);
        chip.appendChild(nm);
        bar.appendChild(chip);

        if (state.user.role === 'admin') {
          var rb = el('button', 'auth-btn auth-btn-admin');
          rb.type = 'button';
          rb.setAttribute('data-action', 'review');
          rb.appendChild(document.createTextNode('审核'));
          var badge = el('span', 'auth-badge');
          badge.id = 'reviewBadge';
          badge.hidden = true;
          rb.appendChild(badge);
          bar.appendChild(rb);
        }

        var out = el('button', 'auth-btn auth-btn-ghost');
        out.type = 'button';
        out.setAttribute('data-action', 'logout');
        out.textContent = '退出';
        bar.appendChild(out);
      } else {
        var b = el('button', 'auth-btn');
        b.type = 'button';
        b.setAttribute('data-action', 'login');
        b.textContent = '登录 / 注册';
        bar.appendChild(b);
      }
    }
    updateBadge();
    updateAddCard();
  }

  function updateBadge() {
    var badge = document.getElementById('reviewBadge');
    if (!badge) return;
    var n = state.pending;
    if (typeof n === 'number' && n > 0) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  function updateAddCard() {
    var hint = document.getElementById('addSiteHint');
    if (!hint) return;
    if (!state.user) {
      hint.textContent = '登录后即可提交你常用的 MOD 站点，审核通过后会显示在这里。';
    } else if (state.user.role === 'admin') {
      hint.textContent = '点这里也可以提交站点；提交后在「审核」里点通过即可显示。';
    } else {
      hint.textContent = '点这里提交你常用的 MOD 站点，管理员审核通过后会显示在列表里。';
    }
  }

  /* ---------- 认证弹窗 ---------- */
  function setAuthError(msg) {
    var box = document.getElementById('authError');
    if (!box) return;
    box.textContent = msg || '';
    box.hidden = !msg;
  }

  function rightFormError(id, msg) {
    var box = document.getElementById(id);
    if (!box) return;
    box.textContent = msg || '';
    box.hidden = !msg;
  }

  function setBusy(btn, busy, busyText) {
    if (!btn) return;
    if (busy) {
      if (!btn.getAttribute('data-label')) btn.setAttribute('data-label', btn.textContent);
      btn.disabled = true;
      btn.textContent = busyText || '请稍候…';
    } else {
      btn.disabled = false;
      btn.textContent = btn.getAttribute('data-label') || btn.textContent;
    }
  }

  function setAuthTab(tab) {
    if (tab !== 'register') tab = 'login';
    var loginTab = document.querySelector('[data-auth-tab="login"]');
    var regTab = document.querySelector('[data-auth-tab="register"]');
    var loginForm = document.getElementById('loginForm');
    var regForm = document.getElementById('registerForm');
    var title = document.getElementById('authModalTitle');
    if (loginTab) {
      loginTab.classList.toggle('is-active', tab === 'login');
      loginTab.setAttribute('aria-selected', tab === 'login' ? 'true' : 'false');
    }
    if (regTab) {
      regTab.classList.toggle('is-active', tab === 'register');
      regTab.setAttribute('aria-selected', tab === 'register' ? 'true' : 'false');
    }
    if (loginForm) loginForm.hidden = tab !== 'login';
    if (regForm) regForm.hidden = tab !== 'register';
    if (title) title.textContent = tab === 'register' ? '注册游戏百科账号' : '登录游戏百科';
    setAuthError('');
  }

  function openAuth(tab) {
    setAuthTab(tab || 'login');
    openModal('authModal');
    if (useBridge()) {
      ensureBridge().catch(function () { /* 提交时再提示 */ });
    } else if (!cloud) {
      initCloud().catch(function () { /* 提交时再提示 */ });
    }
  }

  /* ---------- 登录 / 注册 / 退出 ---------- */
  function onLoginSubmit(e) {
    e.preventDefault();
    var form = e.currentTarget;
    var username = (form.elements.username.value || '').trim();
    var password = form.elements.password.value || '';
    if (!username || !password) { setAuthError('请填写用户名和密码'); return; }
    var btn = form.querySelector('button[type="submit"]');
    setAuthError('');
    setBusy(btn, true, '登录中…');
    rpc('api_login', { p_username: username, p_password: password }).then(function (res) {
      if (!res || !res.ok) { setAuthError(errText(res && res.error)); return; }
      applySession(res.token, res.user);
      form.reset();
      closeModal('authModal');
      toast('欢迎回来，' + (res.user.display_name || res.user.username), 'ok');
      if (res.user.role === 'admin') loadPendingCount();
    }).catch(function (err) {
      setAuthError(cloudFailText(err));
    }).then(function () {
      setBusy(btn, false);
    });
  }

  function onRegisterSubmit(e) {
    e.preventDefault();
    var form = e.currentTarget;
    var username = (form.elements.username.value || '').trim();
    var display = (form.elements.displayName.value || '').trim();
    var password = form.elements.password.value || '';
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) { setAuthError('用户名需为 3–20 位字母、数字或下划线'); return; }
    if (display.length < 1 || display.length > 20) { setAuthError('昵称请填写 1–20 个字符'); return; }
    if (password.length < 6 || password.length > 64) { setAuthError('密码长度需在 6–64 位之间'); return; }
    var btn = form.querySelector('button[type="submit"]');
    setAuthError('');
    setBusy(btn, true, '注册中…');
    rpc('api_register', { p_username: username, p_display_name: display, p_password: password }).then(function (res) {
      if (!res || !res.ok) { setAuthError(errText(res && res.error)); return; }
      applySession(res.token, res.user);
      form.reset();
      closeModal('authModal');
      toast('注册成功，已自动登录。点「收录更多」提交第一个站点吧', 'ok');
    }).catch(function (err) {
      setAuthError(cloudFailText(err));
    }).then(function () {
      setBusy(btn, false);
    });
  }

  function doLogout() {
    var t = state.token;
    clearSession();
    toast('已退出登录');
    if (t) {
      rpc('api_logout', { p_token: t }).catch(function () { /* 本地已退出，忽略网络失败 */ });
    }
  }

  /* ---------- 站点列表（已通过审核的社区投稿） ---------- */
  function buildSiteCard(item) {
    if (!item || !item.name) return null;
    var url = safeUrl(item.url);
    if (!url) return null;

    var name = String(item.name);
    var domain = String(item.domain || '');
    var desc = String(item.description || '');
    var cat = String(item.category || 'general');
    var by = String(item.submitted_by || '');
    var tags = Array.isArray(item.tags) ? item.tags.map(String).filter(Boolean).slice(0, 4) : [];

    var card = el('article', 'site-card site-card-user');
    card.setAttribute('data-cats', CAT_LABEL[cat] ? cat : 'general');
    card.setAttribute('data-keywords', [name, domain, CAT_LABEL[cat] || '', '社区收录 审核通过', by].concat(tags).join(' '));

    var head = el('div', 'site-head');
    var logo = el('span', 'site-logo');
    logo.setAttribute('aria-hidden', 'true');
    var img = el('img');
    img.alt = '';
    img.width = 56;
    img.height = 56;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    /* 优先直接取目标网站自己的 favicon.ico；失败再走 favicon.im 取原站图标 */
    var logoSrcs = [
      'https://' + domain + '/favicon.ico',
      'https://favicon.im/' + encodeURIComponent(domain) + '?larger=true'
    ];
    var logoTry = 0;
    img.addEventListener('error', function () {
      logoTry += 1;
      if (logoTry < logoSrcs.length) img.src = logoSrcs[logoTry];
      else logo.classList.add('is-fail');
    });
    img.src = logoSrcs[0];
    var fb = el('span', 'site-logo-fallback');
    fb.textContent = firstChar(name);
    logo.appendChild(img);
    logo.appendChild(fb);

    var titleBox = el('div', 'site-title');
    var h3 = el('h3');
    h3.appendChild(document.createTextNode(name + ' '));
    var alias = el('span', 'site-alias');
    alias.textContent = '社区收录';
    h3.appendChild(alias);
    var urlP = el('p', 'site-url');
    urlP.textContent = domain;
    titleBox.appendChild(h3);
    titleBox.appendChild(urlP);

    var no = el('span', 'site-no');
    no.setAttribute('aria-hidden', 'true');
    no.textContent = '新';

    head.appendChild(logo);
    head.appendChild(titleBox);
    head.appendChild(no);
    card.appendChild(head);

    var descP = el('p', 'site-desc');
    descP.textContent = desc;
    card.appendChild(descP);

    var ul = el('ul', 'site-tags');
    ul.setAttribute('aria-label', '站点特点');
    (tags.length ? tags : ['社区收录']).forEach(function (t) {
      var li = el('li');
      li.textContent = t;
      ul.appendChild(li);
    });
    card.appendChild(ul);

    var foot = el('div', 'site-foot');
    var a = el('a', 'btn');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = '访问站点 ↗';
    var note = el('span', 'site-note');
    note.textContent = (by ? '由 @' + by + ' 提交 · ' : '') + '已通过审核';
    foot.appendChild(a);
    foot.appendChild(note);
    card.appendChild(foot);

    return card;
  }

  function renderApprovedSites(items) {
    var grid = document.getElementById('siteGrid');
    if (!grid) return;
    $$('.site-card-user', grid).forEach(function (n) { n.parentNode.removeChild(n); });
    var addCard = document.getElementById('addSiteCard');
    var frag = document.createDocumentFragment();
    items.forEach(function (item) {
      var c = buildSiteCard(item);
      if (c) frag.appendChild(c);
    });
    grid.insertBefore(frag, addCard || null);
    if (window.GameWikiSites && typeof window.GameWikiSites.refresh === 'function') {
      window.GameWikiSites.refresh();
    }
  }

  function loadApprovedSites() {
    return rpc('api_list_sites', {}).then(function (res) {
      if (Array.isArray(res)) renderApprovedSites(res);
    }).catch(function (err) {
      console.warn('[cloud] api_list_sites failed:', err && err.message);
    });
  }

  /* ---------- 投稿弹窗 ---------- */
  function updateDescCount() {
    var form = document.getElementById('submitForm');
    var counter = document.getElementById('descCount');
    if (!form || !counter) return;
    var v = form.elements.description.value || '';
    counter.textContent = v.length + ' / 300';
  }

  function openSubmit() {
    if (!state.user) { openAuth('login'); return; }
    var form = document.getElementById('submitForm');
    if (form) { form.reset(); updateDescCount(); }
    rightFormError('submitError', '');
    openModal('submitModal');
  }

  function onSubmitForm(e) {
    e.preventDefault();
    var form = e.currentTarget;
    var name = (form.elements.siteName.value || '').trim();
    var url = (form.elements.siteUrl.value || '').trim();
    var cat = form.elements.category.value || 'general';
    var desc = (form.elements.description.value || '').trim();
    var tagsRaw = (form.elements.tags.value || '').trim();
    var err = '';

    if (name.length < 1 || name.length > 30) err = '站点名称请控制在 1–30 个字符';
    else if (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 300) err = ERROR_TEXT.invalid_url;
    else if (!CAT_LABEL[cat]) err = ERROR_TEXT.invalid_category;
    else if (desc.length < 8 || desc.length > 300) err = ERROR_TEXT.invalid_desc;

    var tags = [];
    if (!err && tagsRaw) {
      tags = tagsRaw.split(/[,，、]+/).map(function (t) { return t.trim(); }).filter(Boolean);
      if (tags.length > 4) err = '标签最多填 4 个，用逗号分隔';
      else if (tags.some(function (t) { return t.length > 12; })) err = '每个标签最多 12 个字符';
    }

    if (err) { rightFormError('submitError', err); return; }

    var btn = form.querySelector('button[type="submit"]');
    rightFormError('submitError', '');
    setBusy(btn, true, '提交中…');
    rpc('api_submit_site', {
      p_token: state.token,
      p_name: name,
      p_url: url,
      p_desc: desc,
      p_category: cat,
      p_tags: tags
    }).then(function (res) {
      if (res && res.ok) {
        form.reset();
        updateDescCount();
        closeModal('submitModal');
        toast('已提交，等待管理员审核通过后会出现在列表里', 'ok');
        return;
      }
      if (res && res.error === 'unauthenticated') { sessionExpired(); return; }
      rightFormError('submitError', errText(res && res.error));
    }).catch(function (e2) {
      rightFormError('submitError', cloudFailText(e2));
    }).then(function () {
      setBusy(btn, false);
    });
  }

  /* ---------- 站长审核 ---------- */
  function loadPendingCount() {
    if (!state.user || state.user.role !== 'admin') return;
    rpc('api_admin_list', { p_token: state.token, p_status: 'pending' }).then(function (res) {
      if (res && res.ok && Array.isArray(res.items)) {
        state.pending = res.items.length;
        updateBadge();
      }
    }).catch(function () { /* 角标失败不影响其他功能 */ });
  }

  var REVIEW_TAB_LABEL = { pending: '待审核', approved: '已通过', rejected: '未通过' };
  var REVIEW_EMPTY = {
    pending: ['暂时没有待审核的投稿', '用户提交站点后会出现在这里，点右上角「刷新」可重新读取。'],
    approved: ['还没有已通过的社区站点', '在「待审核」里点「通过」后，站点会出现在这里，并展示在公开列表中。'],
    rejected: ['没有未通过的投稿', '审核时点「不通过」的投稿会移到这里，可以在这里删除。']
  };

  function reviewEmpty(status) {
    var info = REVIEW_EMPTY[status] || REVIEW_EMPTY.pending;
    var box = el('div', 'review-empty');
    var h = el('h3');
    h.textContent = info[0];
    var p = el('p');
    p.textContent = info[1];
    box.appendChild(h);
    box.appendChild(p);
    return box;
  }

  function updateReviewTabs() {
    $$('[data-review-status]').forEach(function (tab) {
      var on = tab.getAttribute('data-review-status') === state.reviewStatus;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function makeReviewButton(label, cls, action, id) {
    var b = el('button', cls);
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('data-review-action', action);
    b.setAttribute('data-id', String(id));
    return b;
  }

  function renderReviewItems(items, status) {
    var list = document.getElementById('reviewList');
    if (!list) return;
    clear(list);

    if (!items.length) {
      list.appendChild(reviewEmpty(status));
      return;
    }

    items.forEach(function (item) {
      var card = el('article', 'review-item');

      var top = el('div', 'review-item-top');
      var h = el('h3');
      h.textContent = String(item.name || '');
      var st = el('span', 'review-status is-' + status);
      st.textContent = REVIEW_TAB_LABEL[status] || '';
      top.appendChild(h);
      top.appendChild(st);

      var meta = el('p', 'review-meta');
      var link = el('a');
      var safe = safeUrl(item.url);
      if (safe) {
        link.href = safe;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      link.textContent = String(item.domain || item.url || '');
      meta.appendChild(link);

      var s1 = el('span');
      s1.textContent = CAT_LABEL[item.category] || '综合站';
      meta.appendChild(s1);

      var s2 = el('span');
      s2.textContent = '投稿人：' + (item.submitter_name || item.submitted_by || '') + (item.submitted_by ? '（@' + item.submitted_by + '）' : '');
      meta.appendChild(s2);

      var s3 = el('span');
      s3.textContent = fmtTime(item.created_at);
      meta.appendChild(s3);

      var desc = el('p', 'review-desc');
      desc.textContent = String(item.description || '');

      card.appendChild(top);
      card.appendChild(meta);
      card.appendChild(desc);

      var tags = Array.isArray(item.tags) ? item.tags.map(String).filter(Boolean) : [];
      if (tags.length) {
        var tagBox = el('div', 'review-tags');
        tags.forEach(function (t) {
          var sp = el('span');
          sp.textContent = t;
          tagBox.appendChild(sp);
        });
        card.appendChild(tagBox);
      }

      var actions = el('div', 'review-actions');
      if (status === 'pending') {
        actions.appendChild(makeReviewButton('通过', 'btn', 'approve', item.id));
        actions.appendChild(makeReviewButton('不通过', 'btn btn-ghost', 'reject', item.id));
      }
      actions.appendChild(makeReviewButton('删除', 'btn btn-danger', 'delete', item.id));
      card.appendChild(actions);

      list.appendChild(card);
    });
  }

  function loadReviewList() {
    var list = document.getElementById('reviewList');
    var summary = document.getElementById('reviewSummary');
    if (!list) return;
    var status = state.reviewStatus || 'pending';
    var label = REVIEW_TAB_LABEL[status] || '待审核';

    if (summary) summary.textContent = '正在读取' + label + '投稿…';
    clear(list);
    var loading = el('div', 'review-loading');
    loading.textContent = '加载中…';
    list.appendChild(loading);

    rpc('api_admin_list', { p_token: state.token, p_status: status }).then(function (res) {
      if (!res || !res.ok) {
        if (res && res.error === 'unauthenticated') { sessionExpired(); return; }
        if (res && res.error === 'forbidden') { closeModal('reviewModal'); toast('没有审核权限'); return; }
        if (summary) summary.textContent = '';
        clear(list);
        var msg = el('div', 'review-empty');
        var p = el('p');
        p.textContent = errText(res && res.error, '读取失败');
        msg.appendChild(p);
        list.appendChild(msg);
        return;
      }
      var items = Array.isArray(res.items) ? res.items : [];
      if (status === 'pending') {
        state.pending = items.length;
        updateBadge();
      }
      if (summary) summary.textContent = label + ' ' + items.length + ' 条';
      renderReviewItems(items, status);
    }).catch(function () {
      if (summary) summary.textContent = '';
      clear(list);
      var box = el('div', 'review-empty');
      var p = el('p');
      p.textContent = '读取失败，请检查网络后点右上角「刷新」重试。';
      box.appendChild(p);
      list.appendChild(box);
    });
  }

  function openReview() {
    if (!state.user || state.user.role !== 'admin') { toast('只有站长可以审核'); return; }
    state.reviewStatus = 'pending';
    updateReviewTabs();
    openModal('reviewModal');
    loadReviewList();
  }

  function selectReviewStatus(status) {
    if (!REVIEW_TAB_LABEL[status]) return;
    state.reviewStatus = status;
    updateReviewTabs();
    loadReviewList();
  }

  function setReviewItemDisabled(itemEl, disabled) {
    $$('button', itemEl).forEach(function (b) { b.disabled = disabled; });
  }

  function onReviewClick(e) {
    var btn = e.target.closest ? e.target.closest('button[data-review-action]') : null;
    if (!btn) return;
    var itemEl = btn.closest('.review-item');
    if (!itemEl || itemEl._busy) return;

    var action = btn.getAttribute('data-review-action');
    var id = Number(btn.getAttribute('data-id'));
    if (!id) return;

    /* 删除需二次确认：第一次点击把按钮变成「确认删除」，4 秒内再点一次才真正删除 */
    if (action === 'delete' && !btn._armed) {
      btn._armed = true;
      btn.classList.add('is-armed');
      btn.textContent = '确认删除';
      btn._resetTimer = setTimeout(function () {
        if (!btn.isConnected) return;
        btn._armed = false;
        btn.classList.remove('is-armed');
        btn.textContent = '删除';
      }, 4000);
      return;
    }
    if (action === 'delete') clearTimeout(btn._resetTimer);

    itemEl._busy = true;
    setReviewItemDisabled(itemEl, true);

    var endpoint = action === 'delete' ? 'api_admin_delete' : 'api_admin_review';
    var args = action === 'delete'
      ? { p_token: state.token, p_id: id }
      : { p_token: state.token, p_id: id, p_action: action };

    rpc(endpoint, args).then(function (res) {
      if (res && res.ok) {
        if (action === 'delete') {
          toast('已删除，公开列表中已移除', 'ok');
          if (state.reviewStatus === 'approved') loadApprovedSites();
        } else {
          toast(action === 'approve' ? '已通过，站点已显示在列表中' : '已设为不通过，不会显示', 'ok');
          if (action === 'approve') loadApprovedSites();
        }
        loadReviewList();
        return;
      }
      if (res && res.error === 'unauthenticated') { sessionExpired(); return; }
      if (res && res.error === 'not_found_or_processed') {
        toast('这条投稿已被处理');
        loadReviewList();
        return;
      }
      if (res && res.error === 'not_found') {
        toast('这条投稿已不存在');
        if (state.reviewStatus === 'approved') loadApprovedSites();
        loadReviewList();
        return;
      }
      itemEl._busy = false;
      setReviewItemDisabled(itemEl, false);
      if (action === 'delete') {
        btn._armed = false;
        btn.classList.remove('is-armed');
        btn.textContent = '删除';
      }
      toast(errText(res && res.error));
    }).catch(function () {
      itemEl._busy = false;
      setReviewItemDisabled(itemEl, false);
      toast('操作失败，请检查网络后重试');
    });
  }

  /* ---------- 恢复登录态 ---------- */
  function restoreSession() {
    var t = readToken();
    if (!t) { updateAuthUI(); return Promise.resolve(); }
    state.token = t;
    return rpc('api_me', { p_token: t }).then(function (res) {
      if (res && res.ok && res.user) {
        state.user = res.user;
        updateAuthUI();
        if (res.user.role === 'admin') loadPendingCount();
      } else {
        clearSession();
      }
    }).catch(function () {
      updateAuthUI();
    });
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    var bar = document.getElementById('authBar');
    if (bar) {
      bar.addEventListener('click', function (e) {
        var t = e.target.closest ? e.target.closest('[data-action]') : null;
        if (!t) return;
        var a = t.getAttribute('data-action');
        if (a === 'login') openAuth('login');
        else if (a === 'logout') doLogout();
        else if (a === 'review') openReview();
      });
    }

    var addBtn = document.getElementById('addSiteCard');
    if (addBtn) addBtn.addEventListener('click', openSubmit);

    var tabs = document.querySelectorAll('[data-auth-tab]');
    Array.prototype.forEach.call(tabs, function (tab) {
      tab.addEventListener('click', function () { setAuthTab(tab.getAttribute('data-auth-tab')); });
    });

    var loginForm = document.getElementById('loginForm');
    if (loginForm) loginForm.addEventListener('submit', onLoginSubmit);
    var regForm = document.getElementById('registerForm');
    if (regForm) regForm.addEventListener('submit', onRegisterSubmit);

    var submitForm = document.getElementById('submitForm');
    if (submitForm) {
      submitForm.addEventListener('submit', onSubmitForm);
      var desc = submitForm.elements.description;
      if (desc) desc.addEventListener('input', updateDescCount);
    }

    var reviewList = document.getElementById('reviewList');
    if (reviewList) reviewList.addEventListener('click', onReviewClick);

    $$('[data-review-status]').forEach(function (tab) {
      tab.addEventListener('click', function () {
        if (!state.user || state.user.role !== 'admin') return;
        selectReviewStatus(tab.getAttribute('data-review-status'));
      });
    });

    var refresh = document.getElementById('reviewRefresh');
    if (refresh) refresh.addEventListener('click', function () {
      if (!state.user || state.user.role !== 'admin') { closeModal('reviewModal'); return; }
      loadReviewList();
    });
  }

  /* ---------- 启动 ---------- */
  bindEvents();
  updateAuthUI();

  var transport = useBridge() ? ensureBridge() : initCloud();
  transport.then(function () {
    restoreSession();
    loadApprovedSites();
  }).catch(function (err) {
    console.warn('[cloud] init failed:', err && err.message);
    updateAuthUI();
  });
})();
