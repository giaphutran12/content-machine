import { BufferAttribute, BufferGeometry, DoubleSide, InstancedBufferAttribute, InstancedMesh, NoBlending, ShaderMaterial, Vector3 } from "three";
import { scene } from "../clay.js";
import { settings } from "../settings.js";
import { AIR, LAMPS } from "./air.js";
import { breeze } from "./grass.js";
import { COVER, LAND } from "./land.js";
import { ROCKS, TREES } from "./plan.js";
import { NOISE, WAKE } from "./wave.js";

/**
 * Wild flowers, in drifts. Every flower has its own fixed place. Those near the camera are drawn with real petals and the
 * rest as small painted discs; both come from the same numbers, so one turns into the other without a visible change.
 */
const SPIKE = 4;
// 0 daisy, 1 buttercup, 2 blue, 3 cream to pale apricot, 4 tall orange-red spikes. No pink.
/** What grows in a drift: the share of each kind. */
const MIXES = [
    [0.44, 0.34, 0.20, 0.00, 0.02], // 0 meadow
    [0.82, 0.10, 0.08, 0.00, 0.00], // 1 daisies
    [0.14, 0.78, 0.08, 0.00, 0.00], // 2 buttercups
    [0.20, 0.06, 0.74, 0.00, 0.00], // 3 blue
    [0.00, 0.00, 0.00, 0.00, 1.00], // 4 spikes
    [0.16, 0.00, 0.16, 0.66, 0.02], // 5 cream and apricot
];
/** Drifts placed by eye for the first view: x, z, two radii, turn, flowers, mix. */
const DRIFTS = [
    [-4.2, 9.3, 1.2, 1.2, 0.3, 230, 0], [-4.0, 6.0, 1.3, 0.7, -0.1, 90, 1], [-5.4, 7.0, 0.7, 0.8, 0.3, 50, 3], [-4.6, 7.6, 0.6, 0.4, 0.8, 8, 4],
    [-4.2, 11.8, 1.3, 1.0, 0.2, 120, 2], [-8.4, 13.6, 1.5, 1.2, 0.4, 80, 0], [-3.0, 17.4, 1.5, 1.8, 0.0, 90, 1],
    [5.0, 7.6, 1.0, 1.4, -0.1, 200, 0], [5.6, 10.4, 1.2, 1.2, 0.0, 70, 3], [6.4, 4.7, 1.7, 0.7, 0.2, 100, 2], [9.6, 4.3, 1.4, 0.7, 0.1, 60, 1], [6.7, 6.2, 0.6, 0.5, 0.0, 8, 4],
    [7.0, 12.4, 1.9, 1.3, 0.4, 120, 3], [4.8, 16.2, 1.3, 1.9, 0.1, 100, 1], [9.4, 15.6, 1.4, 1.6, 0.0, 70, 5],
    [-8.2, -7.4, 1.4, 2.1, 0.2, 130, 1], [-11.6, -3.0, 1.2, 1.5, -0.3, 110, 0], [-7.0, -10.7, 1.0, 1.2, 0.0, 60, 2], [-10.6, -5.6, 0.8, 0.8, 0.0, 9, 4],
    [-14.6, -3.4, 1.8, 1.4, 0.4, 90, 5], [-14.8, 1.6, 1.6, 1.5, 0.0, 80, 2], [-14.0, 9.4, 1.7, 2.0, 0.2, 90, 0],
    [6.6, -8.4, 1.8, 1.2, -0.5, 130, 0], [9.9, -6.6, 1.7, 0.9, 0.1, 100, 2], [4.2, -12.4, 1.2, 1.7, 0.5, 90, 3], [9.0, -9.6, 0.9, 0.7, 0.0, 9, 4],
    [3.1, -16.8, 1.7, 1.4, 0.0, 90, 1], [10.4, -15.6, 1.8, 1.3, 0.3, 80, 5], [17.8, -1.9, 2.0, 0.9, 0.0, 80, 0], [19.6, 6.6, 1.5, 1.9, 0.2, 80, 5],
    [-13.0, -17.8, 1.9, 1.3, 0.3, 80, 0], [-17.6, -9.4, 1.6, 2.0, 0.0, 80, 5], [4.6, -24.6, 2.0, 1.3, 0.2, 80, 2],
];

/* ---------- where they stand ---------- */
let state = 20241;
/** Its own seeded sequence, so the drifts grow in the same places every time. */
function chance() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function pick(mix) {
    let left = chance(), kind = 0;
    while (kind < 4 && left >= MIXES[mix][kind]) { left -= MIXES[mix][kind]; kind += 1; }
    return kind;
}
function blocked(x, z, room) {
    return ROCKS.some((r) => Math.hypot(x - r.x, z - r.z) < r.r + room) || TREES.some((t) => Math.hypot(x - t.x, z - t.z) < 0.75 * t.size + room);
}
// Farther out, drifts spread by the golden angle over the rim and the first hills.
for (let i = 0; i < 40; i++) {
    const a = i * 2.39996 + 0.7, r = 21 + 25 * Math.sqrt((i + 0.5) / 40), x = Math.cos(a) * r, z = Math.sin(a) * r;
    DRIFTS.push([x, z, 1.6 + 1.6 * chance(), 1.1 + 1.2 * chance(), a, 44 + Math.floor(34 * chance()), [5, 0, 2, 5, 1, 3][i % 6]]);
}
                                                                                                                           
const flowers = [];
/** How much of the counts above is sown. More than this and the grass is lost under them. */
const SOWN = 0.63;
for (const [cx, cz, rx, rz, turn, full, mix] of DRIFTS) {
    const count = Math.round(full * SOWN);
    const c = Math.cos(turn), s = Math.sin(turn), first = flowers.length;
    // Families: each stands close together and is mostly of one kind.
    let fx = 0, fz = 0, spread = 1, kin = 0;
    let left = 0;
    for (let i = 0; i < count; i++) {
        if (left <= 0) {
            const a = chance() * Math.PI * 2, r = Math.sqrt(chance());
            fx = cx + Math.cos(a) * r * rx * c - Math.sin(a) * r * rz * s;
            fz = cz + Math.cos(a) * r * rx * s + Math.sin(a) * r * rz * c;
            left = 8 + Math.floor(16 * chance()); spread = 0.11 * Math.sqrt(left) * (0.8 + 0.6 * chance()); kin = pick(mix);
        }
        for (let tries = 0; tries < 6; tries++) {
            // Thick in the middle, thinning outward, with a few strays.
            const a = chance() * Math.PI * 2, r = Math.pow(chance(), 0.7) * (chance() < 0.12 ? 2.4 : 1) * spread * (1 + tries * 0.12), x = fx + Math.cos(a) * r, z = fz + Math.sin(a) * r;
            let near = blocked(x, z, 0.12);
            for (let k = first; k < flowers.length && !near; k++) { const f = flowers[k]; near = Math.abs(f.x - x) < 0.085 && Math.abs(f.z - z) < 0.085; }
            if (near) { continue; }
            const kind = chance() < 0.72 ? kin : pick(mix), big = [0.054, 0.050, 0.046, 0.062, 0.100][kind];
            flowers.push({ x, z, seed: chance(), kind, clear: kind === SPIKE ? 0.22 + 0.16 * chance() : 0.08 + 0.15 * chance(), size: big * (0.78 + 0.45 * chance()), turn: chance() * Math.PI * 2, hue: chance() });
            break;
        }
        left -= 1;
    }
}
// Shuffled, so drawing the first half thins every drift evenly.
for (let i = flowers.length - 1; i > 0; i--) { const k = Math.floor(chance() * (i + 1)), f = flowers[i]; flowers[i] = flowers[k]; flowers[k] = f; }
const TOTAL = flowers.length;
const roots = new Float32Array(TOTAL * 4), forms = new Float32Array(TOTAL * 4);
flowers.forEach((f, i) => { roots.set([f.x, f.z, f.seed, f.kind], i * 4); forms.set([f.clear, f.size, f.turn, f.hue], i * 4); });

/** Flowers a butterfly can sit on, nearest to a spot first. `root` and `form` are what `BLOOM` takes. Only flowers that the light setting also draws. */
                                                                            
export function seatNear(x, z) {
    let best = 0, least = 1e9;
    for (let i = 0; i < TOTAL >> 1; i++) {
        const f = flowers[i], d = Math.hypot(f.x - x, f.z - z);
        if (d < least && f.kind !== SPIKE) { least = d; best = i; }
    }
    const f = flowers[best];
    return { root: [f.x, f.z, f.seed, f.kind], form: [f.clear, f.size, f.turn, f.hue], x: f.x, z: f.z };
}

/* ---------- shaders ---------- */
/**
 * How a flower stands in the wind, the same gusts that move the grass. Needs NOISE, WAKE, LAND and COVER, and the uniforms uTime, uWalker
 * and uSun. root: xz, seed, kind. form: height above the grass, size, turn, hue.
 */
export const BLOOM = `
uniform float uTime;
uniform vec3 uWalker;
/** False where no flower grows or the wave has not passed. \`lean\` is how far the head is pushed, per metre of stem. */
bool stand(vec4 root, vec4 form, out vec3 base, out vec2 lean, out float high, out float age, out vec3 cov) {
    vec2 at = root.xy; float seed = root.z;
    base = vec3(at.x, 0.0, at.y); lean = vec2(0.0); high = 0.0;
    age = wakeAge(at) - 0.18 - fract(seed * 5.3) * 0.75;
    cov = coverAt(at);
    float grows = smoothstep(0.43, 0.37, cov.x + (fract(seed * 9.1) - 0.5) * 0.05);
    if (age < 0.0 || grows < 0.05) return false;
    float turf = 0.62 * (0.30 + 0.62 * cov.z) * smoothstep(0.55, 0.34, cov.x);
    high = (turf * (1.08 + 0.24 * fract(seed * 3.3)) + form.x) * grows * sprout(age * 0.95);
    base.y = landHeight(at) * smoothstep(0.0, 1.5, age) - 0.01;
    float roll = noise2(at * 0.085 - vec2(uTime * 0.62, uTime * 0.24)), gust = smoothstep(0.42, 0.86, roll);
    lean = vec2(0.86, 0.34) * (0.08 + gust * 0.50) + vec2(sin(uTime * 2.3 + at.x * 1.3 + seed * 6.0), cos(uTime * 2.0 + at.y * 1.5 + seed * 5.0)) * (0.05 + 0.06 * gust);
    vec2 off = at - uWalker.xz; float d = length(off);
    lean += off / max(d, 0.05) * smoothstep(0.95, 0.10, d) * 1.3 * smoothstep(0.7, 0.2, uWalker.y);
    vec2 out1 = at - uFrom.xz; lean += out1 / max(length(out1), 0.1) * exp(-age * 2.4) * 0.9 * step(uWave, 60.0);
    // Each stem has a lean of its own.
    lean += vec2(cos(form.z), sin(form.z)) * (0.06 + 0.16 * fract(seed * 7.7));
    float b = length(lean); lean *= min(1.0, 1.2 / max(b, 0.01));
    return true;
}
/** A point on the stem: t is 0 at the root and 1 at the head. */
vec3 stemAt(vec3 base, vec2 lean, float high, float t) {
    return base + vec3(lean.x, 0.0, lean.y) * t * t * high + vec3(0.0, t * high * (1.0 - 0.36 * dot(lean, lean) * t), 0.0);
}
/** Flowers look toward the sun, each a little its own way, and nod with the wind. */
vec3 faceAt(vec4 root, vec4 form, vec2 lean) {
    float a = form.z * 3.0 + root.z * 9.0;
    return normalize(vec3(0.0, 0.62, 0.0) + uSun * 0.85 + vec3(cos(a), 0.0, sin(a)) * (0.20 + 0.45 * fract(root.z * 3.7)) + vec3(lean.x, 0.0, lean.y) * 0.45);
}
`;
/** The paint box, in linear light: petal at the foot and at the tip, and the heart. */
const PAINT = `
void paints(float kind, float hue, out vec3 foot, out vec3 tip, out vec3 heart) {
    if (kind < 0.5) { foot = vec3(0.86, 0.94, 0.72); tip = mix(vec3(1.15, 1.15, 1.10), vec3(1.15, 1.09, 0.99), hue); heart = vec3(1.25, 0.66, 0.03); }
    else if (kind < 1.5) { foot = vec3(1.15, 0.66, 0.02); tip = mix(vec3(1.12, 0.84, 0.07), vec3(1.12, 0.94, 0.24), hue); heart = vec3(1.05, 0.58, 0.02); }
    else if (kind < 2.5) { foot = vec3(0.72, 0.90, 1.08); tip = mix(vec3(0.15, 0.46, 1.08), vec3(0.28, 0.64, 1.12), hue); heart = vec3(1.20, 0.90, 0.16); }
    else if (kind < 3.5) { foot = mix(vec3(1.10, 0.84, 0.26), vec3(1.10, 0.66, 0.17), hue); tip = mix(vec3(1.12, 1.02, 0.70), vec3(1.12, 0.88, 0.46), hue); heart = vec3(1.02, 0.56, 0.06); }
    else { foot = vec3(0.90, 0.07, 0.015); tip = mix(vec3(1.25, 0.28, 0.03), vec3(1.25, 0.46, 0.06), hue); heart = tip; }
}
`;
/** Inside this distance of the lens a flower has real petals. Each changes over at a distance of its own. */
const CLOSE = 5.6;
/** The few tall spikes keep their florets this much farther. */
const SPIKES_ON = 9;
const vertex = (close) => `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_vertex>
attribute vec2 aPart;
attribute vec4 aRoot;
attribute vec4 aForm;
uniform vec3 uSun;
${NOISE}
${WAKE}
${LAND}
${COVER}
${BLOOM}
${PAINT}
${LAMPS}
varying vec2 vAt; // petal: across and along. disc: the flat of the flower
varying float vPart; // 0 stem, 1 petal, 2 heart
varying float vKind;
varying float vLit;
varying float vBlur;
varying vec3 vFoot;
varying vec3 vTip;
varying vec3 vHeart;
varying vec3 vWorld;
varying vec3 vMagic;
void main() {
    vAt = position.xy; vPart = aPart.x; vKind = aRoot.w; vLit = 1.0; vBlur = 0.0;
    vFoot = vec3(0.0); vTip = vec3(0.0); vHeart = vec3(0.0); vWorld = vec3(0.0); vMagic = vec3(0.0);
    vec4 mvPosition = vec4(0.0), gone = vec4(2.0, 2.0, 2.0, 1.0); vec3 transformedNormal = vec3(0.0, 1.0, 0.0);
    vec4 root = aRoot; float seed = root.z;
    float kind = root.w, away = distance(cameraPosition.xz, root.xy), swap = ${CLOSE.toFixed(1)} + 1.2 * seed + ${SPIKES_ON.toFixed(1)} * step(3.5, kind);
    vKind = kind;
    if (away ${close ? ">" : "<="} swap) { gl_Position = gone; return; }
    vec3 base, cov; vec2 lean; float high, age;
    if (!stand(root, aForm, base, lean, high, age, cov)) { gl_Position = gone; return; }
    vec3 head = stemAt(base, lean, high, 1.0), n = faceAt(root, aForm, lean), p = head;
    // Buds open after the stem is up. Against the lens they shrink away; far off they are drawn a little large so drifts stay bright.
    float open = smoothstep(0.35, 1.35, age), size = aForm.y * smoothstep(0.02, 0.6, age) * smoothstep(0.30, 0.95, distance(cameraPosition, head)) * (1.0 + 0.55 * smoothstep(8.0, 34.0, away));
    if (size < 0.002) { gl_Position = gone; return; }
    paints(kind, aForm.w, vFoot, vTip, vHeart);
    vec3 look = normalize(cameraPosition - head), sideways = normalize(cross(vec3(0.0, 1.0, 0.0), look));
    bool spike = kind > 3.5;
    if (aPart.x < 0.5) {
        float t = position.y * (spike ? 0.98 : 1.0);
        p = stemAt(base, lean, high, t) + sideways * position.x * (${close ? "0.0034" : "0.0030 + 0.00032 * away"}) * (1.0 - 0.45 * t);
        vFoot = greenAt(root.xy, cov.y) * 0.85; vTip = vec3(0.30, 0.56, 0.09);
    } else {
${close ? `
        vec3 u = normalize(cross(n, vec3(0.31, 0.12, 0.94))), w = cross(n, u);
        if (aPart.x > 1.5) {
            // The heart is a low dome.
            float r = length(position.xy), wide = kind < 0.5 ? 0.30 : kind < 1.5 ? 0.21 : 0.17;
            if (spike) { gl_Position = gone; return; }
            p = head + size * (wide * (u * position.x + w * position.y) + n * (0.10 + 0.13 * (1.0 - r * r)) * wide * 3.0);
            vLit = 0.80 + 0.20 * dot(normalize(n + (u * position.x + w * position.y) * 0.8), uSun);
        } else {
            // Ten slips: ten petals for a daisy, five broad ones in two halves, or florets up a spike.
            float slip = aPart.y, v = position.y, s = position.x, count = 10.0, k = slip;
            bool halves = kind > 0.5 && !spike;
            if (halves) { k = floor(slip * 0.5); float right = slip - k * 2.0; s = right > 0.5 ? (s + 1.0) * 0.5 : (s - 1.0) * 0.5; count = 5.0; }
            float own = fract(seed * 13.7 + k * 0.618), a = (k + (own - 0.5) * 0.22) / count * 6.28318 + aForm.z, prof, wide, cup, rim = 0.0, start = 0.13;
            if (spike) {
                float up = k / 9.0, e = mix(0.45, 1.32, up) + (own - 0.5) * 0.3; a = k * 2.39996 + aForm.z;
                vec3 axis = normalize(vec3(lean.x, 1.1, lean.y)), d = normalize(cross(axis, vec3(cos(a), 0.0, sin(a)))), e2 = cross(axis, d);
                float long1 = size * mix(1.0, 0.72, up) * (0.85 + 0.3 * own) * open; prof = 0.42 * sin(3.1416 * pow(clamp(v, 0.0, 1.0) * 0.96 + 0.02, 0.72)) * (1.0 - 0.2 * v);
                float curl = e + 0.55 * v * v;
                vec3 dir = d * cos(curl) + axis * sin(curl), back = axis * cos(curl) - d * sin(curl);
                p = stemAt(base, lean, high, mix(0.60, 0.985, up)) + dir * v * long1 + e2 * s * prof * long1 * 0.55 + back * abs(s) * prof * long1 * 0.25;
                vLit = 0.78 + 0.22 * dot(normalize(back + d * 0.4), uSun);
                vAt = vec2(s, v);
            } else {
                if (kind < 0.5) { wide = 0.20; cup = 0.10 + (own - 0.5) * 0.35; prof = mix(0.45, 1.0, smoothstep(0.0, 0.55, v)) * (v > 0.95 ? 0.50 : 1.0); }
                else if (kind < 1.5) { wide = 0.50; cup = 0.62; prof = mix(0.20, 1.0, smoothstep(0.0, 0.62, v)) * (v > 0.95 ? 0.62 : 1.0); }
                else if (kind < 2.5) { wide = 0.49; cup = 0.16; prof = mix(0.24, 1.0, smoothstep(0.0, 0.62, v)) * (v > 0.95 ? 0.55 : 1.0); }
                else { wide = 0.46; cup = 0.30; prof = mix(0.16, 1.0, smoothstep(0.0, 0.70, v)) * (v > 0.95 ? 0.80 : 1.0); rim = -0.16; }
                // Round the end of a broad petal: the middle reaches farthest, or dips where the petal is notched.
                float reach = v * (1.0 + (halves ? (rim < 0.0 ? rim * (1.0 - abs(s)) * v : -0.10 * s * s * v) : 0.0)) * (0.90 + 0.20 * own);
                float r = start + reach * (1.0 - start), shut = 1.42 * (1.0 - open);
                vec3 d = u * cos(a) + w * sin(a), e2 = cross(n, d);
                float flat1 = r * cos(shut), tall = r * sin(shut) + cup * r * r * (1.0 - 0.35 * r) + s * s * prof * wide * 0.24 - (kind < 0.5 ? 0.10 * v * v : 0.0);
                p = head + size * (d * flat1 + n * tall + e2 * s * prof * wide * mix(0.45, 1.0, open));
                vec3 bent = normalize(n - d * (2.0 * cup * r) - e2 * s * 0.45);
                vLit = 0.70 + 0.30 * dot(bent, uSun);
                vAt = vec2(s, v);
            }
        }` : `
        if (spike) {
            float t = 0.79 + position.y * 0.22;
            p = stemAt(base, lean, high, t) + sideways * position.x * size * (0.40 - 0.10 * position.y);
        } else {
            // Turned part way to the lens, or a drift would vanish edge on.
            n = normalize(n + look * (0.15 + 0.55 * smoothstep(9.0, 26.0, away)));
            vec3 u = normalize(cross(n, vec3(0.31, 0.12, 0.94))), w = cross(n, u);
            p = head + size * open * (u * position.x + w * position.y);
        }
        vLit = 0.72 + 0.28 * dot(n, uSun);
        vBlur = smoothstep(13.0, 24.0, away);`}
    }
    // The whole flower takes the shade at its foot, as the grass does.
    transformedNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    mvPosition = viewMatrix * vec4(base + vec3(0.0, 0.06, 0.0), 1.0);
    #include <shadowmap_vertex>
    vMagic = lamplight(mvPosition.xyz, transformedNormal);
    vMagic += vec3(1.25, 1.10, 0.45) * exp(-age * 2.4) * step(uWave, 60.0);
    vWorld = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const fragment = (close) => `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${AIR}
varying vec2 vAt;
varying float vPart;
varying float vKind;
varying float vLit;
varying float vBlur;
varying vec3 vFoot;
varying vec3 vTip;
varying vec3 vHeart;
varying vec3 vWorld;
varying vec3 vMagic;
void main() {
    vec3 paint; float v = clamp(vAt.y, 0.0, 1.0);
    if (vPart < 0.5) { paint = mix(vFoot, vTip, v); }
${close ? `
    else if (vPart < 1.5) {
        paint = mix(vFoot, vTip, smoothstep(0.0, vKind < 0.5 ? 0.45 : vKind > 1.5 && vKind < 2.5 ? 0.34 : 0.62, v));
        // Fine veins, a crease down the middle and a pale lip.
        float vein = abs(fract(vAt.x * 2.5 + 0.5) - 0.5) * 2.0;
        paint *= 1.0 - 0.10 * smoothstep(0.35, 0.0, vein) * (1.0 - v * 0.6) - 0.10 * smoothstep(0.16, 0.0, abs(vAt.x)) * (1.0 - v);
        paint = mix(paint, vec3(1.0, 0.98, 0.92), 0.16 * smoothstep(0.70, 1.0, v));
        if (vKind > 3.5) { paint = mix(paint, vec3(1.0, 0.66, 0.16), 0.55 * smoothstep(0.72, 1.0, v)); }
        // From behind, a petal is thinner in colour and greener at the foot.
        if (!gl_FrontFacing) { paint = mix(paint * 0.80, vec3(0.36, 0.52, 0.14), 0.45 * (1.0 - smoothstep(0.0, 0.45, v))); }
    } else {
        float r = length(vAt); paint = mix(vHeart * vec3(1.0, 1.12, 1.4), vHeart * 0.72, smoothstep(0.25, 1.0, r));
    }` : `
    else if (vKind > 3.5) {
        // Florets stand out on either side by turns.
        float y = clamp(vAt.y * 0.5 + 0.5, 0.0, 1.0), step1 = fract(y * 3.6 + step(0.0, vAt.x) * 0.5), w = (0.95 - 0.55 * y) * (0.42 + 0.58 * pow(max(0.0, sin(3.1416 * pow(step1, 1.6))), 0.8)) * smoothstep(1.0, 0.9, y);
        if (abs(vAt.x) > mix(w, 0.55, vBlur)) discard;
        paint = mix(vFoot, vTip, smoothstep(0.0, 0.55, y + abs(vAt.x) * 0.2)); paint = mix(paint, vec3(1.0, 0.66, 0.16), 0.4 * smoothstep(0.7, 1.0, y));
    } else {
        float r = length(vAt), a = atan(vAt.y, vAt.x), k = vKind < 0.5 ? 5.0 : 2.5, edge = 0.68 + 0.32 * pow(abs(cos(a * k)), 0.5);
        if (r > mix(edge, 0.92, vBlur)) discard;
        paint = mix(vFoot, vTip, smoothstep(0.15, vKind > 1.5 && vKind < 2.5 ? 0.42 : 0.55, r)) * mix(0.84 + 0.16 * edge, 0.93, vBlur);
        paint = mix(vHeart, paint, smoothstep(0.24, 0.32, r + vBlur * 0.06 - (vKind < 0.5 ? 0.04 : -0.06)));
    }`}
    // Petals are thin, so even in shade some light is left in them.
    float light = mix(vPart < 0.5 ? 0.0 : 0.20, 1.0, getShadowMask()) * clamp(vLit, 0.0, 1.0);
    // Light comes through petals held against the sun.
    float through = pow(max(0.0, dot(normalize(vWorld - cameraPosition), uSun)), 3.0) * getShadowMask() * step(0.5, vPart);
    vec3 c = sunlit(paint, light) + paint * vMagic + paint * through * 0.35;
    gl_FragColor = vec4(inHaze(c, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`;

/* ---------- shapes ---------- */
function shape(position, part, index) {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute("aPart", new BufferAttribute(new Float32Array(part), 2));
    g.setIndex(index);
    return g;
}
/** A stem, ten slips of petal and a domed heart: 71 triangles. */
function closeShape() {
    const position = [], part = [], index = [];
    const strip = (rows, kind, which) => {
        const first = position.length / 3;
        for (const t of rows) { position.push(-1, t, 0, 1, t, 0); part.push(kind, which, kind, which); }
        for (let i = 0; i + 1 < rows.length; i++) { const k = first + i * 2; index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
    };
    strip([0, 0.45, 0.75, 1], 0, 0);
    for (let i = 0; i < 10; i++) { strip([0, 0.40, 0.78, 1], 1, i); }
    const first = position.length / 3;
    position.push(0, 0, 0); part.push(2, 0);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; position.push(Math.cos(a), Math.sin(a), 0); part.push(2, 0); index.push(first, first + 1 + i, first + 1 + (i + 1) % 6); }
    return shape(position, part, index);
}
/** A stem of one sliver and a six-sided disc: five triangles. */
function farShape() {
    const position = [-1, 0, 0, 1, 0, 0, 0, 1, 0], part = [0, 0, 0, 0, 0, 0], index = [0, 1, 2, 3, 4, 5, 3, 5, 6, 3, 6, 7, 3, 7, 8];
    for (let i = 0; i < 6; i++) { const a = (i + 0.5) / 6 * Math.PI * 2; position.push(Math.cos(a) * 1.1, Math.sin(a) * 1.1, 0); part.push(1, 0); }
    return shape(position, part, index);
}
function sow(name, g, root, form, count, close) {
    g.setAttribute("aRoot", root);
    g.setAttribute("aForm", form);
    const mesh = new InstancedMesh(g, new ShaderMaterial({ uniforms: breeze, lights: true, side: DoubleSide, blending: NoBlending, vertexShader: vertex(close), fragmentShader: fragment(close) }), count);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
}
const MOST = 700;
const nearRoot = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4), nearForm = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
const near = sow("Flowers near", closeShape(), nearRoot, nearForm, MOST, true);
const far = sow("Flowers far", farShape(), new InstancedBufferAttribute(roots, 4), new InstancedBufferAttribute(forms, 4), TOTAL, false);

/** The near list reaches this much past the last change-over, so it is only gathered again after the camera has moved that far. */
const SLACK = 1.2;
const picked = new Vector3(1e6, 0, 0);
let wasRich = true;
export function updateFlowers(eye) {
    const rich = settings.rich, dx = eye.x - picked.x, dz = eye.z - picked.z;
    if (rich === wasRich && dx * dx + dz * dz < SLACK * SLACK) { return; }
    wasRich = rich;
    picked.copy(eye);
    const count = rich ? TOTAL : TOTAL >> 1, most = CLOSE + 1.2 + SLACK;
    let n = 0;
    for (let i = 0; i < count && n < MOST; i++) {
        const k = i * 4, x = roots[k] - eye.x, z = roots[k + 1] - eye.z;
        const reach = roots[k + 3] === SPIKE ? most + SPIKES_ON : most;
        if (x * x + z * z > reach * reach) { continue; }
        nearRoot.setXYZW(n, roots[k], roots[k + 1], roots[k + 2], roots[k + 3]);
        nearForm.setXYZW(n, forms[k], forms[k + 1], forms[k + 2], forms[k + 3]);
        n += 1;
    }
    nearRoot.needsUpdate = true;
    nearForm.needsUpdate = true;
    near.count = Math.max(1, n);
    far.count = count;
}
