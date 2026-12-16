/* Sign-in's one setting: which Clerk instance the app signs people in with.
   Reads window.SG_CONFIG.clerkPublishableKey (set in app/config.js). When empty (the open-source
   local-mode default), window.SG_CLERK has no script URL and zero Clerk network calls are made. */
(function () {
  "use strict";
  var CFG = window.SG_CONFIG || {};
  var KEY = typeof CFG.clerkPublishableKey === "string" ? CFG.clerkPublishableKey.trim() : "";
  var host = "";
  if (KEY) {
    try { host = atob(KEY.split("_")[2] || "").replace(/\$$/, ""); } catch (e) { /* invalid key: sign-in stays off */ }
  }
  /* Never use a URL supplied by a visitor for the public site or for logout. */
  var publicHome = "";
  if (CFG.edition === "hosted" && CFG.homeUrl && !window.ReactNativeWebView) {
    try {
      var url = new URL(CFG.homeUrl);
      if (url.protocol === "https:") publicHome = url.href;
    } catch (e) { /* an unconfigured installation stays in the app */ }
  }
  window.SG_CLERK = {
    publicHome: publicHome,
    key: KEY,
    host: host,
    script: host ? "https://" + host + "/npm/@clerk/clerk-js@5/dist/clerk.browser.js" : "",
    /* the reader's chosen organization, per account, on this device: { u: user id, o: organization id } */
    orgKey: "sg1:auth_org"
  };
})();
