import { BufferAttribute, BufferGeometry, DoubleSide, InstancedBufferAttribute, InstancedMesh, MathUtils, NoBlending, NormalBlending, PlaneGeometry, SRGBColorSpace, ShaderMaterial } from "three";
import { assets, scene } from "../clay.js";
import { settings } from "../settings.js";
import { AIR } from "./air.js";
import { BLOOM, seatNear } from "./flowers.js";
import { breeze } from "./grass.js";
import { COVER, LAND } from "./land.js";
import { ROCKS, TREES } from "./plan.js";
import { NOISE, WAKE } from "./wave.js";

/**
 * Butterflies. Each flies a closed, wandering round that the GPU works out from the time alone. Some of the rounds pass through a flower, where
 * the insect settles, opens and closes its wings and sets off again. They stay over the flower beds and shrink away before they fill the lens.
 * The heading is the direction of the round itself, never of the moment's speed, so nothing spins when an insect stops.
 */
// Blue, golden orange, white and yellow, and a few pale aqua ones that glow.
const BLUE = 0, GOLD = 1, CREAM = 2, TEAL = 3, LEMON = 4;
const atlas = assets.texture("assets/textures/field/life.png");
atlas.colorSpace = SRGBColorSpace;
atlas.flipY = false;
/** Wings, leaves, petals and seeds, painted by tools/make_life.py. */
export const life = { uLife: { value: atlas } };

/** Flowers to visit: a spot, the radius of the round, colours. Every round lies over a flower bed, clear of the paths. */
const VISITS = [
    [-5.2, 9.6, 1.0, BLUE], [-5.2, 6.6, 0.9, LEMON], [5.6, 7.6, 1.0, GOLD], [6.8, 4.7, 1.0, BLUE], [9.6, 4.3, 0.9, CREAM], [7.0, 12.4, 1.1, CREAM], [-8.4, 13.6, 1.1, LEMON],
    [-8.2, -7.4, 1.2, CREAM], [-11.6, -3.0, 1.1, GOLD], [6.6, -8.4, 1.2, BLUE], [9.9, -6.6, 1.1, LEMON], [4.2, -12.4, 1.2, GOLD],
    [-14.8, 1.6, 1.3, BLUE], [-14.0, 9.4, 1.3, GOLD], [17.8, -1.9, 1.3, GOLD], [-14.6, -3.4, 1.3, TEAL], [10.4, -15.6, 1.3, TEAL],
];

/** The round, as in WAY below. */
function round(u, seed, r, way) {
    const s = seed * 6.2832, x = (Math.cos(u) + 0.16 * Math.cos(2 * u + s) + 0.05 * Math.cos(3 * u + s * 2)) * way, z = 0.84 * Math.sin(u) + 0.16 * Math.sin(2 * u + s * 1.7) + 0.05 * Math.sin(3 * u + s * 0.6);
    const c = Math.cos(s * 3), n = Math.sin(s * 3);
    return [(x * c - z * n) * r, (x * n + z * c) * r];
}
/** Find a round clear of trunks and rocks by trying other seeds. */
function clearSeed(x, z, r, way, first) {
    let best = first, room = -9;
    for (let k = 0; k < 24; k++) {
        const seed = (first + k * 0.381966) % 1, [x0, z0] = round(0, seed, r, way);
        let gap = 9;
        for (let i = 0; i < 20; i++) {
            const [a, b] = round(i / 20 * Math.PI * 2, seed, r, way), px = x + a - x0, pz = z + b - z0;
            for (const t of TREES) { gap = Math.min(gap, Math.hypot(px - t.x, pz - t.z) - 0.95); }
            for (const t of ROCKS) { gap = Math.min(gap, Math.hypot(px - t.x, pz - t.z) - t.r - 0.2); }
        }
        if (gap > room) { room = gap; best = seed; }
        if (gap > 0) { break; }
    }
    return best;
}
                                                                                
const all = [];
const roll = (i, k) => (i * 0.618034 + k * 0.7548777 + 0.137) % 1;
VISITS.forEach(([x, z, r, set], i) => {
    const seat = seatNear(x, z), way = i % 2 === 0 ? 1 : -1, seed = clearSeed(seat.x, seat.z, r, way, roll(i, 1));
    all.push({ home: [seat.x, seat.z, 0, seed], way: [r, 7 + r * (4.6 + 2.4 * roll(i, 2)), way * (0.080 + 0.024 * roll(i, 3)), set], seat: seat.root, form: seat.form });
});
// Every other one first, so the light setting keeps some of each.
const insects = [...all.filter((_, i) => i % 2 === 0), ...all.filter((_, i) => i % 2 === 1)];
const TOTAL = insects.length;

const uniforms = { ...breeze, ...life };

/** Where an insect is at a moment, and how it holds itself. Needs all the field's shared GLSL and BLOOM. */
const WAY = `
attribute vec4 aHome; // middle of the round xz, height, seed
attribute vec4 aWay; // radius, seconds for a lap, way round and wing size, colours
attribute vec4 aSeat; // the flower it visits, as BLOOM's root
attribute vec4 aSeatForm; // and form
vec2 turned(vec2 q) { float a = aHome.w * 18.8496, c = cos(a), n = sin(a); return vec2(q.x * c - q.y * n, q.x * n + q.y * c); }
vec2 roundAt(float u) {
    float s = aHome.w * 6.2832, way = sign(aWay.z);
    return turned(vec2((cos(u) + 0.16 * cos(2.0 * u + s) + 0.05 * cos(3.0 * u + s * 2.0)) * way, 0.84 * sin(u) + 0.16 * sin(2.0 * u + s * 1.7) + 0.05 * sin(3.0 * u + s * 0.6))) * aWay.x;
}
/** Which way the round runs there. Its length never comes near zero. */
vec2 headingAt(float u) {
    float s = aHome.w * 6.2832, way = sign(aWay.z);
    return normalize(turned(vec2((-sin(u) - 0.32 * sin(2.0 * u + s) - 0.15 * sin(3.0 * u + s * 2.0)) * way, 0.84 * cos(u) + 0.32 * cos(2.0 * u + s * 1.7) + 0.15 * cos(3.0 * u + s * 0.6))));
}
/** Seconds since it appeared; negative before. */
float bornAt() { return wakeAge(aHome.xy) - 1.1 - fract(aHome.w * 7.3) * 1.9; }
/** ahead, up: the way it faces. beat: phase of the wings. calm: 1 gliding. sit: 1 on a flower. */
void flight(float t, out vec3 at, out vec3 ahead, out vec3 up, out float beat, out float calm, out float sit) {
    // It rests for a third of each lap, then eases off and back on.
    float seed = aHome.w, s = seed * 6.2832, lap = aWay.y, k = fract(t / lap + seed * 3.7), f = 0.34, e = clamp((k - f) / (1.0 - f), 0.0, 1.0);
    float u = 6.2832 * e * e * e * (e * (e * 6.0 - 15.0) + 10.0), pace = 6.2832 * 30.0 * e * e * (1.0 - e) * (1.0 - e) / ((1.0 - f) * lap);
    sit = 1.0 - smoothstep(0.02, 0.30, pace * aWay.x);
    vec2 way = headingAt(u), lean, q = roundAt(u) - roundAt(0.0); vec3 base, cov; float high, age; up = vec3(0.0, 1.0, 0.0);
    bool grows = stand(aSeat, aSeatForm, base, lean, high, age, cov);
    vec3 head = grows ? stemAt(base, lean, high, 1.0) : vec3(aSeat.x, 0.8, aSeat.y), face = grows ? faceAt(aSeat, aSeatForm, lean) : up;
    // Once it is off, the flower's nodding no longer carries it.
    head.xz = mix(aSeat.xy, head.xz, sit);
    up = normalize(mix(up, face, sit * 0.75));
    // It keeps low over the bed.
    at = head + face * (0.012 + 0.10 * abs(aWay.z)) + vec3(q.x, (1.0 - cos(u)) * (0.24 + 0.08 * sin(2.0 * u + s)), q.y);
    float climb = sin(u) * 0.24 * pace;
    // Startled by whoever walks up, it swerves away, low over the grass.
    vec2 off = at.xz - uWalker.xz; float d = length(off), shy = smoothstep(2.0, 0.4, d);
    at.xz += off / max(d, 0.08) * 1.1 * shy; at.y += 0.25 * shy; sit *= 1.0 - smoothstep(0.0, 0.25, shy);
    beat = t * 6.2832 * (3.5 + 1.3 * fract(seed * 5.1)) + 0.8 * sin(t * 0.7 + s);
    calm = smoothstep(0.62, 0.90, sin(t * (0.75 + 0.5 * fract(seed * 9.7)) + s * 3.0)) * (1.0 - shy);
    float busy = (1.0 - calm) * (1.0 - sit);
    // The body rises as the wings come down, and the whole flight dithers.
    at.y += (-0.042 * sin(beat - 0.3) + 0.055 * sin(t * 3.1 + s * 2.0) + 0.030 * sin(t * 5.3 + s)) * busy;
    vec2 aside = vec2(-way.y, way.x); at.xz += aside * (0.060 * sin(t * 2.7 + s) + 0.030 * sin(t * 4.9 + s * 3.0)) * busy;
    // It leans into the bend.
    vec2 w0 = headingAt(u - 0.12), w1 = headingAt(u + 0.12); float bend = (w0.x * w1.y - w0.y * w1.x) / 0.24 * pace;
    up = normalize(up + vec3(aside.x, 0.0, aside.y) * clamp(bend * 0.42, -0.75, 0.75) * (1.0 - sit));
    ahead = normalize(vec3(way.x, clamp(climb * 0.45, -0.5, 0.5) * (1.0 - sit) + 0.30 * busy, way.y));
    ahead = normalize(ahead - up * dot(ahead, up) * mix(0.35, 1.0, sit));
    up = normalize(up - ahead * dot(ahead, up));
}
`;
/** Nothing flutters right in front of the lens. */
const CLEAR = `float clearOf(vec3 at) { return smoothstep(0.7, 1.9, distance(cameraPosition, at)); }\n`;
const LAND_AND_ALL = `${CLEAR}${NOISE}${WAKE}${LAND}${COVER}`;

const wings = new ShaderMaterial({
    uniforms, lights: true, side: DoubleSide, blending: NoBlending,
    vertexShader: `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_vertex>
attribute vec3 aPart; // 0 body, 1 fore wing, 2 hind wing; side; how far it streams out in the tailed kind
uniform vec3 uSun;
${LAND_AND_ALL}
${BLOOM}
${WAY}
varying vec2 vUv;
varying vec3 vWorld;
varying float vLit;
varying float vSet;
varying float vWing;
varying float vThrough;
varying float vNew;
varying float vPulse;
void main() {
    vUv = vec2(0.0); vWorld = vec3(0.0); vLit = 1.0; vSet = aWay.w; vWing = aPart.x; vThrough = 0.0; vNew = 0.0; vPulse = 0.0;
    vec4 mvPosition = vec4(0.0); vec3 transformedNormal = vec3(0.0, 1.0, 0.0);
    float born = bornAt();
    if (born < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 at, ahead, up; float beat, calm, sit;
    flight(uTime, at, ahead, up, beat, calm, sit);
    vec3 right = cross(ahead, up);
    float size = abs(aWay.z) * sprout(born * 1.1) * clearOf(at), s = aHome.w * 6.2832;
    vec3 q = position, n = vec3(0.0, 0.0, 1.0);
    if (aPart.x > 0.5) {
        // The tip trails the root, and the hind wing trails the fore wing, so the wing bends like paper.
        float side = aPart.y, x = abs(position.x), hind = step(1.5, aPart.x), lag = beat - x * 0.75 - hind * 0.35 + position.y * 0.25;
        float fly = 0.34 + 0.92 * cos(lag) + 0.10 * cos(2.0 * lag), glide = 0.30 + 0.05 * sin(uTime * 4.0 + s) + 0.10 * x;
        // At rest the wings open and close slowly, now and then all the way.
        float rest = 0.86 + 0.42 * sin(uTime * 1.5 + s) * (0.6 + 0.4 * sin(uTime * 0.43 + s * 2.0));
        float a = mix(mix(fly, glide, calm), rest, sit) - hind * 0.05;
        float y = position.y; if (abs(aWay.w - 3.0) < 0.5) { y -= aPart.z * 0.34; x -= aPart.z * 0.05; }
        // Fore wings sweep forward on the way down.
        y += (1.0 - hind) * x * 0.10 * sin(lag) * (1.0 - calm) * (1.0 - sit);
        q = vec3(side * x * cos(a), y, x * sin(a) + 0.02); n = vec3(-side * sin(a), 0.0, cos(a));
        vUv = uv + vec2((aWay.w > 3.5 ? 2.0 : floor(aWay.w + 0.5)) * 0.25, 0.0); // the yellow ones wear the white pattern, dyed
    } else { n = normal; q.z += 0.05 * sin(beat) * step(position.y, -0.1) * position.y * (1.0 - calm) * (1.0 - sit); }
    vec3 p = at + (right * q.x + ahead * q.y + up * q.z) * size, wn = right * n.x + ahead * n.y + up * n.z;
    float sun = dot(wn, uSun), eye = dot(wn, cameraPosition - p);
    // On the lit side the paint shows; from the other side the light glows through it.
    if (aPart.x > 0.5) { float seen = sun * sign(eye); vLit = 0.78 + 0.22 * clamp(seen * 1.6, -0.6, 1.0); vThrough = clamp(-seen, 0.0, 1.0); } else { vLit = 0.6 + 0.4 * clamp(sun, -1.0, 1.0); }
    vNew = exp(-born * 2.6) * step(uWave, 60.0); vPulse = 0.75 + 0.25 * sin(uTime * 2.1 + s);
    transformedNormal = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
    mvPosition = viewMatrix * vec4(at, 1.0);
    #include <shadowmap_vertex>
    vWorld = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${AIR}
uniform sampler2D uLife;
varying vec2 vUv;
varying vec3 vWorld;
varying float vLit;
varying float vSet;
varying float vWing;
varying float vThrough;
varying float vNew;
varying float vPulse;
void main() {
    vec3 paint = vSet < 0.5 ? vec3(0.030, 0.045, 0.12) : vSet < 1.5 ? vec3(0.10, 0.045, 0.02) : abs(vSet - 3.0) < 0.5 ? vec3(0.05, 0.26, 0.34) : vec3(0.22, 0.20, 0.19); float glow = 0.0;
    if (vWing > 0.5) { vec4 t = texture2D(uLife, vUv); paint = t.rgb * 1.18; glow = t.a; if (vSet > 3.5) { paint *= vec3(1.06, 0.80, 0.10); } }
    float light = mix(0.25, 1.0, getShadowMask()) * clamp(vLit, 0.0, 1.0);
    vec3 c = sunlit(paint, light) + paint * vThrough * 0.28;
    if (abs(vSet - 3.0) < 0.5) { c = c * 0.72 + vec3(0.10, 0.66, 0.68) * glow * glow * vPulse * 0.85; }
    c += vec3(1.1, 1.05, 0.7) * vNew * 0.9;
    gl_FragColor = vec4(inHaze(c, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
});

/* ---------- the insect ---------- */
const FORE = [[0.00, 0.07], [0.26, 0.33], [0.56, 0.60], [0.82, 0.76], [0.95, 0.76], [0.97, 0.62], [0.91, 0.42], [0.87, 0.22], [0.80, 0.04], [0.64, -0.06], [0.34, -0.06], [0.00, -0.04]];
const HIND = [[0.00, 0.05], [0.30, 0.08], [0.56, 0.04], [0.74, -0.10], [0.79, -0.30], [0.71, -0.50], [0.56, -0.64], [0.40, -0.70], [0.25, -0.60], [0.13, -0.38], [0.05, -0.16]];
/** Span 2 and body along +Y, wings flat. Fans of the painted outlines, a spindle for the body and two feelers. */
function insect() {
    const position = [], normal = [], uv = [], part = [], index = [];
    const wing = (points, kind, side, low, row) => {
        const edge = [], n = points.length, first = position.length / 3;
        for (let i = 0; i < n; i++) {
            const a = points[(i + n - 1) % n], b = points[i], c = points[(i + 1) % n], d = points[(i + 2) % n];
            for (const t of [0, 0.5]) { edge.push([0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t))); }
        }
        const put = (x, y, tail) => {
            position.push(x * side, y, 0); normal.push(0, 0, 1); part.push(kind, side, tail);
            uv.push((x + 0.03) / 1.06 * 0.25, (1 - (y - low) / 1.06) * 0.25 + row);
        };
        put(0, 0, 0);
        const many = edge.length;
        for (const f of [0.52, 1]) { for (const [x, y] of edge) { put(x * f, y * f, kind === 2 ? Math.exp(-Math.pow((x - 0.46) / 0.13, 2)) * MathUtils.smoothstep(-y, 0.45, 0.70) * f : 0); } }
        for (let i = 0; i < many; i++) { const a = first + 1 + i, b = first + 1 + (i + 1) % many; index.push(first, a, b, a, a + many, b, b, a + many, b + many); }
    };
    for (const side of [-1, 1]) { wing(HIND, 2, side, -0.90, 0.25); wing(FORE, 1, side, -0.17, 0); }
    // Tail, waist, chest, neck, head.
    const rings = [[-0.50, 0.008], [-0.36, 0.040], [-0.16, 0.046], [-0.06, 0.036], [0.06, 0.066], [0.17, 0.046], [0.21, 0.050], [0.27, 0.010]], first = position.length / 3;
    for (const [y, r] of rings) { for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); position.push(c * r, y, s * r); normal.push(c, 0, s); uv.push(0, 0); part.push(0, 0, 0); } }
    for (let k = 0; k + 1 < rings.length; k++) { for (let i = 0; i < 6; i++) { const a = first + k * 6 + i, b = first + k * 6 + (i + 1) % 6; index.push(a, b, a + 6, b, b + 6, a + 6); } }
    for (const side of [-1, 1]) {
        const k = position.length / 3;
        for (const [x, y, z, w] of [[0.02, 0.24, 0.03, 0.007], [0.09, 0.42, 0.10, 0.006], [0.17, 0.56, 0.13, 0.008], [0.20, 0.60, 0.13, 0.020], [0.22, 0.63, 0.13, 0.004]]) {
            for (const e of [-1, 1]) { position.push(side * (x + e * w * 0.8), y - e * w * 0.5, z); normal.push(0, 0, 1); uv.push(0, 0); part.push(0, 0, 0); }
        }
        for (let i = 0; i < 4; i++) { const a = k + i * 2; index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
    g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    g.setAttribute("aPart", new BufferAttribute(new Float32Array(part), 3));
    g.setIndex(index);
    return g;
}
/** Gives a shape the flight plans of the insects in `who`. */
function plans(g, who) {
    const lane = (read) => {
        const a = new Float32Array(who.length * 4);
        who.forEach((i, k) => { a.set(read(i), k * 4); });
        return new InstancedBufferAttribute(a, 4);
    };
    g.setAttribute("aHome", lane((i) => i.home));
    g.setAttribute("aWay", lane((i) => i.way));
    g.setAttribute("aSeat", lane((i) => i.seat));
    g.setAttribute("aSeatForm", lane((i) => i.form));
}
const body = insect();
plans(body, insects);
const swarm = new InstancedMesh(body, wings, TOTAL);
swarm.name = "Butterflies";
swarm.frustumCulled = false;
swarm.receiveShadow = true;
scene.add(swarm);

/* ---------- glitter ---------- */
/** Each insect appears out of a star that throws a few sparks; the teal ones go on shedding them. */
const STAR = 0, SPARK = 1, DUST = 2;
const owners = [], glints = [];
insects.forEach((i, n) => {
    const add = (kind, k) => { owners.push(i); glints.push(kind, (k * 0.618034 + n * 0.37) % 1, (k * 0.7548777 + n * 0.21) % 1, (k * 0.5698403 + n * 0.53) % 1); };
    add(STAR, 0);
    for (let k = 1; k < 5; k++) { add(SPARK, k); }
    if (i.way[3] === TEAL) { for (let k = 0; k < 11; k++) { add(DUST, k); } }
});
const quad = new PlaneGeometry(1, 1);
plans(quad, owners);
quad.setAttribute("aGlint", new InstancedBufferAttribute(new Float32Array(glints), 4));
const glitter = new InstancedMesh(quad, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: NormalBlending, premultipliedAlpha: true,
    vertexShader: `
attribute vec4 aGlint; // kind, three random numbers
uniform vec3 uSun;
${LAND_AND_ALL}
${BLOOM}
${WAY}
varying vec2 vAt;
varying vec3 vGlow;
void main() {
    vAt = position.xy * 2.0; vGlow = vec3(0.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    float born = bornAt(), kind = aGlint.x, now = uTime, size, power, spin = (aGlint.y - 0.5) * 0.6; vec3 r = aGlint.yzw * 2.0 - 1.0;
    if (kind < 1.5 && (born < -0.25 || born > 1.1 || uWave > 60.0)) return;
    if (kind > 1.5 && born < 0.4) return;
    float life = 1.0 + 0.7 * aGlint.z, age = mod(uTime + aGlint.y * life, life);
    if (kind > 1.5) { now = uTime - age; }
    vec3 at, ahead, up; float beat, calm, sit;
    flight(now, at, ahead, up, beat, calm, sit);
    if (kind < 0.5) { float t = born + 0.25; size = 0.54 * smoothstep(0.0, 0.22, t) * smoothstep(0.95, 0.25, t); power = 1.5; spin += born * 0.9; }
    else if (kind < 1.5) { float t = max(0.0, born + 0.05); at += normalize(r + vec3(0.0, 0.3, 0.0)) * 0.42 * (1.0 - exp(-t * 3.6)) - vec3(0.0, 0.16 * t * t, 0.0); size = 0.15 * smoothstep(0.0, 0.10, t) * smoothstep(1.0, 0.35, t); power = 1.3; }
    else {
        float t = age / life; at += r * vec3(0.05, 0.03, 0.05) - ahead * 0.05 + vec3(0.05 * age, -0.10 * age - 0.05 * age * age, 0.02 * age);
        // Each flares once or twice on the way down.
        size = 0.085 * (0.6 + 0.6 * aGlint.w) * smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.45, t); power = 0.55 + 0.75 * pow(0.5 + 0.5 * sin(age * 11.0 + aGlint.w * 40.0), 3.0);
    }
    size *= clearOf(at);
    vGlow = (kind > 1.5 || abs(aWay.w - 3.0) < 0.5 ? vec3(0.45, 0.98, 1.0) : vec3(1.0, 0.92, 0.60)) * power;
    vec4 view = viewMatrix * vec4(at, 1.0); float c = cos(spin), s = sin(spin);
    view.xy += mat2(c, s, -s, c) * position.xy * size;
    gl_Position = projectionMatrix * view;
}`,
    fragmentShader: `
varying vec2 vAt;
varying vec3 vGlow;
void main() {
    // Four fine rays and a small hot heart.
    vec2 q = clamp(1.0 - abs(vAt), 0.0, 1.0); float d = length(vAt);
    float star = pow(q.x, 14.0) * pow(q.y, 1.8) + pow(q.y, 14.0) * pow(q.x, 1.8), heart = pow(max(0.0, 1.0 - d * 2.2), 2.0), halo = pow(max(0.0, 1.0 - d), 3.0) * 0.22;
    gl_FragColor = vec4(vGlow * (star * 1.3 + halo) + (vGlow * 0.4 + 0.6) * heart * 1.6, 0.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
}), owners.length);
glitter.name = "Butterfly glitter";
glitter.frustumCulled = false;
glitter.renderOrder = 6;
scene.add(glitter);

/* ---------- each frame ---------- */
const LIGHT = Math.ceil(TOTAL / 2), LIGHT_GLINTS = owners.findIndex((o) => o === insects[LIGHT]);
export function updateButterflies() {
    const rich = settings.rich;
    swarm.count = rich ? TOTAL : LIGHT;
    glitter.count = rich ? owners.length : LIGHT_GLINTS;
}
