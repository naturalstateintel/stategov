#!/bin/sh
set -eu

# Generate runtime /usr/share/nginx/html/config.js from SG_* environment variables.
# Defaults to zero-auth single-user local mode on the bundled Arkansas sample session.
js_escape() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

SG_EDITION="${SG_EDITION:-community}"
SG_APP_URL="${SG_APP_URL:-}"
SG_HOME_URL="${SG_HOME_URL:-./}"
SG_AUTH_WALL_HOST="${SG_AUTH_WALL_HOST:-}"
SG_PLATFORM_API="${SG_PLATFORM_API:-}"
SG_MEDIA_API="${SG_MEDIA_API:-}"
SG_CLIP_API="${SG_CLIP_API:-}"
SG_WHIP_API="${SG_WHIP_API:-}"
SG_LIVE_FEED_API="${SG_LIVE_FEED_API:-}"
SG_FEEDBACK_API="${SG_FEEDBACK_API:-}"
SG_MCP_URL="${SG_MCP_URL:-}"
SG_CLERK_PUBLISHABLE_KEY="${SG_CLERK_PUBLISHABLE_KEY:-}"
SG_SECURITY_CONTACT="${SG_SECURITY_CONTACT:-security@naturalstateintel.com}"
SG_AUTH_MODE="${SG_AUTH_MODE:-local}"
SG_DEFAULT_MODE="${SG_DEFAULT_MODE:-past}"
SG_LIVE_DATA_POINTER="${SG_LIVE_DATA_POINTER:-false}"

cat > /usr/share/nginx/html/config.js <<EOF
(function () {
  "use strict";
  window.SG_CONFIG = Object.assign({
    edition: "$(js_escape "$SG_EDITION")",
    appUrl: "$(js_escape "$SG_APP_URL")",
    homeUrl: "$(js_escape "$SG_HOME_URL")",
    authWallHost: "$(js_escape "$SG_AUTH_WALL_HOST")",
    platformApi: "$(js_escape "$SG_PLATFORM_API")",
    mediaApi: "$(js_escape "$SG_MEDIA_API")",
    clipApi: "$(js_escape "$SG_CLIP_API")",
    whipApi: "$(js_escape "$SG_WHIP_API")",
    liveFeedApi: "$(js_escape "$SG_LIVE_FEED_API")",
    feedbackApi: "$(js_escape "$SG_FEEDBACK_API")",
    mcpUrl: "$(js_escape "$SG_MCP_URL")",
    clerkPublishableKey: "$(js_escape "$SG_CLERK_PUBLISHABLE_KEY")",
    securityContact: "$(js_escape "$SG_SECURITY_CONTACT")",
    authMode: "$(js_escape "$SG_AUTH_MODE")",
    defaultMode: "$(js_escape "$SG_DEFAULT_MODE")",
    liveDataPointer: $([ "$SG_LIVE_DATA_POINTER" = "true" ] && echo "true" || echo "false"),
    features: {},
  }, window.SG_CONFIG || {});
})();
EOF

exec nginx -g "daemon off;"
