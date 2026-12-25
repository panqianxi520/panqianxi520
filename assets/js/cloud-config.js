/* ==========================================================================
   游戏百科 · 云服务公开配置
   由 WorkBuddy 云服务分配给本应用（endpoint / publishableKey 均为公开值，
   真正的权限校验在服务端：数据库表已开启 RLS 且不向客户端开放任何权限，
   所有读写只通过受控的数据库函数完成）。

   bridgeSharecode：WorkBuddy 已发布站点的访问码。GitHub Pages 域名不在
   云服务允许的 Origin 白名单里，所以 qixuesuwangui.dpdns.org 上的页面会
   嵌入 https://game-wiki-51349.app.workbuddy.host/cloud-bridge.html?sharecode=...
   由它代为调用云函数（见 assets/js/auth.js 与 cloud-bridge.html）。
   重新发布 WorkBuddy 副本后如果访问码有变化，需要同步改这里并推送。
   ========================================================================== */
window.GAME_WIKI_CLOUD_CONFIG = Object.freeze({
  endpoint: 'https://game-wiki-51349.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_uL47VLdzdxPnIZ15SZ18q3_5wvLxHVPzDlfGU034HDQjp3Mo4p5QvKD',
  bridgeSharecode: 'G76B3RLCWD'
});
