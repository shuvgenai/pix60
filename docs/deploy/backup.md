# Back up and restore

Everything Pix60 owns is in one folder, `data/` (Docker volume `pix60-data`):

| Item | Holds |
|---|---|
| `pix60.db` | Blog, analytics, Instagram/LinkedIn connections, your encrypted API keys, the admin password hash |
| `.secret` | The key that decrypts the items above |
| `profile/` | Brand profile and logo |
| `jobs/`, `carousels/`, `exports/` | Every run and published deck |
| `agents/` | Your edited agent instructions |

> **Back up `pix60.db` and `.secret` together.** With a database but no matching `.secret`, every saved key and connection reads as "re-enter" and you must paste and reconnect them all.

## Docker

Back up (works while running; for the cleanest copy run `docker stop pix60` first):

```sh
docker run --rm -v pix60-data:/data -v "$PWD":/backup busybox tar czf /backup/pix60-backup.tgz -C /data .
```

Restore into an empty volume:

```sh
docker stop pix60
docker run --rm -v pix60-data:/data -v "$PWD":/backup busybox sh -c "cd /data && tar xzf /backup/pix60-backup.tgz"
docker start pix60
```

On Coolify or a compose file the volume name may carry a prefix. Check with `docker volume ls`.

## No Docker

Stop Pix60 (`pix60 stop`) and copy the whole `data/` folder, including the hidden `.secret` file.

## Make it automatic (Linux server)

Daily at 03:00, keep 14 days:

```sh
0 3 * * * docker run --rm -v pix60-data:/data -v /home/ubuntu/pix60-backups:/backup busybox tar czf /backup/pix60-$(date +\%F).tgz -C /data . && find /home/ubuntu/pix60-backups -name 'pix60-*.tgz' -mtime +14 -delete
```

A backup on the same disk dies with the disk. Copy the folder off the server too (an S3 bucket or another machine).

## Lost the admin password

Remove the stored password, then restart so Pix60 prints a new setup token (or applies `PIX60_ADMIN_PASSWORD`):

```sh
docker exec pix60 node -e "const D=require('better-sqlite3');new D('/app/data/pix60.db').prepare(\"delete from app_settings where key='ADMIN_PASSWORD_HASH'\").run()"
docker restart pix60
docker logs pix60 | grep -A2 "No admin password"
```

Then open `/setup`.
