/* ==========================================================================
   首页 Hero 左侧「各大平台活动时间」面板
   数据来源：小黑盒《2026 Steam全年主题特卖日程》《游戏平台重点大促时间表》
   说明：已按「平台 + 活动名」去重；时间均为北京时间（UTC+8），仅供参考，
         各平台实际排期以官方公告为准。点击时间跳转到对应平台网页端。
   ========================================================================== */
(function () {
  'use strict';

  var PLATFORMS = {
    'Steam': 'https://store.steampowered.com/specials/',
    'Epic Games': 'https://store.epicgames.com/zh-CN/',
    'EA App': 'https://www.ea.com/zh-cn/ea-app',
    'Ubisoft': 'https://www.ubisoft.com/zh-cn',
    'GOG': 'https://www.gog.com/'
  };

  /* 北京时间固定 +08:00，避免访客本地时区造成偏差 */
  var RAW = [
    // ---------- Steam 2026 全年主题特卖日程 ----------
    ['Steam', '推理游戏节', '2026-01-13T02:00:00+08:00', '2026-01-20T02:00:00+08:00'],
    ['Steam', '棋盘游戏节', '2026-01-27T02:00:00+08:00', '2026-02-03T02:00:00+08:00'],
    ['Steam', '打字游戏节', '2026-02-06T02:00:00+08:00', '2026-02-10T02:00:00+08:00'],
    ['Steam', '玩家对战游戏节', '2026-02-10T02:00:00+08:00', '2026-02-17T02:00:00+08:00'],
    ['Steam', '马匹游戏节', '2026-02-20T02:00:00+08:00', '2026-02-24T02:00:00+08:00'],
    ['Steam', 'Steam 新品节2月版', '2026-02-24T02:00:00+08:00', '2026-03-03T02:00:00+08:00'],
    ['Steam', '塔防游戏节', '2026-03-10T01:00:00+08:00', '2026-03-17T01:00:00+08:00'],
    ['Steam', 'Steam 春季特卖', '2026-03-20T01:00:00+08:00', '2026-03-27T01:00:00+08:00'],
    ['Steam', '住宅与居所游戏节', '2026-03-31T01:00:00+08:00', '2026-04-07T01:00:00+08:00'],
    ['Steam', '隐藏物品游戏节', '2026-04-10T01:00:00+08:00', '2026-04-14T01:00:00+08:00'],
    ['Steam', '中世纪游戏节', '2026-04-21T01:00:00+08:00', '2026-04-28T01:00:00+08:00'],
    ['Steam', '牌组构建游戏节', '2026-05-05T01:00:00+08:00', '2026-05-12T01:00:00+08:00'],
    ['Steam', '海洋游戏节', '2026-05-19T01:00:00+08:00', '2026-05-26T01:00:00+08:00'],
    ['Steam', '弹幕射击游戏节', '2026-06-09T01:00:00+08:00', '2026-06-16T01:00:00+08:00'],
    ['Steam', 'Steam 新品节6月版', '2026-06-16T01:00:00+08:00', '2026-06-23T01:00:00+08:00'],
    ['Steam', 'Steam 夏日特卖', '2026-06-26T01:00:00+08:00', '2026-07-10T01:00:00+08:00'],
    ['Steam', '社交推理游戏节', '2026-07-14T01:00:00+08:00', '2026-07-17T01:00:00+08:00'],
    ['Steam', '火车游戏节', '2026-07-21T01:00:00+08:00', '2026-07-28T01:00:00+08:00'],
    ['Steam', '赛博朋克游戏节', '2026-08-04T01:00:00+08:00', '2026-08-11T01:00:00+08:00'],
    ['Steam', '弹球、弹珠机与保龄球游戏节', '2026-08-18T01:00:00+08:00', '2026-08-21T01:00:00+08:00'],
    ['Steam', '玩家对战环境生存制作游戏节', '2026-09-01T01:00:00+08:00', '2026-09-08T01:00:00+08:00'],
    ['Steam', '编程游戏节', '2026-09-11T01:00:00+08:00', '2026-09-15T01:00:00+08:00'],
    ['Steam', '团队制角色扮演游戏节', '2026-09-15T01:00:00+08:00', '2026-09-22T01:00:00+08:00'],
    ['Steam', 'Steam 秋季特卖', '2026-10-02T01:00:00+08:00', '2026-10-09T01:00:00+08:00'],
    ['Steam', '烹饪游戏节', '2026-10-13T01:00:00+08:00', '2026-10-20T01:00:00+08:00'],
    ['Steam', 'Steam 新品节10月版', '2026-10-20T01:00:00+08:00', '2026-10-27T01:00:00+08:00'],
    ['Steam', '尖叫游戏节', '2026-10-27T01:00:00+08:00', '2026-11-03T02:00:00+08:00'],
    ['Steam', '自走棋角色扮演游戏节', '2026-11-17T02:00:00+08:00', '2026-11-24T02:00:00+08:00'],
    ['Steam', 'Steam 冬季特卖', '2026-12-18T02:00:00+08:00', '2027-01-05T02:00:00+08:00'],

    // ---------- 游戏平台重点大促时间表（与上方重复的 Steam 四大促已去重） ----------
    ['Epic Games', 'Epic 春季特卖（年度最强）', '2026-04-13T00:00:00+08:00', '2026-04-14T00:00:00+08:00'],
    ['Epic Games', 'MEGA 年度大促', '2026-05-14T00:00:00+08:00', '2026-06-11T00:00:00+08:00'],
    ['Epic Games', '夏末特卖', '2026-09-03T00:00:00+08:00', '2026-09-17T00:00:00+08:00'],
    ['Epic Games', '黑五大促', '2026-11-19T00:00:00+08:00', '2026-12-02T00:00:00+08:00'],
    ['Epic Games', '冬季节日特卖', '2026-12-10T00:00:00+08:00', '2027-01-07T00:00:00+08:00'],
    ['EA App', '春季大促', '2026-03-21T00:00:00+08:00', '2026-03-31T23:59:59+08:00', '3月下旬'],
    ['EA App', '夏季大促（传奇促）', '2026-04-26T00:00:00+08:00', '2026-05-19T23:59:59+08:00', '4月底 - 5月19日'],
    ['Ubisoft', '春季特卖', '2026-03-18T00:00:00+08:00', '2026-04-01T23:59:59+08:00'],
    ['Ubisoft', '夏季大促（夏季特卖）', '2026-06-01T00:00:00+08:00', '2026-07-23T23:59:59+08:00', '6月 - 7月23日'],
    ['Ubisoft', '周年庆特卖', '2026-09-01T00:00:00+08:00', '2026-10-15T23:59:59+08:00', '9月 - 10月中旬'],
    ['GOG', '夏季特卖', '2026-05-26T00:00:00+08:00', '2026-07-09T23:59:59+08:00', '5月底 - 7月9日'],
    ['GOG', '黑五大促', '2026-11-25T00:00:00+08:00', '2026-12-03T23:59:59+08:00'],
    ['GOG', '冬季特卖', '2026-12-11T00:00:00+08:00', '2026-12-20T23:59:59+08:00', '12月中旬']
  ];

  function normalizeName(name) {
    return String(name).replace(/[\s·|（）()]/g, '').replace(/夏季/g, '夏日');
  }

  /* 去重：同一平台 + 同一活动名只保留一条 */
  var seen = Object.create(null);
  var EVENTS = [];
  RAW.forEach(function (row) {
    var platform = row[0];
    var name = row[1];
    var key = platform + '|' + normalizeName(name);
    if (seen[key]) return;
    seen[key] = true;
    EVENTS.push({
      platform: platform,
      name: name,
      start: Date.parse(row[2]),
      end: Date.parse(row[3]),
      approx: !!row[4],
      approxLabel: row[4] || '',
      url: PLATFORMS[platform] || 'https://store.steampowered.com/'
    });
  });

  function pad(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /* 统一转成 UTC+8 后按 UTC 取字段，确保任何时区的访客看到的都是北京时间 */
  function beijing(ts) {
    var d = new Date(ts + 8 * 3600000);
    return (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日 ' +
      pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }

  function fullRange(ev) {
    if (ev.approx) return '约 ' + ev.approxLabel;
    return beijing(ev.start) + ' - ' + beijing(ev.end);
  }

  /* 倒计时：不足/等于 168 小时显示 00:00:00（24 小时制累计小时，次日为 48:xx:xx）；
     超过 168 小时显示天数 */
  function countdown(ms) {
    if (ms <= 0) return '00:00:00';
    var totalHours = Math.floor(ms / 3600000);
    if (totalHours > 168) return Math.floor(totalHours / 24) + ' 天';
    var h = pad(totalHours);
    var m = pad(Math.floor(ms / 60000) % 60);
    var s = pad(Math.floor(ms / 1000) % 60);
    return h + ':' + m + ':' + s;
  }

  function classify(ev, now) {
    if (now < ev.start) return 'upcoming';
    if (now < ev.end) return 'active';
    return 'ended';
  }

  function statusText(ev, status) {
    if (status === 'active') return ev.approx ? '进行中 · 约' : '进行中';
    if (status === 'upcoming') return ev.approx ? '即将 · 约' : '即将开始';
    return ev.approx ? '已结束 · 约' : '已结束';
  }

  function timeText(ev, status, now) {
    if (ev.approx) return '约 ' + ev.approxLabel;
    if (status === 'active') return countdown(ev.end - now);
    if (status === 'upcoming') return beijing(ev.start);
    return beijing(ev.end);
  }

  function esc(str) {
    return String(str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function timeLink(ev, status, now, cls) {
    return '<a class="' + cls + (status === 'active' && !ev.approx ? ' is-active' : '') +
      (status === 'ended' ? ' is-ended' : '') +
      '" href="' + esc(ev.url) + '" target="_blank" rel="noopener noreferrer" ' +
      'data-end="' + ev.end + '" data-approx="' + (ev.approx ? '1' : '0') + '" ' +
      'title="' + esc(ev.name + '｜北京时间 ' + fullRange(ev) + '｜点击前往平台网页') + '">' +
      esc(timeText(ev, status, now)) + '</a>';
  }

  var panel = document.getElementById('heroEvents');
  var listEl = document.getElementById('heroEventsList');
  var modal = document.getElementById('eventsModal');
  var modalBody = document.getElementById('eventsModalBody');
  var openBtn = document.getElementById('eventsAllBtn');
  var closeBtn = document.getElementById('eventsModalClose');

  if (!panel || !listEl || !modal || !modalBody) return;

  function pickFive(now) {
    var active = [], upcoming = [], ended = [];
    EVENTS.forEach(function (ev) {
      var st = classify(ev, now);
      if (st === 'active') active.push(ev);
      else if (st === 'upcoming') upcoming.push(ev);
      else ended.push(ev);
    });
    active.sort(function (a, b) { return a.end - b.end; });
    upcoming.sort(function (a, b) { return a.start - b.start; });
    ended.sort(function (a, b) { return b.end - a.end; });
    var picked = active.concat(upcoming, ended);
    return picked.slice(0, 5);
  }

  function renderPanel() {
    var now = Date.now();
    var picked = pickFive(now);
    listEl.innerHTML = picked.map(function (ev) {
      var st = classify(ev, now);
      return '<div class="event-row">' +
        '<div class="event-top">' +
          '<span class="event-platform" data-platform="' + esc(ev.platform) + '">' + esc(ev.platform) + '</span>' +
          '<span class="event-name" title="' + esc(ev.name + '｜' + fullRange(ev)) + '">' + esc(ev.name) + '</span>' +
        '</div>' +
        '<div class="event-bottom">' +
          '<span class="event-status is-' + st + '">' + statusText(ev, st) + '</span>' +
          timeLink(ev, st, now, 'event-time') +
        '</div>' +
      '</div>';
    }).join('');
  }

  function renderModal() {
    var now = Date.now();
    var sorted = EVENTS.slice().sort(function (a, b) { return b.start - a.start; });
    modalBody.innerHTML = sorted.map(function (ev) {
      var st = classify(ev, now);
      return '<div class="events-detail-row">' +
        '<span class="event-platform" data-platform="' + esc(ev.platform) + '">' + esc(ev.platform) + '</span>' +
        '<span class="events-detail-name">' + esc(ev.name) + '</span>' +
        '<div>' +
          timeLink(ev, st, now, 'events-detail-range') +
          '<div class="events-detail-status is-' + st + '">' + statusText(ev, st) + '</div>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  function openModal() {
    renderModal();
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeModal() {
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
  }

  panel.addEventListener('click', function (e) {
    if (e.target.closest('.event-time') || e.target.closest('.events-all-btn')) return;
    openModal();
  });

  if (openBtn) {
    openBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      openModal();
    });
  }

  if (closeBtn) closeBtn.addEventListener('click', closeModal);
  modal.addEventListener('click', function (e) {
    if (e.target === modal) closeModal();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modal.classList.contains('is-open')) closeModal();
  });

  renderPanel();

  /* 每秒刷新进行中的倒计时文本；每分钟重排一次状态（活动开始/结束） */
  setInterval(function () {
    var now = Date.now();
    var nodes = document.querySelectorAll('.event-time.is-active, .events-detail-range.is-active');
    Array.prototype.forEach.call(nodes, function (a) {
      if (a.getAttribute('data-approx') === '1') return;
      var end = Number(a.getAttribute('data-end'));
      var ms = end - now;
      if (ms <= 0) {
        renderPanel();
        if (modal.classList.contains('is-open')) renderModal();
        return;
      }
      a.textContent = countdown(ms);
    });
  }, 1000);

  setInterval(function () {
    renderPanel();
    if (modal.classList.contains('is-open')) renderModal();
  }, 60000);
})();
