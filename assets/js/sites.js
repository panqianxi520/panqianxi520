/* ==========================================================================
   sites.js — MOD 站点集合页：搜索 + 分类筛选
   依赖：mods.html 里的 #siteGrid / #siteSearch / .filter-chip 等
   支持地址栏参数：mods.html?q=我的世界&cat=mc  （便于分享筛选结果）
   对外接口：window.GameWikiSites.refresh()  —— 动态卡片（社区收录）加入后重建索引
   ========================================================================== */
(function () {
  'use strict';

  var grid = document.getElementById('siteGrid');
  if (!grid) return;

  var input = document.getElementById('siteSearch');
  var clearBtn = document.getElementById('siteClear');
  var countEl = document.getElementById('siteCount');
  var emptyEl = document.getElementById('sitesEmpty');
  var resetBtn = document.getElementById('sitesReset');
  var addCard = document.getElementById('addSiteCard');
  var chips = Array.prototype.slice.call(document.querySelectorAll('.filter-chip'));

  /* 分类代码 → 显示名称（用于让“综合站”“我的世界”这类词也能搜到） */
  var CAT_NAMES = {
    general: '综合站',
    mc: '我的世界 minecraft',
    game: '单游戏专区',
    tool: '工具与整合',
    cn: '中文站 国内',
    adult: '成人向 18+'
  };

  var validFilters = { all: true };
  chips.forEach(function (chip) {
    var f = chip.getAttribute('data-filter');
    if (f) validFilters[f] = true;
  });

  var cards = [];
  var total = 0;
  var activeFilter = 'all';

  /* ---------- 收集卡片并重建检索文本（初始 + 动态新增后都要跑） ---------- */
  function collectCards() {
    cards = Array.prototype.slice.call(grid.querySelectorAll('.site-card'));
    total = cards.length;

    cards.forEach(function (card, index) {
      var cats = (card.getAttribute('data-cats') || '').split(/\s+/).filter(Boolean);
      card._cats = cats;
      card._index = index;

      var catText = cats.map(function (c) { return CAT_NAMES[c] || ''; }).join(' ');
      var raw = [
        card.textContent || '',
        card.getAttribute('data-keywords') || '',
        catText
      ].join(' ');

      card._text = raw.toLowerCase().replace(/\s+/g, ' ').trim();
    });
  }

  function readParams() {
    var q = '';
    var cat = 'all';
    try {
      var params = new URLSearchParams(window.location.search);
      q = (params.get('q') || '').trim();
      var c = (params.get('cat') || '').trim();
      if (validFilters[c]) cat = c;
    } catch (err) {
      /* 老浏览器不支持 URLSearchParams，忽略即可 */
    }
    return { q: q, cat: cat };
  }

  function syncUrl(q) {
    if (!window.history || !window.history.replaceState) return;
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
    try {
      var params = new URLSearchParams();
      if (q) params.set('q', q);
      if (activeFilter !== 'all') params.set('cat', activeFilter);
      var query = params.toString();
      var next = window.location.pathname + (query ? '?' + query : '') + window.location.hash;
      window.history.replaceState(null, '', next);
    } catch (err) {
      /* 地址栏同步失败不影响搜索功能 */
    }
  }

  /* ---------- 应用筛选 ---------- */
  function apply() {
    var q = input ? input.value.trim() : '';
    var terms = q ? q.toLowerCase().split(/\s+/).filter(Boolean) : [];
    var shown = 0;

    cards.forEach(function (card) {
      var catOk = activeFilter === 'all' || card._cats.indexOf(activeFilter) !== -1;
      var qOk = true;

      if (catOk && terms.length) {
        for (var i = 0; i < terms.length; i++) {
          if (card._text.indexOf(terms[i]) === -1) {
            qOk = false;
            break;
          }
        }
      }

      var show = catOk && qOk;
      card.hidden = !show;

      if (show) {
        shown += 1;
        card.classList.add('is-in');
        card.style.setProperty('--d', '0s');
      }
    });

    /* “收录更多”入口不进搜索结果：搜索/筛选时收起，默认展示 */
    if (addCard) addCard.hidden = !!q || activeFilter !== 'all';

    if (clearBtn) clearBtn.hidden = !q;

    if (countEl) {
      if (!q && activeFilter === 'all') {
        countEl.textContent = '共 ' + total + ' 个站点';
      } else {
        countEl.innerHTML = '显示 <strong>' + shown + '</strong> / ' + total + ' 个站点';
      }
    }

    if (emptyEl) emptyEl.hidden = shown !== 0;

    syncUrl(q);
  }

  /* ---------- 分类按钮 ---------- */
  function setFilter(filter) {
    if (!validFilters[filter]) filter = 'all';
    activeFilter = filter;

    chips.forEach(function (chip) {
      var on = chip.getAttribute('data-filter') === filter;
      chip.classList.toggle('is-active', on);
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  chips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      setFilter(chip.getAttribute('data-filter'));
      apply();
    });
  });

  /* ---------- 搜索框 ---------- */
  if (input) {
    input.addEventListener('input', apply);

    input.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && input.value) {
        input.value = '';
        apply();
      }
    });
  }

  var form = document.getElementById('siteSearchForm');
  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      apply();
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      if (!input) return;
      input.value = '';
      apply();
      input.focus();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      if (input) input.value = '';
      setFilter('all');
      apply();
      if (input) input.focus();
    });
  }

  /* ---------- 初始化：读取地址栏参数 ---------- */
  collectCards();
  var init = readParams();
  if (input) input.value = init.q;
  setFilter(init.cat);
  apply();

  /* ---------- 供动态卡片（社区收录）调用 ---------- */
  window.GameWikiSites = {
    refresh: function () {
      collectCards();
      apply();
    }
  };
})();
