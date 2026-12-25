/* ==========================================================================
   auth.js — 站点账号系统、投稿与站长审核（基于 WorkBuddy 云服务数据库函数）
   - 所有账号 / 投稿数据都存在云端，所有校验都在数据库函数（SECURITY DEFINER）里
   - 浏览器只持有登录后由服务端签发的随机会话令牌（30 天有效），不接触密码哈希
   - 对外 API：无（IIFE），只在 DOM 上绑定 #authBar、#addSiteCard 及三个弹窗
   ========================================================================== */
(function () {
  'use strict';

  var cfg = window.GAME_WIKI_CLOUD_CONFIG;
  if (!cfg) return;
  /* 本文件同时供 mods.html、trainers.html 与 community.html 使用；站点页专属的投稿/审核/我的投稿只在存在站点列表时启用 */
  var hasSiteUI = !!document.getElementById('siteGrid');
  var board = document.body.getAttribute('data-board') || 'mods';
  var BOARD_LABEL = { mods: 'MOD 站', trainers: '修改器工具' };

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
    invalid_display_name: '昵称只能包含中文、字母、数字，长度 1–16 位',
    name_cooldown: '昵称 15 天内只能修改一次，请到时间后再试',
    invalid_avatar: '头像必须是 PNG / JPG / WebP 图片',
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
    invalid_icon: '图标不符合要求，请换一张 PNG / JPG / WebP 图片',
    invalid_reason: '申诉理由请填写 5–200 个字',
    not_rejected: '只有「未通过」的投稿可以申诉',
    appeal_limit: '这条投稿的申诉次数已用完（最多 3 次）',
    invalid_action: '无效的操作',
    invalid_status: '无效的筛选条件'
  };

  var cloud = null;
  var cloudLoading = null;
  var state = { token: '', user: null, pending: null, appealed: null, reviewStatus: 'pending', mySubs: [] };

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
  var MODAL_IDS = ['authModal', 'submitModal', 'reviewModal', 'mySubsModal', 'profileModal', 'cropModal'];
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
    state.appealed = null;
    state.mySubs = [];
    writeToken('');
    closeModal('reviewModal');
    closeModal('mySubsModal');
    updateAuthUI();
  }

  function sessionExpired() {
    clearSession();
    toast('登录状态已失效，请重新登录');
    openAuth('login');
  }

  /* ---------- 页头账号区 + “收录更多”卡片 ---------- */
  var authChangeHandlers = [];

  function updateAuthUI() {
    var bar = document.getElementById('authBar');
    if (bar) {
      clear(bar);
      if (state.user) {
        var chip = el('button', 'auth-user');
        chip.type = 'button';
        chip.setAttribute('data-action', 'profile');
        chip.title = '个人资料';
        var av = el('span', 'auth-avatar');
        av.setAttribute('aria-hidden', 'true');
        if (typeof state.user.avatar === 'string' && /^data:image\/(png|jpeg|webp);base64,/i.test(state.user.avatar)) {
          var avImg = el('img');
          avImg.alt = '';
          avImg.src = state.user.avatar;
          av.appendChild(avImg);
        } else {
          av.textContent = firstChar(state.user.display_name || state.user.username);
        }
        var nm = el('span', 'auth-name');
        nm.textContent = state.user.display_name || state.user.username;
        chip.appendChild(av);
        chip.appendChild(nm);
        bar.appendChild(chip);

        if (hasSiteUI) {
          var mine = el('button', 'auth-btn auth-btn-mine');
          mine.type = 'button';
          mine.setAttribute('data-action', 'mysubs');
          mine.title = '我的投稿与申诉';
          var mineLong = el('span', 'auth-hide-sm');
          mineLong.textContent = '我的';
          mine.appendChild(mineLong);
          mine.appendChild(document.createTextNode('投稿'));
          bar.appendChild(mine);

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
    authChangeHandlers.forEach(function (fn) {
      try { fn(state.user); } catch (e) { /* ignore */ }
    });
  }

  function updateBadge() {
    var badge = document.getElementById('reviewBadge');
    if (!badge) return;
    var pending = typeof state.pending === 'number' ? state.pending : 0;
    var appealed = typeof state.appealed === 'number' ? state.appealed : 0;
    var n = pending + appealed;
    if (n > 0) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  function updateAddCard() {
    var hint = document.getElementById('addSiteHint');
    if (!hint) return;
    var kind = board === 'trainers' ? '修改器工具' : 'MOD 站点';
    if (!state.user) {
      hint.textContent = '登录后即可提交你常用的' + kind + '，审核通过后会显示在这里。';
    } else if (state.user.role === 'admin') {
      hint.textContent = '点这里也可以提交' + kind + '；提交后在「审核」里点通过即可显示。';
    } else {
      hint.textContent = '点这里提交你常用的' + kind + '，管理员审核通过后会显示在列表里。';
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
    if (display.length < 1 || display.length > 16 || !/^[A-Za-z0-9\u4e00-\u9fa5]+$/.test(display)) {
      setAuthError('昵称只能包含中文、字母、数字，长度 1–16 位');
      return;
    }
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

  /* ---------- 站点图标块（卡片 / 审核 / 我的投稿共用） ----------
     iconData 有值（用户上传的自定义图标 data URL）就直接用它；
     否则先请求目标站自己的 favicon.ico，失败再走 favicon.im，最后回退首字母。 */
  function createLogoTile(name, domain, iconData) {
    var logo = el('span', 'site-logo');
    logo.setAttribute('aria-hidden', 'true');

    var img = el('img');
    img.alt = '';
    img.width = 56;
    img.height = 56;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';

    var fb = el('span', 'site-logo-fallback');
    fb.textContent = firstChar(name);

    if (iconData && /^data:image\/(png|jpeg|webp);base64,/i.test(iconData)) {
      img.addEventListener('error', function () { logo.classList.add('is-fail'); });
      img.src = iconData;
    } else {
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
    }

    logo.appendChild(img);
    logo.appendChild(fb);
    return logo;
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
    var logo = createLogoTile(name, domain, item.icon);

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

  var sitesLoadSeq = 0;
  function loadApprovedSites() {
    var seq = ++sitesLoadSeq;
    return rpc('api_list_sites_board', { p_board: board }).then(function (res) {
      if (seq !== sitesLoadSeq) return;
      if (Array.isArray(res)) renderApprovedSites(res);
    }).catch(function (err) {
      console.warn('[cloud] api_list_sites_board failed:', err && err.message);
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

  /* ---------- 投稿图标：自动获取原站图标 + 上传自定义图标 ---------- */
  var ICON_MAX_DATA_URL = 130000;
  var iconState = { mode: 'auto', dataUrl: '', autoSrc: '', domain: '', status: 'idle', seq: 0 };

  function parseSiteDomain(raw) {
    var s = (raw || '').trim();
    if (!/^https?:\/\//i.test(s)) return '';
    try {
      var u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      var h = u.hostname.toLowerCase();
      if (!h || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(h)) return '';
      if (/^[0-9.]+$/.test(h)) return '';
      var dom = h.replace(/^www\./, '');
      if (dom === 'qixuesuwangui.dpdns.org' || dom === 'panqianxi520.github.io') return '';
      return dom;
    } catch (e) {
      return '';
    }
  }

  function iconStatusText() {
    if (iconState.mode === 'custom') return '已使用你上传的图标；点「恢复自动获取」可换回原站图标';
    if (iconState.status === 'loading') return '正在获取原站图标…';
    if (iconState.status === 'ok') return '已自动获取原站图标；也可以上传自己的图标替换';
    if (iconState.status === 'failed') return '没有获取到原站图标，可以上传自己的图标';
    if (iconState.status === 'empty') return '填入有效的站点网址（http:// 或 https://）后会自动获取图标';
    return '填入站点网址后，会自动获取原站图标并显示在这里';
  }

  function renderIconPreview() {
    var wrap = document.getElementById('iconPreview');
    var img = document.getElementById('iconPreviewImg');
    var fb = document.getElementById('iconPreviewFallback');
    var statusEl = document.getElementById('iconStatus');
    var clearBtn = document.getElementById('iconClearBtn');
    if (!wrap || !img || !fb) return;

    var src = iconState.mode === 'custom' ? iconState.dataUrl : iconState.autoSrc;
    if (src) {
      wrap.classList.add('has-icon');
      img.onload = function () { img.hidden = false; fb.hidden = true; };
      img.onerror = function () { img.hidden = true; fb.hidden = false; };
      img.hidden = false;
      fb.hidden = true;
      if (img.getAttribute('src') !== src) img.src = src;
    } else {
      wrap.classList.remove('has-icon');
      img.removeAttribute('src');
      img.hidden = true;
      fb.hidden = false;
      var form = document.getElementById('submitForm');
      var nm = form ? (form.elements.siteName.value || '').trim() : '';
      fb.textContent = firstChar(nm || iconState.domain || '?');
    }
    if (clearBtn) clearBtn.hidden = iconState.mode !== 'custom';
    if (statusEl) statusEl.textContent = iconStatusText();
  }

  function fetchAutoIcon(domain) {
    var seq = ++iconState.seq;
    iconState.autoSrc = '';
    iconState.domain = domain;
    if (iconState.mode === 'custom') { renderIconPreview(); return; }
    if (!domain) { iconState.status = 'empty'; renderIconPreview(); return; }
    iconState.status = 'loading';
    renderIconPreview();
    var candidates = [
      'https://' + domain + '/favicon.ico',
      'https://favicon.im/' + encodeURIComponent(domain) + '?larger=true'
    ];
    var i = 0;
    (function tryNext() {
      if (seq !== iconState.seq || iconState.mode === 'custom') return;
      if (i >= candidates.length) {
        iconState.autoSrc = '';
        iconState.status = 'failed';
        renderIconPreview();
        return;
      }
      var probe = new Image();
      probe.referrerPolicy = 'no-referrer';
      probe.onload = function () {
        if (seq !== iconState.seq || iconState.mode === 'custom') return;
        iconState.autoSrc = candidates[i];
        iconState.status = 'ok';
        renderIconPreview();
      };
      probe.onerror = function () {
        if (seq !== iconState.seq || iconState.mode === 'custom') return;
        i += 1;
        tryNext();
      };
      probe.src = candidates[i];
    })();
  }

  function syncAutoIconFromUrl() {
    var form = document.getElementById('submitForm');
    if (!form) return;
    var raw = (form.elements.siteUrl.value || '').trim();
    var dom = parseSiteDomain(raw);
    if (!dom) {
      if (iconState.mode !== 'custom') {
        iconState.seq += 1;
        iconState.autoSrc = '';
        iconState.domain = '';
        iconState.status = raw ? 'empty' : 'idle';
        renderIconPreview();
      }
      return;
    }
    if (iconState.mode === 'custom') {
      iconState.domain = dom;
      renderIconPreview();
      return;
    }
    if (dom === iconState.domain && (iconState.status === 'ok' || iconState.status === 'loading')) return;
    fetchAutoIcon(dom);
  }

  function resetIconState() {
    iconState.seq += 1;
    iconState.mode = 'auto';
    iconState.dataUrl = '';
    iconState.autoSrc = '';
    iconState.domain = '';
    iconState.status = 'idle';
    renderIconPreview();
  }

  /* 把上传的图片裁成 128px 方图（桌面图标大小），转 data URL；过大时自动降级为 WebP / 缩小 */
  function prepareIconFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error('empty')); return; }
      if (file.size > 2 * 1024 * 1024) { reject(new Error('too_big')); return; }
      var typeOk = /^image\/(png|jpeg|webp|x-icon|vnd\.microsoft\.icon)$/i.test(file.type || '');
      var nameOk = /\.(ico|png|jpe?g|webp)$/i.test(file.name || '');
      if (!typeOk && !nameOk) { reject(new Error('bad_type')); return; }
      var fr = new FileReader();
      fr.onerror = function () { reject(new Error('read_fail')); };
      fr.onload = function () {
        var probe = new Image();
        probe.onerror = function () { reject(new Error('decode_fail')); };
        probe.onload = function () {
          try {
            function render(size, type, quality) {
              var c = document.createElement('canvas');
              c.width = size;
              c.height = size;
              var ctx = c.getContext('2d');
              ctx.clearRect(0, 0, size, size);
              var w0 = probe.naturalWidth || probe.width;
              var h0 = probe.naturalHeight || probe.height;
              if (!w0 || !h0) throw new Error('decode_fail');
              var s = Math.min(size / w0, size / h0);
              var w = Math.max(1, Math.round(w0 * s));
              var h = Math.max(1, Math.round(h0 * s));
              ctx.drawImage(probe, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
              return c.toDataURL(type, quality);
            }
            var out = render(128, 'image/png');
            if (out.length > ICON_MAX_DATA_URL) out = render(128, 'image/webp', 0.85);
            if (out.length > ICON_MAX_DATA_URL) out = render(96, 'image/webp', 0.8);
            if (out.length > ICON_MAX_DATA_URL) out = render(64, 'image/webp', 0.8);
            if (out.length > ICON_MAX_DATA_URL) throw new Error('too_large_after');
            if (!/^data:image\/(png|webp);base64,/.test(out)) throw new Error('encode_fail');
            resolve(out);
          } catch (e) {
            reject(e instanceof Error ? e : new Error('encode_fail'));
          }
        };
        probe.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  function iconFileErrorText(err) {
    var m = err && err.message;
    if (m === 'too_big') return '图片太大了，请选择 2MB 以内的图标文件';
    if (m === 'bad_type') return '只支持 PNG / JPG / WebP / ICO 图片';
    if (m === 'too_large_after') return '图标压缩后仍然太大，请换一张更简洁的图片';
    if (m === 'decode_fail') return '无法解析这个图片文件，请换一张 PNG / JPG / WebP 图标';
    return '图标处理失败，请换一张图片重试';
  }

  function openSubmit() {
    if (!state.user) { openAuth('login'); return; }
    var form = document.getElementById('submitForm');
    if (form) { form.reset(); updateDescCount(); }
    rightFormError('submitError', '');
    resetIconState();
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
      p_tags: tags,
      p_icon: iconState.mode === 'custom' ? iconState.dataUrl : null,
      p_board: board
    }).then(function (res) {
      if (res && res.ok) {
        form.reset();
        updateDescCount();
        resetIconState();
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
  var pendingSeq = 0;
  function loadPendingCount() {
    if (!hasSiteUI || !state.user || state.user.role !== 'admin') return;
    var seq = ++pendingSeq;
    Promise.all([
      rpc('api_admin_list', { p_token: state.token, p_status: 'pending' }),
      rpc('api_admin_list', { p_token: state.token, p_status: 'appealed' })
    ]).then(function (arr) {
      if (seq !== pendingSeq) return;
      var a = arr[0];
      var b = arr[1];
      if (a && a.ok && Array.isArray(a.items)) state.pending = a.items.length;
      if (b && b.ok && Array.isArray(b.items)) state.appealed = b.items.length;
      updateBadge();
    }).catch(function () { /* 角标失败不影响其他功能 */ });
  }

  var REVIEW_TAB_LABEL = { pending: '待审核', appealed: '申诉复审', approved: '已通过', rejected: '未通过' };
  var REVIEW_PILL_LABEL = { pending: '待审核', appealed: '申诉中', approved: '已通过', rejected: '未通过' };
  var REVIEW_EMPTY = {
    pending: ['暂时没有待审核的投稿', '用户提交站点后会出现在这里，点右上角「刷新」可重新读取。'],
    appealed: ['没有待复审的申诉', '用户在「我的投稿」里对被拒站点提交申诉后会出现在这里，可点「通过」恢复展示或「不通过」维持拒绝。'],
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
      top.appendChild(createLogoTile(item.name || '', item.domain || '', item.icon));
      var h = el('h3');
      h.textContent = String(item.name || '');
      var st = el('span', 'review-status is-' + status);
      st.textContent = REVIEW_PILL_LABEL[status] || '';
      top.appendChild(h);
      top.appendChild(st);
      if (item.board && BOARD_LABEL[item.board]) {
        var bc = el('span', 'board-chip');
        bc.textContent = BOARD_LABEL[item.board];
        top.appendChild(bc);
      }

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

      if (item.appeal_reason) {
        var appeal = el('div', 'review-appeal');
        var al = el('strong');
        al.textContent = '申诉理由' + ((item.appeal_count || 0) > 1 ? '（第 ' + item.appeal_count + ' 次）' : '') + '：';
        appeal.appendChild(al);
        appeal.appendChild(document.createTextNode(String(item.appeal_reason)));
        card.appendChild(appeal);
      }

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
      if (status === 'pending' || status === 'appealed') {
        actions.appendChild(makeReviewButton('通过', 'btn', 'approve', item.id));
        actions.appendChild(makeReviewButton('不通过', 'btn btn-ghost', 'reject', item.id));
      }
      actions.appendChild(makeReviewButton('删除', 'btn btn-danger', 'delete', item.id));
      card.appendChild(actions);

      list.appendChild(card);
    });
  }

  var reviewLoadSeq = 0;
  function loadReviewList() {
    var list = document.getElementById('reviewList');
    var summary = document.getElementById('reviewSummary');
    if (!list) return;
    var status = state.reviewStatus || 'pending';
    var label = REVIEW_TAB_LABEL[status] || '待审核';
    var seq = ++reviewLoadSeq;

    if (summary) summary.textContent = '正在读取' + label + '投稿…';
    clear(list);
    var loading = el('div', 'review-loading');
    loading.textContent = '加载中…';
    list.appendChild(loading);

    rpc('api_admin_list', { p_token: state.token, p_status: status }).then(function (res) {
      if (seq !== reviewLoadSeq) return; /* 只渲染最后一次请求，避免快速切标签时旧响应覆盖 */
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
      } else if (status === 'appealed') {
        state.appealed = items.length;
        updateBadge();
      }
      if (summary) summary.textContent = label + ' ' + items.length + ' 条';
      renderReviewItems(items, status);
    }).catch(function () {
      if (seq !== reviewLoadSeq) return;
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
        } else if (action === 'approve') {
          toast('已通过，站点已显示在列表中', 'ok');
          loadApprovedSites();
        } else {
          toast(state.reviewStatus === 'appealed' ? '已驳回申诉，站点不会显示' : '已设为不通过，不会显示', 'ok');
        }
        loadReviewList();
        loadPendingCount();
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

  /* ---------- 我的投稿 / 申诉 ---------- */
  function statusPill(status) {
    var pill = el('span', 'review-status is-' + status);
    pill.textContent = REVIEW_PILL_LABEL[status] || status || '';
    return pill;
  }

  function mySubsEmpty() {
    var box = el('div', 'review-empty');
    var h = el('h3');
    h.textContent = '还没有提交过站点';
    var p = el('p');
    p.textContent = '回到列表点「收录更多」卡片即可提交你常用的 MOD 站点；被拒的站点可以在这里申诉。';
    box.appendChild(h);
    box.appendChild(p);
    return box;
  }

  function renderMySubs(items) {
    var list = document.getElementById('mySubsList');
    if (!list) return;
    clear(list);
    state.mySubs = items;

    if (!items.length) {
      list.appendChild(mySubsEmpty());
      return;
    }

    items.forEach(function (item) {
      var status = String(item.status || 'pending');
      var card = el('article', 'review-item my-item');
      card.setAttribute('data-sub-id', String(item.id));

      var top = el('div', 'review-item-top');
      top.appendChild(createLogoTile(item.name || '', item.domain || '', item.icon));
      var h = el('h3');
      h.textContent = String(item.name || '');
      top.appendChild(h);
      top.appendChild(statusPill(status));
      if (item.board && BOARD_LABEL[item.board]) {
        var bc = el('span', 'board-chip');
        bc.textContent = BOARD_LABEL[item.board];
        top.appendChild(bc);
      }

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
      var mc = el('span');
      mc.textContent = CAT_LABEL[item.category] || '综合站';
      meta.appendChild(mc);
      var mt = el('span');
      mt.textContent = '提交于 ' + fmtTime(item.created_at) + (item.reviewed_at ? ' · 审核于 ' + fmtTime(item.reviewed_at) : '');
      meta.appendChild(mt);

      var desc = el('p', 'review-desc');
      desc.textContent = String(item.description || '');

      card.appendChild(top);
      card.appendChild(meta);
      card.appendChild(desc);

      if (status === 'approved') {
        var okNote = el('p', 'my-note my-note-ok');
        okNote.textContent = '已通过审核，站点已展示在公开列表中。';
        card.appendChild(okNote);
      } else if (status === 'pending') {
        var pNote = el('p', 'my-note');
        pNote.textContent = '等待站长审核，通过后会展示在公开列表中。';
        card.appendChild(pNote);
      } else if (status === 'appealed') {
        var aNote = el('div', 'my-note my-note-appealed');
        var aT = el('strong');
        aT.textContent = '已提交申诉（第 ' + (item.appeal_count || 1) + ' 次），等待站长复审。';
        aNote.appendChild(aT);
        if (item.appeal_reason) {
          var ar = el('span');
          ar.textContent = '申诉理由：' + item.appeal_reason;
          aNote.appendChild(ar);
        }
        card.appendChild(aNote);
      } else if (status === 'rejected') {
        var box = el('div', 'my-appeal-box');
        if (item.appeal_reason) {
          var last = el('p', 'my-note');
          last.textContent = '上次申诉理由（第 ' + (item.appeal_count || 1) + ' 次）：' + item.appeal_reason + ' —— 已驳回';
          box.appendChild(last);
        }
        var count = Number(item.appeal_count || 0);
        if (count >= 3) {
          var lim = el('p', 'my-note');
          lim.textContent = '未通过；申诉次数已用完（最多 3 次），如有疑问请联系站长。';
          box.appendChild(lim);
        } else {
          var tip = el('p', 'my-note');
          tip.textContent = '未通过审核。如果认为符合收录标准，可以写清理由申诉（5–200 字），站长会重新审核。还可申诉 ' + (3 - count) + ' 次。';
          box.appendChild(tip);
          var ta = el('textarea', 'field-input my-appeal-input');
          ta.rows = 2;
          ta.maxLength = 200;
          ta.placeholder = '申诉理由：为什么应该通过收录（5–200 字）';
          ta.setAttribute('aria-label', '申诉理由');
          var row = el('div', 'my-appeal-actions');
          var btn = el('button', 'btn btn-sm');
          btn.type = 'button';
          btn.textContent = '提交申诉';
          btn.setAttribute('data-appeal-id', String(item.id));
          row.appendChild(btn);
          box.appendChild(ta);
          box.appendChild(row);
        }
        card.appendChild(box);
      }

      list.appendChild(card);
    });
  }

  var mySubsLoadSeq = 0;
  function loadMySubs() {
    var list = document.getElementById('mySubsList');
    var summary = document.getElementById('mySubsSummary');
    if (!list) return;
    var seq = ++mySubsLoadSeq;
    if (summary) summary.textContent = '正在读取我的投稿…';
    clear(list);
    var loading = el('div', 'review-loading');
    loading.textContent = '加载中…';
    list.appendChild(loading);

    rpc('api_my_submissions', { p_token: state.token }).then(function (res) {
      if (seq !== mySubsLoadSeq) return;
      if (!res || !res.ok) {
        if (res && res.error === 'unauthenticated') { sessionExpired(); return; }
        if (summary) summary.textContent = '';
        clear(list);
        var box = el('div', 'review-empty');
        var p = el('p');
        p.textContent = errText(res && res.error, '读取失败');
        box.appendChild(p);
        list.appendChild(box);
        return;
      }
      var items = Array.isArray(res.items) ? res.items : [];
      if (summary) summary.textContent = '共 ' + items.length + ' 条投稿';
      renderMySubs(items);
    }).catch(function () {
      if (seq !== mySubsLoadSeq) return;
      if (summary) summary.textContent = '';
      clear(list);
      var box = el('div', 'review-empty');
      var p = el('p');
      p.textContent = '读取失败，请检查网络后点右上角「刷新」重试。';
      box.appendChild(p);
      list.appendChild(box);
    });
  }

  function openMySubs() {
    if (!state.user) { openAuth('login'); return; }
    openModal('mySubsModal');
    loadMySubs();
  }

  function onMySubsClick(e) {
    var btn = e.target.closest ? e.target.closest('button[data-appeal-id]') : null;
    if (!btn || btn.disabled) return;
    var itemEl = btn.closest('.my-item');
    if (!itemEl) return;
    var id = Number(btn.getAttribute('data-appeal-id'));
    var ta = itemEl.querySelector('.my-appeal-input');
    var reason = ta ? (ta.value || '').trim() : '';
    var boxEl = itemEl.querySelector('.my-appeal-box');
    var errBox = itemEl.querySelector('.my-appeal-error');
    if (!errBox && boxEl) {
      errBox = el('p', 'my-appeal-error');
      boxEl.appendChild(errBox);
    }
    if (errBox) errBox.hidden = true;
    if (reason.length < 5 || reason.length > 200) {
      if (errBox) {
        errBox.textContent = '申诉理由请填写 5–200 个字';
        errBox.hidden = false;
      }
      if (ta) ta.focus();
      return;
    }
    btn.disabled = true;
    if (ta) ta.disabled = true;
    btn.textContent = '提交中…';
    rpc('api_appeal_submit', { p_token: state.token, p_id: id, p_reason: reason }).then(function (res) {
      if (res && res.ok) {
        toast('申诉已提交，等待站长复审', 'ok');
        loadMySubs();
        if (state.user && state.user.role === 'admin') loadPendingCount();
        return;
      }
      if (res && res.error === 'unauthenticated') { sessionExpired(); return; }
      btn.disabled = false;
      if (ta) ta.disabled = false;
      btn.textContent = '提交申诉';
      if (errBox) {
        errBox.textContent = errText(res && res.error);
        errBox.hidden = false;
      }
    }).catch(function () {
      btn.disabled = false;
      if (ta) ta.disabled = false;
      btn.textContent = '提交申诉';
      if (errBox) {
        errBox.textContent = '提交失败，请检查网络后重试';
        errBox.hidden = false;
      }
    });
  }

  /* ---------- 个人资料（头像上传 + 昵称 15 天一次） ---------- */
  function fmtDateTime(iso) {
    var d = (iso instanceof Date) ? iso : new Date(iso);
    if (isNaN(d.getTime())) return '';
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function nameCooldownInfo(user) {
    var ts = user && user.display_name_updated_at ? Date.parse(user.display_name_updated_at) : NaN;
    if (isNaN(ts)) return { can: true, next: null, days: 0 };
    var next = ts + 15 * 24 * 3600 * 1000;
    var now = Date.now();
    if (now >= next) return { can: true, next: null, days: 0 };
    return { can: false, next: new Date(next), days: Math.max(1, Math.ceil((next - now) / (24 * 3600 * 1000))) };
  }

  function populateProfile() {
    var u = state.user;
    if (!u) return;
    var wrap = document.getElementById('profileAvatarPreview');
    var img = document.getElementById('profileAvatarImg');
    var fb = document.getElementById('profileAvatarFallback');
    if (wrap && img && fb) {
      if (typeof u.avatar === 'string' && /^data:image\/(png|jpeg|webp);base64,/i.test(u.avatar)) {
        wrap.classList.add('has-image');
        img.onload = function () { img.hidden = false; fb.hidden = true; };
        img.onerror = function () { img.hidden = true; fb.hidden = false; };
        img.hidden = false;
        fb.hidden = true;
        if (img.getAttribute('src') !== u.avatar) img.src = u.avatar;
      } else {
        wrap.classList.remove('has-image');
        img.removeAttribute('src');
        img.hidden = true;
        fb.hidden = false;
        fb.textContent = firstChar(u.display_name || u.username);
      }
    }
    var un = document.getElementById('profileUsername');
    if (un) un.textContent = u.username || '';
    var input = document.getElementById('profileDisplayName');
    if (input) input.value = u.display_name || '';
    var clearBtn = document.getElementById('profileAvatarClear');
    if (clearBtn) clearBtn.hidden = !(typeof u.avatar === 'string' && u.avatar);
    var info = nameCooldownInfo(u);
    var hint = document.getElementById('profileNameHint');
    if (hint) {
      hint.textContent = info.can
        ? '昵称 15 天内只能修改一次，当前可以修改；只能包含中文、字母、数字（1–16 位）。'
        : '昵称已修改过，下次可修改时间：' + fmtDateTime(info.next) + '（约 ' + info.days + ' 天后）；只能包含中文、字母、数字。';
    }
    var saveBtn = document.getElementById('profileNameSave');
    if (input) input.disabled = !info.can;
    if (saveBtn) saveBtn.disabled = !info.can;
  }

  function openProfile() {
    if (!state.user) { openAuth('login'); return; }
    rightFormError('profileError', '');
    populateProfile();
    openModal('profileModal');
  }

  function onProfileNameSubmit(e) {
    e.preventDefault();
    var u = state.user;
    if (!u) { openAuth('login'); return; }
    var info = nameCooldownInfo(u);
    if (!info.can) {
      rightFormError('profileError', '昵称 15 天内只能修改一次，下次可修改时间：' + fmtDateTime(info.next));
      return;
    }
    var form = e.currentTarget;
    var val = (form.elements.displayName.value || '').trim();
    if (!/^[A-Za-z0-9\u4e00-\u9fa5]{1,16}$/.test(val)) {
      rightFormError('profileError', '昵称只能包含中文、字母、数字，长度 1–16 位');
      return;
    }
    if (val === (u.display_name || '')) {
      rightFormError('profileError', '昵称没有变化，无需保存');
      return;
    }
    var btn = document.getElementById('profileNameSave');
    rightFormError('profileError', '');
    setBusy(btn, true, '保存中…');
    rpc('api_update_profile', { p_token: state.token, p_display_name: val }).then(function (res) {
      if (res && res.ok) {
        if (res.user) { state.user = res.user; updateAuthUI(); }
        populateProfile();
        toast('昵称已修改，15 天内不能再次修改', 'ok');
        return;
      }
      if (res && res.error === 'unauthenticated') { sessionExpired(); return; }
      if (res && res.error === 'name_cooldown') {
        if (res.next_change_at) {
          var nextMs = Date.parse(res.next_change_at);
          if (!isNaN(nextMs)) state.user.display_name_updated_at = new Date(nextMs - 15 * 24 * 3600 * 1000).toISOString();
        }
        populateProfile();
        rightFormError('profileError', '距离上次修改不足 15 天' + (res.next_change_at ? '，下次可修改时间：' + fmtDateTime(res.next_change_at) : ''));
        return;
      }
      rightFormError('profileError', errText(res && res.error));
    }).catch(function (err) {
      rightFormError('profileError', cloudFailText(err));
    }).then(function () {
      if (btn) {
        setBusy(btn, false);
        if (state.user && !nameCooldownInfo(state.user).can) btn.disabled = true;
      }
    });
  }

  function avatarFileErrorText(err) {
    var m = err && err.message;
    if (m === 'too_big') return '图片太大了，请选择 2MB 以内的头像';
    if (m === 'bad_type') return '请选择 PNG / JPG / WebP 图片作为头像';
    if (m === 'too_large_after') return '头像压缩后仍然太大，请换一张更小的图片';
    if (m === 'decode_fail') return '无法解析这张图片，请换一张 PNG / JPG / WebP 图片';
    return '头像处理失败，请换一张图片重试';
  }

  function saveAvatar(dataUrl, clear) {
    if (!state.user) { openAuth('login'); return; }
    var btn = document.getElementById('profileAvatarBtn');
    rightFormError('profileError', '');
    setBusy(btn, true, clear ? '恢复中…' : '上传中…');
    rpc('api_update_avatar', { p_token: state.token, p_avatar: clear ? null : dataUrl }).then(function (res) {
      if (res && res.ok && res.user) {
        state.user = res.user;
        updateAuthUI();
        populateProfile();
        toast(clear ? '已恢复默认头像' : '头像已更新', 'ok');
        return;
      }
      if (res && res.error === 'unauthenticated') { sessionExpired(); return; }
      rightFormError('profileError', errText(res && res.error));
    }).catch(function (err) {
      rightFormError('profileError', cloudFailText(err));
    }).then(function () {
      setBusy(btn, false);
    });
  }

  /* ---------- 头像自定义裁剪（拖动 + 缩放 + 输出尺寸） ---------- */
  var CROP_VIEW = 260;
  var cropState = { img: null, zoom: 1, ox: 0, oy: 0, dragging: false, startX: 0, startY: 0, baseOx: 0, baseOy: 0 };

  function cropBaseScale() {
    return Math.max(CROP_VIEW / cropState.img.width, CROP_VIEW / cropState.img.height);
  }

  function clampCropOffset() {
    var s = cropBaseScale() * cropState.zoom;
    var w = cropState.img.width * s;
    var h = cropState.img.height * s;
    var maxX = Math.max(0, (w - CROP_VIEW) / 2);
    var maxY = Math.max(0, (h - CROP_VIEW) / 2);
    cropState.ox = Math.min(maxX, Math.max(-maxX, cropState.ox));
    cropState.oy = Math.min(maxY, Math.max(-maxY, cropState.oy));
  }

  function drawCropPreview() {
    var canvas = document.getElementById('cropCanvas');
    if (!canvas || !cropState.img) return;
    var ctx = canvas.getContext('2d');
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, CROP_VIEW, CROP_VIEW);
    ctx.fillStyle = '#FFF1F4';
    ctx.fillRect(0, 0, CROP_VIEW, CROP_VIEW);
    var s = cropBaseScale() * cropState.zoom;
    var w = cropState.img.width * s;
    var h = cropState.img.height * s;
    ctx.drawImage(cropState.img, (CROP_VIEW - w) / 2 + cropState.ox, (CROP_VIEW - h) / 2 + cropState.oy, w, h);
  }

  function cropToDataUrl(size) {
    var c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    var ratio = size / CROP_VIEW;
    var s = cropBaseScale() * cropState.zoom * ratio;
    var w = cropState.img.width * s;
    var h = cropState.img.height * s;
    ctx.drawImage(cropState.img, (size - w) / 2 + cropState.ox * ratio, (size - h) / 2 + cropState.oy * ratio, w, h);
    var out = c.toDataURL('image/png');
    if (out.length > 150000) out = c.toDataURL('image/webp', 0.88);
    if (out.length > 150000) out = c.toDataURL('image/webp', 0.75);
    return out;
  }

  function openCropper(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { rightFormError('profileError', avatarFileErrorText({ message: 'too_big' })); return; }
    if (!/^image\/(png|jpeg|webp|x-icon|vnd\.microsoft\.icon)$/i.test(file.type || '') && !/\.(ico|png|jpe?g|webp)$/i.test(file.name || '')) {
      rightFormError('profileError', avatarFileErrorText({ message: 'bad_type' }));
      return;
    }
    rightFormError('profileError', '');
    rightFormError('cropError', '');
    var fr = new FileReader();
    fr.onerror = function () { rightFormError('profileError', '读取图片失败，请换一张图片'); };
    fr.onload = function () {
      var img = new Image();
      img.onerror = function () { rightFormError('profileError', avatarFileErrorText({ message: 'decode_fail' })); };
      img.onload = function () {
        cropState.img = img;
        cropState.zoom = 1;
        cropState.ox = 0;
        cropState.oy = 0;
        var z = document.getElementById('cropZoom');
        var zv = document.getElementById('cropZoomVal');
        if (z) z.value = '1';
        if (zv) zv.textContent = '1.00×';
        openModal('cropModal');
        clampCropOffset();
        drawCropPreview();
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }

  function bindCropEvents() {
    var stage = document.getElementById('cropStage');
    var zoom = document.getElementById('cropZoom');
    var zoomVal = document.getElementById('cropZoomVal');
    var cancel = document.getElementById('cropCancel');
    var save = document.getElementById('cropSave');

    if (stage) {
      stage.addEventListener('pointerdown', function (e) {
        if (!cropState.img) return;
        cropState.dragging = true;
        cropState.startX = e.clientX;
        cropState.startY = e.clientY;
        cropState.baseOx = cropState.ox;
        cropState.baseOy = cropState.oy;
        stage.classList.add('is-dragging');
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        e.preventDefault();
      });
      stage.addEventListener('pointermove', function (e) {
        if (!cropState.dragging) return;
        cropState.ox = cropState.baseOx + (e.clientX - cropState.startX);
        cropState.oy = cropState.baseOy + (e.clientY - cropState.startY);
        clampCropOffset();
        drawCropPreview();
      });
      function endDrag() {
        if (!cropState.dragging) return;
        cropState.dragging = false;
        stage.classList.remove('is-dragging');
      }
      stage.addEventListener('pointerup', endDrag);
      stage.addEventListener('pointercancel', endDrag);
      stage.addEventListener('lostpointercapture', endDrag);
    }

    if (zoom) {
      zoom.addEventListener('input', function () {
        cropState.zoom = parseFloat(zoom.value) || 1;
        if (zoomVal) zoomVal.textContent = cropState.zoom.toFixed(2) + '×';
        clampCropOffset();
        drawCropPreview();
      });
    }
    if (cancel) cancel.addEventListener('click', function () { closeModal('cropModal'); });
    if (save) save.addEventListener('click', function () {
      if (!cropState.img) { rightFormError('cropError', '请先选择一张图片'); return; }
      var sizeSel = document.getElementById('cropSize');
      var size = sizeSel ? (Number(sizeSel.value) || 128) : 128;
      var out = cropToDataUrl(size);
      if (out.length > 150000) {
        rightFormError('cropError', '头像压缩后仍然偏大，请选更小的尺寸或换一张更简洁的图片');
        return;
      }
      rightFormError('cropError', '');
      closeModal('cropModal');
      saveAvatar(out, false);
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
        else if (a === 'mysubs') openMySubs();
        else if (a === 'profile') openProfile();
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

      /* 网址变化 → 防抖后自动获取原站图标并预览 */
      var urlEl = submitForm.elements.siteUrl;
      var urlTimer = null;
      if (urlEl) {
        urlEl.addEventListener('input', function () {
          clearTimeout(urlTimer);
          urlTimer = setTimeout(syncAutoIconFromUrl, 550);
        });
        urlEl.addEventListener('blur', function () {
          clearTimeout(urlTimer);
          syncAutoIconFromUrl();
        });
      }
      var nameEl = submitForm.elements.siteName;
      if (nameEl) nameEl.addEventListener('input', function () {
        if (!iconState.autoSrc && iconState.mode !== 'custom') renderIconPreview();
      });

      /* 上传自己的图标文件 */
      var pickBtn = document.getElementById('iconPickBtn');
      var fileEl = document.getElementById('iconFile');
      if (pickBtn && fileEl) {
        pickBtn.addEventListener('click', function () { fileEl.click(); });
        fileEl.addEventListener('change', function () {
          var f = fileEl.files && fileEl.files[0];
          if (!f) return;
          fileEl.value = '';
          prepareIconFile(f).then(function (dataUrl) {
            iconState.mode = 'custom';
            iconState.dataUrl = dataUrl;
            iconState.seq += 1;
            rightFormError('submitError', '');
            renderIconPreview();
          }).catch(function (err) {
            rightFormError('submitError', iconFileErrorText(err));
          });
        });
      }
      var clearIconBtn = document.getElementById('iconClearBtn');
      if (clearIconBtn) {
        clearIconBtn.addEventListener('click', function () {
          iconState.mode = 'auto';
          iconState.dataUrl = '';
          iconState.seq += 1;
          iconState.autoSrc = '';
          iconState.domain = '';
          iconState.status = 'idle';
          renderIconPreview();
          syncAutoIconFromUrl();
        });
      }
    }

    var myList = document.getElementById('mySubsList');
    if (myList) myList.addEventListener('click', onMySubsClick);
    var myRefresh = document.getElementById('mySubsRefresh');
    if (myRefresh) myRefresh.addEventListener('click', function () {
      if (!state.user) { closeModal('mySubsModal'); return; }
      loadMySubs();
    });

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

    /* 个人资料：头像上传 / 恢复默认 / 昵称修改 */
    var profileForm = document.getElementById('profileNameForm');
    if (profileForm) profileForm.addEventListener('submit', onProfileNameSubmit);

    var avatarBtn = document.getElementById('profileAvatarBtn');
    var avatarFile = document.getElementById('profileAvatarFile');
    if (avatarBtn && avatarFile) {
      avatarBtn.addEventListener('click', function () { avatarFile.click(); });
      avatarFile.addEventListener('change', function () {
        var f = avatarFile.files && avatarFile.files[0];
        if (!f) return;
        avatarFile.value = '';
        openCropper(f);
      });
    }
    var avatarClear = document.getElementById('profileAvatarClear');
    if (avatarClear) avatarClear.addEventListener('click', function () { saveAvatar(null, true); });

    bindCropEvents();
  }

  /* ---------- 供社区等页面复用的账号接口 ---------- */
  window.GameWikiAuth = {
    rpc: rpc,
    toast: toast,
    openAuth: openAuth,
    getUser: function () { return state.user; },
    getToken: function () { return state.token; },
    onChange: function (fn) {
      if (typeof fn !== 'function') return;
      authChangeHandlers.push(fn);
      try { fn(state.user); } catch (e) { /* ignore */ }
    }
  };

  /* ---------- 启动 ---------- */
  bindEvents();
  updateAuthUI();

  var transport = useBridge() ? ensureBridge() : initCloud();
  transport.then(function () {
    restoreSession();
    if (hasSiteUI) {
      loadApprovedSites();
      /* 站长停留页面时也能及时看到新投稿/申诉的红底角标 */
      setInterval(function () {
        if (state.user && state.user.role === 'admin') loadPendingCount();
      }, 30000);
    }
  }).catch(function (err) {
    console.warn('[cloud] init failed:', err && err.message);
    updateAuthUI();
  });
})();
