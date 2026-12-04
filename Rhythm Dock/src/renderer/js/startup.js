'use strict';

const startupSplash = document.getElementById('startup-splash');
const startupStarted = performance.now();

function finishStartupSplash() {
    const elapsed = performance.now() - startupStarted;
    if (elapsed < 1350) return;
    if (document.documentElement.dataset.appReady !== 'true' && elapsed < 1800) return;
    clearInterval(startupCheck);
    startupSplash.classList.add('startup-leaving');
    setTimeout(() => startupSplash.remove(), 150);
}

const startupCheck = setInterval(finishStartupSplash, 50);
