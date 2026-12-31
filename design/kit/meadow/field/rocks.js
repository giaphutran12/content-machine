import { BufferAttribute, BufferGeometry, FrontSide, InstancedBufferAttribute, InstancedMesh, MathUtils, Matrix4, Mesh, NoColorSpace, Object3D, Quaternion, RepeatWrapping, ShaderMaterial, Texture, Vector3 } from "three";
import { assets, scene } from "../clay.js";
import { AIR, LAMPS, air, hex } from "./air.js";
import { soilAt } from "./bushes.js";
import { Dice } from "./foliage.js";
import { COVER, LAND, cover, landHeight, pathX } from "./land.js";
import edges from "./edges.json" with { type: "json" };
import { growSprigs } from "./meadow.js";
import { ROCKS } from "./plan.js";
import { NOISE, WAKE, drawn, wave } from "./wave.js";

/**
 * Rocks. Their shapes are worked out from formulas in models/boulder.ts and come from assets/models/rocks.glb: the six of plan.ts at their true size, and a handful of others that are turned and stretched for the outcrops, the broken pieces
 * and the scree (scree.glb). Each point brings along what the painter has to know about its place: how worn its edge is, how deep a hollow, how open it lies to the sky, which layer of the rock it is in and which flake.
 */
const TAU = Math.PI * 2;
const source = assets.gltf("assets/models/rocks.glb").scene, small = assets.gltf("assets/models/scree.glb").scene;
                                                                                                                 
                                                                                                               
                                                           
const kinds = new Map ();

/** How far it reaches at the foot, in 32 directions, from the points of the rough shape. */
function outlineOf(points, high) {
    const out = new Array (32).fill(0);
    for (const p of points) {
        if (p[1] < -0.20 * high || p[1] > 0.14 * high) { continue; }
        const k = Math.floor((Math.atan2(p[2], p[0]) / TAU + 1) * 32 + 0.5) % 32;
        out[k] = Math.max(out[k], Math.hypot(p[0], p[2]));
    }
    const all = out.map((v, i) => v > 0 ? v : Math.max(out[(i + 1) % 32], out[(i + 31) % 32], out[(i + 2) % 32], out[(i + 30) % 32]));
    return all.map((v, i) => 0.5 * v + 0.25 * (all[(i + 1) % 32] + all[(i + 31) % 32]));
}
/** The baked shape `name`, `high` metres high as it was made. */
function kindOf(name, high, shades = true) {
    const old = kinds.get(name);
    if (old !== undefined) { return old; }
    const tiny = name.startsWith("Pebble"), fine = (tiny ? small : source).getObjectByName(name), rough = tiny ? fine : source.getObjectByName(`Rough${name}`);
    if (!(fine instanceof Mesh) || !(rough instanceof Mesh)) { throw new Error(`no baked rock ${name}`); }
    const g = new BufferGeometry(), from = fine.geometry, at = rough.geometry.getAttribute("position"), up = rough.geometry.getAttribute("normal"), spots = [];
    g.setAttribute("position", from.getAttribute("position")); g.setAttribute("normal", from.getAttribute("normal")); g.setAttribute("aLook", from.getAttribute("color")); g.setAttribute("aLayer", from.getAttribute("uv"));
    g.setIndex(from.getIndex());
    for (let i = 0; i < at.count; i++) { spots.push([at.getX(i), at.getY(i), at.getZ(i), up.getY(i)]); }
    const kind = { shape: { fine: g, rough: rough.geometry, spots, high, outline: outlineOf(spots, high) }, shades, puts: [] };
    kinds.set(name, kind);
    return kind;
}

const dice = new Dice(1618);
/** Places where something may grow on a rock or at its foot (meadow.ts): x, y, z, and 1 on top of it, 0 beside it. */
const nooks = [];

/** Set a rock in the ground, `r` across and `h` high. */
function put(name, made1, high, x, z, r, h, turn) {
    const kind = kindOf(name, high), k = r / made1, tall = h / high, c = Math.cos(turn), s = Math.sin(turn), out = kind.shape.outline;
    // On a slope it sits a little lower, so that no side of it hangs in the air.
    let y = landHeight(x, z), low = y;
    for (let i = 0; i < 32; i += 4) { const a = i / 32 * TAU, d = out[i] * k; low = Math.min(low, landHeight(x + Math.cos(a) * d, z + Math.sin(a) * d)); }
    y = y * 0.55 + low * 0.45;
    kind.puts.push({ x, y, z, r: k, h: tall, turn, late: dice.range(0, 0.12), high: h });
    if (r < 0.4) { return; }
    for (const p of kind.shape.spots) {
        if (p[3] > 0.92 && p[1] > 0.30 * high && dice.next() < 0.40) { nooks.push([(p[0] * c + p[2] * s) * k + x, p[1] * tall + y, (p[2] * c - p[0] * s) * k + z, 1, 1]); }
    }
    // On the hills the tufts are as large as the rock asks for, because one sees them from far off.
    const big = Math.hypot(x, z) > 25 ? MathUtils.clamp(r * 0.8, 1.1, 2.0) : 1;
    for (let i = 0; i < 32; i++) {
        if (dice.next() > 0.80) { continue; }
        const a = (i + dice.range(-0.4, 0.4)) / 32 * TAU, d = out[i] * k + dice.range(-0.02, 0.10), lx = Math.cos(a) * d, lz = Math.sin(a) * d, px = lx * c + lz * s + x, pz = lz * c - lx * s + z;
        nooks.push([px, landHeight(px, pz), pz, 0, big]);
    }
}
/** A broken piece, one of a few shapes a metre wide. */
function piece(x, z, r, h) { put(`Stone${Math.floor(dice.next() * 6)}`, 1, 0.75, x, z, r, h, dice.range(0, TAU)); }
function pebble(x, z, r) { put(`Pebble${Math.floor(dice.next() * 6)}`, 1, 0.62, x, z, r, r * dice.range(0.45, 0.85), dice.range(0, TAU)); }
/** Scree: small stones that have come to rest round a rock, close to it and mostly on one side. */
function scree(x, z, name, high, scale, turn, many) {
    const out = kindOf(name, high).shape.outline, side = dice.range(0, TAU), c = Math.cos(turn), s = Math.sin(turn);
    for (let i = 0; i < many; i++) {
        const a = i % 3 === 0 ? dice.range(0, TAU) : side + dice.range(-1, 1) * dice.range(0.2, 1.5), k = Math.floor((a / TAU + 2) * 32) % 32, r = 0.035 + 0.13 * Math.pow(dice.next(), 2.2) * Math.sqrt(scale);
        const d = out[k] * scale + r * dice.range(0.2, 0.9) + 0.55 * Math.pow(dice.next(), 2.4), lx = Math.cos(a) * d, lz = Math.sin(a) * d;
        const px = x + lx * c + lz * s, pz = z + lz * c - lx * s, deep = soilAt(px, pz) < -0.35;
        // In deep grass the small ones would only be specks.
        if (deep && (r < 0.07 || i % 2 === 0)) { continue; }
        pebble(px, pz, deep ? r * 1.4 : r);
    }
}

ROCKS.forEach((k, i) => {
    // Its turn is already in the shape.
    put(`Near${i}`, k.r, k.h, k.x, k.z, k.r, k.h, 0);
    scree(k.x, k.z, `Near${i}`, k.h, 1, 0, 26);
    // Smaller pieces broken off it lie close by, most of them on one side.
    const many = 3 + Math.floor(dice.next() * 2), from = dice.range(0, TAU), out = kindOf(`Near${i}`, k.h).shape.outline;
    for (let n = 0; n < many; n++) {
        const a = from + n * dice.range(0.55, 0.95), r = k.r * (n === 0 ? dice.range(0.36, 0.46) : dice.range(0.14, 0.27)), far = out[Math.floor((a / TAU + 1) * 32) % 32] + r * (n === 0 ? 0.35 : dice.range(0.45, 1.3));
        piece(k.x + Math.cos(a) * far, k.z + Math.sin(a) * far, r, Math.min(k.h * 0.70, r * dice.range(0.60, 0.95)));
    }
});
/** Outcrops where the ground starts to climb: way round in degrees, distance, size. */
const OUTCROPS = [[-128, 29.5, 2.7], [-62, 29.0, 2.4], [-20, 30.0, 3.0], [24, 28.6, 2.2], [66, 29.6, 2.6], [118, 29.0, 2.3], [160, 30.0, 3.0], [201, 28.6, 2.1], [-108, 44, 3.4], [-48, 47, 4.0], [150, 52, 4.2], [40, 50, 3.8]];
OUTCROPS.forEach(([way, far, size], i) => {
    const a = way / 180 * Math.PI, x = Math.cos(a) * far, z = Math.sin(a) * far;
    if (Math.abs(x - pathX(z)) < size + 2.2) { return; }
    const name = `Great${i % 6}`, turn = dice.range(0, TAU);
    put(name, 3, 2.8, x, z, size, size * dice.range(0.78, 1.05), turn);
    if (far < 32) { scree(x, z, name, 2.8, size / 3, turn, 14); }
    for (let n = 0; n < 4; n++) {
        const b = a + Math.PI / 2 + n * 1.57 + dice.range(-0.5, 0.5), r = size * dice.range(0.26, 0.66), d = size * dice.range(0.95, 1.20) + r * 0.45, px = x + Math.cos(b) * d, pz = z + Math.sin(b) * d, h = r * dice.range(0.60, 1.0);
        if (r > 1.25) { put(`Great${(i + n * 2 + 1) % 6}`, 3, 2.8, px, pz, r, h, dice.range(0, TAU)); } else { piece(px, pz, r, h); }
    }
});
// Loose stones here and there, never on the path.
for (let i = 0; i < 46; i++) {
    const a = i * 2.39996, far = 12 + 34 * Math.sqrt(dice.next()), x = Math.cos(a) * far, z = Math.sin(a) * far, soil = soilAt(x, z);
    if (soil > -0.2 || ROCKS.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + 1)) { continue; }
    // Small ones lie beside the bare ground, where the grass is short. In deep grass only a big one shows, and a small one is a dark speck.
    const deep = soil < -1.1;
    if (deep && i % 3 !== 0) { continue; }
    const r = deep ? dice.range(0.52, 0.74) : dice.range(0.16, 0.42);
    piece(x, z, r, r * (deep ? dice.range(0.85, 1.05) : dice.range(0.45, 0.8)));
}

// And along the path, in drifts.
for (let i = 0; i < edges.stones.length; i += 2) {
    const x = edges.stones[i] / 100, z = edges.stones[i + 1] / 100;
    if (!ROCKS.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + 0.3)) { pebble(x, z, 0.022 + 0.060 * Math.pow(dice.next(), 2)); }
}
// Last of all, so that everything above keeps its place: some more scree, on all sides of each rock.
ROCKS.forEach((k, i) => { scree(k.x, k.z, `Near${i}`, k.h, 1, 0, 18); });

function laidOut(t) {
    t.colorSpace = NoColorSpace; t.wrapS = RepeatWrapping; t.wrapT = RepeatWrapping; t.anisotropy = 4;
    return t;
}
/** Brush strokes, and the chiselled face of the rock, which tools/rockface works out. */
const strokes = laidOut(assets.texture("assets/textures/field/rock.png")), face = laidOut(assets.texture("assets/textures/field/rockface.png"));

const PAINT_VERTEX = `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_vertex>
attribute vec2 aBase; // height of the whole rock, and how much later it comes
attribute vec4 aLook; // worn, hollow, open to the sky
attribute vec2 aLayer; // the layer it lies in, the tone of its flake
${NOISE}
${WAKE}
${LAND}
${LAMPS}
varying vec3 vWorld;
varying vec3 vRest;
varying vec3 vUp;
varying vec3 vMagic;
varying vec4 vFoot; // height above the ground, age, layer, height of the whole rock
varying vec4 vLook; // worn, hollow, open, tone
void main() {
    vec3 foot = (modelMatrix * instanceMatrix)[3].xyz, rest = ((modelMatrix * instanceMatrix) * vec4(position, 1.0)).xyz;
    mat3 m = mat3((modelMatrix * instanceMatrix)); vec3 up1 = normalize(m * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]))));
    float age = wakeAge(foot.xz) - 0.10 - aBase.y, high = aBase.x;
    vRest = rest; vUp = up1; vFoot = vec4(rest.y - landHeight(rest.xz), age, aLayer.x, high); vLook = vec4(aLook.xyz, aLayer.y); vMagic = vec3(0.0); vWorld = rest;
    vec4 mvPosition = vec4(0.0); vec3 transformedNormal = vec3(0.0, 1.0, 0.0);
    if (age <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    // It heaves up through the soil in two pushes, rocking as it comes, and settles.
    float up = mix(smoothstep(0.0, 0.55, age), sprout(age * 0.95), 0.6), rock1 = exp(-age * 3.4) * sin(age * 13.0) * 0.16;
    vec3 p = rest - foot;
    p.y += p.x * rock1; p.x -= p.y * rock1;
    p.y -= (high + 0.35) * (1.0 - up);
    vWorld = vec3(foot.x, foot.y * smoothstep(0.0, 1.5, age + 0.10), foot.z) + p;
    transformedNormal = normalize((viewMatrix * vec4(up1, 0.0)).xyz);
    mvPosition = viewMatrix * vec4(vWorld, 1.0);
    vMagic = lamplight(mvPosition.xyz, transformedNormal);
    gl_Position = projectionMatrix * mvPosition;
    #include <shadowmap_vertex>
}`;
const PAINT_FRAGMENT = `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${NOISE}
${AIR}
${COVER}
uniform sampler2D uStrokes;
varying vec3 vWorld;
varying vec3 vRest;
varying vec3 vUp;
varying vec3 vMagic;
varying vec4 vFoot;
varying vec4 vLook;
uniform sampler2D uFace;
void main() {
    vec3 flat1 = normalize(vUp), p = vRest; float worn = vLook.x, hollow = vLook.y, open = mix(vLook.z, max(vLook.z, 0.72), smoothstep(0.18, 0.04, vFoot.x)), tone = vLook.w;
    // Brush strokes laid on from the side a spot looks to.
    vec3 w = pow(abs(flat1), vec3(6.0)); w /= w.x + w.y + w.z;
    const float size = 0.33;
    vec3 t = texture2D(uStrokes, p.zy * size).rgb * w.x + texture2D(uStrokes, p.xz * size).rgb * w.y + texture2D(uStrokes, p.xy * size + 0.37).rgb * w.z;
    float away = distance(cameraPosition, vWorld), near = 1.0 - smoothstep(12.0, 55.0, away), broad = t.r - 0.5, fine = (t.b - 0.5) * near, wide = noise2(p.xz * 0.8 + p.y * 0.6);
    // The chiselled face, laid on in the same way: how it leans turns the light, facet by facet; its cracks and a few of its crests are painted.
    const float tile = 0.38462;
    vec3 r1 = texture2D(uFace, p.zy * tile).rgb - 0.5, r2 = texture2D(uFace, p.xz * tile).rgb - 0.5, r3 = texture2D(uFace, p.xy * tile + vec2(0.37, 0.21)).rgb - 0.5;
    vec3 lean = vec3(0.0, r1.y, r1.x) * w.x + vec3(r2.x, 0.0, r2.y) * w.y + vec3(r3.x, r3.y, 0.0) * w.z;
    // The same face once more, much smaller: grain and pits, which only a near lens sees.
    const float small1 = 1.41;
    vec3 g1 = texture2D(uFace, p.zy * small1 + 0.31).rgb - 0.5, g2 = texture2D(uFace, p.xz * small1 + 0.57).rgb - 0.5, g3 = texture2D(uFace, p.xy * small1 + 0.13).rgb - 0.5;
    lean += (vec3(0.0, g1.y, g1.x) * w.x + vec3(g2.x, 0.0, g2.y) * w.y + vec3(g3.x, g3.y, 0.0) * w.z) * 0.30;
    float grain = g1.z * w.x + g2.z * w.y + g3.z * w.z;
    vec3 n = normalize(flat1 - lean * 2.5); float line = r1.z * w.x + r2.z * w.y + r3.z * w.z, crest = clamp(line * 2.2, 0.0, 1.0), crack = clamp(-line * 2.1, 0.0, 1.0);
    float level = smoothstep(0.35, 0.85, flat1.y), foot = vFoot.x / clamp(vFoot.w * 0.9, 0.06, 1.0); // foot: 0 on the ground, 1 a metre up on a large rock and at the top of a pebble
    // Every flake has a tone of its own, from cool grey to warm sand.
    float k = clamp(tone * 0.95 + broad * 0.9 + (wide - 0.5) * 0.5 + level * 0.25, 0.0, 1.0);
    vec3 c = mix(${hex("#9B9F9F")}, ${hex("#CDC3AD")}, k);
    c *= 1.0 + broad * 0.34 + fine * 0.26 + clamp(grain, -0.30, 0.04) * 0.8;
    // Thin layers: here and there a dark line with a pale one under it.
    float s = vFoot.z * 3.0 + (wide - 0.5) * 0.9 + fine * 0.12 + broad * 0.10, row = floor(s), f = s - row, a = (f - 0.5) / 0.07, b = (f - 0.33) / 0.08;
    float some = smoothstep(0.50, 0.68, hash1(vec2(row, 5.0)) * 0.55 + noise2(vec2(p.x + p.z, p.z - p.x) * 0.8 + row * 3.0) * 0.55) * (1.0 - level) * near;
    c *= (1.0 - 0.24 * some * exp(-a * a)) * (1.0 + 0.16 * some * exp(-b * b));
    // Hollows and cracks.
    c *= mix(vec3(1.0), vec3(0.46, 0.45, 0.52), clamp(hollow * 1.3, 0.0, 1.0) * 0.85);
    c *= mix(vec3(1.0), vec3(0.40, 0.39, 0.46), crack * 0.9);
    // At the foot it takes the colour of the ground it stands in.
    vec3 ground = coverAt(p.xz); float soil = smoothstep(0.42, 0.56, ground.x);
    c = mix(c, mix(vec3(0.330, 0.400, 0.150), vec3(0.560, 0.440, 0.230), soil), 0.60 * smoothstep(0.34, 0.0, foot + broad * 0.3 + (wide - 0.5) * 0.3) * smoothstep(0.05, 0.40, vFoot.w));
    // Moss where it looks up, in cushions with a clear edge; under that edge the rock is damp.
    float edge = (wide - 0.5) * 0.50 + broad * 0.42 + fine * 0.34, look = flat1.y + (n.y - flat1.y) * 0.5 + edge * 0.5 + (noise2(p.xz * 0.8 + 5.0) - 0.5) * 0.55 - 0.25 * worn + 0.30 * smoothstep(0.30, 0.0, vFoot.x + edge * 0.4) * (1.0 - soil) - 0.6 * smoothstep(0.32, 0.18, vFoot.w);
    float moss = smoothstep(0.86, 0.86 + max(0.04, fwidth(look)), look), damp = smoothstep(0.76, 0.86, look) * (1.0 - moss);
    vec3 green = mix(${hex("#4B8033")}, ${hex("#88B64C")}, clamp(0.5 + broad * 1.3 + fine * 1.2 + (tone - 0.5) * 0.5, 0.0, 1.0));
    green = mix(green, vec3(0.370, 0.560, 0.105), (1.0 - smoothstep(0.88, 0.99, look)) * 0.5);
    float rubbed = max(worn * smoothstep(-0.30, 0.20, fine + broad + (wide - 0.5) * 0.6), crest * 0.24);
    c = mix(c, vec3(0.860, 0.785, 0.610), rubbed * (0.45 + 0.40 * smoothstep(-0.2, 0.6, n.y)));
    c *= mix(vec3(1.0), vec3(0.62, 0.68, 0.55), damp);
    c = mix(c, green, moss);

    // Planes in warm light and in cool shade, with a short, brushed border between them.
    float d = dot(n, uSun), shadow1 = getShadowMask(), light = shadow1 * smoothstep(0.08, 0.28, d + broad * 0.08 + fine * 0.06), up = n.y * 0.5 + 0.5;
    vec3 lit = sunlit(c, 1.0) * mix(0.62, 1.10, smoothstep(0.08, 0.92, d + broad * 0.06)) * mix(0.70, 1.0, open);
    // Shade is the cool teal of the shade under the trees, never darker than that: a rock must not be a hole in the picture.
    vec3 shade = sunlit(c, 0.0) * vec3(1.42, 1.26, 1.06) * mix(0.92, 1.62, up * up) * mix(0.66, 1.06, open);
    // The ground throws some of its warmth back up, and the sky a pale line along worn edges.
    shade += c * vec3(0.100, 0.080, 0.030) * (1.0 - up) * (1.0 - smoothstep(0.0, 1.0, vFoot.x)) * open + c * vec3(0.07, 0.10, 0.12) * rubbed * 1.8 * up;
    // Round a small stone the bright ground lies on all sides, so its shaded side is never far from the light one. In the shade of something else it is as dark as the rest.
    shade = mix(shade, shade * mix(0.80, 1.20, shadow1) + c * vec3(0.200, 0.165, 0.095) * (0.4 + 0.6 * soil) * shadow1, smoothstep(0.40, 0.10, vFoot.w));
    // Darker where it meets the ground, softly.
    c = mix(shade, lit, light) * mix(0.62, 1.0, smoothstep(-0.02, 0.24, foot + broad * 0.08)) + c * vMagic;
    c += vec3(0.85, 0.88, 0.32) * exp(-max(0.0, vFoot.y) * 3.6) * 0.75;
    gl_FragColor = vec4(inHaze(c, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`;
const paint = new ShaderMaterial({
    uniforms: { uWave: wave.uWave, uFrom: wave.uFrom, uSun: air.uSun, uSunTint: air.uSunTint, uShade: air.uShade, uHaze: air.uHaze, uCover: cover.uCover, uStrokes: { value: strokes }, uFace: { value: face } }, lights: true, side: FrontSide,
    vertexShader: PAINT_VERTEX,
    fragmentShader: PAINT_FRAGMENT,
});

/** The soft dark where a rock meets the ground: a collar round its outline that darkens what lies under it. It belongs to its rock, and goes with it. */
const shadow = new ShaderMaterial({
    uniforms: { uWave: wave.uWave, uFrom: wave.uFrom }, transparent: true, depthWrite: false, side: FrontSide,
    vertexShader: `
attribute vec2 aBase;
attribute float aSoft; // 1 under the rock to 0 at the rim of the collar
${NOISE}
${WAKE}
${LAND}
varying float vDark;
void main() {
    vec2 foot = (modelMatrix * instanceMatrix)[3].xz, at = ((modelMatrix * instanceMatrix) * vec4(position, 1.0)).xz; float age = wakeAge(foot) - 0.10 - aBase.y;
    // A little farther out on the side away from the sun.
    at += vec2(0.845, -0.535) * (1.0 - aSoft) * 0.10 * min(1.0, aBase.x);
    // A few millimetres over the ground, which itself lies 0.012 low: whatever of a rock is lower than this is darkened too. On the hills the ground is made of large triangles, so there it needs more.
    vec3 p = vec3(at.x, landHeight(at) - 0.008 + 0.0004 * distance(cameraPosition.xz, at) + 0.05 * smoothstep(25.0, 34.0, length(at)), at.y);
    vDark = aSoft * (0.45 + 0.55 * smoothstep(0.05, 0.30, aBase.x)) * smoothstep(0.1, 0.7, age) * mix(1.0, 0.45, smoothstep(25.0, 34.0, length(at))) * (1.0 - smoothstep(60.0, 90.0, distance(cameraPosition.xz, at)));
    gl_Position = age <= 0.1 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: `
varying float vDark;
void main() { float k = clamp(vDark, 0.0, 1.0); gl_FragColor = vec4(0.006, 0.016, 0.018, 0.62 * k * k * (3.0 - 2.0 * k)); }`,
});
function collar(outline, wide) {
    const g = new BufferGeometry(), position = [], soft = [], index = [], rings = [[0.70, 0, 1], [1, 0, 0.95], [1, 0.35, 0.50], [1, 1, 0]];
    for (const [k, out, dark] of rings) { for (let i = 0; i < 32; i++) { const a = i / 32 * TAU, d = outline[i] * k + wide * out; position.push(Math.cos(a) * d, 0, Math.sin(a) * d); soft.push(dark); } }
    for (let q = 0; q < 3; q++) { for (let i = 0; i < 32; i++) { const a = q * 32 + i, b = q * 32 + (i + 1) % 32; index.push(a, b, a + 32, b, b + 32, a + 32); } }
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3)); g.setAttribute("aSoft", new BufferAttribute(new Float32Array(soft), 1)); g.setIndex(index);
    return g;
}

const seen = [], matrix = new Matrix4(), place = new Vector3(), turned = new Quaternion(), scale = new Vector3(), UP = new Vector3(0, 1, 0);
kinds.forEach((kind, name) => {
    const n = kind.puts.length, own = new Float32Array(n * 2);
    if (n === 0) { return; }
    kind.puts.forEach((q, i) => { own[i * 2] = q.high; own[i * 2 + 1] = q.late; });
    const base = new InstancedBufferAttribute(own, 2), dark = collar(kind.shape.outline, name.startsWith("Near") ? 0.42 : name.startsWith("Great") ? 0.75 : 0.45);
    kind.shape.fine.setAttribute("aBase", base); dark.setAttribute("aBase", base);
    const body = new InstancedMesh(kind.shape.fine, paint, n), under = new InstancedMesh(dark, shadow, n);
    kind.puts.forEach((q, i) => { matrix.compose(place.set(q.x, q.y, q.z), turned.setFromAxisAngle(UP, q.turn), scale.set(q.r, q.h, q.r)); body.setMatrixAt(i, matrix); under.setMatrixAt(i, matrix); });
    body.name = `Rock ${name}`; under.name = `Shade of ${name}`;
    body.castShadow = !name.startsWith("Pebble"); body.receiveShadow = true;
    // The collar is moved by its shader, the body only downward.
    under.frustumCulled = false; under.renderOrder = 1;
    scene.add(body); scene.add(under); seen.push(body, under);
});

growSprigs(nooks);

export function updateRocks() {
    const there = drawn();
    for (const o of seen) { o.visible = there; }
}
