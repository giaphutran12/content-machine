import { Color, MathUtils, Vector3 } from "three";
import { Dice, Foliage } from "./foliage.js";
import { landHeight, pathX } from "./land.js";
import { ROCKS, TREES } from "./plan.js";
import { wood } from "./wood.js";

/** Low bushes and a few tall shrubs: at the feet of trees and rocks, and thick round the rim, so the clearing has a natural edge. */
const TAU = Math.PI * 2;
const TINTS = [new Color().setRGB(0.118, 0.290, 0.038), new Color().setRGB(0.085, 0.350, 0.050), new Color().setRGB(0.052, 0.320, 0.105)];

/* ---------- bare soil, by the same rule that painted cover.png in tools/make_field.py ---------- */
function speck(x, y) {
    let k = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
    k = Math.imul(k ^ (k >>> 13), 1274126177) >>> 0;
    return ((k ^ (k >>> 16)) & 0xffff) / 65535;
}
function blur(x, y) {
    const i = Math.floor(x), j = Math.floor(y), f = MathUtils.smoothstep(x - i, 0, 1), g = MathUtils.smoothstep(y - j, 0, 1);
    return MathUtils.lerp(MathUtils.lerp(speck(i, j), speck(i + 1, j), f), MathUtils.lerp(speck(i, j + 1), speck(i + 1, j + 1), f), g);
}
/** Metres into the bare soil; negative on turf. It leaves out the wide stage in the middle, where neither bushes nor rocks are placed anyway. */
export function soilAt(x, z) {
    const trail = 1.30 + 0.40 * Math.sin(z * 0.23) - Math.abs(x - pathX(z)), clearing = 4.7 - Math.hypot((x - 0.4) * 0.86, z + 1.2);
    const side = x > 0 ? 1.15 - Math.abs(z + 2.0 - 3.2 * Math.sin(x * 0.085)) : -9;
    return Math.max(trail, clearing, side, (blur(x * 0.115 + 31, z * 0.115 + 17) - 0.735) * 15 - 9 * MathUtils.smoothstep(Math.hypot(x, z), 24, 34));
}

const bushes = new Foliage();
const dice = new Dice(90210);
const placed = [];

/** `tall` 0 is a low dome, 1 a tall shrub of several stems. Returns false where nothing may stand. */
function bush(x, z, r, tint, tall) {
    if (Math.hypot(x, z) < 11 || soilAt(x, z) > -r * 0.75 - 0.35) { return false; }
    if (TREES.some((t) => Math.hypot(t.x - x, t.z - z) < 0.45 + r * 0.55) || placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < (p[2] + r) * 0.62)) { return false; }
    if (ROCKS.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + r * 0.35)) { return false; }
    placed.push([x, z, r]);
    const y = landHeight(x, z), masses = [];
    if (tall) {
        // A few stems from one foot, each with its own tuft, the middle one tallest.
        const high = r * dice.range(1.9, 2.5), turn = dice.range(0, TAU), many = 4;
        masses.push({ x: dice.range(-0.12, 0.12) * r, y: high * 0.68, z: dice.range(-0.12, 0.12) * r, r: r * 0.46, h: high * 0.27 });
        for (let i = 0; i < many; i++) {
            const a = turn + (i + dice.range(-0.3, 0.3)) / many * TAU, t = dice.range(0.26, 0.54), out = r * dice.range(0.40, 0.62);
            masses.push({ x: Math.cos(a) * out, y: high * t, z: Math.sin(a) * out, r: r * dice.range(0.36, 0.48), h: high * dice.range(0.15, 0.21) });
        }
        wood.root.set(x, y, z);
        wood.leaves = [];
        for (const m of masses) { wood.limb(new Vector3(m.x * 0.12, -0.2, m.z * 0.12), new Vector3(m.x * 0.4, m.y * 0.3, m.z * 0.4), new Vector3(m.x * 0.8, m.y * 0.6, m.z * 0.8), new Vector3(m.x, m.y, m.z), 3, 0.034 * high, 0.010 * high, 5, 0, 0.7, 0.3, 0.8, dice); }
    } else {
        const h = r * dice.range(0.72, 0.95), turn = dice.range(0, TAU), many = r > 0.62 ? 4 : 3;
        masses.push({ x: 0, y: h * 0.50, z: 0, r: r * 0.74, h: h * 0.62 });
        for (let i = 0; i < many; i++) {
            const a = turn + (i + dice.range(-0.25, 0.25)) / many * TAU, k = dice.range(0.40, 0.58);
            masses.push({ x: Math.cos(a) * r * 0.60, y: h * dice.range(0.26, 0.46), z: Math.sin(a) * r * 0.60, r: r * k, h: h * k * 0.95 });
        }
    }
    const paint = TINTS[tint].clone().multiplyScalar(dice.range(0.90, 1.12)), grow = dice.range(0.02, 0.22);
    bushes.add({ x, y, z, clear: r * (tall ? 1.1 : 0.95), masses, middle: new Vector3(0, tall ? masses[0].y * 0.5 : -0.1, 0), tint: paint, spray: tall ? 0.60 : 0.36 + r * 0.34, count: Math.round((tall ? 135 : 95) * (0.55 + r * 0.6)), wake: (up) => grow + up * 0.12, dice, floor: 0.02 });
    return true;
}

// At the feet of the trees and in the lee of the rocks.
for (const t of TREES) {
    const from = dice.range(0, TAU), hue = Math.floor(dice.next() * 3);
    for (let i = 0; i < 5; i++) { const a = from + i * 0.62 + dice.range(-0.2, 0.2), far = t.size * dice.range(1.0, 2.3); bush(t.x + Math.cos(a) * far, t.z + Math.sin(a) * far, dice.range(0.42, 0.82), (hue + (dice.next() < 0.3 ? 1 : 0)) % 3, false); }
}
for (const k of ROCKS) {
    const from = dice.range(0, TAU), hue = Math.floor(dice.next() * 3);
    for (let i = 0; i < 4; i++) { const a = from + i * 0.75 + dice.range(-0.2, 0.2), r = dice.range(0.40, 0.72), far = k.r + r * dice.range(0.45, 0.9); bush(k.x + Math.cos(a) * far, k.z + Math.sin(a) * far, r, (hue + i % 2) % 3, false); }
}
// Round the rim in drifts of one hue, two or three deep, with gaps where the grass runs through.
for (let i = 0; i < 300; i++) {
    const a = i * 2.39996, drift = blur(Math.cos(a) * 3.1 + 20, Math.sin(a) * 3.1 + 20), far = dice.range(23.4, 30.5) + (drift < 0.4 ? 1.5 : 0);
    if (dice.next() > 0.25 + drift * 1.05) { continue; }
    const hue = Math.floor(blur(Math.cos(a) * 5.0 + 50, Math.sin(a) * 5.0 + 9) * 2.99), tall = far > 25.6 && dice.next() < 0.16;
    bush(Math.cos(a) * far, Math.sin(a) * far, tall ? dice.range(0.62, 0.95) : dice.range(0.55, 1.15) + (far > 26 ? 0.25 : 0), dice.next() < 0.22 ? Math.floor(dice.next() * 3) : hue, tall);
}
bushes.build("Bushes", true);

export function updateBushes() { bushes.thin(); }
