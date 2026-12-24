# HTTPS and reverse proxies

ThiccASSets works over plain HTTP on your home network, over a VPN, or behind a reverse proxy with HTTPS. The container itself speaks only HTTP.

| How you open it                      | Good for                                                    | Limits                                                                                                                                                                      |
| ------------------------------------ | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `http://server:8080`                 | Trying it out, or a home network you trust                  | Anybody on the network could read the traffic. Browsers will block some phone features planned for later: the live camera, push notifications, passkeys and offline install |
| A VPN such as WireGuard or Tailscale | Using it away from home, without opening it to the internet | The same browser limits, unless the VPN also gives you HTTPS, as Tailscale can                                                                                              |
| HTTPS through a reverse proxy        | Everything                                                  | You need a domain name or your own certificate                                                                                                                              |

Do not open port 8080 to the internet. If people should reach ThiccASSets from outside without a VPN, use HTTPS.

## What to set

In `.env`:

```sh
TRUST_PROXY=true
```

This tells ThiccASSets to believe the proxy about who the visitor is and whether they used HTTPS. With it, sign-in limits apply to each visitor and not to all of them together, and cookies are marked secure. It believes only the nearest proxy, and only one on a private address.

If the proxy has a public address, or there are two proxies in a row, list their addresses instead: `TRUST_PROXY=172.18.0.2,203.0.113.10`.

**Leave it at `false` if there is no proxy.**

## Examples

These are the standard settings for each proxy. Replace the names with yours.

### Caddy

```
things.example.com {
	reverse_proxy thiccassets:8080
}
```

### Nginx

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name things.example.com;
    # ssl_certificate and ssl_certificate_key go here

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 0;
    }
}
```

### Nginx Proxy Manager

Add a proxy host with scheme `http`, your server's address and port `8080`. Under **SSL**, choose a certificate and **Force SSL**.

### Traefik

```yaml
labels:
  traefik.enable: "true"
  traefik.http.routers.thiccassets.rule: Host(`things.example.com`)
  traefik.http.routers.thiccassets.tls.certresolver: letsencrypt
  traefik.http.services.thiccassets.loadbalancer.server.port: "8080"
```

## Uploading large files

Some proxies refuse files above a certain size. Adding a photo or document, or uploading a backup, then fails with a message about the proxy.

- **Nginx** allows 1 MB unless you say otherwise. Add `client_max_body_size 0;` inside `location /`.
- **Nginx Proxy Manager** allows 2 GB. For more, add the same line under **Advanced**.
- **Caddy and Traefik** have no limit.
- **Cloudflare** allows 100 MB on its Free and Pro plans. For a larger file, open ThiccASSets by its own address at home.

## "The server did not accept this address"

ThiccASSets refuses changes that seem to come from another website. If the proxy does not pass on the name in the address bar, every change looks that way. Make the proxy pass on the `Host` header, or set `PUBLIC_URL` to the address people use.

ThiccASSets has to have a host name of its own. It cannot run under a path such as `example.com/things`.
