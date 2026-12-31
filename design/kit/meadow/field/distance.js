import { BufferAttribute, BufferGeometry, DoubleSide, FrontSide, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import { scene } from "../clay.js";
import { settings } from "../settings.js";
import { AIR, air } from "./air.js";
import { breeze } from "./grass.js";
import { landHeight } from "./land.js";
import { NOISE, wave } from "./wave.js";

/**
 * What stands beyond the rolling ground: three ranges of far hills, sheer mesas with trees along their tops, and the mist they
 * stand in. It is all real geometry between 235 and 360 m out, so it slides against the sky as you walk.
 *
 * Azimuth 0 is straight ahead (-Z) and 90 to the right (+X), in degrees.
 */
const RAD = Math.PI / 180;
/**
 * The far country rises in order of distance, so that the opening reads as a reveal running out to the horizon: the slopes near by
 * come up behind the wave (`land.ts`), then each range after the one in front of it, and the mountains last of all.
 */
const RISES = 2.75;
/** Seconds one of them takes to rise. Quick, and most of it at once: anything slower looks like scenery on a lift. */
const RISING = 0.65;
/** How long after the first range each of the others and the mountains set out. */
const RANGE_GAP = 0.13;
const MOUNTAINS_WAIT = 0.55;
/** By now the mountains look as if they stand. The clouds wait for this. */
export const MOUNTAINS_STAND = RISES + MOUNTAINS_WAIT + RISING * 0.8;
/** When a spot of a range sets out. The woods on it go by the same clock, so they ride up with their hill. */
function lateOf(range, az) { return RANGES.indexOf(range) * RANGE_GAP + round(az, 13, 40) * 0.10; }

function hash(x, y) { const n = Math.imul(x * 374761393 + y * 668265263, 1274126177); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; }
/** A better stirred one, for scattering things: neighbours have nothing in common. */
function stir(x, y) { let n = Math.imul(x * 374761393 + y * 668265263, 1274126177); n = Math.imul(n ^ (n >>> 13), 1103515245); n = Math.imul(n ^ (n >>> 16), 1274126177); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; }
function smooth(x, y) {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
    return (hash(i, j) * (1 - s) + hash(i + 1, j) * s) * (1 - t) + (hash(i, j + 1) * (1 - s) + hash(i + 1, j + 1) * s) * t;
}
/** Smooth noise round the horizon: `n` waves in a full turn, with no seam. */
function round(az, n, row) {
    const x = ((az / 360 % 1) + 1) % 1 * n, i = Math.floor(x), u = x - i, s = u * u * (3 - 2 * u);
    return hash(i % n, row) * (1 - s) + hash((i + 1) % n, row) * s;
}

const position = [], normal = [], look = [], index = [];
/** look: kind (0 turf, 1 rock), seed, seconds late to rise, metres to rise. */
function vertex(x, y, z, nx, ny, nz, kind, seed, late, sunk) {
    position.push(x, y, z); normal.push(nx, ny, nz); look.push(kind, seed, late, sunk);
}

/** Three ranges. Each has its own meander, so nearer ones overlap the farther ones differently in every direction. */
                                                                                 
const RANGES = [{ r: 262, low: 14, high: 40, deep: 26, row: 1 }, { r: 306, low: 18, high: 60, deep: 28, row: 5 }, { r: 344, low: 20, high: 84, deep: 24, row: 9 }];
function crest(range, az) {
    const big = round(az, 9, range.row), mid = round(az, 23, range.row + 1), fine = round(az, 61, range.row + 2), tiny = round(az, 131, range.row + 3);
    const t = Math.min(1, Math.max(0, big * 1.25 - 0.14)) * 0.62 + mid * 0.26 + fine * 0.09 + tiny * 0.03;
    // A gap straight ahead, where the path's valley opens on the far country.
    const off = Math.abs(((az + 2 + 540) % 360) - 180), gap = Math.min(1, Math.max(0, (off - 3) / 13));
    return (range.low + (range.high - range.low) * t) * (0.34 + 0.66 * gap * gap * (3 - 2 * gap));
}
/** Steps down a range: -1 is the foot toward us with a skirt hanging below it, 0 the crest, above 0 the far side. */
const ROWS = [-1.1, -1.0, -0.72, -0.46, -0.24, -0.08, 0, 0.12, 0.4];
/** How far out and how high the range lies at a step. Spurs and gullies run down from the crest. */
function slope(range, az, t) {
    // The skirt closes the view under the foot, where the land ends low.
    if (t < -1) { return { r: slope(range, az, -1).r, y: -36 }; }
    const spur = (round(az + t * 3, 47, range.row + 6) - 0.5) * 2, down = Math.abs(t), bend = (round(az, 17, range.row + 4) - 0.5) * 16;
    const rough = t === -1 || t >= 0 ? 0 : (smooth(az * 0.9 + range.row * 31, t * 4 + 50) - 0.5) * 7 * Math.sin(Math.PI * down);
    return { r: range.r + bend + t * range.deep * (1 + 0.35 * spur * Math.sin(Math.PI * Math.min(1, down))), y: -8 + (crest(range, az) + 8) * (t < 0 ? Math.pow(1 - down, 1.35) : 1 - down) + rough };
}
function ranges() {
    const around = 288, rows = ROWS;
    for (const range of RANGES) {
        const first = position.length / 3, h = [], xs = [], zs = [];
        for (let i = 0; i < around; i++) {
            const az = i / around * 360;
            for (const t of rows) { const at = slope(range, az, t); xs.push(Math.sin(az * RAD) * at.r); zs.push(-Math.cos(az * RAD) * at.r); h.push(at.y); }
        }
        const n = rows.length;
        for (let i = 0; i < around; i++) {
            for (let k = 0; k < n; k++) {
                const at = (q, w) => ((q + around) % around) * n + Math.min(n - 1, Math.max(0, w));
                const a = at(i - 1, k), b = at(i + 1, k), c = at(i, k - 1), d = at(i, k + 1), e = at(i, k);
                const ux = xs[b] - xs[a], uy = h[b] - h[a], uz = zs[b] - zs[a], vx = xs[c] - xs[d], vy = h[c] - h[d], vz = zs[c] - zs[d];
                let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
                const l = Math.hypot(nx, ny, nz) * (ny < 0 ? -1 : 1);
                nx /= l; ny /= l; nz /= l;
                vertex(xs[e], h[e], zs[e], nx, ny, nz, 0, range.row, lateOf(range, i / around * 360), h[e] + 14);
                if (k + 1 < n) { const p = first + e, q = first + at(i + 1, k); index.push(p, q, p + 1, q, q + 1, p + 1); }
            }
        }
    }
}

/** Height of the highest range over a spot. */
function groundAt(az, r) {
    let y = -8;
    for (const range of RANGES) { const t = (r - range.r) / range.deep; if (t > -1 && t < 0.4) { y = Math.max(y, slope(range, az, t).y); } }
    return y;
}
/** A block of a mesa: `az` and `r` place it, `w` and `d` are half its breadth across and along the view. */
                                                                        
                                                                                                        
const trees = [];
/** Sheer walls broken into tall flat faces, a lip that leans out and a cap of turf. */
function block(b, seed, late, sunk) {
    // A small block that the hills would bury up to its shoulders is left out.
    for (const near of [-1, 0, 1]) { if (b.h < groundAt(b.az, b.r + near * b.d) + Math.max(12, b.w * 1.3)) { return; } }
    // So is one that would only show its tip over a nearer range.
    for (const range of RANGES) {
        for (const side of [-1, 0, 1]) { if (range.r < b.r && (b.h - 3) / b.r < (crest(range, b.az + side * b.w / b.r / RAD) - 3) / range.r + 0.04) { return; } }
    }
    const sides = 13, levels = [0, 0.20, 0.42, 0.63, 0.82, 0.945, 1], lean = [1.16, 1.07, 1.00, 0.955, 0.965, 1.03, 1.0];
    const cx = Math.sin(b.az * RAD) * b.r, cz = -Math.cos(b.az * RAD) * b.r, ax = Math.cos(b.az * RAD), az = Math.sin(b.az * RAD);
    const px = [], py = [], pz = [];
    const turn = hash(seed, 3) * 6.283;
    for (let k = 0; k < levels.length; k++) {
        const rx = [], ry = [], rz = [];
        for (let i = 0; i < sides; i++) {
            // Buttresses stand out and clefts cut in, each running most of the way up the wall.
            const a = (i + (hash(i, seed) - 0.5) * 0.7) / sides * Math.PI * 2 + turn, cleft = (hash(i, seed + 7) - 0.5) * 0.34, wander = (hash(i * 7 + k, seed + 11) - 0.5) * 0.09;
            const s = lean[k] * (1 + cleft * (k < 5 ? 1 : 0.75) + wander), u = Math.cos(a) * b.w * s, v = Math.sin(a) * b.d * s;
            rx.push(cx + ax * u - az * v); rz.push(cz + az * u + ax * v);
            ry.push(-10 + (b.h + 10) * levels[k] + (k === 0 || k > 4 ? 0 : (hash(i * 5 + k, seed + 17) - 0.5) * b.h * 0.10) + (k > 4 ? (hash(i, seed + 23) - 0.5) * b.h * 0.055 : 0));
        }
        px.push(rx); py.push(ry); pz.push(rz);
    }
    // Where the ground meets the wall, and a few trees along that line on the side toward us.
    const foot = [];
    for (let i = 0; i < sides; i++) {
        const x = px[1][i], z = pz[1][i], r = Math.hypot(x, z), y = groundAt(Math.atan2(x, -z) / RAD, r);
        foot.push(y);
        if (r < b.r && hash(i, seed + 53) > 0.35) { trees.push({ x: x * (1 - 3 / r), y: y - 0.8, z: z * (1 - 3 / r), size: 4.5 + 4 * hash(i, seed + 59), seed: hash(i, seed + 61), late, sunk }); }
    }
    const rock = (i) => 10 + foot[i];
    const face = (x0, y0, z0, x1, y1, z1, x2, y2, z2, k0, k1, k2, id) => {
        const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0, vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.max(1e-6, Math.hypot(nx, ny, nz)), first = position.length / 3;
        vertex(x0, y0, z0, nx / l, ny / l, nz / l, k0, id, late, sunk); vertex(x1, y1, z1, nx / l, ny / l, nz / l, k1, id, late, sunk); vertex(x2, y2, z2, nx / l, ny / l, nz / l, k2, id, late, sunk);
        index.push(first, first + 1, first + 2);
    };
    for (let k = 0; k + 1 < levels.length; k++) {
        for (let i = 0; i < sides; i++) {
            const n = (i + 1) % sides, id = seed + i * 0.37;
            // Turning the cut from face to face keeps the wall from looking like a lathe turned it.
            if (hash(i + k * 3, seed + 29) > 0.5) {
                face(px[k][i], py[k][i], pz[k][i], px[k + 1][i], py[k + 1][i], pz[k + 1][i], px[k][n], py[k][n], pz[k][n], rock(i), rock(i), rock(n), id);
                face(px[k][n], py[k][n], pz[k][n], px[k + 1][i], py[k + 1][i], pz[k + 1][i], px[k + 1][n], py[k + 1][n], pz[k + 1][n], rock(n), rock(i), rock(n), id);
            } else {
                face(px[k][i], py[k][i], pz[k][i], px[k + 1][i], py[k + 1][i], pz[k + 1][i], px[k + 1][n], py[k + 1][n], pz[k + 1][n], rock(i), rock(i), rock(n), id);
                face(px[k][i], py[k][i], pz[k][i], px[k + 1][n], py[k + 1][n], pz[k + 1][n], px[k][n], py[k][n], pz[k][n], rock(i), rock(n), rock(n), id);
            }
        }
    }
    const top = levels.length - 1, peak = b.h + 1.4;
    for (let i = 0; i < sides; i++) {
        const n = (i + 1) % sides;
        face(px[top][i], py[top][i], pz[top][i], cx, peak, cz, px[top][n], py[top][n], pz[top][n], 0, 0, 0, seed);
        // Trees gather in small stands along the edge.
        if (hash(i, seed + 31) > 0.42) {
            for (let j = 0; j < 2; j++) {
                const t = hash(i * 3 + j, seed + 37), inn = 0.10 + 0.35 * hash(i * 3 + j, seed + 41), x = px[top][i] + (px[top][n] - px[top][i]) * t, z = pz[top][i] + (pz[top][n] - pz[top][i]) * t, y = py[top][i] + (py[top][n] - py[top][i]) * t;
                trees.push({ x: x + (cx - x) * inn, y: y + (peak - y) * inn - 0.4, z: z + (cz - z) * inn, size: 3.4 + 4.2 * hash(i * 3 + j, seed + 43), seed: hash(i * 3 + j, seed + 47), late, sunk });
            }
        }
    }
}
/**
 * One mesa: a wall of three great blocks of uneven height, shoulders stepping down on one side, a lone pillar on the other and
 * a few fallen blocks at the foot. `side` 1 steps down to the right.
 */
function mesa(az, r, wide, high, seed, side) {
    const late = MOUNTAINS_WAIT + 0.08 * hash(seed, 2), sunk = high + 24, step = wide / r / RAD * side;
    const put = (across, near, w, d, h, id) => { block({ az: az + step * across, r: r - wide * near, w: wide * w, d: wide * d, h: high * h }, seed + id, late, sunk); };
    put(-0.42, 0, 0.56, 0.50, 1.0, 0);
    put(0.16, 0.10, 0.46, 0.46, 0.90 + 0.05 * hash(seed, 5), 1);
    put(0.68, 0.02, 0.42, 0.44, 0.76 + 0.08 * hash(seed, 6), 2);
    put(1.14, 0.30, 0.30, 0.32, 0.55, 3);
    put(1.52, 0.42, 0.22, 0.24, 0.33, 4);
    put(-1.16, 0.16, 0.15, 0.17, 0.72 + 0.14 * hash(seed, 7), 5);
    put(-1.42, 0.30, 0.18, 0.20, 0.36, 6);
    put(-0.10, 0.62, 0.20, 0.18, 0.28, 7);
}
ranges();
// Ahead: the grand one stands right of the path, a pale pair far down the valley, another to the left behind the cloud's foot.
mesa(13.5, 292, 36, 74, 100, 1);
mesa(-4.5, 352, 20, 38, 110, -1);
mesa(-41, 318, 32, 66, 120, 1);
mesa(47, 326, 26, 50, 130, -1);
// To the right.
mesa(81, 296, 32, 60, 140, 1);
mesa(108, 340, 44, 74, 150, -1);
// Behind, a gate over the path.
mesa(164, 304, 30, 66, 160, -1);
mesa(196, 341, 32, 74, 170, 1);
// To the left, under the sun.
mesa(-84, 300, 34, 66, 180, -1);
mesa(-112, 346, 28, 48, 190, 1);
mesa(-141, 322, 32, 58, 200, 1);

/** Small woods on the nearer two ranges, thick in the middle and thinning out. */
for (let i = 0; i < 44; i++) {
    const range = RANGES[stir(i, 67) > 0.4 ? 0 : 1], middle = (i + stir(i, 61) * 0.9) / 44 * 360, row = 3 + Math.floor(stir(i, 71) * 3), n = 4 + Math.floor(stir(i, 73) * 9);
    for (let j = 0; j < n; j++) {
        const f = stir(i * 16 + j, 79) - stir(i * 16 + j, 83), az = middle + f * 5.5, k = stir(i * 16 + j, 89), a = slope(range, az, ROWS[row]), b = slope(range, az, ROWS[row + 1]), out = a.r + (b.r - a.r) * k;
        trees.push({ x: Math.sin(az * RAD) * out, y: a.y + (b.y - a.y) * k - 0.6, z: -Math.cos(az * RAD) * out, size: (4.2 + 4.4 * stir(i * 16 + j, 97)) * (1.1 - 0.4 * Math.abs(f)), seed: stir(i * 16 + j, 101), late: lateOf(range, az), sunk: crest(range, az) + 14 });
    }
}

const uniforms = { uTime: breeze.uTime, uWave: wave.uWave, uSun: air.uSun, uSunTint: air.uSunTint, uShade: air.uShade, uHaze: air.uHaze, uMist: air.uMist };
/** Noise along the horizon. The angle jumps where the circle closes, behind the starting place; there it fades into the same noise counted on past the jump. */
const AROUND = `
float around(float az, float fine, float drift, float other) {
    float n = noise2(vec2(az * fine + drift, other)), k = smoothstep(2.4, 3.0, abs(az));
    return k > 0.0 ? mix(n, noise2(vec2((az < 0.0 ? az + 6.2831853 : az) * fine + drift, other)), k) : n;
}
`;
/** The far air: blue with distance, and bright mist lying round every foot, its surface slowly rolling. */
const FAR = AROUND + `
uniform vec3 uMist;
uniform float uTime;
vec3 farAir(vec3 c, vec3 world, float born) {
    vec3 ray = world - cameraPosition; float d = length(ray), toward = pow(max(0.0, dot(ray / d, uSun)), 5.0);
    vec3 blue = vec3(0.150, 0.440, 0.670) + vec3(0.30, 0.22, 0.10) * toward;
    c = mix(c, blue, mix(0.34, 0.80, smoothstep(235.0, 365.0, d)) + 0.10 * toward);
    float az = atan(ray.x, -ray.z), roll = around(az, 9.0, uTime * 0.020, d * 0.03) * 0.65 + around(az, 26.0, -uTime * 0.035, d * 0.05 + world.y * 0.10) * 0.35;
    float deep = exp(-max(0.0, world.y - 4.0 - 14.0 * roll) / 15.0);
    c = mix(c, uMist + vec3(0.30, 0.22, 0.10) * toward, clamp(deep * mix(0.92, 1.0, smoothstep(250.0, 340.0, d)), 0.0, 1.0));
    return mix(uMist, c, born);
}
`;
const RISE = `
uniform float uWave;
/** 0 before the spot starts to rise, 1 when it stands. */
float risen(float late) { float t = clamp((uWave - ${RISES.toFixed(2)} - late) / ${RISING.toFixed(2)}, 0.0, 1.0); return 1.0 - (1.0 - t) * (1.0 - t) * (1.0 - t); }
`;

const g = new BufferGeometry();
g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
g.setAttribute("aLook", new BufferAttribute(new Float32Array(look), 4));
g.setIndex(index);
const far = new Mesh(g, new ShaderMaterial({
    uniforms, side: FrontSide,
    vertexShader: `
attribute vec4 aLook;
${RISE}
varying vec3 vWorld;
varying vec3 vUp;
varying vec2 vKind;
varying float vBorn;
varying float vHigh;
void main() {
    float up = risen(aLook.z); vBorn = up; vKind = aLook.xy; vUp = normal; vHigh = position.y;
    vWorld = position - vec3(0.0, (1.0 - up) * aLook.w, 0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`,
    fragmentShader: `
${NOISE}
${AIR}
${FAR}
varying vec3 vWorld;
varying vec3 vUp;
varying vec2 vKind;
varying float vBorn;
varying float vHigh;
void main() {
    vec3 n = normalize(vUp), c; float sun = dot(n, uSun);
    if (vKind.x > 0.5) {
        // Rock: long downward strokes of a dry brush over each flat face.
        float along = dot(vWorld.xz, normalize(vec2(-n.z, n.x) + 0.0001)), stroke = noise2(vec2(along * 0.55 + vKind.y * 9.0, vHigh * 0.045)), dry = noise2(vec2(along * 1.7 + vKind.y * 5.0, vHigh * 0.11));
        float light = smoothstep(-0.05, 0.42, sun + (stroke - 0.5) * 0.30 + (dry - 0.5) * 0.16);
        c = sunlit(mix(vec3(0.300, 0.360, 0.420), vec3(0.560, 0.590, 0.580), stroke * 0.6 + dry * 0.4), light);
        // Neighbouring faces differ in the shade too, by the light of the open sky to one side.
        c *= mix(0.92 + 0.42 * dot(n, vec3(0.535, 0.0, 0.845)) + 0.12 * n.y, 1.0, light * 0.7);
    } else {
        // Turf with darker woods in the folds.
        float r = length(vWorld.xz), a = atan(vWorld.x, -vWorld.z), wood = smoothstep(0.50, 0.58, around(a, r * 0.030, 0.0, vHigh * 0.11 + r) * 0.55 + around(a, r * 0.10, 0.0, vHigh * 0.24 + 5.0) * 0.30 + around(a, r * 0.42, 0.0, vHigh * 0.6) * 0.15);
        c = sunlit(mix(vec3(0.360, 0.600, 0.110), vec3(0.120, 0.360, 0.120), wood), smoothstep(-0.10, 0.62, sun));
    }
    // Mist gathers where a wall stands on the ground. Rock carries the height of that line, plus ten, in vKind.x.
    if (vKind.x > 0.5) c = mix(c, uMist, exp(-max(0.0, vHigh - vKind.x + 10.0) / 8.0) * 0.80);
    gl_FragColor = vec4(farAir(c, vWorld, vBorn), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
}));
far.name = "Far country";
far.frustumCulled = false;
scene.add(far);

/** The trees out there are flat cards that turn to the view: a few overlapping dabs for the crown, lit from the upper left like the rest. */
// Every other tree comes first, so that drawing half of them thins every wood alike.
const order = trees.filter((_, i) => i % 2 === 0).concat(trees.filter((_, i) => i % 2 === 1));
const card = new PlaneGeometry(1, 1);
card.translate(0, 0.5, 0);
const spots = new Float32Array(trees.length * 4), ways = new Float32Array(trees.length * 4);
order.forEach((t, i) => { spots.set([t.x, t.y, t.z, t.size], i * 4); ways.set([t.seed, t.late, t.sunk, 0], i * 4); });
card.setAttribute("aSpot", new InstancedBufferAttribute(spots, 4));
card.setAttribute("aWay", new InstancedBufferAttribute(ways, 4));
const woods = new InstancedMesh(card, new ShaderMaterial({
    uniforms, side: DoubleSide, alphaToCoverage: true,
    vertexShader: `
attribute vec4 aSpot;
attribute vec4 aWay;
${RISE}
varying vec2 vUv;
varying vec3 vWorld;
varying vec4 vWay;
varying float vBorn;
void main() {
    float up = risen(aWay.y); vBorn = up; vWay = aWay; vUv = vec2(position.x, position.y);
    vec2 to = normalize(cameraPosition.xz - aSpot.xz); vec3 foot = aSpot.xyz - vec3(0.0, (1.0 - up) * aWay.z, 0.0);
    vWorld = foot + (vec3(to.y, 0.0, -to.x) * position.x * (aWay.x > 0.72 ? 0.62 : 1.05) + vec3(0.0, position.y, 0.0)) * aSpot.w;
    gl_Position = up <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`,
    fragmentShader: `
${NOISE}
${AIR}
${FAR}
varying vec2 vUv;
varying vec3 vWorld;
varying vec4 vWay;
varying float vBorn;
void main() {
    float s = vWay.x * 57.0, d = 9.0, light = 0.0; vec2 p = vUv;
    if (vWay.x > 0.72) {
        // A fir: a narrow cone with drooping tiers.
        float tier = fract(p.y * 4.5 + 0.2); d = abs(p.x) - (1.0 - p.y) * (0.30 + 0.20 * (1.0 - tier)); d = max(d, 0.08 - p.y);
        light = clamp(0.5 - p.x * 1.6 + (tier - 0.5) * 0.5, 0.0, 1.0);
    } else {
        for (int i = 0; i < 6; i++) {
            // One broad head with smaller ones round it, over a short trunk.
            float k = float(i), a = k * 1.7 + s, b = hash1(vec2(k, s + 3.0)), out1 = i == 0 ? 0.0 : 0.17 + 0.08 * b;
            vec2 o = vec2(cos(a) * out1 * 1.15, 0.55 + sin(a) * out1), q = p - o; float r = i == 0 ? 0.27 : 0.15 + 0.07 * hash1(vec2(s + k, 5.0)), e = length(q) - r;
            if (e < d) { d = e; light = clamp(0.52 + dot(q / r, vec2(-0.42, 0.60)), 0.0, 1.0); }
        }
    }
    d += (noise2(p * 17.0 + s) - 0.5) * 0.10;
    d = min(d, max(abs(p.x) - 0.035, p.y - 0.4));
    float a = clamp(0.5 - d / max(fwidth(d), 0.001), 0.0, 1.0);
    if (a < 0.2) discard;
    vec3 c = sunlit(mix(vec3(0.100, 0.320, 0.130), vec3(0.260, 0.540, 0.140), light), smoothstep(0.25, 0.75, light));
    gl_FragColor = vec4(farAir(c, vWorld, vBorn), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
}), trees.length);
const still = new Matrix4();
for (let i = 0; i < trees.length; i++) { woods.setMatrixAt(i, still); }
woods.name = "Far trees";
woods.frustumCulled = false;
scene.add(woods);

/** Banks of low mist: curtains standing between the ranges and in the dips of the rolling ground, clear at the top and at the ground. */
function mist() {
    const at = [], soft = [], tri = [];
    const curtain = (r, from, to, steps, low, tall, power, closed) => {
        const first = at.length / 3, rows = [0, 0.3, 0.62, 1];
        for (let i = 0; i <= steps; i++) {
            const f = i / steps, az = from + (to - from) * f, x = Math.sin(az * RAD) * r, z = -Math.cos(az * RAD) * r, ground = r < 232 ? landHeight(x, z) : low;
            const ends = closed ? 1 : Math.sin(Math.PI * f);
            rows.forEach((t, k) => { at.push(x, ground - 0.5 + t * tall, z); soft.push([0, 1, 0.62, 0][k] * power * ends, t); });
            if (i < steps) { for (let k = 0; k < 3; k++) { const a = first + i * 4 + k; tri.push(a, a + 1, a + 4, a + 4, a + 1, a + 5); } }
        }
    };
    curtain(326, 0, 360, 96, 2, 44, 0.75, true);
    curtain(284, 0, 360, 96, 0, 36, 0.70, true);
    curtain(236, 0, 360, 96, -2, 30, 0.80, true);
    // In the valley of the path, ahead and behind, and in the dips to the sides.
    curtain(176, -16, 14, 16, 0, 12, 0.55, false);
    curtain(128, -11, 12, 14, 0, 8, 0.45, false);
    curtain(170, 164, 197, 16, 0, 12, 0.5, false);
    curtain(150, 60, 104, 18, 0, 9, 0.45, false);
    curtain(150, -112, -66, 18, 0, 9, 0.45, false);
    const m = new BufferGeometry();
    m.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
    m.setAttribute("aSoft", new BufferAttribute(new Float32Array(soft), 2));
    m.setIndex(tri);
    return new Mesh(m, new ShaderMaterial({
        uniforms, transparent: true, depthWrite: false, side: DoubleSide,
        vertexShader: `
attribute vec2 aSoft;
varying vec3 vWorld;
varying vec2 vSoft;
void main() { vWorld = position; vSoft = aSoft; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
uniform float uWave;
uniform float uTime;
uniform vec3 uMist;
uniform vec3 uSun;
${NOISE}
${AROUND}
varying vec3 vWorld;
varying vec2 vSoft;
void main() {
    float r = length(vWorld.xz), a = atan(vWorld.x, -vWorld.z);
    // Two sheets of noise sliding past each other, drawn out sideways, eat into the top of the bank.
    float puff = around(a, r * 0.018, uTime * 0.045, vWorld.y * 0.075 + r) * 0.6 + around(a, r * 0.052, -uTime * 0.07, vWorld.y * 0.16 - r) * 0.4;
    float thick = vSoft.x * smoothstep(vSoft.y * 0.85 - 0.15, vSoft.y * 0.85 + 0.30, puff) * smoothstep(${RISES.toFixed(2)}, ${(RISES + 1.5).toFixed(2)}, uWave);
    if (thick < 0.004) discard;
    float toward = pow(max(0.0, dot(normalize(vWorld - cameraPosition), uSun)), 5.0);
    gl_FragColor = vec4(uMist * 1.04 + vec3(0.30, 0.22, 0.10) * toward, thick);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
    }));
}
const banks = mist();
banks.name = "Mist";
banks.frustumCulled = false;
banks.renderOrder = -8;
scene.add(banks);

export function updateDistance() {
    const seen = wave.uWave.value > RISES - 0.05;
    far.visible = seen; woods.visible = seen; banks.visible = seen;
    woods.count = settings.rich ? trees.length : trees.length >> 1;
}
