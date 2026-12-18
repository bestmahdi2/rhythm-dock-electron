'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class FakeAudio {
    constructor() {
        this.defaultPlaybackRate = 1;
        this.playbackRate = 1;
        this.preservesPitch = true;
        this.mozPreservesPitch = true;
        this.webkitPreservesPitch = true;
        this.readyState = 4;
        this.currentTime = 0;
        this.duration = 180;
        this.paused = true;
        this.src = '';
    }
    load() {
        // Mirrors HTMLMediaElement.load(), which resets playbackRate to defaultPlaybackRate.
        this.playbackRate = this.defaultPlaybackRate;
    }
    pause() {
        this.paused = true;
    }
    play() {
        this.paused = false;
        return Promise.resolve();
    }
    addEventListener() {}
    removeAttribute(name) {
        if (name === 'src') this.src = '';
    }
}

const fakeParam = () => ({
    value: 0,
    cancelScheduledValues() {},
    setValueAtTime(value) { this.value = value; },
    linearRampToValueAtTime(value) { this.value = value; },
});

const fakeNode = () => ({
    gain: fakeParam(),
    threshold: fakeParam(),
    knee: fakeParam(),
    ratio: fakeParam(),
    attack: fakeParam(),
    release: fakeParam(),
    delayTime: fakeParam(),
    pan: fakeParam(),
    connect() {},
    disconnect() {},
});

class FakeAudioContext {
    constructor() {
        this.state = 'running';
        this.currentTime = 0;
        this.destination = {};
    }
    createMediaElementSource() { return fakeNode(); }
    createGain() { return fakeNode(); }
    createStereoPanner() { return fakeNode(); }
    createDynamicsCompressor() { return fakeNode(); }
    createChannelSplitter() { return fakeNode(); }
    createChannelMerger() { return fakeNode(); }
    createAnalyser() { return {fftSize: 1024, connect() {}, disconnect() {}}; }
    createDelay() { return fakeNode(); }
    resume() { return Promise.resolve(); }
}

const scope = {
    window: {AudioContext: FakeAudioContext},
    Audio: FakeAudio,
    console,
    URL,
    setTimeout: () => 0,
    clearTimeout() {},
    Float32Array,
};
vm.createContext(scope);
vm.runInContext(
    fs.readFileSync(path.join(__dirname, '../src/renderer/js/audio/engine.js'), 'utf8'),
    scope
);

const engine = scope.window.RhythmAudio.engine;

(async () => {
    // 1. Startup restore: setRate() is called before the audio graph and decks exist.
    assert.equal(engine.decks.length, 0);
    assert.equal(engine.setRate(1.5), 1.5);

    // 2. First track load() must initialize decks at 1.5x and survive element.load().
    engine.load('/music/track-a.mp3', {autoplay: false});
    assert.equal(engine.decks.length, 2);
    for (const deck of engine.decks) {
        assert.equal(deck.element.defaultPlaybackRate, 1.5, 'deck defaultPlaybackRate matches restored rate');
        assert.equal(deck.element.playbackRate, 1.5, 'deck playbackRate matches restored rate after load()');
    }

    // 3. play() re-applies the active rate before starting playback.
    engine.element.playbackRate = 1.0;
    await engine.play();
    assert.equal(engine.element.playbackRate, 1.5, 'play() enforces configured playbackRate');
    assert.equal(engine.element.defaultPlaybackRate, 1.5);

    // 4. preloadNext() applies the rate to the idle deck across element.load().
    engine.preloadNext('/music/track-b.mp3');
    const idleBeforeSwap = engine._idleDeck;
    assert.equal(idleBeforeSwap.element.defaultPlaybackRate, 1.5, 'preloaded deck defaultPlaybackRate stays 1.5x');
    assert.equal(idleBeforeSwap.element.playbackRate, 1.5, 'preloaded deck playbackRate stays 1.5x');

    // 5. Gapless handoff via load(preloadedPath) preserves the custom rate.
    engine.load('/music/track-b.mp3', {autoplay: false});
    assert.equal(engine.element.defaultPlaybackRate, 1.5);
    assert.equal(engine.element.playbackRate, 1.5, 'gapless deck swap keeps 1.5x playbackRate');

    // 6. Crossfade handoff preserves the custom rate on the incoming deck.
    engine.preloadNext('/music/track-c.mp3');
    engine._beginCrossfade();
    assert.equal(engine.element.defaultPlaybackRate, 1.5);
    assert.equal(engine.element.playbackRate, 1.5, 'crossfade keeps 1.5x playbackRate');

    // 7. Changing speed mid-session updates both decks and carries into subsequent loads.
    assert.equal(engine.setRate(1.25, {preservePitch: false}), 1.25);
    engine.load('/music/track-d.mp3', {autoplay: false});
    assert.equal(engine.element.defaultPlaybackRate, 1.25);
    assert.equal(engine.element.playbackRate, 1.25);
    assert.equal(engine.element.preservesPitch, false);

    console.log('PASS: custom playback speed persists across startup, load(), play(), preloadNext(), gapless swap, and crossfade');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
