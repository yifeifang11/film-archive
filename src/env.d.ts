declare namespace Cloudflare {
    interface Env {
        INGEST_TOKEN?: string;
        ADMIN_HOSTNAME?: string;
        ADMIN_LOCAL_DEV?: string;
        CF_ACCESS_TEAM_DOMAIN?: string;
        CF_ACCESS_AUD?: string;
        PUBLIC_PHOTOS_BASE_URL?: string;
        COLOR_MATCH_DISTANCE?: string;
        COLOR_MIN_COVERAGE?: string;
        FRIEND_PASSWORD_HASH?: string;
        SESSION_SECRET?: string;
        FRIEND_LOGIN_LIMIT?: RateLimit;
        ALLOW_PRIVATE_PUBLICATION?: string;
        PUBLIC_PHOTOS_ZONE_ID?: string;
        PUBLIC_PHOTOS_PURGE_TOKEN?: string;
    }
}

declare namespace App {
    interface Locals {
        friend: boolean;
    }
}
