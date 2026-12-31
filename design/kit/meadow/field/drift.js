import { DoubleSide, InstancedBufferAttribute, InstancedMesh, NormalBlending, PlaneGeometry, ShaderMaterial } from "three";
import { scene } from "../clay.js";
import { settings } from "../settings.js";
import { AIR } from "./air.js";
import { life } from "./butterflies.js";
import { breeze } from "./grass.js";
import { LAND } from "./land.js";
import { NOISE, WAKE } from "./wave.js";

/**
 * What the breeze carries: a few leaves and petals tumbling by, dandelion seeds, and pollen that glints in the sun. They live in a box that slides
 * along ahead of the camera, as the grass does: whatever blows out of one side comes in at the other, and shrinks to nothing before the edge.
 */
const LEAF = 0, SPRIG = 1, PETAL = 2, SEED = 3, POLLEN = 4;
const SPAN = 24, TALL = 6.4;

const paint = new ShaderMaterial({
    uniforms: { ...breeze, ...life }, transparent: true, depthWrite: false, side: DoubleSide, blending: NormalBlending, premultipliedAlpha: true,
    vertexShader: `
attribute vec4 aSpot; // place in the box, 0 to 1; seed
attribute vec2 aWhat; // kind, size
uniform float uTime;
uniform vec3 uMid;
uniform vec3 uSun;
${NOISE}
${WAKE}
${LAND}
varying vec2 vUv;
varying vec3 vWorld;
varying float vKind;
varying float vLit;
varying float vShow;
varying vec3 vTint;
vec3 turn(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
void main() {
    float kind = aWhat.x, seed = aSpot.w, s = seed * 6.2832, own = fract(seed * 7.31), t = uTime;
    vKind = kind; vUv = vec2(position.x + 0.5, 0.5 - position.y); vWorld = vec3(0.0); vLit = 1.0; vShow = 0.0;
    vTint = own < 0.4 ? vec3(1.0) : own < 0.7 ? vec3(1.0, 0.95, 0.80) : vec3(1.0, 0.90, 0.52);
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    bool pollen = kind > 3.5, seedling = kind > 2.5 && !pollen;
    // Each rides the wind at its own pace, curling as it goes.
    float pace = pollen ? 0.22 + 0.20 * own : seedling ? 0.55 + 0.35 * own : 1.05 + 0.75 * own, fall = pollen ? 0.0 : seedling ? -0.05 : 0.13 + 0.10 * own;
    float curl = t * (pollen ? 0.5 + 0.5 * own : 1.1 + 0.8 * own) + s, wide = pollen ? 0.30 : seedling ? 0.16 : 0.30;
    vec3 p = aSpot.xyz * vec3(${SPAN.toFixed(1)}, ${TALL.toFixed(1)}, ${SPAN.toFixed(1)}) + vec3(0.93, 0.0, 0.37) * (pace * t + 0.5 * sin(t * 0.43 + s)) + vec3(-0.37 * cos(curl), 0.0, 0.93 * cos(curl)) * wide;
    vec2 mid = cameraPosition.xz + (uMid.xz - cameraPosition.xz) * 0.72;
    vec2 in1 = fract((p.xz - mid) / ${SPAN.toFixed(1)} + 0.5) - 0.5; p.xz = mid + in1 * ${SPAN.toFixed(1)};
    float up = fract((p.y - fall * t) / ${TALL.toFixed(1)});
    float rim = smoothstep(0.5, 0.40, max(abs(in1.x), abs(in1.y))) * smoothstep(0.0, 0.10, up) * smoothstep(1.0, 0.86, up);
    // Pollen and seeds keep low, over the grass.
    p.y = landHeight(p.xz) + 0.30 + (pollen ? up * 0.42 : seedling ? up * 0.60 : up) * ${TALL.toFixed(1)} + sin(curl) * wide * 0.8;
    float away = distance(cameraPosition, p), show = rim * smoothstep(0.9, 2.4, away) * smoothstep(0.5, 1.7, wakeAge(p.xz) - own);
    if (show < 0.01) return;
    vShow = show;
    vec3 q;
    if (pollen) {
        // It catches the sun as it turns: mostly faint, now and then a bright wink.
        float wink = pow(0.5 + 0.5 * sin(t * (1.3 + 1.6 * own) + s * 5.0), 6.0), toward = pow(max(0.0, dot(normalize(p - cameraPosition), uSun)), 2.0);
        vLit = (0.26 + 1.15 * wink) * (0.75 + 1.1 * toward); vShow = show;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), over = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        q = (right * position.x + over * position.y) * aWhat.y * (0.7 + 0.8 * wink) * (1.0 + 0.05 * away);
    } else if (seedling) {
        vec3 to = normalize(vec3(cameraPosition.x - p.x, 0.0, cameraPosition.z - p.z)), side = vec3(to.z, 0.0, -to.x);
        vec3 tall = normalize(vec3(0.0, 1.0, 0.0) + side * 0.30 * sin(t * 0.9 + s) + vec3(0.93, 0.0, 0.37) * 0.22);
        q = (normalize(cross(tall, to)) * position.x + tall * (position.y - 0.2)) * aWhat.y * show;
    } else {
        // The blade spins about its length while the length itself wheels and dips.
        float yaw = t * (0.5 + 0.5 * own) * (seed > 0.5 ? 1.0 : -1.0) + s * 3.0, dip = 0.55 * sin(t * 1.3 + s * 2.0);
        vec3 along = vec3(cos(yaw) * cos(dip), sin(dip), sin(yaw) * cos(dip)), n = turn(normalize(cross(along, vec3(-sin(yaw), 0.0, cos(yaw)))), along, t * (1.4 + 1.5 * own) + s), across = cross(along, n);
        float hollow = kind > 1.5 ? 0.55 : 0.30;
        q = (across * position.x + along * position.y + n * (hollow * position.y * position.y + abs(position.x) * 0.45 * hollow)) * aWhat.y * show;
        float sun = dot(n, uSun), eye = dot(n, cameraPosition - p);
        vLit = 0.72 + 0.34 * clamp(sun * sign(eye), -0.5, 1.0);
    }
    vWorld = p + q;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`,
    fragmentShader: `
${AIR}
uniform sampler2D uLife;
varying vec2 vUv;
varying vec3 vWorld;
varying float vKind;
varying float vLit;
varying float vShow;
varying vec3 vTint;
void main() {
    if (vKind > 3.5) {
        vec2 p = vUv * 2.0 - 1.0, q = clamp(1.0 - abs(p), 0.0, 1.0); float d = length(p);
        float star = (pow(q.x, 16.0) * pow(q.y, 2.0) + pow(q.y, 16.0) * pow(q.x, 2.0)) * clamp(vLit - 0.4, 0.0, 1.0), dot1 = pow(max(0.0, 1.0 - d * 1.9), 2.0);
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.70) * (star * 0.9 + dot1 * 1.1) * vLit * vShow, 0.0);
    } else {
        vec4 c = texture2D(uLife, vec2((floor(vKind + 0.5) + clamp(vUv.x, 0.004, 0.996)) * 0.25, (2.0 + clamp(vUv.y, 0.004, 0.996)) * 0.25));
        // White, cream and pale yellow petals.
        if (abs(vKind - 2.0) < 0.5) { c.rgb *= vTint; }
        float a = vKind > 2.5 ? c.a * 0.9 * smoothstep(0.0, 0.5, vShow) : smoothstep(0.25, 0.75, c.a);
        if (a < 0.02) discard;
        // Leaves are lit from within when the sun is behind them.
        float through = pow(max(0.0, dot(normalize(vWorld - cameraPosition), uSun)), 2.0);
        vec3 lit = inHaze(sunlit(c.rgb * (vKind > 1.5 ? 1.15 : 1.0), clamp(vLit, 0.0, 1.0)) + c.rgb * through * 0.6, vWorld);
        gl_FragColor = vec4(lit * a, a);
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
});

/** How many of each, and the smallest and largest size in metres. Interleaved, so drawing half leaves some of each. */
const LOAD = [[LEAF, 12, 0.12, 0.18], [SPRIG, 9, 0.11, 0.16], [PETAL, 16, 0.065, 0.095], [SEED, 9, 0.12, 0.17], [POLLEN, 84, 0.030, 0.055]];
const spots = [];
for (const [kind, count, small, large] of LOAD) {
    for (let i = 0; i < count; i++) { spots.push([(i + Math.random()) / count, Math.random(), Math.random(), Math.random(), kind, small + (large - small) * Math.random(), (i + 0.5) / count]); }
}
spots.sort((a, b) => a[6] - b[6]);
// Even halves: every other one first.
const order = [...spots.filter((_, i) => i % 2 === 0), ...spots.filter((_, i) => i % 2 === 1)], MANY = order.length;
const quad = new PlaneGeometry(1, 1, 2, 3);
quad.setAttribute("aSpot", new InstancedBufferAttribute(new Float32Array(order.map((s) => s.slice(0, 4)).flat()), 4));
quad.setAttribute("aWhat", new InstancedBufferAttribute(new Float32Array(order.map((s) => s.slice(4, 6)).flat()), 2));
const drift = new InstancedMesh(quad, paint, MANY);
drift.name = "Drift";
drift.frustumCulled = false;
drift.renderOrder = 5;
scene.add(drift);

export function updateDrift() { drift.count = settings.rich ? MANY : MANY >> 1; }
