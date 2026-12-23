'use strict';

const path = require('node:path');
const {Arch} = require('builder-util');
const {compileStub, computeAppGuid} = require('./build-custom-installer');
const pkg = require('../package.json');

// Package the same WPF shell used by Setup so Windows Installed apps can open
// the modern uninstaller. The NSIS engine remains the registered uninstaller.
module.exports = async function buildMaintenanceUI(context) {
    if (context.electronPlatformName !== 'win32') return;
    const {guid, uninstallKey} = computeAppGuid(pkg.build.appId, pkg.build.nsis?.guid);
    compileStub({
        outputExe: path.join(context.appOutDir, 'resources', 'RhythmDockMaintenance.exe'),
        version: pkg.version,
        appGuid: guid,
        uninstallKey,
        arch: Arch[context.arch],
    });
};
