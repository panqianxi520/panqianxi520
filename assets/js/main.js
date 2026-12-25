/* ==========================================================================
   main.js — 个人网站交互（零依赖、无需构建）
   功能：阅读进度条 / 页头滚动状态 / 移动端菜单 / 滚动进入动画 /
         导航高亮 / 回到顶部 / 页脚年份
   ========================================================================== */
(function () {
  'use strict';

  var docEl = document.documentElement;
  var reduceMotion = false;

  if (window.matchMedia) {
    reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /* 标记 JS 可用：样式里的 .js .reveal 才会启用进入动画，避免无脚本时内容被隐藏 */
  docEl.classList.add('js');

  /* ---------- 页脚年份 ---------- */
  var yearNodes = document.querySelectorAll('[data-year]');
  var thisYear = String(new Date().getFullYear());
  Array.prototype.forEach.call(yearNodes, function (el) {
    el.textContent = thisYear;
  });

  /* ---------- 元素引用 ---------- */
  var header = document.getElementById('header');
  var progress = document.getElementById('progress');
  var toTop = document.getElementById('toTop');
  var nav = document.getElementById('nav');
  var menuBtn = document.getElementById('menuBtn');

  /* ---------- 滚动相关：进度条 / 页头状态 / 回到顶部按钮 ---------- */
  var ticking = false;

  function onScroll() {
    ticking = false;
    var y = window.pageYOffset || docEl.scrollTop || 0;
    var scrollable = docEl.scrollHeight - window.innerHeight;
    var ratio = scrollable > 0 ? Math.min(Math.max(y / scrollable, 0), 1) : 0;

    if (progress) {
      progress.style.width = (ratio * 100).toFixed(2) + '%';
    }
    if (header) {
      header.classList.toggle('is-scrolled', y > 12);
    }
    if (toTop) {
      toTop.classList.toggle('is-visible', y > 480);
    }
  }

  function requestScroll() {
    if (ticking) return;
    ticking = true;
    if (window.requestAnimationFrame) {
      window.requestAnimationFrame(onScroll);
    } else {
      window.setTimeout(onScroll, 16);
    }
  }

  window.addEventListener('scroll', requestScroll, { passive: true });
  window.addEventListener('resize', requestScroll);
  window.addEventListener('load', onScroll);
  onScroll();

  /* ---------- 回到顶部 ---------- */
  if (toTop) {
    toTop.addEventListener('click', function () {
      if (window.scrollTo) {
        try {
          window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
        } catch (err) {
          window.scrollTo(0, 0);
        }
      } else {
        window.scrollTo(0, 0);
      }
    });
  }

  /* ---------- 移动端菜单 ---------- */
  function isMenuOpen() {
    return !!(menuBtn && menuBtn.getAttribute('aria-expanded') === 'true');
  }

  function setMenu(open) {
    if (!nav || !menuBtn) return;
    nav.classList.toggle('is-open', open);
    menuBtn.classList.toggle('is-open', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuBtn.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
  }

  if (nav && menuBtn) {
    menuBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      setMenu(!isMenuOpen());
    });

    Array.prototype.forEach.call(nav.querySelectorAll('a'), function (link) {
      link.addEventListener('click', function () {
        setMenu(false);
      });
    });

    document.addEventListener('click', function (event) {
      if (!isMenuOpen()) return;
      if (nav.contains(event.target) || menuBtn.contains(event.target)) return;
      setMenu(false);
    });

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !isMenuOpen()) return;
      setMenu(false);
      menuBtn.focus();
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 860 && isMenuOpen()) setMenu(false);
    });
  }

  /* ---------- 滚动进入动画 ---------- */
  var revealNodes = Array.prototype.slice.call(document.querySelectorAll('.reveal'));

  if (revealNodes.length) {
    if (reduceMotion || !('IntersectionObserver' in window)) {
      revealNodes.forEach(function (el) {
        el.classList.add('is-in');
      });
    } else {
      var revealObserver = new IntersectionObserver(
        function (entries, observer) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('is-in');
            observer.unobserve(entry.target);
          });
        },
        { threshold: 0.12, rootMargin: '0px 0px -6% 0px' }
      );

      revealNodes.forEach(function (el) {
        revealObserver.observe(el);
      });
    }
  }

  /* ---------- 导航高亮：滚动到哪个区块就点亮对应菜单 ---------- */
  if (nav && 'IntersectionObserver' in window) {
    var navLinks = Array.prototype.slice.call(nav.querySelectorAll('a[href^="#"]'));
    var linkBySection = {};
    var watchedSections = [];

    navLinks.forEach(function (link) {
      var id = link.getAttribute('href').slice(1);
      var section = id ? document.getElementById(id) : null;
      if (!section) return;
      linkBySection[id] = link;
      watchedSections.push(section);
    });

    if (watchedSections.length) {
      var sectionObserver = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            navLinks.forEach(function (link) {
              link.classList.remove('is-active');
            });
            var active = linkBySection[entry.target.id];
            if (active) active.classList.add('is-active');
          });
        },
        { rootMargin: '-45% 0px -50% 0px', threshold: 0 }
      );

      watchedSections.forEach(function (section) {
        sectionObserver.observe(section);
      });
    }
  }
})();
