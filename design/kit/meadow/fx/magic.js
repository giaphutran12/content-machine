import { BufferGeometry, Color, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, NormalBlending, PlaneGeometry, ShaderMaterial, Vector3 } from "three";
import { scene } from "../clay.js";

/**
 * Light that the wave throws off: ribbons that race along a curve, sparks, and flares that face the camera. It is all clear and yellow-green,
 * like sunlight through new leaves, with thin edges of deep green so that it shows against grass and sky alike.
 * Colours are linear light; values above 1 bloom.
 */
export const LEMON = new Color().setRGB(1.12, 1.28, 0.22);
export const SPRING = new Color().setRGB(0.42, 1.02, 0.07);
export const GOLD = new Color().setRGB(1.30, 0.84, 0.14);
export const WARM = new Color().setRGB(1.25, 0.95, 0.42);

/** A random number between two others. */
export function spread(a, b) { return a + (b - a) * Math.random(); }

/**
 * `aura`: covers at most about six tenths of what lies behind it. Where it is thin it is a deep green, so that its edge shows against
 * grass and cloud alike. `body` is the clear sheet and `core` the bright line work; both run from 0 to 1. The result is premultiplied.
 * `silk`: the sheet (x) and the lines (y) across a ribbon: a clean bright rim along one side, light that thins away from it, and a
 * thread that weaves over it. `side` runs from -1 to 1 and `along` is in rough metres.
 */
const AURA = `
float mistHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float mist(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mistHash(i), mistHash(i + vec2(1.0, 0.0)), f.x), mix(mistHash(i + vec2(0.0, 1.0)), mistHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec2 silk(float side, float along, float flow, float seed) {
    float inside = smoothstep(1.0, 0.86, abs(side)), x = side + (mist(vec2(along * 0.8 - flow * 0.7, seed * 37.0)) - 0.5) * 0.7 * inside;
    float folds = mist(vec2(along * 0.9 - flow * 1.1, x * 2.2 + seed * 19.0));
    float sheet = smoothstep(0.66, 0.54, x) * pow(clamp((x + 1.05) / 1.6, 0.001, 1.0), 1.7) * (0.45 + 0.75 * folds);
    float rim = exp(-pow((x - 0.56) / 0.085, 2.0)), thread = exp(-pow((x + 0.12 + 0.34 * sin(along * 1.5 - flow * 1.6 + seed * 20.0)) / 0.055, 2.0));
    return vec2(sheet, rim + thread * 0.55 * smoothstep(0.35, 0.65, folds)) * inside;
}
vec4 aura(vec3 tint, float body, float core) {
    float b = clamp(body, 0.0, 1.0), k = clamp(core, 0.0, 1.0), a = b * 0.62;
    vec3 c = mix(tint * vec3(0.30, 0.52, 0.60), tint, smoothstep(0.04, 0.50, b)), line = mix(tint, vec3(1.30, 1.42, 0.62), 0.80);
    return vec4(c * a * (1.0 - k * 0.7) + line * k * 0.86, clamp(a + k * 0.62 * (1.0 - a), 0.0, 1.0));
}
`;

const clock = { value: 0 };
function lane(g, name, count) {
    const a = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    a.setUsage(DynamicDrawUsage);
    g.setAttribute(name, a);
    return a;
}
/** Send only the entries that changed to the graphics card. */
function send(a, first, count) {
    a.clearUpdateRanges();
    a.addUpdateRange(first * 4, count * 4);
    a.needsUpdate = true;
}
function drawnAs(name, g, count, order, vertexShader, fragmentShader) {
    const mesh = new InstancedMesh(g, new ShaderMaterial({ uniforms: { uTime: clock }, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: DoubleSide, blending: NormalBlending, premultipliedAlpha: true }), count);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
}

/* ---------- ribbons: a head races along a curve, and its wake hangs in the air ---------- */
const RIBBONS = 24, EASE = 1.45, LINGER = 1.5;
const strip = new PlaneGeometry(1, 1, 56, 1);
strip.translate(0.5, 0, 0);
const p0 = lane(strip, "aP0", RIBBONS), p1 = lane(strip, "aP1", RIBBONS), p2 = lane(strip, "aP2", RIBBONS), p3 = lane(strip, "aP3", RIBBONS), ribbonTint = lane(strip, "aTint", RIBBONS);
drawnAs("Ribbons", strip, RIBBONS, 18, `
attribute vec4 aP0; // start, birth
attribute vec4 aP1; // bend, flight time
attribute vec4 aP2; // bend, seed
attribute vec4 aP3; // end, width
attribute vec4 aTint;
uniform float uTime;
varying float vSide;
varying float vWake;
varying vec4 vTint;
varying float vS;
varying float vSeed;
vec3 curve(float s) { float k = 1.0 - s; return aP0.xyz * k * k * k + aP1.xyz * 3.0 * k * k * s + aP2.xyz * 3.0 * k * s * s + aP3.xyz * s * s * s; }
void main() {
    float age = uTime - aP0.w, fly = max(aP1.w, 0.001), s = position.x;
    vSide = position.y * 2.0; vTint = aTint; vWake = 0.0; vS = s; vSeed = aP2.w;
    if (aP3.w <= 0.0 || age < 0.0 || age > fly + ${LINGER.toFixed(2)}) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float passed = pow(s, 1.0 / ${EASE.toFixed(2)}) * fly, since = age - passed;
    // The strip stops at the head: everything ahead of it folds onto the head.
    float head = pow(clamp(age / fly, 0.0, 1.0), ${EASE.toFixed(2)});
    float at = min(s, head);
    vec3 here = curve(at), next = curve(min(1.0, at + 0.012)), prev = curve(max(0.0, at - 0.012));
    vec3 along = normalize(next - prev + vec3(1e-5));
    float old = max(since, 0.0), seed = aP2.w * 40.0;
    here += vec3(sin(s * 14.0 + seed + uTime * 1.7), sin(s * 11.0 + seed * 1.7 - uTime * 1.3), cos(s * 12.0 + seed + uTime)) * 0.10 * min(old, 1.2);
    here.y += old * 0.10;
    vWake = s <= head ? exp(-old * 1.9) : 0.0;
    vec3 across = normalize(cross(along, cameraPosition - here));
    // It comes to a point behind the light that leads it, and spreads as it hangs.
    float width = aP3.w * (0.55 + 0.45 * exp(-old * 4.0)) * smoothstep(0.0, 0.08, s) * (0.12 + 0.88 * smoothstep(0.0, 0.10, head - at)) * (1.0 + old * 0.7);
    gl_Position = projectionMatrix * viewMatrix * vec4(here + across * position.y * width, 1.0);
}`, `
${AURA}
uniform float uTime;
varying float vSide;
varying float vWake;
varying vec4 vTint;
varying float vS;
varying float vSeed;
void main() {
    vec2 k = silk(vSide, vS * 9.0, uTime * 0.7, vSeed); float core = exp(-vSide * vSide * 60.0);
    // The tail thins out into the air.
    gl_FragColor = aura(vTint.rgb, k.x * 1.15 * vTint.a, (k.y * (0.35 + 0.55 * vWake) + core * vWake * vWake * 0.55) * vTint.a) * smoothstep(0.0, 0.55, vWake);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`);
let ribbonNext = 0;

/** A cubic Bezier curve and when it is flown: `birth` on the clock of `now()`, `time` in seconds. */
                                                                                                     
export function ribbon(f, width, color, power) {
    const i = ribbonNext;
    p0.setXYZW(i, f.a.x, f.a.y, f.a.z, f.birth);
    p1.setXYZW(i, f.b.x, f.b.y, f.b.z, f.time);
    p2.setXYZW(i, f.c.x, f.c.y, f.c.z, Math.random());
    p3.setXYZW(i, f.d.x, f.d.y, f.d.z, width);
    ribbonTint.setXYZW(i, color.r, color.g, color.b, power);
    for (const l of [p0, p1, p2, p3, ribbonTint]) { l.needsUpdate = true; }
    ribbonNext = (i + 1) % RIBBONS;
}
/** Where the head of a flight is now, and how much of the flight is over, 0 to 1. Matches the shader. */
export function headOf(f, out) {
    const t = Math.max(0, Math.min(1, (clock.value - f.birth) / f.time)), s = Math.pow(t, EASE), k = 1 - s;
    const a = k * k * k, b = 3 * k * k * s, c = 3 * k * s * s, d = s * s * s;
    out.set(f.a.x * a + f.b.x * b + f.c.x * c + f.d.x * d, f.a.y * a + f.b.y * b + f.c.y * c + f.d.y * d, f.a.z * a + f.b.z * b + f.c.z * c + f.d.z * d);
    return t;
}

/* ---------- sparks: the graphics card works out the whole life of each from what is written at its birth ---------- */
const SPARKS = 1400;
const quad = new PlaneGeometry(1, 1);
const from = lane(quad, "aFrom", SPARKS), go = lane(quad, "aGo", SPARKS), sparkTint = lane(quad, "aTint", SPARKS), kind = lane(quad, "aKind", SPARKS);
drawnAs("Sparks", quad, SPARKS, 20, `
attribute vec4 aFrom; // xyz, birth
attribute vec4 aGo; // velocity, life
attribute vec4 aTint; // rgb, size
attribute vec4 aKind; // 0 a soft glow or 1 a star; seed, gravity, drag
uniform float uTime;
varying vec2 vP;
varying vec3 vTint;
varying float vStar;
varying float vSeed;
varying float vT;
void main() {
    float age = uTime - aFrom.w, life = aGo.w;
    vP = position.xy * 2.0; vTint = aTint.rgb; vStar = aKind.x; vSeed = aKind.y; vT = 0.0;
    if (life <= 0.0 || age < 0.0 || age >= life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float t = age / life, drag = max(aKind.w, 0.02), decay = exp(-drag * age), seed = aKind.y; vT = t;
    vec3 p = aFrom.xyz + aGo.xyz * (1.0 - decay) / drag;
    p.y += aKind.z * (age - (1.0 - decay) / drag) / drag;
    p += vec3(sin(age * 2.3 + seed * 41.0), 0.5 * sin(age * 1.9 + seed * 23.0), cos(age * 2.1 + seed * 31.0)) * min(age, 1.2) * 0.13;
    p.y = max(p.y, 0.03);
    // Whatever drifts up to the camera shrinks away before it covers the view.
    float size = aTint.w * smoothstep(0.6, 2.0, length(p - cameraPosition)) * smoothstep(0.0, 0.10, t) * (1.0 - 0.75 * smoothstep(0.55, 1.0, t));
    float a = vStar > 0.5 ? 0.3 * sin(seed * 20.0) : 0.0, c = cos(a), s = sin(a);
    vec4 view = viewMatrix * vec4(p, 1.0); view.xy += mat2(c, s, -s, c) * position.xy * size;
    gl_Position = projectionMatrix * view;
}`, `
${AURA}
uniform float uTime;
varying vec2 vP;
varying vec3 vTint;
varying float vStar;
varying float vSeed;
varying float vT;
void main() {
    float d = length(vP), fade = 1.0 - smoothstep(0.55, 1.0, vT);
    if (vStar < 0.5) {
        gl_FragColor = aura(vTint, pow(max(0.0, 1.0 - d), 2.4) * 1.4 * fade, pow(max(0.0, 1.0 - d * 2.3), 1.6) * 0.75 * fade);
    } else {
        vec2 q = abs(vP); float star = pow(max(0.0, 1.0 - q.x), 9.0) * pow(max(0.0, 1.0 - q.y), 1.6) + pow(max(0.0, 1.0 - q.y), 9.0) * pow(max(0.0, 1.0 - q.x), 1.6);
        float twinkle = 0.45 + 0.55 * sin(uTime * (13.0 + 9.0 * fract(vSeed * 3.7)) + vSeed * 60.0);
        gl_FragColor = aura(vTint, (star * 2.4 + pow(max(0.0, 1.0 - d * 1.5), 2.0) * 0.5) * twinkle * fade, pow(max(0.0, 1.0 - d * 2.6), 2.0) * 1.2 * twinkle * fade);
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`);
let sparkNext = 0, wrote = 0;

export const GLOW = 0, STAR = 1;
export function spark(what, at, vx, vy, vz, life, size, color, gravity, drag) {
    const i = sparkNext;
    from.setXYZW(i, at.x, at.y, at.z, clock.value);
    go.setXYZW(i, vx, vy, vz, life);
    sparkTint.setXYZW(i, color.r, color.g, color.b, size);
    kind.setXYZW(i, what, Math.random(), gravity, drag);
    sparkNext = (i + 1) % SPARKS;
    wrote = Math.min(SPARKS, wrote + 1);
}

/* ---------- flares: lights that are placed again every frame ---------- */
const FLARES = 24;
const card = new PlaneGeometry(1, 1);
const place = lane(card, "aPlace", FLARES), flareTint = lane(card, "aTint", FLARES);
const flares = drawnAs("Flares", card, FLARES, 22, `
attribute vec4 aPlace; // xyz, size
attribute vec4 aTint; // rgb, rays
varying vec2 vP;
varying vec4 vTint;
void main() {
    vP = position.xy * 2.0; vTint = aTint;
    vec4 v = viewMatrix * vec4(aPlace.xyz, 1.0);
    v.xy += position.xy * aPlace.w;
    // Nudge toward the eye so a flare is not cut by the thing it sits on.
    v.z += min(0.28, aPlace.w * 0.3);
    gl_Position = projectionMatrix * v;
}`, `
${AURA}
uniform float uTime;
varying vec2 vP;
varying vec4 vTint;
void main() {
    float d = length(vP);
    if (d > 1.0) discard;
    float edge = 1.0 - d, halo = edge * edge * edge, core = pow(max(0.0, 1.0 - d * 4.2), 1.5), a = atan(vP.y, vP.x);
    float rays = pow(max(0.0, sin(a * 5.0 + uTime * 0.9)), 7.0) + pow(max(0.0, sin(a * 7.0 - uTime * 1.3 + 1.0)), 11.0);
    // The tint carries the power, so split them again: a faint flare is a thin one, not a dark one.
    float power = max(vTint.r, max(vTint.g, vTint.b)); vec3 hue = vTint.rgb / max(power, 0.001) * 1.12; power = min(power, 1.3);
    gl_FragColor = aura(hue, (halo * 0.85 + rays * edge * edge * vTint.a * 0.40) * power, core * power * 0.9);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`);
let used = 0;
export function flare(at, size, color, power, rays = 0) {
    if (used >= FLARES || size <= 0 || power <= 0) { return; }
    place.setXYZW(used, at.x, at.y, at.z, size);
    flareTint.setXYZW(used, color.r * power, color.g * power, color.b * power, rays);
    used += 1;
}

/** Seconds on the clock that ribbons and sparks run by. */
export function now() { return clock.value; }
/** Once a frame, after everything has been thrown. */
export function updateMagic(dt) {
    if (wrote > 0) {
        const first = (sparkNext - wrote + SPARKS) % SPARKS, whole = first + wrote > SPARKS;
        for (const l of [from, go, sparkTint, kind]) { send(l, whole ? 0 : first, whole ? SPARKS : wrote); }
        wrote = 0;
    }
    flares.count = Math.max(1, used);
    if (used === 0) { place.setXYZW(0, 0, -50, 0, 0); used = 1; }
    send(place, 0, used); send(flareTint, 0, used);
    used = 0;
    clock.value += dt;
}
