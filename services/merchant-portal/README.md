# merchant-portal

Next.js App Router application used by marketplace sellers to manage listings, preview storefront pages, download settlement reports and track payouts. Staff use the `/api/admin` endpoints from the operations console.

Data lives in a local SQLite file (`MERCHANT_DB_PATH`). Sessions are opaque tokens stored in the `mp_session` cookie.
