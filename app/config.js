/* StateGov Open-Source Runtime Configuration (window.SG_CONFIG).
   Defaults to zero-auth single-user local mode on the bundled Arkansas sample session:
   zero external API requests, zero authentication prompts, boots in seconds.
   In Docker, docker-entrypoint.sh overwrites this file from SG_* environment variables. */
(function () {
  "use strict";
  window.SG_CONFIG = Object.assign({
    edition: "community",
    appUrl: "",
    homeUrl: "./",
    authWallHost: "",
    platformApi: "",
    entitlementsApi: "",
    mediaApi: "",
    clipApi: "",
    whipApi: "",
    liveFeedApi: "",
    feedbackApi: "",
    mcpUrl: "",
    clerkPublishableKey: "",
    securityContact: "security@naturalstateintel.com",
    authMode: "local",
    liveDataPointer: false,
    features: {},
  }, window.SG_CONFIG || {});
})();
