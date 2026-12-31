import { Vector3 } from "three";
import { START } from "../graybox/layout.js";

/**
 * The wave that turns the graybox into the field.
 *
 * Every shader in the field shares these two uniforms and asks `wakeAge` how long ago the wave passed a spot: below 0 the
 * graybox still stands there, above 0 the field does. The front is torn by noise and drawn out into turning tongues, like
 * wind through grass, so it never reads as a plain growing circle.
 */
export const wave = {
    /** Seconds since the wave set off. Negative before that; `SETTLED` once everything has grown. */
    uWave: { value: -1 },
    uFrom: { value: new Vector3(START.x, 0, START.z) },
};
export const SETTLED = 1000;
/** The front is this many seconds from the horizon. It sets off at a run and gathers speed. */
export const SWEEP = 2.9;
const REACH = 26;

/** Noise shared by the field's shaders. No sin(): its rounding differs between neighbouring cells and leaves square edges. */
export const NOISE = `
float hash1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash1(i), hash1(i + vec2(1.0, 0.0)), f.x), mix(hash1(i + vec2(0.0, 1.0)), hash1(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm2(vec2 p) { return noise2(p) * 0.533 + noise2(p * 2.03 + 17.1) * 0.267 + noise2(p * 4.1 + 5.3) * 0.133 + noise2(p * 8.3 + 29.7) * 0.067; }
`;

/** Needs NOISE. Uses the uniforms uWave and uFrom. */
export const WAKE = `
uniform float uWave;
uniform vec3 uFrom;
/** Seconds since the wave passed this spot (world xz). Large once the field has settled, negative before it arrives. */
float wakeAge(vec2 at) {
    if (uWave > 60.0) return uWave;
    if (uWave < 0.0) return uWave - 1.0;
    vec2 d = at - uFrom.xz; float r = length(d), a = atan(d.y, d.x) + r * 0.055;
    float tongue = sin(a * 3.0 + 0.9) * 0.55 + sin(a * 7.0 + 2.1) * 0.28 + sin(a * 13.0) * 0.17;
    float rough = (noise2(at * 0.24 + 3.7) - 0.5) * 4.6 + (noise2(at * 0.95) - 0.5) * 1.5;
    float reach = max(0.0, r + (r * 0.17 * tongue + rough) * min(1.0, r / 3.0));
    return uWave - ${SWEEP.toFixed(2)} * (1.0 - exp(-reach / ${REACH.toFixed(1)}));
}
/** 0 to 1 with an overshoot, for things that spring out of the ground. */
float sprout(float t) { return t <= 0.0 ? 0.0 : t > 3.0 ? 1.0 : 1.0 - exp(-4.6 * t) * cos(7.6 * t); }
`;

let frames = 0;
/** Once a frame. */
export function countFrames() { frames += 1; }
/** Whether to draw what the wave leaves behind. Also true for the first few frames, folded away, so that its shaders are ready before the wave sets off. */
export function drawn() { return wave.uWave.value >= 0 || frames < 6; }
