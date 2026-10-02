# Vendored browser dependency

`hls-1.7.3.min.js` is the published hls.js 1.7.3 browser distribution.

- Source: https://github.com/video-dev/hls.js
- Distribution: https://cdn.jsdelivr.net/npm/hls.js@1.7.3/dist/hls.min.js
- SHA-256: `a12e7ee1cd64a69dcdb314157e45dafcba705bfb0b1440b7935cb265d374423e`
- License: `hls-LICENSE` (Apache-2.0)

Pinned locally so packaged playback works without loading executable scripts from
the network. Update the version, license and checksum together, then run the HLS
loader and real Electron decoder tests. Worker mode is disabled because the app
uses a restrictive script policy; networking uses the bounded main-process loader.
