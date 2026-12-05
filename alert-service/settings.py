"""Env-loaded configuration for the alert service."""

import os

from mongo_auth import service_uri


MONGO_URI = service_uri(os.environ.get("MONGO_URI", "mongodb://localhost:27017/"))
MONGO_ALERTS_DB_NAME = os.environ.get("MONGO_ALERTS_DB_NAME", "tesco_alerts")

# Gateway-mediated Keycloak access.
# KC_INTERNAL_BASE_URL points to the gateway's internal proxy, NOT directly to Keycloak.
# The gateway validates the X-Internal-Token and proxies to Keycloak internally.
GATEWAY_INTERNAL_URL = os.environ.get(
    "GATEWAY_INTERNAL_URL", "http://gavaller-backend-gateway:8080"
).rstrip("/")
GATEWAY_INTERNAL_TOKEN = os.environ.get("GATEWAY_INTERNAL_TOKEN", "")

KC_INTERNAL_BASE_URL = os.environ.get(
    "KC_INTERNAL_BASE_URL", f"{GATEWAY_INTERNAL_URL}/internal/keycloak"
).rstrip("/")
KC_JWKS_URL = os.environ.get(
    "KC_JWKS_URL", f"{KC_INTERNAL_BASE_URL}/certs"
).rstrip("/")
KC_USERINFO_URL = os.environ.get(
    "KC_USERINFO_URL", f"{KC_INTERNAL_BASE_URL}/userinfo"
).rstrip("/")
KC_ISSUER = os.environ.get(
    "KC_ISSUER", "https://auth.gavaller.com/realms/backend-ecosystem"
).rstrip("/")
KC_CLIENT_ID = os.environ.get("KC_CLIENT_ID", "gateway-client")
KC_AUDIENCE = os.environ.get("KC_AUDIENCE", "gavaller-api")

KC_ADMIN_BASE_URL = os.environ.get(
    "KC_ADMIN_BASE_URL", GATEWAY_INTERNAL_URL
).rstrip("/")
KEYCLOAK_REALM = os.environ.get("KEYCLOAK_REALM", "tesco-tracker")
KC_ADMIN_CLIENT_ID = os.environ.get("KC_ADMIN_CLIENT_ID", "tesco-alert-admin")
KC_ADMIN_CLIENT_SECRET = os.environ.get("KC_ADMIN_CLIENT_SECRET", "")

INTERNAL_TRIGGER_TOKEN = os.environ.get("INTERNAL_TRIGGER_TOKEN", "")

RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "")
RESEND_FROM = os.environ.get("RESEND_FROM", "alerts@example.com")
RESEND_REPLY_TO = os.environ.get("RESEND_REPLY_TO", "") or None

# Where the links in alert emails point.
PUBLIC_SITE_URL = os.environ.get(
    "PUBLIC_SITE_URL", "https://price-tracker.gavaller.com"
).rstrip("/")
# Image hosts that refuse webmail image proxies; their product photos are
# embedded in the email instead of linked.
EMAIL_INLINE_IMAGE_HOSTS = {
    host.strip().lower()
    for host in os.environ.get("EMAIL_INLINE_IMAGE_HOSTS", "digitalcontent.api.tesco.com").split(",")
    if host.strip()
}

JWKS_TTL_SECONDS = int(os.environ.get("JWKS_TTL_SECONDS", "3600"))
RESEND_CONCURRENCY = int(os.environ.get("RESEND_CONCURRENCY", "5"))
TRIGGER_CHUNK_SIZE = int(os.environ.get("TRIGGER_CHUNK_SIZE", "500"))

KEYCLOAK_SYNC_CRON = os.environ.get("KEYCLOAK_SYNC_CRON", "0 3 * * *")
KEYCLOAK_SYNC_PAGE_SIZE = int(os.environ.get("KEYCLOAK_SYNC_PAGE_SIZE", "100"))

LOG_LEVEL = os.environ.get("LOG_LEVEL", "INFO")
