# Troubleshooting

Start with the log. It never contains passwords, cookies or secret links.

```sh
docker logs --tail 50 thiccassets
```

| What you see                                                 | What to do                                                                                                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| The page does not open                                       | `docker ps` should say `healthy`. If it does, check the port and the server's firewall. If the container keeps restarting, the log says why |
| `The data folder /data is not writable` or `Cannot create …` | The folder belongs to somebody else. Set `PUID` and `PGID` to its owner, or change the owner                                                |
| `Some settings are not valid`                                | The next lines name each setting and the problem. See [Configuration](configuration.md)                                                     |
| `The data folder is on a network share`                      | Move the data to a local disk. The database can be damaged on SMB and NFS                                                                   |
| `This database was last used by a newer version`             | You started an older version. Go forward again, or see [Going back](upgrading.md#going-back)                                                |
| "The server did not accept this address"                     | Your reverse proxy changes the host name. See [HTTPS](https.md#the-server-did-not-accept-this-address)                                      |
| "Too many attempts"                                          | Sign-in allows 10 tries in 5 minutes from one address. Wait. If it affects everybody behind a proxy, set `TRUST_PROXY=true`                 |
| Everybody is signed out                                      | Normal after a restore, or if `secret.key` was lost                                                                                         |
| The nightly backup is at the wrong hour                      | Set `TZ`                                                                                                                                    |
| "The server has too little memory to read this picture"      | iPhone photos of 48 megapixels need about 1.5 GB for a moment. Give the container more, or set the iPhone to 12 or 24 megapixels            |

## Locked out

**Forgot a password:** any server administrator can make a one-time link under **Server → Accounts**. No email server is needed.

**No administrator can sign in:**

```sh
docker exec thiccassets thiccassets reset-link you@example.com
```

Open the link within 24 hours. It works once.

## Reporting a problem

[Open an issue](https://github.com/white-puma/thiccASSets/issues/new/choose) with the version (at the bottom of **Server**), how you installed it, and the lines from the log. For a security problem, see [SECURITY.md](../SECURITY.md) and do not open an issue.
