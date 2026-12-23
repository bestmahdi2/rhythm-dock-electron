'use strict';

/**
 * Compiles the custom modern WPF installer UI (`scripts/installer-ui/RhythmDockInstaller.cs`)
 * using Windows' built-in .NET Framework 4.x C# compiler (`csc.exe`) and wraps an
 * electron-builder NSIS setup executable into a single self-extracting modern installer.
 *
 * Usage:
 *   node scripts/build-custom-installer.js windows-x64
 *   node scripts/build-custom-installer.js --all
 *   node scripts/build-custom-installer.js --preview [--simulate-installed=1.8.2]
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync, spawn} = require('node:child_process');
const {UUID} = require('builder-util-runtime');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_CS = path.join(__dirname, 'installer-ui', 'RhythmDockInstaller.cs');
const ICON_ICO = path.join(ROOT, 'build', 'icons', 'icon.ico');
const MAGIC = Buffer.from('RHYTHM_DOCK_SFX1', 'ascii');
const TRAILER_SIZE = 32;
const ELECTRON_BUILDER_NS_UUID = UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3');

function readPackage() {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
}

function computeAppGuid(appId, explicitGuid) {
    const guid = explicitGuid || UUID.v5(appId, ELECTRON_BUILDER_NS_UUID);
    const uninstallKey = guid.replace(/\\/g, ' - ');
    return {guid, uninstallKey};
}

function findDotNetFrameworkDir() {
    const windir = process.env.WINDIR || 'C:\\Windows';
    const candidates = [
        path.join(windir, 'Microsoft.NET', 'Framework64', 'v4.0.30319'),
        path.join(windir, 'Microsoft.NET', 'Framework', 'v4.0.30319'),
    ];
    for (const dir of candidates) {
        if (fs.existsSync(path.join(dir, 'csc.exe')) && fs.existsSync(path.join(dir, 'WPF', 'PresentationFramework.dll'))) {
            return dir;
        }
    }
    throw new Error('Could not locate .NET Framework 4.x csc.exe and WPF assemblies on this Windows host.');
}

function toAssemblyVersion(semver) {
    const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(semver || '1.0.0'));
    if (!match) return '1.0.0.0';
    return `${match[1]}.${match[2]}.${match[3]}.0`;
}

function hasPayloadTrailer(exePath) {
    if (!fs.existsSync(exePath)) return false;
    const stat = fs.statSync(exePath);
    if (stat.size < TRAILER_SIZE) return false;
    const fd = fs.openSync(exePath, 'r');
    try {
        const trailer = Buffer.alloc(TRAILER_SIZE);
        fs.readSync(fd, trailer, 0, TRAILER_SIZE, stat.size - TRAILER_SIZE);
        if (!trailer.subarray(0, 16).equals(MAGIC)) return false;
        const offset = Number(trailer.readBigInt64LE(16));
        const length = Number(trailer.readBigInt64LE(24));
        return offset > 0 && length > 0 && offset + length <= stat.size - TRAILER_SIZE;
    } finally {
        fs.closeSync(fd);
    }
}

function compileStub({
    outputExe,
    version,
    appGuid,
    uninstallKey,
    arch = 'x64',
    iconPath = ICON_ICO,
}) {
    if (process.platform !== 'win32') {
        throw new Error('Custom Windows installer compilation requires Windows.');
    }

    const fwDir = findDotNetFrameworkDir();
    const cscPath = path.join(fwDir, 'csc.exe');
    const wpfDir = path.join(fwDir, 'WPF');

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rhythm-custom-installer-'));
    try {
        const rawCs = fs.readFileSync(SOURCE_CS, 'utf8');
        const asmVersion = toAssemblyVersion(version);
        const generatedCs = rawCs
            .replace(/__RHYTHM_VERSION__/g, String(version))
            .replace(/__RHYTHM_APP_GUID__/g, String(appGuid))
            .replace(/__RHYTHM_UNINSTALL_KEY__/g, String(uninstallKey))
            .replace(/__RHYTHM_ARCH__/g, String(arch))
            .replace(
                '[assembly: AssemblyCompany("Masterous")]',
                `[assembly: AssemblyCompany("Masterous")]\n[assembly: AssemblyVersion("${asmVersion}")]\n[assembly: AssemblyFileVersion("${asmVersion}")]`
            );

        const csPath = path.join(tempDir, 'RhythmDockInstaller.cs');
        fs.writeFileSync(csPath, generatedCs, 'utf8');

        const platformArg = arch === 'ia32' ? '/platform:x86' : '/platform:anycpu';
        const args = [
            '/nologo',
            '/optimize+',
            '/target:winexe',
            platformArg,
            `/out:${outputExe}`,
            `/r:${path.join(wpfDir, 'PresentationFramework.dll')}`,
            `/r:${path.join(wpfDir, 'PresentationCore.dll')}`,
            `/r:${path.join(wpfDir, 'WindowsBase.dll')}`,
            `/r:${path.join(fwDir, 'System.Xaml.dll')}`,
        ];
        if (iconPath && fs.existsSync(iconPath)) {
            args.push(`/win32icon:${iconPath}`);
        }
        args.push(csPath);
        args.push(path.join(path.dirname(SOURCE_CS), 'RhythmDockMaintenance.cs'));

        fs.mkdirSync(path.dirname(outputExe), {recursive: true});
        const res = spawnSync(cscPath, args, {encoding: 'utf8', windowsHide: true});
        if (res.status !== 0) {
            throw new Error(`csc.exe failed (${res.status}):\n${res.stdout || ''}\n${res.stderr || ''}`);
        }
        return outputExe;
    } finally {
        fs.rmSync(tempDir, {recursive: true, force: true});
    }
}

function appendPayload(stubExe, payloadExe, outputExe) {
    const stubSize = fs.statSync(stubExe).size;
    const payloadSize = fs.statSync(payloadExe).size;
    if (stubSize <= 0 || payloadSize <= 0) {
        throw new Error('Stub or payload binary is empty.');
    }

    const tempOut = `${outputExe}.wrapping`;
    fs.copyFileSync(stubExe, tempOut);

    const outFd = fs.openSync(tempOut, 'a');
    const inFd = fs.openSync(payloadExe, 'r');
    try {
        const buffer = Buffer.alloc(1024 * 1024);
        let remaining = payloadSize;
        while (remaining > 0) {
            const chunkLen = Math.min(buffer.length, remaining);
            const bytesRead = fs.readSync(inFd, buffer, 0, chunkLen, null);
            if (bytesRead <= 0) break;
            fs.writeSync(outFd, buffer, 0, bytesRead);
            remaining -= bytesRead;
        }

        const trailer = Buffer.alloc(TRAILER_SIZE);
        MAGIC.copy(trailer, 0);
        trailer.writeBigInt64LE(BigInt(stubSize), 16);
        trailer.writeBigInt64LE(BigInt(payloadSize), 24);
        fs.writeSync(outFd, trailer, 0, TRAILER_SIZE);
    } finally {
        fs.closeSync(inFd);
        fs.closeSync(outFd);
    }

    if (fs.existsSync(outputExe)) fs.unlinkSync(outputExe);
    fs.renameSync(tempOut, outputExe);
    return {stubSize, payloadSize, totalSize: fs.statSync(outputExe).size};
}

function wrapInstaller(setupExePath, {arch = 'x64', version, appId, explicitGuid} = {}) {
    if (!fs.existsSync(setupExePath)) {
        throw new Error(`Setup executable not found: ${setupExePath}`);
    }
    if (hasPayloadTrailer(setupExePath)) {
        console.log(`[custom-installer] Already wrapped: ${path.basename(setupExePath)}`);
        return {alreadyWrapped: true, path: setupExePath};
    }

    const pkg = readPackage();
    const resolvedVersion = version || pkg.version;
    const resolvedAppId = appId || pkg.build.appId;
    const {guid, uninstallKey} = computeAppGuid(resolvedAppId, explicitGuid || pkg.build.nsis?.guid);

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rhythm-wrap-'));
    try {
        const stubPath = path.join(tempDir, 'stub.exe');
        const payloadCopy = path.join(tempDir, 'payload.exe');
        compileStub({
            outputExe: stubPath,
            version: resolvedVersion,
            appGuid: guid,
            uninstallKey,
            arch,
        });
        fs.copyFileSync(setupExePath, payloadCopy);
        const info = appendPayload(stubPath, payloadCopy, setupExePath);
        console.log(
            `[custom-installer] Wrapped ${path.basename(setupExePath)} ` +
            `(UI stub ${(info.stubSize / 1024).toFixed(0)} KB + payload ${(info.payloadSize / (1024 * 1024)).toFixed(1)} MB)`
        );
        return {...info, path: setupExePath};
    } finally {
        fs.rmSync(tempDir, {recursive: true, force: true});
    }
}

function wrapForTarget(target, distDir = path.join(ROOT, 'dist')) {
    const pkg = readPackage();
    const archMap = {
        'windows-x64': 'x64',
        'windows-ia32': 'ia32',
        'windows-arm64': 'arm64',
    };
    const targets = target === '--all'
        ? Object.entries(archMap)
        : archMap[target]
            ? [[target, archMap[target]]]
            : null;
    if (!targets) {
        throw new Error(`Unknown target "${target}". Use windows-x64, windows-ia32, windows-arm64, --all, or --preview.`);
    }

    const wrapped = [];
    for (const [, arch] of targets) {
        const file = path.join(distDir, `Rhythm Dock Setup ${pkg.version}-${arch}.exe`);
        if (target === '--all' && !fs.existsSync(file)) continue;
        wrapped.push(wrapInstaller(file, {arch}));
    }
    return wrapped;
}

if (require.main === module) {
    const args = process.argv.slice(2);
    if (args.includes('--preview')) {
        const pkg = readPackage();
        const {guid, uninstallKey} = computeAppGuid(pkg.build.appId, pkg.build.nsis?.guid);
        const previewExe = path.join(os.tmpdir(), `RhythmDockSetup-Preview-${pkg.version}.exe`);
        compileStub({
            outputExe: previewExe,
            version: pkg.version,
            appGuid: guid,
            uninstallKey,
            arch: 'x64',
        });
        const forward = args.filter(a => a !== '--preview');
        console.log(`[custom-installer] Launching preview UI: ${previewExe}`);
        const child = spawn(previewExe, ['--preview', ...forward], {detached: true, stdio: 'ignore'});
        child.unref();
    } else if (args[0]) {
        wrapForTarget(args[0]);
    } else {
        wrapForTarget('--all');
    }
}

module.exports = {
    MAGIC,
    TRAILER_SIZE,
    computeAppGuid,
    findDotNetFrameworkDir,
    hasPayloadTrailer,
    compileStub,
    appendPayload,
    wrapInstaller,
    wrapForTarget,
};
