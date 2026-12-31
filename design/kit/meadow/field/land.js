import { BufferAttribute, BufferGeometry, FrontSide, Mesh, NoColorSpace, RepeatWrapping, ShaderMaterial, Texture } from "three";
import { assets, scene } from "../clay.js";
import { AIR, LAMPS, air, hex } from "./air.js";
import { SOIL } from "./soil.js";
import { NOISE, WAKE, wave } from "./wave.js";

/** The lie of the land: a flat clearing, then rolling hills. The path runs north and south through a shallow valley. */
export function pathX(z) { return 2.6 * Math.sin(z * 0.11 + 0.9) + 0.9 * Math.sin(z * 0.27 + 2.0); }
function rise(a, b, v) { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }

/** Ground height in metres. Keep in step with LAND below. */
export function landHeight(x, z) {
    const r = Math.hypot(x, z);
    if (r < 25) { return 0; }
    const a = Math.atan2(z, x), near = rise(25, 52, r), far = rise(48, 135, r);
    const roll = 2.3 + 1.5 * Math.sin(x * 0.085 + 1.1) * Math.cos(z * 0.075 - 0.4) + 0.9 * Math.sin(x * 0.05 - z * 0.07 + 2.0);
    const vale = 0.22 + 0.78 * rise(4, 19, Math.abs(x - pathX(z)));
    return near * roll * vale + far * (9 + 5 * Math.sin(a * 3 + 0.8) + 3.5 * Math.sin(a * 5 + 2.0) + 2 * Math.sin(a * 11 + 0.3)) * (0.35 + 0.65 * vale);
}

/** GLSL twin of `landHeight`. */
export const LAND = `
float pathX(float z) { return 2.6 * sin(z * 0.11 + 0.9) + 0.9 * sin(z * 0.27 + 2.0); }
float landHeight(vec2 p) {
    float r = length(p);
    if (r < 25.0) return 0.0;
    float a = atan(p.y, p.x), near = smoothstep(25.0, 52.0, r), far = smoothstep(48.0, 135.0, r);
    float roll = 2.3 + 1.5 * sin(p.x * 0.085 + 1.1) * cos(p.y * 0.075 - 0.4) + 0.9 * sin(p.x * 0.05 - p.y * 0.07 + 2.0);
    float vale = 0.22 + 0.78 * smoothstep(4.0, 19.0, abs(p.x - pathX(p.y)));
    return near * roll * vale + far * (9.0 + 5.0 * sin(a * 3.0 + 0.8) + 3.5 * sin(a * 5.0 + 2.0) + 2.0 * sin(a * 11.0 + 0.3)) * (0.35 + 0.65 * vale);
}
`;

function painted(texture) {
    texture.colorSpace = NoColorSpace;
    texture.flipY = false;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    return texture;
}
export const cover = { uCover: { value: painted(assets.texture("assets/textures/field/cover.png")) } };

/**
 * `coverAt(xz)` reads the cover map: x is bare soil (above 0.5 is soil), y the tone of the green, z grass height.
 * `greenAt` is the lit colour of the turf, shared by the ground and the feet of the grass so the two melt together. Needs NOISE.
 */
export const COVER = `
uniform sampler2D uCover;
vec3 coverAt(vec2 p) {
    // Beyond the painted square the map fades into plain turf.
    float out1 = smoothstep(54.0, 63.0, max(abs(p.x), abs(p.y)));
    return mix(textureLod(uCover, p / 128.0 + 0.5, 0.0).rgb, vec3(0.0, 0.55, 0.7), out1);
}
vec3 greenAt(vec2 p, float tone) {
    vec3 c = mix(${hex("#6CAD42")}, ${hex("#AAD152")}, smoothstep(0.28, 0.72, tone));
    return c;
}
`;

const paint = new ShaderMaterial({
    uniforms: { uWave: wave.uWave, uFrom: wave.uFrom, uSun: air.uSun, uSunTint: air.uSunTint, uShade: air.uShade, uHaze: air.uHaze, uCover: cover.uCover },
    lights: true, side: FrontSide,
    vertexShader: `
#include <shadowmap_pars_vertex>
${NOISE}
${WAKE}
${LAND}
varying vec3 vWorld;
varying vec3 vUp;
varying vec3 vView;
void main() {
    vec2 p = position.xz; float grown = smoothstep(0.0, 1.0, wakeAge(p)), e = 0.6;
    vec3 up = normalize(vec3(landHeight(p - vec2(e, 0.0)) - landHeight(p + vec2(e, 0.0)), 2.0 * e, landHeight(p - vec2(0.0, e)) - landHeight(p + vec2(0.0, e))));
    // A hair below the graybox floor, so the two never fight while both are there.
    vWorld = vec3(p.x, landHeight(p) * grown - 0.012, p.y); vUp = up;
    vec3 transformedNormal = normalize((viewMatrix * vec4(up, 0.0)).xyz);
    vec4 mvPosition = viewMatrix * vec4(vWorld, 1.0);
    vView = mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <shadowmap_vertex>
}`,
    fragmentShader: `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${NOISE}
${WAKE}
${AIR}
${LAMPS}
${COVER}
${LAND}
${SOIL}
varying vec3 vWorld;
varying vec3 vUp;
varying vec3 vView;
void main() {
    if (uWave < 0.0) discard;
    // While the wave runs, the ground is laid square by square, each from its middle, at the moment the square of the graybox floor there lets go.
    // It is worked out for each spot: taken from the corners of these long triangles, the edge would be a row of spikes. Far off the squares would be single pixels, so there it is a plain edge.
    float age = uWave, hot = 0.0;
    if (uWave < 60.0) {
        vec2 square = floor(vWorld.xz * 2.0), q = abs(fract(vWorld.xz * 2.0) - 0.5); float side = max(q.x, q.y), plain = smoothstep(32.0, 46.0, length(vView));
        age = mix(wakeAge((square + 0.5) * 0.5) - hash1(square + 3.1) * 0.34, wakeAge(vWorld.xz), plain);
        if (age < 0.0 || (plain < 0.5 && side > 0.5 * smoothstep(-0.02, 0.13, age))) discard;
        hot = (1.0 - plain) * (0.34 * exp(-age * 9.0) + 0.95 * smoothstep(0.38, 0.49, side) * exp(-age * 6.0));
    }
    vec2 p = vWorld.xz; vec3 cover = coverAt(p);
    float near = 1.0 - smoothstep(25.0, 60.0, length(vView));
    // Dabs of a flat brush laid three ways, each way in its own patches. Turning the brush itself would wind the strokes into whorls.
    vec2 q0 = mat2(0.94, 0.34, -0.34, 0.94) * p, q1 = mat2(0.42, -0.91, 0.91, 0.42) * p;
    float lay = smoothstep(0.40, 0.60, noise2(p * 0.42 + 21.0));
    float dab = mix(noise2(q0 * vec2(0.9, 2.3)), noise2(q1 * vec2(0.9, 2.1) + 7.0), lay);
    float fleck = mix(noise2(q0 * vec2(3.0, 7.0) + 11.0), noise2(q1 * vec2(2.8, 6.4) + 3.0), lay), wide = noise2(p * 0.55 + 4.0);
    // The fine paint of soil.ts fades where it would be smaller than a pixel.
    float sees = 0.5 * max(length(dFdx(p)), length(dFdy(p))), fine = noise2(p * 9.0 + vec2(q0.x * 3.0, 0.0));
    vec3 green = greenAt(p, cover.y + (dab - 0.5) * 0.30 * near + (wide - 0.5) * 0.22);
    green *= 0.90 + 0.20 * fleck * near;
    float edge = cover.x + (wide - 0.5) * 0.20 + (dab - 0.5) * 0.26 + (fleck - 0.5) * 0.20 * near;
    float border = edge + frayAt(p, edge, fleck, fine, sees), soil = smoothstep(0.500, 0.545, border);
    vec3 earth = mix(${hex("#DAC388")}, ${hex("#ECDAA2")}, smoothstep(0.22, 0.68, wide * 0.50 + dab * 0.50));
    earth = mix(earth, ${hex("#F3E7BA")}, smoothstep(0.60, 0.85, fleck) * 0.40 * near);
    earth *= 1.0 - 0.13 * smoothstep(0.64, 0.80, noise2(q1 * vec2(1.6, 2.6) + 40.0)) * near;
    // Worn turf shows through at the rim, and flat pale stones sit in the soil.
    earth = mix(earth, vec3(0.420, 0.480, 0.130), (1.0 - smoothstep(0.58, 0.71, edge)) * 0.30);
    vec2 cell = floor(p * 0.85), spot = hash2(cell), out1 = fract(p * 0.85) - 0.25 - spot * 0.5;
    float size = 0.10 + 0.13 * hash1(cell + 19.0), lie = hash1(cell + 5.0) * 3.1416; vec2 off = mat2(cos(lie), sin(lie), -sin(lie), cos(lie)) * out1;
    float slab = pow(pow(abs(off.x), 2.6) + pow(abs(off.y) * 1.6, 2.6), 0.385) + (fleck - 0.5) * 0.05 - size + 0.18;
    // Stones lie in drifts, not everywhere.
    float has = step(0.93 - 0.34 * smoothstep(0.55, 0.75, noise2(p * 0.16 + 50.0)), hash1(cell + 7.0)) * smoothstep(0.38, 0.52, cover.x);
    float stone = has * smoothstep(0.19, 0.168, slab) * near;
    if (soil > 0.0) earth = sandPaint(earth, p, edge, border, fleck, fine, near, sees);
    if (soil < 1.0) green = turfPaint(green, p, smoothstep(0.44, 0.505, border) * (1.0 - soil), fleck, fine, near, sees);
    vec3 c = petalled(mix(green, earth, soil), p, edge, near * seenAt(0.05, sees));
    // The large stones: worn round at the rim, pale where that looks to the sun and dark where it looks away, with a crack or a stain here and there.
    float rim = smoothstep(0.075, 0.165, slab + (fleck - 0.5) * 0.03) * dot(out1 / max(length(out1), 0.001), vec2(-0.845, 0.535));
    vec3 pale = vec3(0.60, 0.62, 0.50) * (0.86 + 0.28 * dab) * (1.0 - 0.24 * smoothstep(0.62, 0.74, noise2(q1 * vec2(3.2, 9.0) + 60.0))) * (1.0 + (fine - 0.5) * 0.16);
    pale = mix(pale, rim > 0.0 ? vec3(0.830, 0.800, 0.640) : pale * vec3(0.52, 0.55, 0.64), min(1.0, abs(rim)) * 0.85);
    c = mix(c, pale, stone);
    c *= 1.0 - 0.28 * has * smoothstep(0.24, 0.19, slab) * (1.0 - stone) * near;
    vec3 up = normalize(vUp); float light = getShadowMask() * smoothstep(0.05, 0.62, dot(up, uSun));
    c = sunlit(c, light) + c * lamplight(vView, normalize((viewMatrix * vec4(up, 0.0)).xyz));
    // Colour floods in hot behind the wave.
    c += vec3(0.80, 0.92, 0.30) * exp(-age * 4.6) * 0.75 + vec3(1.00, 0.95, 0.34) * hot;
    gl_FragColor = vec4(inHaze(c, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
});

/** Rings that widen with distance: fine underfoot, coarse on the skyline. */
function disc() {
    const around = 144, radii = [];
    for (let r = 2; r < 25; r += 2.3) { radii.push(r); }
    for (let r = 25; r < 230; r *= 1.055) { radii.push(r); }
    const position = [0, 0, 0], index = [];
    for (const r of radii) { for (let i = 0; i < around; i++) { const a = i / around * Math.PI * 2; position.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }
    for (let i = 0; i < around; i++) { index.push(0, 1 + (i + 1) % around, 1 + i); }
    for (let k = 0; k + 1 < radii.length; k++) {
        const a = 1 + k * around, b = a + around;
        for (let i = 0; i < around; i++) { const n = (i + 1) % around; index.push(a + i, a + n, b + i, b + i, a + n, b + n); }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setIndex(index);
    return g;
}
const land = new Mesh(disc(), paint);
land.name = "Land";
land.frustumCulled = false;
land.receiveShadow = true;
scene.add(land);
