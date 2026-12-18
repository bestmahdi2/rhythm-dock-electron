'use strict';

/**
 * Sleep & Work timer (request #26 + Work alert mode).
 *
 * Counts down and pauses playback, optionally waiting for the current track to end.
 * In "work" mode, expiry also triggers an in-app work alert dialog with a repeating
 * Web Audio chime, mute toggle, and +-5 minute snooze controls.
 *
 * Two implementation points worth stating:
 *
 *   - The remaining time is derived from a wall-clock deadline, not by decrementing a
 *     counter on each tick. setInterval is throttled hard when a window is hidden or the
 *     machine sleeps, so a decrementing counter drifts badly — a 25 minute timer can
 *     easily run 30+ minutes of real time.
 *   - "End of track" mode is offered because stopping mid-song is jarring; it defers the
 *     stop until the current track finishes.
 */

const TIMER_PRESETS = [
    {label: '5 min', minutes: 5},
    {label: '15 min', minutes: 15},
    {label: '25 min', minutes: 25},
    {label: '45 min', minutes: 45},
    {label: '60 min', minutes: 60},
];

const TIMER_MODES = {
    SLEEP: 'sleep',
    WORK: 'work',
};

const DEFAULT_WORK_MESSAGE = "Time's up! Time to get back to work.";
const FADE_SECONDS = 8;
const MIN_TIMER_MS = 60 * 1000;
const MAX_TIMER_MS = 600 * 60 * 1000;

class SleepTimer {
    /**
     * @param {object} options
     * @param {import('./audio/engine').AudioEngine} options.engine
     * @param {(remainingMs: number, totalMs: number) => void} options.onTick
     * @param {(reason: string, meta?: {mode: string, message: string}) => void} options.onFinish
     */
    constructor(options) {
        this.engine = options.engine;
        this.onTick = options.onTick || (() => {});
        this.onFinish = options.onFinish || (() => {});

        this.deadline = 0;
        this.totalMs = 0;
        this.interval = null;
        this.waitingForTrackEnd = false;
        this.fading = false;
        this.mode = TIMER_MODES.SLEEP;
        this.message = DEFAULT_WORK_MESSAGE;
    }

    get active() {
        return this.interval !== null || this.waitingForTrackEnd;
    }

    get remainingMs() {
        if (!this.deadline) return 0;
        return Math.max(0, this.deadline - Date.now());
    }

    /**
     * @param {number} minutes
     * @param {object} [options]
     * @param {boolean} [options.finishTrack] Wait for the current track to end.
     * @param {boolean} [options.fade]        Fade out over the last few seconds.
     * @param {string}  [options.mode]        'sleep' or 'work'.
     * @param {string}  [options.message]     Reminder text shown in work mode.
     */
    start(minutes, {finishTrack = false, fade, mode = TIMER_MODES.SLEEP, message = DEFAULT_WORK_MESSAGE} = {}) {
        if (!Number.isFinite(minutes) || minutes <= 0) return false;
        this.cancel();
        this.totalMs = minutes * 60 * 1000;

        this.deadline = Date.now() + this.totalMs;
        this.finishTrack = finishTrack;
        this.mode = mode === TIMER_MODES.WORK ? TIMER_MODES.WORK : TIMER_MODES.SLEEP;
        this.message = (typeof message === 'string' && message.trim()) ? message.trim() : DEFAULT_WORK_MESSAGE;
        this.fade = typeof fade === 'boolean' ? fade : this.mode !== TIMER_MODES.WORK;

        this.interval = setInterval(() => this._tick(), 500);
        this._tick();
        return true;
    }

    _tick() {
        const remaining = this.remainingMs;
        if (remaining > 0) {
            if (this.fade && !this.finishTrack && !this.fading && remaining <= FADE_SECONDS * 1000) {
                this._beginFade(remaining);
            }
            this.onTick(remaining, this.totalMs);
            return;
        }

        clearInterval(this.interval);
        this.interval = null;

        if (this.finishTrack && this.engine.isPlaying()) {
            // The renderer consumes the track end before advancing the queue.
            this.waitingForTrackEnd = true;
            this.onTick(0, this.totalMs);
            return;
        }

        this._stopPlayback('elapsed');
    }

    /** Ramps the engine gain down over the remaining time. */
    _beginFade(remainingMs) {
        this.fading = true;
        // Reuse the engine's own ramp so the fade goes through the same gain node the
        // rest of the app uses, rather than fighting it.
        this.engine._applyGain(0, Math.max(250, remainingMs));
    }

    _cancelFade() {
        if (!this.fading) return;
        this.fading = false;
        this.engine.setVolume(this.engine.volume);
    }

    /** Called by the renderer when a track ends, for "stop after this track" mode. */
    trackEnded() {
        if (!this.waitingForTrackEnd) return false;
        this.waitingForTrackEnd = false;
        this._stopPlayback('track-end');
        return true;
    }

    _stopPlayback(reason) {
        const meta = {mode: this.mode, message: this.message};
        if (this.engine.isPlaying() || this.engine.isBusy()) this.engine.interrupt();
        this.fading = false;
        this.deadline = 0;
        this.onFinish(reason, meta);
    }

    cancel() {
        clearInterval(this.interval);
        this.interval = null;
        this.waitingForTrackEnd = false;
        this._cancelFade();
        this.deadline = 0;
        this.totalMs = 0;
    }

    /** Adjusts a running timer by positive or negative minutes (e.g. +5 or -5). */
    adjust(deltaMinutes) {
        if (!this.deadline || !Number.isFinite(deltaMinutes) || deltaMinutes === 0) return false;
        const nextRemaining = Math.min(
            MAX_TIMER_MS,
            Math.max(MIN_TIMER_MS, this.remainingMs + deltaMinutes * 60 * 1000)
        );
        this.deadline = Date.now() + nextRemaining;
        this.totalMs = Math.max(nextRemaining, this.totalMs + deltaMinutes * 60 * 1000);
        this._cancelFade();
        if (!this.interval) this.interval = setInterval(() => this._tick(), 500);
        this._tick();
        return true;
    }

    /** Adds minutes to a running timer. */
    extend(minutes) {
        return this.adjust(minutes);
    }
}

/**
 * Synthesizes a repeating gentle two-tone chime for Work Timer alerts using Web Audio.
 * Runs independently of the music AudioEngine so it works while playback is paused.
 */
class WorkAlarm {
    constructor() {
        this.active = false;
        this.muted = false;
        this._ctx = null;
        this._interval = null;
        this._oscillators = new Set();
    }

    start() {
        this.stop();
        this.active = true;
        this.muted = false;
        this._playChime();
        this._interval = setInterval(() => {
            if (this.active && !this.muted) this._playChime();
        }, 2200);
    }

    setMuted(muted) {
        this.muted = Boolean(muted);
        if (this.muted) {
            this._silenceCurrent();
        } else if (this.active) {
            this._playChime();
        }
        return this.muted;
    }

    toggleMute() {
        return this.setMuted(!this.muted);
    }

    stop() {
        this.active = false;
        this.muted = false;
        clearInterval(this._interval);
        this._interval = null;
        this._silenceCurrent();
    }

    _ensureContext() {
        if (this._ctx) return this._ctx;
        const ContextClass = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
        if (!ContextClass) return null;
        this._ctx = new ContextClass();
        return this._ctx;
    }

    _silenceCurrent() {
        for (const osc of this._oscillators) {
            try { osc.stop(); } catch (_) { /* already stopped */ }
            try { osc.disconnect(); } catch (_) { /* already disconnected */ }
        }
        this._oscillators.clear();
    }

    _playChime() {
        if (!this.active || this.muted) return;
        const ctx = this._ensureContext();
        if (!ctx) return;
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }

        const now = ctx.currentTime;
        const notes = [
            {freq: 880, offset: 0, duration: 0.24},
            {freq: 1174.66, offset: 0.26, duration: 0.34},
        ];
        for (const note of notes) {
            try {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(note.freq, now + note.offset);
                gain.gain.setValueAtTime(0.0001, now + note.offset);
                gain.gain.exponentialRampToValueAtTime(0.18, now + note.offset + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + note.offset + note.duration);
                osc.connect(gain);
                gain.connect(ctx.destination);
                this._oscillators.add(osc);
                osc.onended = () => {
                    this._oscillators.delete(osc);
                    try { gain.disconnect(); } catch (_) {}
                };
                osc.start(now + note.offset);
                osc.stop(now + note.offset + note.duration + 0.02);
            } catch (_) { /* ignore audio errors in headless environments */ }
        }
    }
}

/** mm:ss for the countdown readout. */
function formatRemaining(ms) {
    const total = Math.ceil(ms / 1000);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

window.RhythmTimer = {
    SleepTimer,
    WorkAlarm,
    PRESETS: TIMER_PRESETS,
    MODES: TIMER_MODES,
    DEFAULT_WORK_MESSAGE,
    formatRemaining,
};
