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
// GitHub's Windows runner can supply an 8.3 alias (e.g. RUNNER~1) in TEMP.
// .NET's GetFullPath expands existing directories to long names. Canonicalize
// the fixture root before generating registry paths and command expectations.
const tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'rhythm-custom-installer-test-')));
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

    // Exercise the real scope buttons for each release architecture without installing anything.
    const scopeTestCs = path.join(tempDir, 'ScopeTest.cs');
    fs.writeFileSync(scopeTestCs, `
using System;
using System.IO;
using System.Reflection;
using System.Windows;
using System.Windows.Controls;
public class ScopeTest {
    [STAThread]
    public static int Main(string[] args) {
        Type program = Assembly.LoadFrom(args[0]).GetType("RhythmDockInstaller.Program");
        BindingFlags flags = BindingFlags.Static | BindingFlags.NonPublic;
        program.GetField("_simulatedInstalledVersion", flags).SetValue(null, "0.0.1");
        Window window = (Window)program.GetMethod("BuildWindow", flags).Invoke(null, null);
        TextBox box = (TextBox)window.FindName("PathBox");
        Button all = (Button)window.FindName("ScopeAllBtn");
        Button user = (Button)window.FindName("ScopeUserBtn");
        string userPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Rhythm Dock");
        string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        if (Environment.Is64BitOperatingSystem) {
            programFiles = args[1] == "ia32" ? Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86) :
                Environment.GetEnvironmentVariable("ProgramW6432");
        }
        string allPath = Path.Combine(programFiles, "Rhythm Dock");
        if (box.Text != userPath) return 1;
        box.Text = Path.Combine(Path.GetTempPath(), "Custom Rhythm Dock");
        all.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
        if (box.Text != allPath) return 2;
        user.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
        if (box.Text != userPath) return 3;
        all.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
        if (box.Text != allPath) return 4;
        Border installations = (Border)window.FindName("ExistingInstallsCard");
        StackPanel entries = (StackPanel)window.FindName("ExistingInstallsList");
        if (installations.Visibility != Visibility.Visible || entries.Children.Count != 1) return 6;
        TextBlock version = (TextBlock)((Grid)entries.Children[0]).Children[0];
        if (!version.Text.Contains("v0.0.1")) return 7;
        if (!(window.FindName("SetupFit") is Viewbox) || !(window.FindName("DoneFit") is Viewbox)) return 11;
        CheckBox remove = (CheckBox)window.FindName("RemoveOtherInstallsCheck");
        if (remove.IsChecked == true) return 8;
        string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "RhythmDock");
        if (program.GetMethod("ValidateInstallFolder", flags).Invoke(null, new object[] { data }) == null) return 5;
        program.GetField("_uninstallLocation", flags).SetValue(null, allPath);
        Window maintenance = (Window)program.GetMethod("BuildUninstallWindow", flags).Invoke(null, null);
        CheckBox deleteData = (CheckBox)maintenance.FindName("DeleteDataCheck");
        if (deleteData.IsChecked != false) return 9;
        if (!(maintenance.FindName("SetupFit") is Viewbox) || !(maintenance.FindName("DoneFit") is Viewbox)) return 12;
        Window confirmation = (Window)program.GetMethod("BuildDataDeletionDialog", flags).Invoke(null, null);
        if (!((Button)confirmation.FindName("Keep")).IsDefault || ((Button)confirmation.FindName("Delete")).IsDefault) return 10;
        return 0;
    }
}
`, 'utf8');
    for (const arch of ['x64', 'ia32', 'arm64']) {
        const archStub = arch === 'x64' ? stubExe : path.join(tempDir, `Stub-${arch}.exe`);
        if (arch !== 'x64') compileStub({outputExe: archStub, version: pkg.version, appGuid: guid, uninstallKey, arch});
        const scopeTestExe = path.join(tempDir, `ScopeTest-${arch}.exe`);
        const compiled = spawnSync(cscPath, [
            '/nologo', `/platform:${arch === 'ia32' ? 'x86' : 'anycpu'}`, `/out:${scopeTestExe}`,
            ...['PresentationFramework', 'PresentationCore', 'WindowsBase'].map(name => `/r:${path.join(fwDir, 'WPF', `${name}.dll`)}`),
            `/r:${path.join(fwDir, 'System.Xaml.dll')}`,
            scopeTestCs,
        ], {encoding: 'utf8', windowsHide: true});
        assert.equal(compiled.status, 0, `scope test compile failed: ${compiled.stdout} ${compiled.stderr}`);
        const checked = spawnSync(scopeTestExe, [archStub, arch], {encoding: 'utf8', windowsHide: true});
        assert.equal(checked.status, 0, `scope test failed for ${arch}: ${checked.stdout} ${checked.stderr}`);
    }

    // Use a unique app identity and a mock uninstaller: exercise real registry discovery and removal
    // without modifying the user's Rhythm Dock registrations, files or data.
    const testGuid = require('node:crypto').randomUUID();
    const fixtureStub = path.join(tempDir, 'RegistryFixtureStub.exe');
    compileStub({outputExe: fixtureStub, version: pkg.version, appGuid: testGuid, uninstallKey: testGuid, arch: 'x64'});
    const fixtureCs = path.join(tempDir, 'RegistryFixture.cs');
    const fixtureExe = path.join(tempDir, 'RegistryFixture.exe');
    const oldFolder = path.join(tempDir, 'Old Rhythm Dock');
    const uninstallerMarker = path.join(tempDir, 'uninstaller-args.txt');
    fs.writeFileSync(fixtureCs, `
using System;
using System.Collections;
using System.IO;
using System.Reflection;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
public class RegistryFixture {
    static string installKey = @"Software\\${testGuid}";
    static string uninstallKey = @"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${testGuid}";
    static string location = ${JSON.stringify(oldFolder)};
    static string app = Path.Combine(location, "Rhythm Dock.exe");
    static string marker = ${JSON.stringify(uninstallerMarker)};
    static void ClearRegistration() {
        Registry.CurrentUser.DeleteSubKeyTree(installKey, false);
        Registry.CurrentUser.DeleteSubKeyTree(uninstallKey, false);
    }
    [STAThread]
    public static int Main(string[] args) {
        if (args[0] == "/S") {
            File.WriteAllText(marker, Environment.CommandLine);
            ClearRegistration();
            File.Delete(app);
            return 0;
        }
        try {
            Directory.CreateDirectory(location);
            File.WriteAllText(app, "mock application");
            string uninstaller = Path.Combine(location, "Uninstall Rhythm Dock.exe");
            File.Copy(Assembly.GetExecutingAssembly().Location, uninstaller);
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(installKey)) key.SetValue("InstallLocation", location);
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(uninstallKey)) {
                key.SetValue("DisplayVersion", "1.2.3");
                key.SetValue("UninstallString", "\\\"" + uninstaller + "\\\" /currentuser");
            }
            Assembly stub = Assembly.LoadFrom(args[0]);
            Type registry = stub.GetType("RhythmDockInstaller.RegistryProbe");
            Type program = stub.GetType("RhythmDockInstaller.Program");
            BindingFlags flags = BindingFlags.Static | BindingFlags.NonPublic;
            IList installs = (IList)registry.GetMethod("DetectAll").Invoke(null, null);
            if (installs.Count != 1) return 1;
            object entry = installs[0];
            string detectedVersion = (string)entry.GetType().GetField("Version").GetValue(entry);
            string detectedLocation = (string)entry.GetType().GetField("InstallLocation").GetValue(entry);
            if (detectedVersion != "1.2.3" || !string.Equals(detectedLocation, location, StringComparison.OrdinalIgnoreCase)) {
                Console.Error.WriteLine("Expected version 1.2.3 at {0}; detected {1} at {2}", location, detectedVersion, detectedLocation);
                return 2;
            }
            Window window = (Window)program.GetMethod("BuildWindow", flags).Invoke(null, null);
            Button all = (Button)window.FindName("ScopeAllBtn");
            all.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
            CheckBox remove = (CheckBox)window.FindName("RemoveOtherInstallsCheck");
            if (!remove.IsEnabled || remove.IsChecked == true) return 3;
            program.GetMethod("RemoveExistingInstall", flags).Invoke(null, new object[] { entry });
            if (File.Exists(app) || ((IList)registry.GetMethod("DetectAll").Invoke(null, null)).Count != 0) return 4;
            File.Copy(marker, marker + ".proactive");
            File.WriteAllText(app, "mock application");
            program.GetMethod("RunUninstallEngine", flags).Invoke(null, new object[] { location, false, false });
            if (File.Exists(app)) return 5;
            File.Copy(marker, marker + ".preserved");
            File.WriteAllText(app, "mock application");
            program.GetMethod("RunUninstallEngine", flags).Invoke(null, new object[] { location, false, true });
            if (File.Exists(app)) return 6;
            return 0;
        } finally { ClearRegistration(); }
    }
}
`, 'utf8');
    const fixtureCompile = spawnSync(cscPath, [
        '/nologo', `/out:${fixtureExe}`,
        ...['PresentationFramework', 'PresentationCore', 'WindowsBase'].map(name => `/r:${path.join(fwDir, 'WPF', `${name}.dll`)}`),
        `/r:${path.join(fwDir, 'System.Xaml.dll')}`, fixtureCs,
    ], {encoding: 'utf8', windowsHide: true});
    assert.equal(fixtureCompile.status, 0, `registry fixture compile failed: ${fixtureCompile.stdout} ${fixtureCompile.stderr}`);
    const registryChecked = spawnSync(fixtureExe, [fixtureStub], {encoding: 'utf8', windowsHide: true});
    assert.equal(registryChecked.status, 0, `registry discovery/removal failed: ${registryChecked.stdout} ${registryChecked.stderr}`);
    const uninstallCommand = fs.readFileSync(uninstallerMarker + '.proactive', 'utf8');
    assert.ok(uninstallCommand.includes('/S /KEEP_APP_DATA --updated /currentuser _?=' + oldFolder));
    assert.ok(!uninstallCommand.includes('--delete-app-data'));
    assert.ok(fs.readFileSync(uninstallerMarker + '.preserved', 'utf8').includes('/S /KEEP_APP_DATA /currentuser _?=' + oldFolder));
    assert.ok(fs.readFileSync(uninstallerMarker, 'utf8').includes('/S --delete-app-data /currentuser _?=' + oldFolder));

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

    for (const directoryArgs of [[String.raw`/D=C:\Program Files\Rhythm Dock`], [String.raw`/D=C:\Program`, String.raw`Files\Rhythm`, 'Dock']]) {
        const runWithSpaces = spawnSync(wrappedExe, ['/S', '/allusers', ...directoryArgs], {encoding: 'utf8', windowsHide: true});
        assert.equal(runWithSpaces.status, 0);
        assert.equal(fs.readFileSync(markerFile, 'utf8'), String.raw`/S|/allusers|/D=C:\Program Files\Rhythm Dock`);
    }

    console.log('PASS: WPF scope and existing-installation display, payload wrapping, and silent /S updates including paths with spaces');
} finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
}
