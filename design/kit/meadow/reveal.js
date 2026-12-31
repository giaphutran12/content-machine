import { MathUtils, PointLight, Vector3 } from "three";
import { scene } from "./clay.js";
import { SETTLED, wave } from "./field/wave.js";
import { GLOW, GOLD, LEMON, flare, spark, spread, STAR } from "./fx/magic.js";
import { START } from "./graybox/layout.js";
import { launchSweep } from "./graybox/sweep.js";

/**
 * The reveal: a drop of light falls into the graybox, and from where it lands a wave runs out and leaves the meadow behind it.
 * Everything in the meadow asks `wave` how long ago it passed, so this clock is all there is to run.
 */
/** Seconds until the drop lands, how high it falls from, and how much faster the wave runs than its own seconds say. */
const LANDS = 0.75, HIGH = 5.2, PACE = 1.2;
export const reveal = {
    /** Overcast 0, clear morning 1. */
    day: 0,
    /** True on the one frame the wave sets off. */
    began: false,
};
let clock = 0;
const drop = new Vector3(), ground = new Vector3(START.x, 0.05, START.z);
/** One real lamp, which the drop carries down and which flares up as it lands. */
const lamp = new PointLight(0xffe08a, 0, 14, 1.6);
scene.add(lamp);

export function restart() {
    clock = 0;
    reveal.day = 0;
    wave.uWave.value = -1;
}
/** Straight to the finished meadow. */
export function finish() {
    clock = 99;
    reveal.day = 1;
    wave.uWave.value = SETTLED;
    lamp.intensity = 0;
}

export function updateReveal(dt) {
    reveal.began = false;
    if (wave.uWave.value >= SETTLED) { return; }
    clock += dt;
    if (clock < LANDS) {
        const t = clock / LANDS, bright = MathUtils.smoothstep(t, 0, 0.35);
        drop.set(START.x, ground.y + HIGH * (1 - t * t), START.z);
        flare(drop, 0.9 + 0.5 * t, LEMON, bright, 1);
        for (let i = 0; i < 3; i++) { spark(i === 0 ? GLOW : STAR, drop, spread(-0.35, 0.35), spread(0.2, 1.2), spread(-0.35, 0.35), spread(0.4, 0.9), spread(0.10, 0.22), GOLD, -0.6, 1.4); }
        lamp.position.copy(drop);
        lamp.intensity = 3 * bright;
        return;
    }
    if (wave.uWave.value < 0) {
        wave.uFrom.value.set(START.x, 0, START.z);
        reveal.began = true;
        launchSweep(ground);
        for (let i = 0; i < 90; i++) {
            const a = Math.random() * Math.PI * 2, v = spread(1.2, 4.2);
            spark(i % 4 === 0 ? GLOW : STAR, ground, Math.cos(a) * v, spread(0.8, 3.6), Math.sin(a) * v, spread(0.7, 1.5), spread(0.12, 0.28), i % 2 === 0 ? GOLD : LEMON, -3.2, 1.6);
        }
    }
    const since = clock - LANDS, t = since * PACE;
    lamp.position.set(START.x, 0.6 + since * 1.5, START.z);
    lamp.intensity = 6 * MathUtils.smoothstep(since, 0, 0.12) * Math.pow(Math.max(0, 1 - since / 1.7), 2);
    flare(ground, 3.4 * MathUtils.smoothstep(since, 0, 0.15), LEMON, Math.pow(Math.max(0, 1 - since / 0.7), 1.6), 1);
    wave.uWave.value = t;
    reveal.day = MathUtils.clamp((t - 0.8) / 2.5, 0, 1);
    if (t > 12) { finish(); }
}
