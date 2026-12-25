/* ==========================================================================
   stats.js — 首页实时统计（当前在线 / 累计访问次数 / 累计访客数）
   数据来自云数据库 RPC；每 50ms 刷新数字与炫彩循环色，后端每 2–5 秒同步一次，
   避免高频请求打爆后端配额。
   ========================================================================== */
(function () {
  'use strict';

  var cfg = window.GAME_WIKI_CLOUD_CONFIG;
  var panel = document.getElementById('heroStats');
  if (!cfg || !panel) return;

  var bridgeOrigin = '';
  try { bridgeOrigin = new URL(cfg.endpoint).origin; } catch (e) { bridgeOrigin = ''; }

  var SDK_URLS = [
    'assets/vendor/workbuddy-cloud-sdk.global.js',
    'https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js'
  ];
  var cloud = null;
  var cloudLoading = null;
  var bridgeFrame = null;
  var bridgeReady = null;
  var bridgeSeq = 0;
  var bridgePending = {};

  function useBridge() {
    var h = location.hostname;
    if (h === 'localhost' || h === '127.0.0.1' || h === '') return false;
    return location.origin !== bridgeOrigin;
  }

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
      }).catch(function () { return attempt(i + 1); });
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
      return cloud;
    }).catch(function (err) {
      cloudLoading = null;
      throw err;
    });
    return cloudLoading;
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
        resolve();
      }
      window.addEventListener('message', onReady);
    }).catch(function (err) {
      bridgeReady = null;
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
    if (d.ok) p.resolve(d.data);
    else p.reject(new Error((d.error && d.error.message) || 'rpc failed'));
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
    }).then(function (res) {
      res = res || {};
      if (res.error) throw new Error(res.error.message || 'request failed');
      return res.data;
    });
  }

  /* ---------- 访客标识（本地持久保存，用来区分独立访客） ---------- */
  function getVisitorId() {
    var key = 'gw_visitor_id';
    try {
      var existing = localStorage.getItem(key);
      if (existing && /^[A-Za-z0-9_-]{8,100}$/.test(existing)) return existing;
      var bytes = new Uint8Array(16);
      if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
      else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      var hex = '';
      for (var j = 0; j < bytes.length; j++) hex += ('0' + bytes[j].toString(16)).slice(-2);
      var id = 'v_' + hex;
      localStorage.setItem(key, id);
      return id;
    } catch (e) {
      return 'v_' + String(Date.now()) + Math.floor(Math.random() * 100000);
    }
  }

  /* ---------- 每 0.05 秒刷新显示（数字平滑靠近真实值 + 炫彩循环） ---------- */
  var target = { online: 0, views: 0, visitors: 0 };
  var display = { online: 0, views: 0, visitors: 0 };
  var nodes = {
    online: document.getElementById('statOnline'),
    views: document.getElementById('statViews'),
    visitors: document.getElementById('statVisitors')
  };
  var offsets = { online: 0, views: 110, visitors: 220 };
  var hue = 0;

  function setTarget(res) {
    if (!res || typeof res !== 'object') return;
    ['online', 'views', 'visitors'].forEach(function (k) {
      if (typeof res[k] === 'number') target[k] = res[k];
    });
  }

  function paint() {
    hue = (hue + 2) % 360;

    ['online', 'views', 'visitors'].forEach(function (k) {
      var t = target[k] || 0;
      var d = display[k] || 0;
      if (d !== t) {
        var diff = t - d;
        var step = Math.max(1, Math.ceil(Math.abs(diff) / 10));
        d = diff > 0 ? Math.min(t, d + step) : Math.max(t, d - step);
        display[k] = d;
      }
      var node = nodes[k];
      if (node) {
        node.textContent = d.toLocaleString('zh-CN');
        var h = (hue + offsets[k]) % 360;
        node.style.color = 'hsl(' + h.toFixed(1) + ', 92%, 56%)';
        node.style.textShadow = '0 0 14px hsla(' + h.toFixed(1) + ', 92%, 66%, 0.35)';
      }
    });

    var title = panel.querySelector('.stats-title');
    if (title) title.style.color = 'hsl(' + ((hue + 40) % 360).toFixed(1) + ', 85%, 46%)';
    var labels = panel.querySelectorAll('.stat-label');
    for (var i = 0; i < labels.length; i++) {
      labels[i].style.color = 'hsl(' + ((hue + 20 + i * 70) % 360).toFixed(1) + ', 76%, 45%)';
    }
  }

  setInterval(paint, 50);
  paint();

  /* ---------- 启动：首次上报 + 心跳 + 定时同步 ---------- */
  var visitorId = getVisitorId();
  var transport = useBridge() ? ensureBridge() : initCloud();

  transport.then(function () {
    document.documentElement.setAttribute('data-cloud-ready', '1');
    return rpc('api_track_visit', { p_visitor_id: visitorId });
  }).then(setTarget).catch(function (err) {
    console.warn('[stats] track_visit failed:', err && err.message);
  });

  setInterval(function () {
    if (document.visibilityState !== 'visible') return;
    rpc('api_heartbeat', { p_visitor_id: visitorId }).then(setTarget).catch(function () { /* ignore */ });
  }, 5000);

  setInterval(function () {
    if (document.visibilityState !== 'visible') return;
    rpc('api_get_stats', {}).then(setTarget).catch(function () { /* ignore */ });
  }, 2000);

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      rpc('api_heartbeat', { p_visitor_id: visitorId }).then(setTarget).catch(function () { /* ignore */ });
    }
  });
})();
