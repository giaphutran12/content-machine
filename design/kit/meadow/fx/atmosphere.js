import { DepthTexture, FloatType, HalfFloatType, PerspectiveCamera, ShaderMaterial, Texture, Vector2, Vector3, Vector4, WebGLRenderTarget } from "three";
import { air } from "../field/air.js";
import { breeze } from "../field/grass.js";
import { TREES } from "../field/plan.js";
import { NOISE } from "../field/wave.js";

/**
 * The air of the meadow, worked out from the finished drawing and its depth: every pixel knows where in the world it lies.
 *
 * clouds wide soft shadows of clouds that travel over meadows, trees and hills, laid out along the light of the sun
 * shafts light that falls through the crowns of the eight great trees, through the very holes that foliage.ts leaves in their
 * shadows (`leaks`), and lies as flecks under them
 * glow the haze toward the sun is warmer
 * colour more between light and shade, by brightness alone; shade cooler, light warmer
 */
export const depth = new DepthTexture(16, 16, FloatType);
/** What the camera sees, four samples to a pixel, and how far away it is. */
export const drawn = new WebGLRenderTarget(16, 16, { type: HalfFloatType, samples: 4, depthTexture: depth });

/** Middle and radius of each great crown, by the kinds of trees.ts at size 1: height of the middle, radius. */
const SHAPE = [[5.3, 3.5], [5.3, 3.5], [5.3, 3.4], [4.9, 2.2], [5.6, 2.0], [5.2, 1.9]];
/** Where the pattern of the clouds lies at second 0 (chosen so that the first view is in the sun), and how far it goes in a second, the way the wind of foliage.ts blows, in metres. */
const CLOUDS = [-810.8, -853.1], GOES = [2.8, 1.1];
const crowns = TREES.map((t) => new Vector4(t.x, SHAPE[t.kind][0] * t.size, t.z, SHAPE[t.kind][1] * t.size));

const view = { uEye: { value: new Vector3() }, uRight: { value: new Vector3() }, uUp: { value: new Vector3() }, uAhead: { value: new Vector3() }, uRange: { value: new Vector2(0.1, 400) } };
const WHERE = `
uniform sampler2D tDepth;
uniform vec3 uEye;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uAhead;
uniform vec2 uRange;
varying vec2 vUv;
/** How far in front of the lens, in metres. Depth is reversed: 1 near, 0 far. */
float metres(vec2 at) { float d = texture2D(tDepth, at).r; return uRange.x * uRange.y / (uRange.x + d * (uRange.y - uRange.x)); }
`;
const vertexShader = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const veil = new ShaderMaterial({
    uniforms: {
        tDiffuse: { value: drawn.texture }, tScene: { value: drawn.texture }, tDepth: { value: depth }, ...view, uSun: air.uSun,
        uCrowns: { value: crowns }, uAir: { value: 0 }, uDrift: { value: new Vector2() }, uTime: { value: 0 },
    },
    vertexShader,
    fragmentShader: `
uniform sampler2D tScene;
${WHERE}
uniform vec3 uSun;
uniform vec4 uCrowns[${TREES.length}];
uniform float uAir;
uniform vec2 uDrift;
uniform float uTime;
${NOISE}
/** Where the light that reaches a place comes past the ground: the same for all places on one ray of the sun. */
vec2 along(vec3 p) { return p.xz - uSun.xz / uSun.y * p.y; }
/** 0 sun, 1 the middle of the shadow of a cloud. */
float clouded(vec3 p) {
    vec2 q = (along(p) + uDrift) * 0.0165; q += (noise2(q * 1.7 + 3.1) - 0.5) * 0.5;
    return smoothstep(0.40, 0.68, noise2(q) * 0.66 + noise2(q * 2.6 + 5.0) * 0.25 + noise2(q * 6.3 + 1.0) * 0.09);
}
/** How deep a place lies in the shadow of the great crowns, 0 to 1; with under at 1 only of what lies below the leaves. */
float shaded(vec3 p, float under) {
    float k = 0.0;
    for (int i = 0; i < ${TREES.length}; i++) {
        vec3 v = uCrowns[i].xyz - p; float t = dot(v, uSun), r = uCrowns[i].w;
        if (t > 0.0) k = max(k, (1.0 - smoothstep(r * 0.70, r * 1.04, sqrt(max(0.0, dot(v, v) - t * t)))) * smoothstep(under * r * 0.45, under * r * 0.95 + 0.001, t));
    }
    return k;
}
/** The holes in a crown (foliage.ts cuts them into its shadow at the same places), wide ones only, swaying a little with the leaves. */
float leaks(vec2 q, float fine) {
    q += vec2(sin(uTime * 0.7 + q.y * 0.6), cos(uTime * 0.55 + q.x * 0.5)) * 0.10;
    return smoothstep(0.50, 0.74, noise2(q * 1.05 + 3.0) * (1.0 - fine) + noise2(q * 2.1 + 3.0) * (0.25 + 0.75 * fine) * 0.8);
}
void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    if (uAir <= 0.0) { gl_FragColor = vec4(c, 1.0); return; }
    vec3 ray = uAhead + uRight * (vUv.x * 2.0 - 1.0) + uUp * (vUv.y * 2.0 - 1.0); float z = metres(vUv), stretch = length(ray), far = z * stretch;
    bool sky = z > uRange.y * 0.985; vec3 at = uEye + ray * z, way = ray / stretch;
    float toward = max(0.0, dot(way, uSun)), light = dot(c, vec3(0.30, 0.59, 0.11));
    if (!sky) {
        // More between light and shade, by brightness alone, so that no colour grows louder: a little less of each, cool in the shade and warm in the light.
        vec3 rich = c * clamp(pow(max(light, 0.002) / 0.34, 0.26), 0.55, 1.18);
        // Strong greens, the grass in the sun above all, lose a little more than the rest.
        float top = max(rich.r, max(rich.g, rich.b)) + 0.0001, green = smoothstep(0.02, 0.22, (rich.g - rich.r) / top) * smoothstep(0.55, 0.90, 1.0 - min(rich.r, min(rich.g, rich.b)) / top);
        rich = mix(vec3(dot(rich, vec3(0.30, 0.59, 0.11))), rich, 0.96 - 0.12 * green) * mix(vec3(0.90, 1.00, 1.14), vec3(1.05, 1.00, 0.95), smoothstep(0.05, 0.42, light));
        c = mix(c, rich, uAir * (1.0 - 0.5 * smoothstep(60.0, 320.0, far)));
        // The shadows of clouds. What lies in the shade already darkens less.
        float k = clouded(at) * uAir * mix(0.45, 1.0, smoothstep(0.03, 0.22, light));
        c *= mix(vec3(1.0), vec3(0.36, 0.51, 0.66), k * mix(1.0, 0.72, smoothstep(80.0, 320.0, far)));
        // Flecks of sun under the crowns.
        float under = shaded(at, 0.0) * smoothstep(1.6, 0.2, at.y);
        if (under > 0.0) c = mix(c, c * vec3(3.1, 2.25, 1.55), leaks(along(at), 0.7) * under * uAir * 0.75 * (1.0 - smoothstep(0.10, 0.30, light)));
    }
    // Shafts: the light that hangs in the air between the lens and the place, where it has come through a crown. Only low, under the crowns, where the air is damp.
    const float STEPS = 22.0; float sum = 0.0, end = min(far, 52.0), start = 2.5;
    if (end > start) {
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        for (float i = 0.0; i < STEPS; i += 1.0) {
            vec3 p = uEye + way * mix(start, end, (i + jitter) / STEPS); float s = shaded(p, 1.0);
            if (s > 0.0) { vec2 q = along(p); sum += s * smoothstep(0.52, 0.70, noise2(q * 0.52 + vec2(3.0 + 0.05 * uTime, 8.0))) * smoothstep(-0.2, 0.8, p.y) * (1.0 - smoothstep(3.5, 6.5, p.y)); }
        }
        sum *= (end - start) / STEPS;
    }
    c += vec3(1.00, 0.93, 0.70) * (1.0 - exp(-sum * 0.11)) * uAir * (0.40 - 0.24 * toward * toward) * (1.0 - smoothstep(0.10, 0.21, way.y));
    // Toward the sun the haze is bright and warm, more so the more of it lies before a thing.
    if (sky) c += vec3(0.30, 0.33, 0.26) * pow(toward, 4.0) * uAir;
    else c = mix(c, vec3(0.98, 0.92, 0.70), pow(toward, 4.0) * 0.36 * (1.0 - exp(-far / 55.0)) * uAir);
    gl_FragColor = vec4(c, 1.0);
}`,
    depthTest: false, depthWrite: false,
});

/** Once a picture, before it is drawn. `day` 0 leaves the picture as it is, 1 is all of the above. */
export function updateAtmosphere(camera, day) {
    const u = veil.uniforms, t = breeze.uTime.value;
    u.uAir.value = day;
    u.uTime.value = t;
    u.uDrift.value.set(CLOUDS[0] - GOES[0] * t, CLOUDS[1] - GOES[1] * t);
    camera.updateMatrixWorld(true);
    const high = Math.tan(camera.fov * Math.PI / 360), e = camera.matrixWorld.elements;
    view.uEye.value.set(e[12], e[13], e[14]);
    view.uRight.value.set(e[0], e[1], e[2]).multiplyScalar(high * camera.aspect);
    view.uUp.value.set(e[4], e[5], e[6]).multiplyScalar(high);
    view.uAhead.value.set(-e[8], -e[9], -e[10]);
    view.uRange.value.set(camera.near, camera.far);
}
