---
"@expressots/cli": patch
---

The Compose file of `expressots containerize` asks for the database password, and in production and staging only the application reaches the database and Redis.

- Set `POSTGRES_PASSWORD` in the shell or in `.env`: `docker compose up` stops without it. `DATABASE_URL` is made from it, so use letters and digits only, as `openssl rand -hex 24` prints.
- Development starts with nothing set. The ports of the database, Redis and the debugger are on `127.0.0.1`, for tools on the same machine.
- The Kubernetes secrets of `expressots migrate` have empty values to fill in.

A file that was generated earlier stays as it is until the command runs again with `--force`; without it, `containerize` names the lines to change. PostgreSQL keeps the password that its volume was first started with, so after `--force` give it the new one, or the application cannot connect:

```bash
docker compose up -d db
docker compose exec db psql -U postgres -c "ALTER USER postgres PASSWORD 'the new one'"
```
