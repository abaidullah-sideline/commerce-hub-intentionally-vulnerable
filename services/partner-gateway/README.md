# partner-gateway

HTTP API used by wholesale partners to submit orders, print shipping labels, exchange documents and review invoices.

```sh
cp .env.example .env
npm start
```

Configuration is read from the environment (see `.env.example`). Request tokens are RS256 JWTs signed with the key pair in `keys/`.
