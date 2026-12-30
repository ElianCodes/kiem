# Test a network address from a browser

Use a disposable Ubuntu runner with iproute2, passwordless sudo and Chrome.
The job starts Kiem as an unprivileged user in a network namespace with a
private loopback and no default route. A virtual Ethernet pair connects it
to Chrome on the runner. No port is published on an external interface.

```sh
npm ci
npm run release:pack
site=$(mktemp -d)
bash scripts/compatibility/lan/site.sh "$site"
CHROME="$(command -v google-chrome)" bash scripts/compatibility/lan/check.sh "$site"
```

The check installs the packed CLI, copies the forms example and adds a
request route to read the accepted URL. For both dev and preview, first
prove that the server answers on its own loopback and refuses the peer.
Then try an explicit IPv4 address, all IPv4 interfaces and an explicit
IPv6 address. Check the printed addresses, the loader URL, host and
origin rejections and a native touch submission through the 303 redirect.
In dev the peer waits for the Vite handshake, edits the template and
waits for the new heading without calling reload.

This tests kernel networking and a mobile viewport. It cannot test a
phone's Wi-Fi firewall, radio or operating system. Follow the
[phone walkthrough](../../../site/src/content/docs/cli.md#test-on-a-phone)
on a trusted network for that part.
