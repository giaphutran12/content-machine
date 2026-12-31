import { BufferAttribute, BufferGeometry, DoubleSide, InstancedBufferAttribute, InstancedMesh, MathUtils, Mesh, PlaneGeometry, Raycaster, ShaderMaterial, Vector3 } from "three";
import { scene } from "../clay.js";
import { air } from "./air.js";
import { MOUNTAINS_STAND } from "./distance.js";
import { breeze } from "./grass.js";
import { NOISE, drawn, wave } from "./wave.js";

/**
 * Small life far off: a thin waterfall in the cleft of the great mesa ahead, whose line follows the wall of the real mesa (found with rays),
 * and a few birds that wheel over the valley.
 */
const uTime = breeze.uTime, uShown = { value: 0 };

/** The mesa ahead stands at 13.5 degrees; where two of its blocks meet the water comes over the edge. */
const WHERE = 11.7 * Math.PI / 180, WIDE = 2.3;
const water = [];
let tried = false;
/** Rows of the water from the edge down: how far out it falls and how high. */
function fall() {
    const cliff = scene.getObjectByName("Far country"), rows = [];
    if (cliff === undefined || cliff === null) { return rows; }
    const ray = new Raycaster(), from = new Vector3(), out = new Vector3(Math.sin(WHERE), 0, -Math.cos(WHERE));
    let reach = 999;
    for (let y = 84; y > 4; y -= 2) {
        ray.set(from.set(0, y, 0), out);
        const hits = ray.intersectObject(cliff, false);
        if (hits.length === 0) { continue; }
        // Water that has left the wall never falls back to it.
        reach = Math.min(reach, hits[0].distance - 0.9 - Math.min(2.5, rows.length * 0.10));
        rows.push([reach, y]);
    }
    return rows;
}
function flowing() {
    tried = true;
    const rows = fall();
    if (rows.length < 6) { return; }
    const position = [], look = [], index = [], sx = Math.sin(WHERE), cx = Math.cos(WHERE), top = rows[0][1];
    rows.forEach((row, i) => {
        // Narrow at the edge, wider the longer it has fallen.
        const r = row[0], y = row[1], wide = WIDE * (0.55 + 0.75 * Math.min(1, (top - y) / 50));
        for (const side of [-1, 1]) { position.push(sx * r + cx * wide * side, y, -cx * r + sx * wide * side); look.push(side, top - y); }
        if (i > 0) { const k = i * 2; index.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3)); g.setAttribute("aLook", new BufferAttribute(new Float32Array(look), 2)); g.setIndex(index);
    const sheet = new Mesh(g, new ShaderMaterial({
        uniforms: { uTime, uShown, uMist: air.uMist }, transparent: true, depthWrite: false, side: DoubleSide,
        vertexShader: `
attribute vec2 aLook;
varying vec2 vLook;
varying float vHigh;
void main() { vLook = aLook; vHigh = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
${NOISE}
uniform float uTime;
uniform float uShown;
uniform vec3 uMist;
varying vec2 vLook;
varying float vHigh;
void main() {
    // It falls faster the longer it falls; strands that part and join, and puffs of spray that sink with them.
    float run = sqrt(vLook.y + 1.0) * 3.4 - uTime * 2.1;
    float strand = noise2(vec2(vLook.x * 3.2 + 4.0, run * 0.55)) * 0.6 + noise2(vec2(vLook.x * 7.0, run * 1.1 + 9.0)) * 0.4;
    float rim = 1.0 - smoothstep(0.45, 1.0, abs(vLook.x + (noise2(vec2(run * 0.8, 2.0)) - 0.5) * 0.35));
    float body = rim * smoothstep(0.18, 0.55, strand + 0.25 * rim) * smoothstep(0.0, 1.5, vLook.y);
    vec3 c = mix(vec3(0.40, 0.66, 0.84), vec3(0.93, 0.98, 1.0), smoothstep(0.30, 0.75, strand));
    // Toward the foot it goes up in the mist that lies there.
    float foot = exp(-max(0.0, vHigh - 9.0) / 11.0); c = mix(c, uMist, foot);
    gl_FragColor = vec4(c, body * 0.88 * (1.0 - 0.75 * foot) * uShown);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
    }));
    sheet.name = "Waterfall"; sheet.frustumCulled = false; sheet.renderOrder = 2; scene.add(sheet); water.push(sheet);
}

const MANY = 7;
/** Where each flies from the middle of the flock, in metres, and its own number. */
const PLACES = [[0, 0, 0, 0.13], [-2.4, -0.9, 3.6, 0.52], [-3.0, 0.9, -4.4, 0.84], [-5.9, -1.9, 7.4, 0.31], [-6.4, 0.6, -8.6, 0.67], [-9.8, -0.4, 13.0, 0.95], [-15.0, 2.0, -1.0, 0.42]];
const uAt = { value: new Vector3() }, uGo = { value: new Vector3(1, 0, 0) };
const wing = new PlaneGeometry(2, 1, 14, 2), own = new Float32Array(MANY * 4);
PLACES.forEach((p, i) => { own.set(p, i * 4); });
wing.setAttribute("aBird", new InstancedBufferAttribute(own, 4));
const birds = new InstancedMesh(wing, new ShaderMaterial({
    uniforms: { uTime, uShown, uAt, uGo }, transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: `
attribute vec4 aBird;
uniform float uTime;
uniform vec3 uAt;
uniform vec3 uGo;
varying float vTip;
void main() {
    // x runs along the wings, y from the hind to the front edge. They beat for a while and then glide.
    float far = abs(position.x), s = aBird.w * 43.0, beat = smoothstep(-0.25, 0.35, sin(uTime * 0.8 + s)), phase = uTime * (8.0 + 2.0 * aBird.w) + s;
    float chord = 0.20 * pow(max(0.0, 1.0 - far), 0.55) + 0.13 * exp(-far * far * 160.0), sweep = -0.20 * smoothstep(0.35, 1.0, far) + 0.05 * smoothstep(0.0, 0.35, far);
    float lift = (0.22 + beat * 0.55 * sin(phase)) * far - (0.18 + beat * 0.30 * sin(phase - 0.9)) * far * far;
    vec3 on = normalize(uGo), across = normalize(cross(on, vec3(0.0, 1.0, 0.0)));
    float body = 1.0 + 1.2 * exp(-far * far * 400.0);
    vec3 p = across * position.x * 0.98 + on * (position.y * chord * body + sweep) + vec3(0.0, lift, 0.0);
    vec3 spot = uAt + on * aBird.x + across * aBird.z + vec3(sin(uTime * 0.5 + s) * 0.5, aBird.y + sin(uTime * 0.7 + s * 2.0) * 0.45 - beat * 0.05 * sin(phase), cos(uTime * 0.4 + s) * 0.5);
    vTip = far;
    gl_Position = projectionMatrix * viewMatrix * vec4(spot + p * (1.45 + 0.3 * aBird.w), 1.0);
}`,
    fragmentShader: `
uniform float uShown;
varying float vTip;
void main() {
    // Slate, already a little blue with distance; the tips are darker.
    gl_FragColor = vec4(mix(vec3(0.115, 0.190, 0.290), vec3(0.050, 0.095, 0.170), smoothstep(0.55, 0.95, vTip)), uShown * 0.9);
    if (gl_FragColor.a < 0.004) discard;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
}), MANY);
birds.name = "Birds"; birds.frustumCulled = false; birds.renderOrder = 3; birds.visible = false; scene.add(birds);

/** The flock flies a wide round over the valley ahead: its middle, how far across, and how fast in radians a second. */
const ROUND = { x: -8, z: -96, r: 46, high: 27, pace: 0.10 };
export function updateFalls() {
    // The water breaks out once its mountain stands, and the birds come with it.
    uShown.value = MathUtils.smoothstep(wave.uWave.value, MOUNTAINS_STAND + 0.2, MOUNTAINS_STAND + 1.7);
    if (!tried) { flowing(); }
    const a = uTime.value * ROUND.pace + 1.2, there = uShown.value > 0 || drawn();
    uAt.value.set(ROUND.x + Math.cos(a) * ROUND.r, ROUND.high + 3 * Math.sin(a * 1.7), ROUND.z + Math.sin(a) * ROUND.r * 0.6);
    uGo.value.set(-Math.sin(a), 0, Math.cos(a) * 0.6);
    for (const w of water) { w.visible = there; }
    birds.visible = there;
}
