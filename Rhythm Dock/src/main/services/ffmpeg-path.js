'use strict';

const fs = require('node:fs');
const path = require('node:path');

function ffmpegPath(configured) {
    if (configured) return configured;
    try {
        const bundledDirectory = path.dirname(require.resolve('ffmpeg-static'));
        const executable = path.join(bundledDirectory, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
        // Electron can read an ASAR entry, but spawned processes need a real file.
        const unpacked = executable.replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
        if (fs.existsSync(unpacked)) return unpacked;
    } catch { /* Developer and unsupported-platform builds can use PATH. */ }
    return 'ffmpeg';
}

module.exports = ffmpegPath;
