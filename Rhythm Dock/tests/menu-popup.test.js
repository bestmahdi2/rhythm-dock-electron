'use strict';

const assert = require('node:assert/strict');
const {popupBounds} = require('../src/main/windows/menu-popup');

const fakeScreen = workArea => ({
    getDisplayNearestPoint: () => ({workArea}),
});

const makeOwner = (bounds, zoom = 1) => ({
    getBounds: () => bounds,
    getContentBounds: () => bounds,
    webContents: {getZoomFactor: () => zoom},
});

// 1. Short dock window: menu extends beyond the bottom of the app window into screen workArea.
{
    const owner = makeOwner({x: 400, y: 200, width: 380, height: 180});
    const anchor = {left: 320, top: 10, width: 32, height: 28};
    const bounds = popupBounds(owner, anchor, {width: 260, height: 340, align: 'end'},
        fakeScreen({x: 0, y: 0, width: 1920, height: 1080}));
    assert.equal(bounds.width, 260);
    assert.equal(bounds.height, 340);
    assert.ok(bounds.y + bounds.height > 200 + 180, 'menu extends outside the short app window');
    assert.equal(bounds.y, 200 + 10 + 28 + 6, 'anchors directly below trigger');
}

// 2. Narrow vertical window: menu opens next to the app on the right side.
{
    const owner = makeOwner({x: 100, y: 150, width: 200, height: 420});
    const anchor = {left: 150, top: 20, width: 30, height: 28};
    const bounds = popupBounds(owner, anchor, {width: 260, height: 320},
        fakeScreen({x: 0, y: 0, width: 1920, height: 1080}));
    assert.equal(bounds.x, 100 + 200 + 6, 'opens to the right of a narrow vertical window');
    assert.equal(bounds.y, 150 + 20);
}

// 3. Narrow vertical window docked at the right edge of screen: opens to the left of the app.
{
    const owner = makeOwner({x: 1700, y: 150, width: 200, height: 420});
    const anchor = {left: 150, top: 20, width: 30, height: 28};
    const bounds = popupBounds(owner, anchor, {width: 260, height: 320},
        fakeScreen({x: 0, y: 0, width: 1920, height: 1080}));
    assert.equal(bounds.x, 1700 - 6 - 260, 'flips to the left side when docked near right screen edge');
}

// 4. Bottom of screen: flips above the trigger and clamps to workArea.
{
    const owner = makeOwner({x: 400, y: 880, width: 380, height: 180});
    const anchor = {left: 320, top: 120, width: 32, height: 28};
    const bounds = popupBounds(owner, anchor, {width: 260, height: 300, align: 'end'},
        fakeScreen({x: 0, y: 0, width: 1920, height: 1080}));
    assert.ok(bounds.y < 880 + 120, 'flips above trigger near bottom of display');
    assert.ok(bounds.y >= 8 && bounds.y + bounds.height <= 1080 - 8, 'stays clamped inside workArea');
}

// 5. Negative multi-monitor coordinates with DPI zoom factor.
{
    const owner = makeOwner({x: -1000, y: 100, width: 380, height: 200}, 1.25);
    const anchor = {left: 40, top: 20, width: 32, height: 24};
    const bounds = popupBounds(owner, anchor, {width: 240, height: 280, align: 'start'},
        fakeScreen({x: -1920, y: 0, width: 1920, height: 1080}));
    assert.equal(bounds.x, -1000 + Math.round(40 * 1.25));
    assert.equal(bounds.y, 100 + Math.round((20 + 24) * 1.25) + 6);
}

console.log('PASS: floating menu sub-window placement (over-app, next-to-app, screen-edge flip, zoom & multi-monitor)');
