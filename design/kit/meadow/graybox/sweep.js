import { BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedBufferAttribute, InstancedMesh, MathUtils, NoBlending, NormalBlending, PlaneGeometry, ShaderMaterial, Vector3 } from "three";
import { scene } from "../clay.js";
import { AIR, air } from "../field/air.js";
import { NOISE, WAKE, wave } from "../field/wave.js";
import { GLOW, GOLD, LEMON, SPRING, WARM, flare, headOf, now, ribbon, spark, spread, STAR } from "../fx/magic.js";
import { CRUMBLE } from "./arena.js";
import { BLOCKS, HALF, START } from "./layout.js";

/**
 * What flies on the wave: the graybox's own squares, which peel off and turn into petals, leaves and butterflies; a surf of
 * sparkles along the front; and ribbons of light that wheel out ahead of it. All but the ribbons live on the GPU.
 */
const clock = { value: 0 };

/* ---------- squares of the graybox ---------- */
const SQUARES = 3000;
const WINGS = 90;
const sheet = new BufferGeometry();
sheet.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 0, -1, 0, 1, -1, 0, -1, 1, 0, 0, 1, 0, 1, 1, 0]), 3));
sheet.setIndex([0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4]);
const at = new Float32Array(SQUARES * 4); // middle of the square, seed
const cell = new Float32Array(SQUARES * 4); // its cell on the face, which way the face looks (0 up, 1 along x, 2 along z), and what it becomes
{
    const half = (v) => Math.floor(v * 2);
    const put = (i, x, y, z, face) => {
        const u = face === 1 ? half(z) : half(x), v = face === 0 ? half(z) : half(y);
        at[i * 4] = face === 1 ? x : (u + 0.5) / 2; at[i * 4 + 1] = face === 0 ? y : (v + 0.5) / 2; at[i * 4 + 2] = face === 0 ? (v + 0.5) / 2 : face === 1 ? (u + 0.5) / 2 : z;
        at[i * 4 + 3] = Math.random();
        cell[i * 4] = u; cell[i * 4 + 1] = v; cell[i * 4 + 2] = face;
        // 0 petal, 1 leaf, 2 butterfly
        cell[i * 4 + 3] = i < WINGS ? 2 : Math.random() < 0.42 ? 1 : 0;
    };
    const solid = BLOCKS.filter((b) => b.h < 3);
    for (let i = 0; i < SQUARES; i++) {
        const pick = Math.random();
        if (i < SQUARES * 0.62) {
            const a = Math.random() * Math.PI * 2, r = i < WINGS ? 4 + 11 * Math.sqrt(Math.random()) : 0.6 + 31 * Math.pow(Math.random(), 0.72);
            put(i, MathUtils.clamp(START.x + Math.cos(a) * r, -HALF, HALF), 0, MathUtils.clamp(START.z + Math.sin(a) * r, -HALF, HALF), 0);
        } else if (i < SQUARES * 0.86) {
            const along = spread(-HALF, HALF), y = Math.random() * 4.5;
            if (pick < 0.5) { put(i, along, y, -HALF, 2); } else { put(i, pick < 0.75 ? -HALF : HALF, y, along, 1); }
        } else {
            const b = solid[Math.floor(Math.random() * solid.length) % solid.length];
            if (pick < 0.5) { put(i, b.x + spread(-0.5, 0.5) * b.w, b.h, b.z + spread(-0.5, 0.5) * b.d, 0); }
            else { put(i, b.x + spread(-0.5, 0.5) * b.w, Math.random() * b.h, b.z + b.d / 2, 2); }
        }
    }
}
sheet.setAttribute("aAt", new InstancedBufferAttribute(at, 4));
sheet.setAttribute("aCell", new InstancedBufferAttribute(cell, 4));
const squarePaint = new ShaderMaterial({
    uniforms: { uWave: wave.uWave, uFrom: wave.uFrom, uSun: air.uSun, uSunTint: air.uSunTint, uShade: air.uShade, uHaze: air.uHaze },
    vertexShader: `
attribute vec4 aAt;
attribute vec4 aCell;
${NOISE}
${WAKE}
${CRUMBLE}
varying vec2 vP;
varying float vT;
varying float vAge;
varying float vSeed;
varying float vKind;
varying float vLit;
varying vec3 vWorld;
vec3 about(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
void main() {
    float seed = aAt.w, kind = aCell.w, age = letGo(aAt.xyz, aCell.xy), life = kind > 1.5 ? 4.6 + seed * 2.0 : 1.7 + seed * 1.9;
    vP = position.xy; vSeed = seed; vKind = kind; vT = 0.0; vAge = age; vLit = 1.0; vWorld = vec3(0.0);
    if (uWave < 0.0 || uWave > 60.0 || age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float t = age / life; vT = t;
    vec3 n = aCell.z < 0.5 ? vec3(0.0, 1.0, 0.0) : aCell.z < 1.5 ? vec3(-sign(aAt.x), 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
    vec3 u = aCell.z < 0.5 ? vec3(1.0, 0.0, 0.0) : aCell.z < 1.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), v = aCell.z < 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
    vec2 out1 = aAt.xz - uFrom.xz; float far = max(length(out1), 0.4); out1 /= far; vec2 round1 = vec2(-out1.y, out1.x);
    // Peel up slowly, then the wind takes hold and carries them round and away.
    float caught = age * age / (0.5 + age), a1 = seed * 41.0, a2 = seed * 97.0;
    vec3 p = aAt.xyz + n * 0.02;
    p.y += caught * (0.9 + 1.5 * fract(seed * 7.7)) + 0.16 * sin(age * 3.1 + a1) * min(1.0, age);
    p.xz += (out1 * (0.7 + 1.0 * fract(seed * 3.1)) + round1 * (1.3 + 1.2 * fract(seed * 5.3))) * caught;
    p += vec3(sin(age * 2.3 + a1), 0.0, cos(age * 2.0 + a2)) * 0.28 * min(1.0, age);
    float size = 0.25 * mix(1.0, 0.36 + 0.18 * fract(seed * 11.0), smoothstep(0.0, 0.55, age)) * (1.0 - smoothstep(0.80, 1.0, t));
    vec3 q;
    if (kind > 1.5) {
        // The square folds along its middle and flies off on the fold.
        float ready = smoothstep(0.15, 0.7, age), beat = sin(age * 23.0 + a1) * 0.75 + 0.45, fold = beat * ready;
        float head = atan(out1.y, out1.x) + 1.1 + sin(age * 1.3 + a2) * 0.9;
        vec3 way = vec3(cos(head), 0.18, sin(head)), side = normalize(cross(way, vec3(0.0, 1.0, 0.0))), top = cross(side, way);
        vec3 wing = side * position.x * cos(fold) + top * abs(position.x) * sin(fold);
        q = mix(u * position.x + v * position.y, wing + way * position.y, ready);
        p.y += -0.10 * cos(age * 23.0 + a1) * ready + ready * 0.5;
        size *= 0.72; vLit = 0.75 + 0.25 * cos(fold);
    } else {
        vec3 axis = normalize(vec3(sin(a1), 0.35, cos(a2))); float spin = age * age / (0.35 + age) * (3.0 + 4.5 * fract(seed * 13.0));
        q = about(u * position.x + v * position.y, axis, spin);
        vLit = 0.62 + 0.38 * abs(about(n, axis, spin).y);
    }
    size *= smoothstep(0.9, 3.4, distance(cameraPosition, p));
    vWorld = p + q * size;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`,
    fragmentShader: `
${AIR}
varying vec2 vP;
varying float vT;
varying float vAge;
varying float vSeed;
varying float vKind;
varying float vLit;
varying vec3 vWorld;
void main() {
    float turn = smoothstep(0.10, 0.60, vAge), pick = fract(vSeed * 17.3), y = vP.y, x = abs(vP.x), rim;
    vec3 c;
    if (vKind > 1.5) {
        // Fore wing above, hind wing below.
        float fore = 0.98 - length(vec2((x - 0.52) * 1.45, (y - 0.36) * 1.15 - x * 0.28)) * 1.55, hind = 0.62 - length(vec2(x - 0.36, y + 0.46)) * 1.35;
        rim = max(fore, hind) * 0.5;
        c = pick < 0.4 ? vec3(0.12, 0.52, 0.95) : pick < 0.7 ? vec3(1.00, 0.52, 0.08) : vec3(0.98, 0.92, 0.72);
        c = mix(vec3(0.05, 0.04, 0.06), c, smoothstep(0.03, 0.13, rim));
        c = mix(c, vec3(1.0), 0.45 * smoothstep(0.24, 0.40, rim));
    } else {
        float h = clamp(y * 0.5 + 0.5, 0.001, 0.999), wide = vKind > 0.5 ? 0.62 * sin(3.1416 * pow(h, 0.8)) : 0.86 * pow(max(0.0, sin(3.1416 * pow(h, 1.5))), 0.7);
        rim = wide - x;
        c = vKind > 0.5 ? mix(vec3(0.16, 0.50, 0.05), vec3(0.50, 0.80, 0.12), pick) : pick < 0.5 ? vec3(0.80, 1.0, 0.34) : pick < 0.8 ? vec3(1.0, 0.95, 0.86) : vec3(1.0, 0.82, 0.38);
        c *= 0.82 + 0.25 * h;
    }
    // A square at first; its corners burn away to the new outline.
    float square = 1.0 - max(x, abs(y)), edge = mix(square, min(square, rim), turn);
    if (edge < 0.0) discard;
    vec3 stone = vec3(0.17, 0.175, 0.17);
    c = mix(stone, sunlit(c, 0.55 + 0.45 * vLit) * vLit, smoothstep(0.12, 0.55, vAge));
    float heat = exp(-vAge * 2.6);
    c += vec3(1.25, 1.00, 0.40) * (smoothstep(0.16, 0.0, edge) * 1.1 + 0.35) * heat;
    gl_FragColor = vec4(inHaze(c, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
    side: DoubleSide, blending: NoBlending,
});
const squares = new InstancedMesh(sheet, squarePaint, SQUARES);
squares.name = "Squares";
squares.frustumCulled = false;
scene.add(squares);

/* ---------- the surf of sparkles ---------- */
const SPARKLES = 6500;
const quad = new PlaneGeometry(1, 1);
const seedling = new Float32Array(SPARKLES * 4); // offset xz from the start, height, seed
for (let i = 0; i < SPARKLES; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.4 + 36 * Math.pow(Math.random(), 0.68);
    seedling[i * 4] = Math.cos(a) * r; seedling[i * 4 + 1] = Math.sin(a) * r;
    seedling[i * 4 + 2] = r > 20 ? Math.random() * 4.4 : 0.05 + 0.5 * Math.random() * Math.random();
    seedling[i * 4 + 3] = Math.random();
}
quad.setAttribute("aSeed", new InstancedBufferAttribute(seedling, 4));
const sparkPaint = new ShaderMaterial({
    uniforms: { uWave: wave.uWave, uFrom: wave.uFrom, uTime: clock },
    vertexShader: `
attribute vec4 aSeed;
uniform float uTime;
${NOISE}
${WAKE}
varying vec2 vP;
varying vec3 vTint;
varying float vStar;
varying float vPower;
void main() {
    float seed = aSeed.w; vec2 home = uFrom.xz + aSeed.xy;
    float age = wakeAge(home) + 0.12 - fract(seed * 9.1) * 0.55, life = 0.75 + 1.5 * fract(seed * 5.7);
    vP = position.xy * 2.0; vTint = vec3(0.0); vStar = 0.0; vPower = 0.0;
    if (uWave < 0.0 || uWave > 60.0 || age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float t = age / life, kind = fract(seed * 23.7);
    vec2 out1 = aSeed.xy / max(length(aSeed.xy), 0.4), round1 = vec2(-out1.y, out1.x);
    float a = seed * 60.0 + age * 2.6, up = (0.5 + 1.9 * fract(seed * 3.3)) * age * (1.0 - 0.28 * t);
    vec3 p = vec3(home.x, aSeed.z + up, home.y);
    p.xz += (out1 * 0.9 + round1 * 1.5) * age * (0.4 + 0.8 * fract(seed * 13.9)) + vec2(cos(a), sin(a)) * 0.16 * min(1.0, age * 2.0);
    vStar = step(0.42, kind);
    vTint = kind < 0.30 ? vec3(0.72, 1.20, 0.10) : kind < 0.75 ? vec3(1.30, 0.98, 0.42) : kind < 0.90 ? vec3(1.15, 1.15, 1.05) : vec3(0.34, 1.05, 0.08);
    float twinkle = 0.5 + 0.5 * sin(uTime * (11.0 + 9.0 * fract(seed * 7.3)) + seed * 50.0);
    vPower = smoothstep(0.0, 0.10, t) * (1.0 - smoothstep(0.45, 1.0, t)) * mix(0.75, 0.25 + 0.95 * twinkle * twinkle, vStar);
    float size = mix(0.13, 0.30, vStar) * (0.55 + 0.9 * fract(seed * 31.0)) * (1.0 - 0.5 * t);
    vec4 v = viewMatrix * vec4(p, 1.0);
    // Never a flare the size of the screen in front of the lens.
    size *= smoothstep(0.7, 2.4, -v.z);
    v.xy += position.xy * size;
    gl_Position = projectionMatrix * v;
}`,
    fragmentShader: `
varying vec2 vP;
varying vec3 vTint;
varying float vStar;
varying float vPower;
void main() {
    float d = length(vP); if (d > 1.0) discard;
    vec2 q = abs(vP);
    float star = pow(max(0.0, 1.0 - q.x), 10.0) * pow(max(0.0, 1.0 - q.y), 1.7) + pow(max(0.0, 1.0 - q.y), 10.0) * pow(max(0.0, 1.0 - q.x), 1.7);
    float halo = pow(max(0.0, 1.0 - d), 3.0) * 0.7, core = pow(max(0.0, 1.0 - d * 2.8), 2.0);
    vec3 c = vTint * (vStar > 0.5 ? star * 2.4 + halo * 0.45 : halo * 1.2) + vec3(1.0) * core * 1.6;
    // A trace of cover keeps the light readable against bright grass and sky.
    gl_FragColor = vec4(c * vPower, clamp((star * vStar + core + halo * 0.5) * vPower, 0.0, 0.85));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: false, blending: NormalBlending, premultipliedAlpha: true,
});
const sparkles = new InstancedMesh(quad, sparkPaint, SPARKLES);
sparkles.name = "Sparkles";
sparkles.frustumCulled = false;
sparkles.renderOrder = 21;
scene.add(sparkles);

/* ---------- ribbons of light ---------- */
                                               
const ribbons = [];
const head = new Vector3();

/** The wave sets off from a spot on the ground. */
export function launchSweep(from) {
    ribbons.length = 0;
    for (let i = 0; i < 11; i++) {
        const a = i / 11 * Math.PI * 2 + 0.5, far = spread(9, 17), turn = 1.15 + spread(0, 0.5), high = spread(0.5, 2.6);
        const on = (r, angle, y) => new Vector3(from.x + Math.cos(angle) * r, y, from.z + Math.sin(angle) * r);
        const flight = { a: on(0.35, a, from.y + 0.15), b: on(far * 0.25, a + turn * 0.25, from.y + 0.25), c: on(far * 0.62, a + turn * 0.7, from.y + high * 0.6), d: on(far, a + turn * 1.25, from.y + high), birth: now() + 0.05 + (i % 4) * 0.09, time: 1.15 + far * 0.055 };
        const color = i % 3 === 0 ? LEMON : i % 3 === 1 ? WARM : SPRING;
        ribbon(flight, spread(0.16, 0.30), color, 0.9);
        ribbons.push({ flight, color });
    }
}

export function updateSweep(dt) {
    clock.value += dt;
    const on = wave.uWave.value < 12;
    squares.visible = on;
    sparkles.visible = on;
    for (let i = ribbons.length - 1; i >= 0; i--) {
        const r = ribbons[i], t = headOf(r.flight, head);
        if (t <= 0) { continue; }
        if (t >= 1) { ribbons.splice(i, 1); continue; }
        flare(head, 0.8, r.color, 0.75);
        spark(STAR, head, spread(-0.5, 0.5), spread(-0.1, 0.8), spread(-0.5, 0.5), spread(0.6, 1.3), spread(0.10, 0.22), Math.random() < 0.6 ? GOLD : r.color, -0.8, 1.2);
        spark(GLOW, head, spread(-0.3, 0.3), spread(0, 0.4), spread(-0.3, 0.3), spread(0.4, 0.9), 0.13, r.color, 0, 2);
    }
}
