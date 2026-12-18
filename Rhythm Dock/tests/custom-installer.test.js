'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const pkg = require('../package.json');
const {
    computeAppGuid,
    findDotNetFrameworkDir,
    hasPayloadTrailer,
    compileStub,
    appendPayload,
} = require('../scripts/build-custom-installer');

// 1. Verify GUID derivation matches electron-builder's deterministic UUIDv5.
const {guid, uninstallKey} = computeAppGuid(pkg.build.appId, pkg.build.nsis?.guid);
assert.match(guid, /^[0-9a-f-]{36}$/i);
assert.equal(uninstallKey, guid.replace(/\\/g, ' - '));

// 2. Verify workflow wires custom installer wrapping on Windows before checksum collection.
const workflow = fs.readFileSync(path.join(__dirname, '../../.github/workflows/release.yml'), 'utf8');
const wrapIndex = workflow.indexOf('node scripts/build-custom-installer.js');
const collectIndex = workflow.indexOf('node scripts/release-artifacts.js collect');
assert.ok(wrapIndex > 0 && collectIndex > wrapIndex, 'custom installer wraps before checksum collection');

if (process.platform !== 'win32') {
    console.log('PASS: custom installer metadata and workflow wiring (Windows compilation skipped on non-Windows)');
    process.exit(0);
}

// 3. Real Windows compilation + payload wrapping + silent /S pass-through test.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rhythm-custom-installer-test-'));
try {
    const fwDir = findDotNetFrameworkDir();
    const cscPath = path.join(fwDir, 'csc.exe');

    // Compile a tiny mock payload exe that writes its received args to a marker file and exits 0.
    const markerFile = path.join(tempDir, 'payload-args.txt');
    const mockCs = path.join(tempDir, 'MockPayload.cs');
    const mockExe = path.join(tempDir, 'MockPayload.exe');
    fs.writeFileSync(mockCs, `
using System;
using System.IO;
public class MockPayload {
    public static int Main(string[] args) {
        File.WriteAllText(${JSON.stringify(markerFile)}, string.Join("|", args));
        return 0;
    }
}
`, 'utf8');
    const mockCompile = spawnSync(cscPath, ['/nologo', '/target:exe', `/out:${mockExe}`, mockCs], {
        encoding: 'utf8',
        windowsHide: true,
    });
    assert.equal(mockCompile.status, 0, `mock payload compile failed: ${mockCompile.stdout} ${mockCompile.stderr}`);

    // Compile the real Rhythm Dock custom WPF installer stub.
    const stubExe = path.join(tempDir, 'RhythmDockStub.exe');
    compileStub({
        outputExe: stubExe,
        version: pkg.version,
        appGuid: guid,
        uninstallKey,
        arch: 'x64',
    });
    assert.ok(fs.existsSync(stubExe) && fs.statSync(stubExe).size > 4096, 'compiled WPF stub exe exists');
    assert.equal(hasPayloadTrailer(stubExe), false, 'unwrapped stub has no trailer');

    // Wrap the mock payload inside the compiled WPF stub.
    const wrappedExe = path.join(tempDir, `Rhythm Dock Setup ${pkg.version}-x64.exe`);
    const info = appendPayload(stubExe, mockExe, wrappedExe);
    assert.equal(hasPayloadTrailer(wrappedExe), true, 'wrapped installer carries valid trailer');
    assert.equal(info.totalSize, info.stubSize + info.payloadSize + 32);

    // Execute the wrapped installer silently (/S) to verify pass-through for auto-updates.
    const run = spawnSync(wrappedExe, ['/S', '/currentuser', '--updated', '/D=C:\\Temp\\RhythmDockTest'], {
        encoding: 'utf8',
        windowsHide: true,
    });
    assert.equal(run.status, 0, `silent pass-through failed with exit code ${run.status}`);
    assert.equal(fs.existsSync(markerFile), true, 'embedded payload executed during /S pass-through');
    const received = fs.readFileSync(markerFile, 'utf8');
    assert.equal(received, '/S|/currentuser|--updated|/D=C:\\Temp\\RhythmDockTest');

    console.log('PASS: custom WPF installer compiles cleanly, wraps payload with trailer, and forwards silent /S updates');
} finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
}
