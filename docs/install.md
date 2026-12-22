# Installing ThiccASSets

You need a computer that runs Docker, and nothing else: no database server, no cloud account, no internet connection once the image is downloaded. Images exist for AMD64 (most PCs and servers) and ARM64 (such as a Raspberry Pi 4 or 5 with a 64-bit system).

**What has been tested:** Docker and Docker Compose on Linux, on both processors, with every change. The steps for named platforms below follow how those platforms install any container, but **nobody has confirmed them on real hardware yet**, except where a heading says so. If you try one, please [tell us how it went](https://github.com/white-puma/thiccASSets/issues/new/choose).

## Docker Compose

1. Make a folder and download the Compose file into it:

   ```sh
   mkdir thiccassets && cd thiccassets
   curl -O https://raw.githubusercontent.com/white-puma/thiccASSets/main/docker-compose.yml
   ```

2. Start it:

   ```sh
   docker compose up -d
   ```

3. Open `http://<your server>:8080`. The first visit asks you to create your account and household. **Do this straight away**, because the first person to open the page becomes the administrator. After that, nobody can join without an invitation.

Your data is in the `data` folder beside the Compose file. To change the port, time zone or folder, see [Configuration](configuration.md).

## Plain Docker

```sh
docker run -d --name thiccassets --restart unless-stopped \
  -p 8080:8080 -v /srv/thiccassets:/data -e TZ=Australia/Sydney \
  ghcr.io/white-puma/thiccassets:latest
```

## The settings every platform asks for

| Setting                     | Value                                                          |
| --------------------------- | -------------------------------------------------------------- |
| Image                       | `ghcr.io/white-puma/thiccassets:latest`                        |
| Container port              | `8080` (TCP)                                                   |
| Folder inside the container | `/data`                                                        |
| Variables                   | `TZ`, and `PUID` and `PGID` if your platform has its own users |

Always put `/data` on a **local disk**. The database can be damaged on a network share (SMB or NFS). Backups may be on a share: see [Backups](backups.md#keeping-copies-somewhere-else).

## Portainer _(not tested yet)_

**Stacks → Add stack**, paste [docker-compose.yml](../docker-compose.yml), and change `./data` to a full path such as `/srv/thiccassets`. Add any settings from [.env.example](../.env.example) under **Environment variables**, then **Deploy the stack**.

## Unraid

**With one command** _(confirmed on a real Unraid server)_: open the terminal with the **>\_** button at the top right, and paste this:

```sh
docker run -d --name ThiccASSets --restart unless-stopped \
  -p 8090:8080 -v /mnt/user/appdata/thiccassets:/data \
  -e PUID=99 -e PGID=100 -e TZ=Australia/Sydney \
  ghcr.io/white-puma/thiccassets:latest
```

Then open the **Docker** tab, click the peach, and choose **WebUI**.

Unraid lists a container started this way as **3rd Party** and has no update button for it. To update, fetch the new image and start again on the same folder, which keeps your data:

```sh
docker pull ghcr.io/white-puma/thiccassets:latest && docker rm -f ThiccASSets
```

Then paste the first command again.

**With Unraid's form** _(not tested yet)_, which gives you the update button:

1. Open the **Docker** tab and choose **Add Container**.
2. Fill in:

   | Field        | Value                                   |
   | ------------ | --------------------------------------- |
   | Name         | `ThiccASSets`                           |
   | Repository   | `ghcr.io/white-puma/thiccassets:latest` |
   | Network Type | `Bridge`                                |

3. Choose **Add another Path, Port, Variable, Label or Device** once for each of these:

   | Config Type | Name     | In the container       | On the server                             |
   | ----------- | -------- | ---------------------- | ----------------------------------------- |
   | Port        | Web page | Container Port `8080`  | Host Port `8090`, or any free port        |
   | Path        | Data     | Container Path `/data` | Host Path `/mnt/user/appdata/thiccassets` |
   | Variable    | User     | Key `PUID`             | Value `99`                                |
   | Variable    | Group    | Key `PGID`             | Value `100`                               |

4. Choose **Apply**. The form passes on Unraid's own time zone.

Keep the `appdata` share on a pool, not on the array.

The logo and the **WebUI** entry come with the image, so there is nothing to fill in for them. Unraid downloads the logo from GitHub once. If it shows a question mark instead, choose **Check for Updates** at the bottom of the Docker tab.

To run a [command](configuration.md#commands) such as `thiccassets reset-link you@example.com`, click the container's icon and choose **Console**. A template that fills in the form is [planned](backlog.md).

## TrueNAS _(not tested yet)_

In **Apps → Discover Apps**, choose **Custom App** and enter the image, port and folder from the table above, or choose **Install via YAML** and paste the Compose file with full paths. Use a dataset for `/data`, and set `PUID` and `PGID` to its owner. The `apps` user is usually `568`.

## HexOS _(not tested yet)_

HexOS runs on top of TrueNAS, so the TrueNAS steps should work from its TrueNAS interface. We could not confirm this from the HexOS documentation.

## Synology and QNAP _(not tested yet)_

- **Synology:** Container Manager → **Project → Create**, choose a folder such as `/volume1/docker/thiccassets`, and paste the Compose file. Set `PUID` and `PGID` to a user who may write there. `id <name>` over SSH shows the numbers.
- **QNAP:** Container Station → **Applications → Create**, and paste the Compose file with full paths.

## Proxmox VE _(not tested yet)_

Make a small virtual machine with Debian or Ubuntu, install Docker in it, and follow [Docker Compose](#docker-compose). One processor core and 1 GB of memory are plenty. Proxmox can also run container images directly, but calls that a technology preview, so we do not recommend it for data you care about.

## Which image to use

| Tag      | What it is                                                                |
| -------- | ------------------------------------------------------------------------- |
| `latest` | The newest release                                                        |
| `0.1`    | The newest 0.1 release, with fixes only                                   |
| `0.1.0`  | Exactly that release, for ever                                            |
| `edge`   | The newest unreleased code. It can be broken. Do not use it for real data |

## Next steps

- [Open it from outside, or over HTTPS](https.md)
- [Know how your backups work](backups.md)
- [Upgrade to a newer version](upgrading.md)
