import { Mesh, Object3D, RepeatWrapping, SRGBColorSpace, ShaderMaterial, Texture } from "three";
import { assets, scene } from "../clay.js";
import { NOISE, WAKE, wave } from "../field/wave.js";

/** The graybox. As the wave passes, its grid lights up, then every half-metre square of it curls away. */

function repeating(texture) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
}
const tile = repeating(assets.texture("assets/textures/graybox/tile.png"));
tile.colorSpace = SRGBColorSpace;
const relief = repeating(assets.texture("assets/textures/graybox/tile_normal.png"));

/** How a square of the graybox leaves. The flying squares in `sweep.ts` use the same clock, so each lifts off exactly where one vanished. */
export const CRUMBLE = `
/** Seconds since this square let go; negative while it still lies in place. */
float letGo(vec3 at, vec2 cell) { return wakeAge(at.xz) - at.y * 0.055 - hash1(cell + 3.1) * 0.34; }
`;

const surface = new ShaderMaterial({
    uniforms: { uWave: wave.uWave, uFrom: wave.uFrom, uTile: { value: tile }, uRelief: { value: relief } },
    lights: true,
    vertexShader: `
#include <shadowmap_pars_vertex>
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vFace;
varying vec3 vView;
varying vec3 vTone;
void main() {
    vUv = uv; vTone = color.rgb;
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    vFace = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
    vec3 transformedNormal = normalize((viewMatrix * vec4(vFace, 0.0)).xyz);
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
uniform sampler2D uTile;
uniform sampler2D uRelief;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vFace;
varying vec3 vView;
varying vec3 vTone;
${NOISE}
${WAKE}
${CRUMBLE}
void main() {
    vec3 a = abs(vFace);
    vec3 u = a.y > 0.6 ? vec3(1.0, 0.0, 0.0) : a.x > a.z ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), v = a.y > 0.6 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
    vec2 flat2 = vec2(dot(vWorld, u), dot(vWorld, v)) * 2.0, cell = floor(flat2), in1 = fract(flat2) - 0.5;
    vec3 middle = vWorld + (u * -in1.x + v * -in1.y) * 0.5;
    float gone = letGo(middle, cell);
    // Each square closes in on its own middle, twisting a little as it goes.
    float t = clamp(gone / 0.24, 0.0, 1.0), twist = t * 1.1, c0 = cos(twist), s0 = sin(twist);
    vec2 q = mat2(c0, s0, -s0, c0) * in1; float rim = 0.5 * (1.0 - t) - max(abs(q.x), abs(q.y));
    if (gone > 0.0 && rim < 0.0) discard;

    vec2 bump = (texture2D(uRelief, vUv).xy * 2.0 - 1.0) * 0.45;
    vec3 n = normalize(vFace + u * bump.x + v * bump.y), eye = normalize((viewMatrix * vec4(n, 0.0)).xyz);
    vec3 paint = texture2D(uTile, vUv).rgb * vTone * vec3(0.687, 0.701, 0.672);
    vec3 light = vec3(0.0);
    for (int i = 0; i < NUM_HEMI_LIGHTS; i++) { light += getHemisphereLightIrradiance(hemisphereLights[i], eye); }
    float shade = getShadowMask();
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) { light += directionalLights[i].color * max(0.0, dot(eye, directionalLights[i].direction)) * shade; }
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
        vec3 l = pointLights[i].position - vView; float d = max(0.1, length(l)), far = max(0.01, pointLights[i].distance), cut = clamp(1.0 - pow(d / far, 4.0), 0.0, 1.0);
        light += pointLights[i].color * pow(d, -pointLights[i].decay) * cut * cut * max(0.0, dot(eye, l / d));
    }
    vec3 c = paint * light * 0.318;

    // The wave runs along the grid lines first, then sets the rim of each square alight. Its lead grows from nothing, so the glow
    // races out from one spot instead of coming on all at once.
    float soon = smoothstep(-0.08 - 0.67 * smoothstep(0.0, 0.42, uWave), -0.05, gone), line = smoothstep(0.40, 0.49, max(abs(in1.x), abs(in1.y)));
    c += vec3(0.60, 1.10, 0.08) * line * soon * soon * 1.1;
    c += vec3(1.30, 1.00, 0.36) * smoothstep(0.11, 0.0, rim) * step(0.0, gone) * 1.6;
    c = mix(c, vec3(0.95, 0.90, 0.52), soon * 0.10 + t * 0.40);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
});

const labels = new ShaderMaterial({
    uniforms: { uWave: wave.uWave, uFrom: wave.uFrom },
    vertexShader: `varying vec3 vWorld; void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
    fragmentShader: `
${NOISE}
${WAKE}
varying vec3 vWorld;
void main() {
    if (wakeAge(vWorld.xz) > -0.1) discard;
    gl_FragColor = vec4(0.346, 0.434, 0.407, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
});

const arena = assets.gltf("assets/models/arena.glb").scene;
arena.traverse((o) => {
    if (o instanceof Mesh) {
        const words = o.name === "Labels";
        o.material = words ? labels : surface;
        o.receiveShadow = !words;
        o.castShadow = !words;
    }
});
scene.add(arena);

export function updateArena() { arena.visible = wave.uWave.value < 6; }
