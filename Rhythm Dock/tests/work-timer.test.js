'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let oscillatorsCreated = 0;
let oscillatorsStopped = 0;

class FakeAudioContext {
    constructor() {
        this.state = 'running';
        this.currentTime = 0;
        this.destination = {};
    }
    resume() {
        return Promise.resolve();
    }
    createOscillator() {
        oscillatorsCreated++;
        return {
            type: 'sine',
            frequency: {setValueAtTime() {}},
            connect() {},
            disconnect() {},
            start() {},
            stop() { oscillatorsStopped++; },
        };
    }
    createGain() {
        return {
            gain: {setValueAtTime() {}, exponentialRampToValueAtTime() {}},
            connect() {},
            disconnect() {},
        };
    }
}

const scope = {
    window: {AudioContext: FakeAudioContext},
    console,
    setInterval,
    clearInterval,
    Date,
};
vm.createContext(scope);
vm.runInContext(
    fs.readFileSync(path.join(__dirname, '../src/renderer/js/timer.js'), 'utf8'),
    scope
);

const {SleepTimer, WorkAlarm, MODES} = scope.window.RhythmTimer;

// 1. Work mode expiry pauses playback and passes mode + custom message.
let interrupted = 0;
let finishedPayload = null;
const fakeEngine = {
    volume: 1,
    isPlaying: () => true,
    isBusy: () => false,
    interrupt: () => { interrupted++; },
    _applyGain: () => {},
    setVolume: () => {},
};

const timer = new SleepTimer({
    engine: fakeEngine,
    onFinish: (reason, meta) => { finishedPayload = {reason, meta}; },
});

assert.equal(timer.start(10, {mode: MODES.WORK, message: 'Back to coding!'}), true);
assert.equal(timer.mode, MODES.WORK);
assert.equal(timer.fade, false, 'work mode defaults to crisp stop without fade');

// 2. Live +-5 minute adjustment while running.
const beforeAdjust = timer.remainingMs;
assert.equal(timer.adjust(5), true);
assert.ok(timer.remainingMs > beforeAdjust + 4.5 * 60 * 1000, '+5m extends remaining time');

const afterPlus = timer.remainingMs;
assert.equal(timer.adjust(-5), true);
assert.ok(timer.remainingMs < afterPlus - 4.5 * 60 * 1000, '-5m shortens remaining time');

// Clamps at minimum 1 minute instead of instantly expiring on large subtraction.
assert.equal(timer.adjust(-30), true);
assert.ok(timer.remainingMs >= 59 * 1000 && timer.remainingMs <= 61 * 1000, 'clamps to 1 minute minimum');

// Trigger expiry.
timer.deadline = Date.now() - 1;
timer._tick();
assert.equal(interrupted, 1, 'stops playback on work timer expiry');
assert.equal(timer.active, false);
assert.equal(finishedPayload.reason, 'elapsed');
assert.equal(finishedPayload.meta.mode, MODES.WORK);
assert.equal(finishedPayload.meta.message, 'Back to coding!');

// 3. WorkAlarm start, mute/unmute, and stop.
const alarm = new WorkAlarm();
alarm.start();
assert.equal(alarm.active, true);
assert.equal(alarm.muted, false);
assert.ok(oscillatorsCreated >= 2, 'initial two-tone chime plays on start');

const createdBeforeMute = oscillatorsCreated;
assert.equal(alarm.toggleMute(), true);
assert.equal(alarm.muted, true);
assert.ok(oscillatorsStopped >= 2, 'muting silences active chime oscillators');

assert.equal(alarm.toggleMute(), false);
assert.equal(alarm.muted, false);
assert.ok(oscillatorsCreated > createdBeforeMute, 'unmuting resumes chime');

alarm.stop();
assert.equal(alarm.active, false);
assert.equal(alarm.muted, false);

console.log('PASS: work timer mode, +-5m live adjustments, work expiry payload and WorkAlarm mute/stop');
