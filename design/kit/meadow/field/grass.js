import { BufferAttribute, BufferGeometry, DoubleSide, InstancedBufferAttribute, InstancedMesh, NoBlending, ShaderMaterial, Vector3 } from "three";
import { scene } from "../clay.js";
import { settings } from "../settings.js";
import { AIR, LAMPS, air, hex } from "./air.js";
import { COVER, LAND, cover } from "./land.js";
import { NOISE, WAKE, wave } from "./wave.js";

/**
 * Grass over the whole field from two small patches. Each patch slides along with the view: a tuft that leaves one side
 * comes back on the other, always at the same spots in the world, so the grass never swims and costs the script nothing.
 */
const shared = {
    uTime: { value: 0 },
    /** Middle of the patch, a little ahead of the camera. */
    uMid: { value: new Vector3() },
    /** The feet of whoever walks there (y: how high above the ground), so that the grass parts round them. */
    uWalker: { value: new Vector3() },
    uWave: wave.uWave, uFrom: wave.uFrom, uSun: air.uSun, uSunTint: air.uSunTint, uShade: air.uShade, uHaze: air.uHaze, uCover: cover.uCover,
};
export const breeze = shared;

/** `blades` in a tuft, each a strip of `rows` steps that narrows to a point. */
export function tuft(blades, rows, wide) {
    const position = [], form = [], index = [];
    for (let b = 0; b < blades; b++) {
        const a = b * 2.399 + 0.4, r = wide * Math.sqrt((b + 0.35) / blades), first = position.length / 3, seed = (b * 0.618 + 0.13) % 1;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        for (let i = 0; i <= rows; i++) {
            const t = i / rows;
            for (const s of i === rows ? [0] : [-1, 1]) { position.push(s, t, 0); form.push(x, z, a * 1.7, seed); }
        }
        for (let i = 0; i < rows - 1; i++) { const k = first + i * 2; index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
        const k = first + (rows - 1) * 2;
        index.push(k, k + 1, k + 2);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute("aBlade", new BufferAttribute(new Float32Array(form), 4)); // offset xz, turn, seed
    g.setIndex(index);
    return g;
}

/** `span`: width of the patch. `inner`, `outer`: metres from the eye between which it is drawn. `thick`, `tall`: of a blade. */
export const VERTEX = (span, inner, outer, thick, tall) => `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_vertex>
attribute vec4 aBlade;
attribute vec4 aTuft; // offset xz in the patch, turn, seed
uniform float uTime;
uniform vec3 uMid;
uniform vec3 uWalker;
${NOISE}
${WAKE}
${LAND}
${COVER}
${LAMPS}
varying float vUp;
varying vec3 vRoot;
varying vec3 vTip;
varying vec3 vWorld;
varying vec3 vMagic;
varying float vThin;
void main() {
    vUp = position.y; vRoot = vec3(0.0); vTip = vec3(0.0); vWorld = vec3(0.0); vMagic = vec3(0.0); vThin = 0.0;
    vec4 mvPosition = vec4(0.0); vec3 transformedNormal = vec3(0.0, 1.0, 0.0);
    vec4 gone = vec4(2.0, 2.0, 2.0, 1.0);
    vec2 mid = aTuft.xy + floor((uMid.xz - aTuft.xy) / ${span.toFixed(1)} + 0.5) * ${span.toFixed(1)};
    float c0 = cos(aTuft.z), s0 = sin(aTuft.z);
    vec2 at = mid + mat2(c0, s0, -s0, c0) * aBlade.xy;
    float seed = fract(aTuft.w + aBlade.w * 7.31), away = distance(cameraPosition.xz, at), border = max(abs(at.x - uMid.x), abs(at.y - uMid.z)) / ${(span / 2).toFixed(1)};
    float age = wakeAge(at) - seed * 0.28;
    vec3 cov = coverAt(at);
    // Sparse on soil, thick on turf. Heights fall away at the rim of the patch and of the soil.
    float grows = smoothstep(0.55, 0.42, cov.x + (seed - 0.5) * 0.16);
    float size = grows * sprout(age * 1.15) * smoothstep(1.0, 0.86, border) * smoothstep(${(inner * 0.72).toFixed(1)}, ${inner.toFixed(1)}, away + seed * 3.0) * (1.0 - smoothstep(${(outer * 0.8).toFixed(1)}, ${outer.toFixed(1)}, away + seed * 4.0));
    // Blades against the lens sink instead of filling the screen.
    size *= smoothstep(0.35, 1.5, distance(cameraPosition, vec3(at.x, 0.25, at.y)));
    if (size < 0.03 || age < 0.0) { gl_Position = gone; return; }
    float high = ${tall.toFixed(2)} * (0.30 + 0.62 * cov.z) * (0.72 + 0.56 * seed) * size;
    vec3 base = vec3(at.x, landHeight(at) * smoothstep(0.0, 1.5, age) - 0.02, at.y);

    // Long slow gusts roll across the field; each blade also trembles on its own.
    float roll = noise2(at * 0.085 - vec2(uTime * 0.62, uTime * 0.24)), gust = smoothstep(0.42, 0.86, roll);
    vec2 push = vec2(0.86, 0.34) * (0.10 + gust * 0.62) + vec2(sin(uTime * 2.3 + at.x * 1.3 + seed * 6.0), cos(uTime * 2.0 + at.y * 1.5 + seed * 5.0)) * (0.05 + 0.07 * gust);
    vec2 off = at - uWalker.xz; float step1 = length(off);
    push += off / max(step1, 0.05) * smoothstep(0.95, 0.10, step1) * 1.25 * smoothstep(0.7, 0.2, uWalker.y);
    // The wave itself lays the grass over as it runs through.
    vec2 out1 = at - uFrom.xz; push += out1 / max(length(out1), 0.1) * exp(-age * 2.4) * 1.1 * step(uWave, 60.0);
    float turn = aBlade.z + aTuft.z, t = position.y;
    vec3 side = vec3(cos(turn), 0.0, sin(turn)), front = vec3(-side.z, 0.0, side.x);
    push += front.xz * (0.16 + 0.34 * fract(seed * 5.7));
    float bent = length(push); push *= min(1.0, 1.25 / max(bent, 0.01)); bent = min(bent, 1.25);
    float width = ${thick.toFixed(4)} * (0.75 + 0.5 * fract(seed * 3.3)) * (1.0 - pow(t, 1.6));
    vec3 p = base + side * position.x * width + vec3(push.x, 0.0, push.y) * t * t * high + vec3(0.0, t * high * (1.0 - 0.36 * bent * bent * t), 0.0);

    // The whole blade takes the shadow at its foot, which keeps the field in clean painted masses.
    vec3 up = vec3(0.0, 1.0, 0.0);
    transformedNormal = normalize((viewMatrix * vec4(up, 0.0)).xyz);
    mvPosition = viewMatrix * vec4(base + vec3(0.0, 0.06, 0.0), 1.0);
    #include <shadowmap_vertex>
    vMagic = lamplight(mvPosition.xyz, transformedNormal);
    float wide = noise2(at * 0.55 + 4.0);
    vRoot = greenAt(at, cov.y + (wide - 0.5) * 0.22) * 0.90;
    vTip = mix(${hex("#95CE4D")}, ${hex("#C5EF65")}, clamp(cov.y * 0.7 + (seed - 0.5) * 0.7 + 0.12, 0.0, 1.0));
    // Bent blades show their pale side: this is what makes a gust visible.
    vTip = mix(vTip, vec3(0.780, 0.980, 0.330), clamp(gust * 0.50 + bent * 0.10, 0.0, 0.7) * (0.6 + 0.4 * seed));
    vMagic += vec3(0.95, 0.95, 0.28) * exp(-age * 3.8) * step(uWave, 60.0);
    vThin = smoothstep(18.0, 60.0, away);
    vWorld = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

export const FRAGMENT = `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${AIR}
varying float vUp;
varying vec3 vRoot;
varying vec3 vTip;
varying vec3 vWorld;
varying vec3 vMagic;
varying float vThin;
void main() {
    float up = clamp(vUp, 0.0, 1.0);
    vec3 paint = mix(vRoot, vTip, smoothstep(0.05, 0.95, up) * (1.0 - vThin * 0.55));
    float light = getShadowMask();
    // Sun shines through the tips, so looking toward it the field glows.
    float through = pow(max(0.0, dot(normalize(vWorld - cameraPosition), uSun)), 3.0) * up;
    vec3 c = sunlit(paint, light) + paint * vMagic * (0.5 + up) + vec3(0.42, 0.55, 0.06) * through * light;
    gl_FragColor = vec4(inHaze(c, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`;

function patch(name, blade, count, span, inner, outer, thick, tall) {
    const place = new Float32Array(count * 4);
    // An even scatter: a jittered grid has neither gaps nor rows.
    const side = Math.ceil(Math.sqrt(count)), cell = span / side;
    for (let i = 0; i < count; i++) {
        // Walk the grid in a scrambled order, so drawing fewer thins the patch evenly.
        const k = (i * 7919) % (side * side);
        place[i * 4] = ((k % side) + Math.random()) * cell;
        place[i * 4 + 1] = (Math.floor(k / side) + Math.random()) * cell;
        place[i * 4 + 2] = Math.random() * Math.PI * 2;
        place[i * 4 + 3] = Math.random();
    }
    blade.setAttribute("aTuft", new InstancedBufferAttribute(place, 4));
    const mesh = new InstancedMesh(blade, new ShaderMaterial({ uniforms: shared, lights: true, side: DoubleSide, blending: NoBlending, vertexShader: VERTEX(span, inner, outer, thick, tall), fragmentShader: FRAGMENT }), count);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
}

const NEAR = 11000;
const FAR = 9000;
const near = patch("Grass near", tuft(7, 3, 0.17), NEAR, 34, 0, 19, 0.021, 0.62);
const far = patch("Grass far", tuft(6, 1, 0.42), FAR, 96, 13, 54, 0.060, 0.66);

const ahead = new Vector3();

/** `look` is the way the camera faces. The patches sit ahead of it, where the grass can be seen. */
export function updateGrass(eye, look, walker, dt) {
    shared.uTime.value += dt;
    shared.uWalker.value.copy(walker);
    ahead.set(look.x, 0, look.z).normalize();
    shared.uMid.value.set(eye.x + ahead.x * 11, 0, eye.z + ahead.z * 11);
    const rich = settings.rich;
    near.count = rich ? NEAR : Math.round(NEAR * 0.5);
    far.count = rich ? FAR : Math.round(FAR * 0.5);
}
