# Rhythm Dock — server setup

For the existing music VPS, use [the verified deployment record](VPS-DEPLOYMENT.md).
It uses native loopback port 8127; preserve its current service and PWA routing.
The new [cloud shared-listening plan](CLOUD-SHARED-LISTENING.md) covers persistent
audio and playback without a desktop host; these require implementation.

The maintained deployment and Telegram guide is [server/README.md](../server/README.md).
Use the repository-root `server/` directory, not `Rhythm Dock/server/`.

See [TASKS.md](../TASKS.md) for deferred HTTPS/WSS, two-friend listening, Telegram
credentials, installer and device acceptance. Local loopback/mocked tests do not
check those deployment tasks off. The server's rooms and pending submissions are
temporary; a restart needs a new room and Telegram pairing. Desktop saved queues
and the optional bot polling-offset volume have separate persistence.
