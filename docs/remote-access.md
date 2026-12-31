# Play away from home

**Goal:** reach your GameFlex from outside your home, on a phone's mobile data or at a friend's.

At home, on the same network, you need none of this: your devices reach GameFlex directly.

## Two ways

| | The built-in VPN (recommended) | An HTTPS proxy |
|---|---|---|
| GameFlex on the Internet | no: only the devices you add can reach it | yes: anyone can reach its sign-in page |
| On the router | one port: UDP `10204` | UDP `9201`–`9300`, and the proxy's HTTPS port |
| For each player | GameFlex OS and the GameFlex apps connect by themselves; any other device needs the WireGuard app | a browser, nothing else |
| You need | your home's public address, or a name pointing to it | a domain name and a certificate |

Two things travel between a player and your server: **the page and its controls** (port `10200`),
and **the game's picture and sound**, over WebRTC (UDP ports `9201` to `9300`). The VPN carries
both inside one encrypted tunnel; the proxy way opens both to the Internet.

## With the built-in VPN

GameFlex runs its own [WireGuard](https://www.wireguard.com) server. Nothing listens until you turn
it on. It links GameFlex OS, the GameFlex apps and other GameFlex servers to yours directly: no other
VPN server to run, no VPN client to install on each of them. One step stays yours: forwarding its port
on your router. A device that joins it opens GameFlex at the same address as at home, and reaches
GameFlex only: not the rest of your home network.

**Before you start:**

- GameFlex runs at home (see [Install GameFlex](install.md)).
- Your home's public address, or a domain name pointing straight to it. Most home connections change
  their address from time to time: a free dynamic DNS name keeps up with it. A name proxied by
  Cloudflare or another service does not work: the VPN does not go through them.
- Access to your router's port forwarding settings.

### 1. Turn it on

Sign in as an administrator, open **Advanced settings › Federation › VPN**, and choose **Built-in VPN**.

**Already running a VPN to your home** (on your router, a NAS…)? Leave it **Off**: GameFlex starts
no VPN of its own, and your devices go through yours. Let them reach the address of GameFlex
(`GAMEFLEX_PUBLIC_HOST`). GameFlex OS and the GameFlex apps do not connect to another VPN by
themselves.

### 2. Give its public address

On the same page, **Public address**: your home's public IP address, or the name pointing to it.
Add `:port` only if your router forwards another outside port than the VPN's port. Until then, its state reads
*Waiting for the public address*.

### 3. Forward one port on your router

Forward **the VPN's UDP port**, `10204` unless you changed it (**Advanced settings › Federation › VPN** shows it), to
the address of your GameFlex computer (`GAMEFLEX_PUBLIC_HOST`). Nothing else: never forward `10200`, `10201` or the
video ports.

To use another port, choose it before turning the VPN on:
- on a server: `GAMEFLEX_VPN_PORT` in `.env` (`launch.sh` asks for it when it installs), then `./launch.sh`;
- on GameFlex OS, the GameFlex app on a PC or the Android app: on the app's home screen, **Server › VPN port**.
  Changing it restarts the server.

### 4. Add your devices

**GameFlex OS, the GameFlex app on a PC (AppImage), the Android app and GameFlex FE on Android**
ask your server for their tunnel by themselves, with the access they joined it with (a pairing code
or an invitation). Turn on **My account › Federation › This device's VPN** on the device, and open GameFlex once at
home: the device gets its tunnel there. Away from home, it tries your server directly first, and goes
through the VPN only when the server does not answer.

- On Android, the first time, Android asks to let GameFlex open a VPN. Android keeps only one VPN at
  a time: another VPN app in use is turned off.
- With the AppImage, the PC needs NetworkManager (most Linux desktops have it), and the system asks
  for your password the first time.
- In a browser (an iPhone, a TV's browser, a PC without the app), a page cannot open a VPN. Use the
  WireGuard app, as below.

**Any other device** (an iPhone, a PC without GameFlex):

1. In **Advanced settings › Federation › VPN**, choose **Add a device**, and give it a name you will recognize (*Anna's
   phone*).
2. GameFlex shows its QR code and its configuration file, **only once**.
3. On a phone or a tablet, install the WireGuard app (Android, iOS), tap **+**, then scan the QR
   code. On a computer, install WireGuard, then import the file.

### 5. Play

On a GameFlex device, open GameFlex as usual. With the WireGuard app, turn the tunnel on, then open
GameFlex at its home address, `http://<GAMEFLEX_PUBLIC_HOST>:10200`.

### What you should see

From a phone on mobile data, with Wi-Fi off:

- on a GameFlex device, **My account › Federation › This device's VPN** shows your server *Through the VPN*;
- in the WireGuard app, the tunnel shows a recent *handshake*;
- the page opens, and a game shows its picture within a few seconds.

In **Advanced settings › Federation › VPN** on your server, the device shows its last connection.

## With an HTTPS proxy

**Before you start:**

- GameFlex runs at home (see [Install GameFlex](install.md)).
- A domain name pointing to your home's public address, such as `games.example.com`.
- Access to your router's port forwarding settings.

GameFlex does not include a relay (TURN) server. Most home connections work; some networks
cannot reach your server directly (some mobile carriers, company networks). There, the page
connects but the game stays on *Connecting to the stream*.

### 1. Put an HTTPS reverse proxy in front of GameFlex

Any reverse proxy works (Nginx Proxy Manager, Caddy, Traefik, nginx), as long as it:

- forwards `https://games.example.com` to `http://<GAMEFLEX_PUBLIC_HOST>:10200`;
- lets **WebSockets** through (GameFlex keeps several open during a game);
- keeps long connections open.

With **Caddy**, for example:

```
games.example.com {
    reverse_proxy 192.168.1.50:10200
}
```

With **Nginx Proxy Manager**, add a proxy host to `http://192.168.1.50:10200`, turn on *Websockets
Support*, and request a certificate.

### 2. Forward the video ports on your router

Forward **UDP ports 9201 to 9300** to the address of your GameFlex computer (`GAMEFLEX_PUBLIC_HOST`).
Nothing else: never forward ports 10201, 10202, 10205 or 9001 to 9100.

### 3. Open GameFlex through its public address

Sign in at `https://games.example.com` rather than at the local address. The links GameFlex gives
you (shared games, federation tokens) use the address you opened.

### What you should see

From a phone on mobile data, with Wi-Fi off: the page opens at `https://games.example.com`, and a
game shows its picture within a few seconds.

## Keep it safe

- **With the VPN,** only the devices you added reach GameFlex. When a device is lost or given away, remove it in
  **Advanced settings › Federation › VPN**. Removing the access a GameFlex device joined with also removes its tunnel,
  and the tunnel of a suspended or deactivated account is refused.
- **With the proxy,** anyone can reach the sign-in page. After repeated failed sign-ins, GameFlex
  makes the next attempt wait, up to 15 minutes (*Too many failed sign-ins*).
- **Use strong passwords**, for the administrator and every member.
- **Create your administrator account before GameFlex is reachable from the Internet.** The first
  time, GameFlex opens without a password, from your home network only.
- **`root`, with the password in `.env`, is a recovery account:** it signs in from your home network
  only, plays no game, and only creates administrator accounts. Lost its password?
  `./launch.sh reset-password` sets it back to the one in `.env`.
- **Create accounts only for people you know**, and remove the ones you no longer need
  (**Advanced settings › People › Members**).
- **Keep GameFlex up to date** (see [Update GameFlex](update.md)).
- **HTTPS also unlocks** push notifications and the system share sheet (**Send link**), which
  browsers refuse on plain HTTP. Through the VPN, GameFlex stays on plain HTTP, as at home.

## If something goes wrong

| What you see | What to check |
|---|---|
| A GameFlex device shows the server *Unreachable*, or the WireGuard app never shows a handshake | The VPN's UDP port (shown in **Advanced settings › Federation › VPN**) is forwarded to the right computer, and the **Public address** in **Advanced settings › Federation › VPN** is your home's current one. Some providers share one public address between several homes (CGNAT): there, no port forwarding works; ask your provider for a public IPv4 address. |
| A GameFlex device shows the server *No built-in VPN* | The server's **Advanced settings › Federation › VPN** is not on **Built-in VPN**. |
| A GameFlex device shows the server *Refused* | Its access was removed: join the server again. Or its account is suspended (an administrator lifts it in **Advanced settings › People › Members**) or deactivated (its member signs in again to reactivate it). |
| A GameFlex device shows the server *Unreachable* away from home, but the server's VPN works | The device has not reached the server since the VPN was turned on, so it has no tunnel yet: open GameFlex once at home. |
| The tunnel is up, but the page does not open (WireGuard app) | You opened the home address, `http://<GAMEFLEX_PUBLIC_HOST>:10200`. |
| **Advanced settings › Federation › VPN** says *Another program already uses the port* | Another program on this computer listens on the VPN's UDP port: stop it, or choose another port (step 3). |
| The page does not open from outside (proxy) | The domain points to your home, the proxy forwards to port 10200, and its certificate is valid. |
| The page opens, but the game stays on *Connecting to the stream* (proxy) | UDP 9201–9300 is forwarded to the right computer. If it still fails on mobile data only, that network blocks direct connections: try another network, or the VPN. |
| Signed out, or the menu does not react (proxy) | The proxy must let WebSockets through, and keep connections open. |
| Shared links point to a local address | Open GameFlex through its public address before sharing. |
