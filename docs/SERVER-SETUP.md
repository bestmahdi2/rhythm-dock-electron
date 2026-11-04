# Rhythm Dock — server setup

For the existing music VPS, use [the verified deployment record](VPS-DEPLOYMENT.md).
It uses native loopback port 8127; preserve its current service and PWA routing.
The new [cloud shared-listening plan](CLOUD-SHARED-LISTENING.md) covers persistent
audio and playback without a desktop host; these require implementation.

The maintained deployment and Telegram guide is [server/README.md](../server/README.md).
Use the repository-root `server/` directory, not `Rhythm Dock/server/`.

See [TASKS.md](../TASKS.md) for two-friend listening, actual Telegram submissions,
installer and device acceptance. Public HTTPS/WSS and Bot API pairing checks have
passed on the current VPS. Its room snapshots survive restarts with playback paused;
pending uploads and Telegram pairings remain temporary. Desktop saved queues and
the bot polling offset have separate persistence. Durable cloud audio is planned.
