# Self-hosted access control

ComicPedia keeps the local single-user workflow open by default. The server does not enable an account system unless both of these environment variables are set.

```dotenv
COMICPEDIA_AUTH_USER=admin
COMICPEDIA_AUTH_PASSWORD=replace-with-a-long-random-password
```

When configured, the middleware requires HTTP Basic authentication for the application and API routes. `/api/health` and `/api/ready` remain public so Docker and reverse proxies can perform liveness and readiness checks. API responses use `Cache-Control: no-store`.

Mutating API requests are checked for cross-site origins. Same-origin browser requests continue to work, and command-line clients can omit `Origin` while still using the configured credentials.

`ADMIN_TOKEN` remains the backup archive credential for compatibility. Backup requests can send `X-ComicPedia-Admin-Token: <ADMIN_TOKEN>`, which lets the browser keep site HTTP Basic credentials in the `Authorization` header. Existing scripts that send `Authorization: Bearer <ADMIN_TOKEN>` remain supported when site authentication is unset. Site authentication does not make backup routes anonymously accessible. When site authentication is enabled, backup requests must satisfy both the site Basic authentication challenge and the backup token check.

Run the app behind HTTPS when it is reachable beyond the local machine. Basic credentials are sent with each request, so the connection must be encrypted outside a trusted local network.
