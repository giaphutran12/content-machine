import { DoubleSide, InstancedBufferAttribute, InstancedMesh, MathUtils, NoBlending, BufferAttribute, BufferGeometry, ShaderMaterial } from "three";
import { scene } from "../clay.js";
import { AIR, LAMPS, air } from "./air.js";
import { soilAt } from "./bushes.js";
import edges from "./edges.json" with { type: "json" };
import { FRAGMENT, VERTEX, breeze, tuft } from "./grass.js";
import { COVER, LAND } from "./land.js";
import { ROCKS, TREES } from "./plan.js";
import { NOISE, WAKE, wave } from "./wave.js";

/**
 * What the two patches of grass.ts leave bare: short tufts at the foot of the rocks, on their moss and out on the edge of the sand; tufts on the hills beyond the patches, and drifts of small flowers there.
 * All of it stands in one place for good.
 */
let state = 40503;
function chance() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (a, b) => a + (b - a) * chance();
const TAU = Math.PI * 2;

/* ---------- short tufts ---------- */
const spots = [], forms = [];
/** A tuft `high` metres high; below 0: on the moss of a rock. */
function sprig(x, y, z, high, wide) { spots.push(x, y, z, chance()); forms.push(high, wide, between(0, TAU)); }
/** Nothing grows inside a rock or a trunk. */
function free(x, z) { return !ROCKS.some((k) => Math.hypot(k.x - x, k.z - z) < k.r * 0.95) && !TREES.some((k) => Math.hypot(k.x - x, k.z - z) < 0.45 * k.size); }
// On the tongues in which the turf runs out, thick and short, and a few out on the sand (tools/make_edges.py).
for (let i = 0; i < edges.turf.length; i += 2) { const x = edges.turf[i] / 100, z = edges.turf[i + 1] / 100; if (free(x, z)) { sprig(x, 0, z, between(0.07, 0.17), between(0.03, 0.075)); } }
for (let i = 0; i < edges.sand.length; i += 2) { const x = edges.sand[i] / 100, z = edges.sand[i + 1] / 100; if (free(x, z)) { sprig(x, 0, z, between(0.05, 0.11), between(0.02, 0.045)); } }
/** `nooks`: places on rocks and at their feet (rocks.ts): x, y, z, 1 on top of it or 0 beside it, and how large the tuft is. */
export function growSprigs(nooks) {
    for (const [x, y, z, top, much] of nooks) {
        if (top > 0.5) { if (chance() < 0.62) { sprig(x, y, z, -between(0.05, 0.12), between(0.03, 0.07)); } continue; }
        // On sand only here and there, in turf close together.
        const soil = Math.hypot(x, z) < 45 ? soilAt(x, z) : -9;
        if (chance() < (soil > 0 ? 0.50 : 0.92)) { const big = (soil > 0 ? 1 : 1.6) * much; sprig(x, y - (much > 1 ? 0.04 : 0), z, between(0.08, 0.20) * big, between(0.03, 0.07) * big); }
    }
    const short = tuft(7, 2, 1);
    short.setAttribute("aSpot", new InstancedBufferAttribute(new Float32Array(spots), 4));
    short.setAttribute("aForm", new InstancedBufferAttribute(new Float32Array(forms), 3));
    const sprigs = new InstancedMesh(short, new ShaderMaterial({
        uniforms: breeze, lights: true, side: DoubleSide, blending: NoBlending, fragmentShader: FRAGMENT,
        vertexShader: `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_vertex>
attribute vec4 aBlade;
attribute vec4 aSpot; // where, seed
attribute vec3 aForm; // height, width, turn
uniform float uTime;
uniform vec3 uWalker;
${NOISE}
${WAKE}
${COVER}
${LAMPS}
varying float vUp;
varying vec3 vRoot;
varying vec3 vTip;
varying vec3 vWorld;
varying vec3 vMagic;
varying float vThin;
void main() {
    vUp = position.y; vThin = 0.0; vRoot = vec3(0.0); vTip = vec3(0.0); vWorld = vec3(0.0); vMagic = vec3(0.0);
    vec4 mvPosition = vec4(0.0); vec3 transformedNormal = vec3(0.0, 1.0, 0.0);
    float c0 = cos(aForm.z), s0 = sin(aForm.z), top = step(aForm.x, 0.0), seed = fract(aSpot.w + aBlade.w * 7.31);
    vec2 at = aSpot.xz + mat2(c0, s0, -s0, c0) * aBlade.xy * aForm.y;
    float away = distance(cameraPosition.xz, at), age = wakeAge(aSpot.xz) - seed * 0.28 - 0.6 * top;
    float size = sprout(age * 1.15) * (1.0 - smoothstep(40.0, 58.0, away / max(1.0, abs(aForm.x) * 4.5))) * smoothstep(0.30, 1.1, distance(cameraPosition, vec3(at.x, aSpot.y, at.y)));
    if (size < 0.03 || age < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float high = abs(aForm.x) * (0.70 + 0.60 * seed) * size, t = position.y, turn = aBlade.z + aForm.z;
    vec3 base = vec3(at.x, aSpot.y * smoothstep(0.0, 1.5, age) - 0.012, at.y), side = vec3(cos(turn), 0.0, sin(turn));
    // They lean outward from the middle of the tuft, and stir in the same gusts as the grass.
    float gust = smoothstep(0.42, 0.86, noise2(at * 0.085 - vec2(uTime * 0.62, uTime * 0.24)));
    vec2 off = at - uWalker.xz, push = (at - aSpot.xz) / max(aForm.y, 0.01) * 0.75 + vec2(0.86, 0.34) * gust * 0.35 + vec2(sin(uTime * 2.3 + at.x * 1.3 + seed * 6.0), cos(uTime * 2.0 + at.y * 1.5 + seed * 5.0)) * 0.06;
    float close1 = length(off); push += off / max(close1, 0.05) * smoothstep(0.7, 0.10, close1) * smoothstep(0.7, 0.2, uWalker.y);
    vec3 p = base + side * position.x * (0.10 * high + 0.004) * (1.0 - pow(t, 1.6)) + vec3(push.x, 0.0, push.y) * t * t * high + vec3(0.0, t * high * (1.0 - 0.22 * min(1.6, dot(push, push)) * t), 0.0);
    transformedNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); mvPosition = viewMatrix * vec4(base + vec3(0.0, 0.05, 0.0), 1.0);
    #include <shadowmap_vertex>
    vMagic = lamplight(mvPosition.xyz, transformedNormal);
    float tone = coverAt(at).y;
    vRoot = mix(greenAt(at, tone) * 0.80, vec3(0.110, 0.270, 0.035), top);
    vTip = mix(mix(vec3(0.300, 0.620, 0.075), vec3(0.560, 0.860, 0.130), clamp(tone * 0.7 + (seed - 0.5) * 0.7 + 0.12, 0.0, 1.0)), vec3(0.420, 0.620, 0.110), top);
    vWorld = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    }), spots.length / 4);
    sprigs.name = "Grass sprigs";
    sprigs.frustumCulled = false;
    sprigs.receiveShadow = true;
    scene.add(sprigs);
}

/* ---------- the hills ---------- */
/** Slow noise, 0 to 1, for where things stand together. */
function drift(x, z) { return 0.5 + 0.25 * (Math.sin(x * 0.11 + 1.3) * Math.cos(z * 0.13 - 0.7) + Math.sin(x * 0.047 - z * 0.061 + 2.0)); }
const HILLS = 6500, place = new Float32Array(HILLS * 4);
for (let i = 0; i < HILLS; i++) {
    let x = 0, z = 0;
    for (let tries = 0; tries < 5; tries++) {
        const a = between(0, TAU), r = 40 + 118 * Math.pow(chance(), 0.85);
        x = Math.cos(a) * r; z = Math.sin(a) * r;
        if (chance() < 0.12 + 1.1 * MathUtils.smoothstep(drift(x, z), 0.42, 0.72)) { break; }
    }
    place.set([x, z, between(0, TAU), chance()], i * 4);
}
const broad = tuft(6, 1, 0.85);
broad.setAttribute("aTuft", new InstancedBufferAttribute(place, 4));
const hills = new InstancedMesh(broad, new ShaderMaterial({ uniforms: breeze, lights: true, side: DoubleSide, blending: NoBlending, vertexShader: VERTEX(400, 54, 175, 0.105, 0.85), fragmentShader: FRAGMENT }), HILLS);
hills.name = "Grass on the hills";
hills.frustumCulled = false;
hills.receiveShadow = true;
scene.add(hills);

/** Drifts of small flowers: white, yellow, a few blue. Too far off for petals. */
const heads = [];
for (let i = 0; i < 110; i++) {
    const a = i * 2.39996 + 0.4, r = 50 + 85 * Math.sqrt((i + 0.5) / 110), cx = Math.cos(a) * r, cz = Math.sin(a) * r, wide = between(1.4, 4.2), kin = chance(), many = 8 + Math.floor(20 * chance());
    for (let k = 0; k < many; k++) {
        const b = between(0, TAU), d = wide * Math.pow(chance(), 0.8), hue = chance() < 0.8 ? kin : chance();
        heads.push(cx + Math.cos(b) * d, cz + Math.sin(b) * d * 0.7, chance(), hue);
    }
}
const disc = new BufferGeometry(), rim = [0, 0, 0], fan = [];
for (let i = 0; i < 6; i++) { rim.push(Math.cos(i / 6 * TAU), Math.sin(i / 6 * TAU), 0); fan.push(0, 1 + i, 1 + (i + 1) % 6); }
disc.setAttribute("position", new BufferAttribute(new Float32Array(rim), 3));
disc.setIndex(fan);
disc.setAttribute("aSpot", new InstancedBufferAttribute(new Float32Array(heads), 4));
const small = new InstancedMesh(disc, new ShaderMaterial({
    uniforms: { uWave: wave.uWave, uFrom: wave.uFrom, uSun: air.uSun, uSunTint: air.uSunTint, uShade: air.uShade, uHaze: air.uHaze }, side: DoubleSide, blending: NoBlending,
    vertexShader: `
attribute vec4 aSpot; // xz, seed, hue
${NOISE}
${WAKE}
${LAND}
varying vec3 vWorld;
varying vec3 vPetal;
varying vec2 vAt;
void main() {
    vAt = position.xy;
    vec2 at = aSpot.xy; float age = wakeAge(at) - fract(aSpot.z * 5.3) * 0.75, away = distance(cameraPosition.xz, at);
    float size = sprout(age * 0.95) * smoothstep(38.0, 48.0, away) * (0.075 + 0.075 * fract(aSpot.z * 3.7)) * (1.0 + away * 0.006);
    vWorld = vec3(at.x, landHeight(at) + 0.42 + 0.30 * aSpot.z, at.y);
    vPetal = aSpot.w < 0.50 ? vec3(0.93, 0.92, 0.84) : aSpot.w < 0.84 ? vec3(0.96, 0.74, 0.12) : vec3(0.36, 0.58, 0.95);
    if (size < 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 look = normalize(cameraPosition - vWorld), across = normalize(cross(vec3(0.0, 1.0, 0.0), look)), up = cross(look, across);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld + (across * position.x + up * position.y * 0.72) * size, 1.0);
}`,
    fragmentShader: `
${AIR}
varying vec3 vWorld;
varying vec3 vPetal;
varying vec2 vAt;
void main() {
    // Five petals round a yellow heart, once a flower is more than a few pixels large.
    float r = length(vAt), large = 1.0 - smoothstep(0.10, 0.22, fwidth(r));
    if (r > mix(0.86, 0.56 + 0.32 * abs(cos(2.5 * atan(vAt.y, vAt.x + 0.0001))), large)) discard;
    vec3 c = mix(vPetal * (0.84 + 0.18 * r), vec3(0.92, 0.60, 0.10), (1.0 - smoothstep(0.20, 0.28, r)) * large);
    gl_FragColor = vec4(inHaze(sunlit(c, 0.92), vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
}), heads.length / 4);
small.name = "Flowers on the hills";
small.frustumCulled = false;
scene.add(small);
