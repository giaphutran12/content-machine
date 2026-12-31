import { Color, MathUtils, Vector3 } from "three";
import { Dice, Foliage } from "./foliage.js";
import { landHeight, pathX } from "./land.js";
import { GIRTH, TREES } from "./plan.js";
import { Wood, wood } from "./wood.js";

/**
 * The trees: eight round the clearing and loose groves on the hills. Most are green and broad; conifers, birches and trees
 * in autumn gold stand among them in small groups. Each has a trunk that forks into limbs, one to every mass of its crown.
 * When the wave has passed its foot the wood climbs out of the ground, then the masses swell from the lowest to the highest and the leaves burst open.
 */
const TAU = Math.PI * 2;

/** Masses of the crowns at size 1, in metres: x, y, z, half width, half height. The first is the heart. None hangs below 3 m. */
const CROWNS = [
    // Broad and round, twice as wide as its trunk is tall.
    [[0.1, 5.7, 0.0, 2.0, 1.55], [2.35, 4.85, 0.35, 1.55, 1.08], [1.0, 4.70, 2.15, 1.50, 1.00], [-1.45, 4.95, 1.85, 1.45, 1.10], [-2.50, 4.75, -0.35, 1.55, 1.02], [-0.95, 5.00, -2.20, 1.45, 1.10], [1.45, 4.80, -1.90, 1.50, 1.05],
        [1.20, 6.55, 0.95, 1.35, 1.10], [-1.25, 6.60, 0.55, 1.40, 1.15], [0.15, 6.50, -1.30, 1.35, 1.05], [0.05, 7.35, 0.05, 1.30, 0.95]],
    // Taller, in two storeys, with a lobe of its own out to one side.
    [[-0.3, 6.1, 0.1, 1.90, 1.70], [1.75, 5.35, 0.75, 1.50, 1.10], [0.25, 5.10, 1.95, 1.45, 1.05], [-1.95, 5.30, 1.00, 1.45, 1.10], [-1.70, 5.05, -1.35, 1.45, 1.00], [0.75, 5.25, -1.80, 1.50, 1.10],
        [3.15, 4.55, -0.45, 1.25, 0.86], [0.75, 7.15, 0.70, 1.35, 1.10], [-1.15, 7.30, -0.20, 1.35, 1.10], [0.20, 7.25, -1.00, 1.25, 1.00], [-0.15, 8.10, 0.15, 1.15, 0.85]],
    // Leaning, swept over to one side like a cloud.
    [[0.8, 5.5, 0.1, 1.85, 1.45], [2.70, 5.25, 0.55, 1.50, 1.10], [3.90, 4.75, -0.35, 1.15, 0.85], [1.55, 4.80, 2.00, 1.40, 1.00], [-0.75, 4.80, 1.55, 1.40, 0.95], [-1.85, 5.05, -0.25, 1.35, 1.00], [0.05, 4.85, -1.95, 1.45, 1.00], [2.20, 5.05, -1.65, 1.35, 1.00],
        [1.75, 6.50, 0.45, 1.40, 1.10], [-0.15, 6.45, 0.25, 1.40, 1.10], [0.95, 6.45, -1.05, 1.25, 0.95], [0.75, 7.20, 0.05, 1.10, 0.80]],
    // Upright like an egg, half as wide as it is high.
    [[0.0, 5.15, 0.0, 1.55, 1.90], [1.00, 4.05, 0.25, 1.10, 0.90], [-0.20, 4.10, 1.05, 1.10, 0.88], [-1.02, 3.95, -0.15, 1.12, 0.90], [0.15, 4.15, -1.02, 1.08, 0.88],
        [0.72, 5.45, 0.75, 1.10, 1.00], [-0.78, 5.60, 0.62, 1.08, 1.02], [-0.62, 5.40, -0.80, 1.10, 1.00], [0.80, 5.65, -0.62, 1.08, 1.02], [0.35, 6.75, 0.42, 0.92, 0.95], [-0.45, 6.90, -0.05, 0.92, 0.95], [0.28, 6.70, -0.48, 0.90, 0.95], [0.02, 7.85, 0.0, 0.66, 0.90]],
    // Conifer: filled in below.
    [],
    // Birch: small tufts with air between them, up a slim leader.
    [[0.05, 6.25, 0.0, 0.92, 1.35], [1.00, 4.70, 0.35, 0.86, 0.62], [-0.80, 5.05, 0.70, 0.88, 0.66], [0.10, 5.25, -1.00, 0.86, 0.66], [-1.20, 4.10, -0.35, 0.62, 0.44], [-0.80, 6.20, -0.50, 0.82, 0.70], [0.80, 6.45, 0.25, 0.80, 0.72], [-0.10, 7.10, 0.60, 0.78, 0.72], [0.05, 8.20, 0.0, 0.64, 0.88]],
];
const CONIFER = 4, TIERS = 7;
// Boughs in tiers round a straight stem, each tier narrower than the one below and drooping at the rim.
for (let i = 0; i < TIERS; i++) { const t = i / (TIERS - 1); CROWNS[CONIFER].push([0, 3.55 + 5.75 * Math.pow(t, 0.94), 0, MathUtils.lerp(1.08, 0.24, t), MathUtils.lerp(0.48, 0.78, t)]); }
for (let i = 0; i < TIERS - 1; i++) {
    const [, y,, wide] = CROWNS[CONIFER][i], many = i < 2 ? 7 : i < 4 ? 6 : 5;
    for (let k = 0; k < many; k++) { const a = i * 1.9 + (k + 0.22 * Math.sin(i * 5 + k * 3.7)) / many * TAU, far = wide * (1.46 + 0.22 * Math.sin(k * 2.3 + i)); CROWNS[CONIFER].push([Math.cos(a) * far, y - 0.38 - 0.10 * Math.sin(k * 4.1 + i * 2), Math.sin(a) * far, wide * 0.58, 0.25]); }
}
/** Where each trunk forks, and how far its foot stands from the middle of the crown. */
const FORKS = [[0.10, 2.75, 0.05], [-0.10, 2.95, 0.0], [0.42, 2.60, 0.05], [0.04, 2.40, 0.0], [0, 9.2, 0], [0.12, 3.35, 0.05]];
/** What the eight by the clearing wear, by kind: leaves and bark (see `Wood.kind`). */
const TINTS = [new Color("#569E40"), new Color("#4D9A49"), new Color("#61A33C"), new Color("#D1A724"), new Color("#2F7658"), new Color("#85AC2D")];
const BARKS = [0, 0, 0, 1, 2, 3];
/** Leaves for the hills. */
const GREENS = [new Color("#569E40"), new Color("#4D9A49"), new Color("#61A33C"), new Color("#3D8846"), new Color("#3F905B"), new Color("#6EAA3A")];
const GOLDS = [new Color("#D1A724"), new Color("#D49D1F"), new Color("#CDB129")];
const LIMES = [new Color("#89AB2A"), new Color("#7DAA30")];
const PINES = [new Color("#2F7658"), new Color("#35714C"), new Color("#296E5E")];

const crowns = new Foliage();
const groves = new Foliage();
/** The hill trees are copied from a few that are grown in here and never drawn. */
const shapes = new Foliage();
const logs = new Wood();

/** `detail` 1 is a tree to stand under, 0 one across the valley. */
function plant(into, wood, x, z, size, turn, kind, detail, count, spray, dice) {
    const y = landHeight(x, z), c = Math.cos(turn), s = Math.sin(turn), close = detail > 0.5;
    const at = (a, b, d) => new Vector3((a * c + d * s) * size, b * size, (d * c - a * s) * size);
    const masses = CROWNS[kind].map((m) => {
        const p = at(m[0], m[1], m[2]), k = size * dice.range(0.94, 1.06);
        return { x: p.x, y: p.y + (close ? 0 : -0.5 * size), z: p.z, r: m[3] * k, h: m[4] * k };
    });
    const leafy = masses.slice();
    if (close && kind !== CONIFER) {
        // Every mass carries smaller ones on its shoulders.
        for (const m of masses) {
            for (let i = 0; i < 3; i++) {
                const a = dice.range(0, TAU), v = dice.range(-0.25, 0.85), f = Math.sqrt(1 - v * v) * 0.74, k = dice.range(0.40, 0.56);
                leafy.push({ x: m.x + Math.cos(a) * f * m.r, y: m.y + v * 0.74 * m.h, z: m.z + Math.sin(a) * f * m.r, r: m.r * k, h: m.h * k * 1.1 });
            }
        }
    }
    const middle = new Vector3(0, masses[0].y - 0.4 * size, 0), tint = TINTS[kind].clone().multiplyScalar(dice.range(0.92, 1.10));
    for (const m of masses) { middle.x += m.x / masses.length; middle.z += m.z / masses.length; }
    const crest = Math.max(...masses.map((m) => m.y));
    into.add({ x, y, z, clear: (kind > 2 ? 2.4 : 3.3) * size, masses: leafy, middle, tint, spray: spray * size, count, heavy: kind === CONIFER ? TIERS + 7 : masses.length, wake: (h) => 0.34 + 0.40 * h / crest, dice });

    wood.root.set(x, y, z);
    wood.kind = BARKS[kind];
    wood.leaves = close ? masses : [];
    if (kind === CONIFER) { conifer(wood, masses, size, close, dice); return; }
    // The trunk leans and straightens, then runs on into the heart of the crown.
    const f = FORKS[kind], fork = at(f[0], f[1] - (close ? 0 : 0.5), f[2]), sway = at(dice.range(-0.12, 0.12), 0, dice.range(-0.12, 0.12)), heart = new Vector3(masses[0].x, masses[0].y, masses[0].z), thick = GIRTH[kind] * size;
    const line = [], radius = [], rings = close ? 9 : 4;
    for (let i = 0; i <= rings; i++) {
        const t = i / rings, h = t * t * 0.35 + t * 0.65;
        const p = new Vector3().copy(fork).multiplyScalar(h); p.y = MathUtils.lerp(-0.45, fork.y, h);
        p.addScaledVector(sway, Math.sin(h * Math.PI) * 1.2);
        line.push(p); radius.push(thick * (1 - 0.26 * h));
    }
    const top = close ? 3 : 1;
    for (let i = 1; i <= top; i++) { const t = i / top; line.push(fork.clone().lerp(heart, t * 0.9)); radius.push(t === 1 ? 0.004 : thick * MathUtils.lerp(0.66, 0.20, t)); }
    wood.tube(line, radius, close ? 15 : 6, 0, 0.72, line.map((p) => close ? wood.bare(p) : 1 - MathUtils.smoothstep(p.y, fork.y + 0.3 * size, heart.y - 0.2 * size)), 0.85, dice);
    const limbs = close ? masses.length : 5;
    for (let i = 1; i < limbs; i++) {
        const m = masses[i], low = m.y < heart.y, end = new Vector3(m.x, m.y - m.h * 0.15, m.z), flat = Math.hypot(end.x - fork.x, end.z - fork.z);
        // Low masses hang on limbs that leave below the fork; high ones branch off the leader.
        const start = low ? fork.clone().multiplyScalar(dice.range(0.68, 1.0)) : fork.clone().lerp(heart, dice.range(0.25, 0.55));
        const out = new Vector3((end.x - start.x) / Math.max(0.1, flat), 0, (end.z - start.z) / Math.max(0.1, flat));
        const b = start.clone().addScaledVector(out, flat * 0.34); b.y += (end.y - start.y) * 0.22;
        const d = end.clone().addScaledVector(out, -flat * 0.30); d.y -= (end.y - start.y) * 0.30;
        const girth = thick * (low ? (i % 2 === 0 ? dice.range(0.46, 0.58) : dice.range(0.28, 0.36)) : 0.28), begins = low ? 0.42 : 0.55;
        wood.limb(start, b, d, end, close ? 7 : 3, girth, girth * 0.20, close ? 8 : 4, begins, begins + 0.34, 0.55, 1, dice);
        if (!close || !low) { continue; }
        // Two twigs fork off toward the sides of the mass.
        for (const k of [-1, 1]) {
            const t = dice.range(0.42, 0.68), u = 1 - t, from = new Vector3().addScaledVector(start, u * u * u).addScaledVector(b, 3 * u * u * t).addScaledVector(d, 3 * u * t * t).addScaledVector(end, t * t * t);
            const tip = new Vector3(m.x - out.z * k * m.r * 0.62, m.y + dice.range(-0.15, 0.35) * m.h, m.z + out.x * k * m.r * 0.62), half = from.clone().lerp(tip, 0.5); half.y -= 0.12 * size;
            wood.limb(from, half, half, tip, 3, girth * 0.34, girth * 0.10, 5, begins + 0.24, begins + 0.44, 0, 0.6, dice);
        }
    }
}

/** One straight stem to the top, bare below, with a bough out to every tuft of the lower tiers. */
function conifer(wood, masses, size, close, dice) {
    const line = [], radius = [], shade = [], rings = close ? 10 : 4, high = 9.6 * size, lean = dice.range(-0.10, 0.10) * size;
    for (let i = 0; i <= rings; i++) {
        const t = i / rings, y = MathUtils.lerp(-0.45, high, t);
        line.push(new Vector3(lean * Math.sin(t * Math.PI), y, 0)); radius.push(i === rings ? 0.004 : GIRTH[CONIFER] * size * Math.pow(1 - t, 0.85));
        shade.push(1 - MathUtils.smoothstep(y, 2.6 * size, 4.2 * size) * 0.75);
    }
    wood.leaves = [];
    wood.tube(line, radius, close ? 12 : 6, 0, 0.85, shade, 0.65, dice);
    for (let i = TIERS; i < (close ? masses.length : TIERS + 4); i++) {
        const m = masses[i], start = new Vector3(0, m.y + 0.34 * size, 0), end = new Vector3(m.x * 0.9, m.y, m.z * 0.9), bend = start.clone().lerp(end, 0.5); bend.y += 0.16 * size;
        wood.limb(start, bend, bend, end, close ? 3 : 2, 0.075 * size, 0.02 * size, close ? 5 : 3, 0.4 + 0.045 * m.y / size, 0.7 + 0.045 * m.y / size, 0, 0.7, dice);
    }
    // Stubs of boughs it has shed, on the bare part of the stem.
    for (let i = 0; i < (close ? 5 : 2); i++) {
        const a = dice.range(0, TAU), y = dice.range(1.5, 3.0) * size, start = new Vector3(0, y, 0), end = new Vector3(Math.cos(a), 0.22, Math.sin(a)).multiplyScalar(dice.range(0.5, 0.95) * size); end.y += y;
        wood.limb(start, start.clone().lerp(end, 0.4), start.clone().lerp(end, 0.7), end, 2, 0.055 * size, 0.02 * size, close ? 5 : 3, 0.35, 0.5, 0, 1, dice);
    }
}

const dice = new Dice(4711);
/** How many sprays a crown by the clearing has, and how large they are, by kind. */
const LEAFY = [[1500, 1.20], [1500, 1.20], [1500, 1.20], [1250, 1.05], [1500, 0.92], [900, 0.92]];
for (const t of TREES) { plant(crowns, wood, t.x, t.z, t.size, t.turn, t.kind, 1, LEAFY[t.kind][0], LEAFY[t.kind][1], dice); }

/**
 * Groves on the hills: middle, spread, and a letter for each tree, the oldest first and the youngest last.
 * O broad green, E upright green, B birch, P conifer, L yellow-green, l the same as a birch, G golden, g golden birch.
 * None stands in the valley the path runs out through.
 */
                                                                   
const GROVES = [
    { x: -31, z: -20, wide: 5, trees: "OELOE" }, { x: -24, z: -37, wide: 6, trees: "PPOPE" }, { x: -43, z: -44, wide: 8, trees: "OOBEOLE" }, { x: -30, z: -66, wide: 9, trees: "PPOEPLP" }, { x: -62, z: -58, wide: 11, trees: "OOEGLOEE" },
    { x: 27, z: -27, wide: 5, trees: "OELOB" }, { x: 36, z: -45, wide: 7, trees: "PEOPEPO" }, { x: 24, z: -62, wide: 6, trees: "OEBE" }, { x: 52, z: -62, wide: 10, trees: "OOGOEGOE" }, { x: 36, z: -92, wide: 11, trees: "EOOEOLO" }, { x: -38, z: -98, wide: 11, trees: "OELPOGL" },
    { x: 38, z: -4, wide: 6, trees: "GEgOG" }, { x: 58, z: -22, wide: 9, trees: "OGEPOP" }, { x: 35, z: 22, wide: 6, trees: "OBlEG" }, { x: 56, z: 30, wide: 9, trees: "POGPOE" }, { x: -38, z: 6, wide: 6, trees: "OLEGG" }, { x: -60, z: -12, wide: 9, trees: "PLOOEP" },
    { x: -34, z: 28, wide: 6, trees: "BGBlB" }, { x: -58, z: 38, wide: 9, trees: "OGELO" }, { x: 14, z: 38, wide: 6, trees: "PEPO" }, { x: -14, z: 42, wide: 7, trees: "OGEG" }, { x: 40, z: 58, wide: 10, trees: "OEOGG" }, { x: -30, z: 66, wide: 10, trees: "OOLEO" },
];
/** What each letter may be: kinds of crown, kinds of bark, leaves. */
                                                                  
const SORTS = new Map ([
    ["O", { kinds: [0, 1, 2], barks: [0, 0, 1], leaves: GREENS }], ["E", { kinds: [3], barks: [1, 0], leaves: GREENS }], ["B", { kinds: [5], barks: [3], leaves: [GREENS[2], GREENS[5]] }],
    ["P", { kinds: [CONIFER], barks: [2], leaves: PINES }], ["L", { kinds: [3, 0], barks: [1, 0], leaves: LIMES }], ["l", { kinds: [5], barks: [3], leaves: LIMES }],
    ["G", { kinds: [3, 3, 0], barks: [1, 0], leaves: GOLDS }], ["g", { kinds: [5], barks: [3], leaves: GOLDS }],
]);
const pick = (of) => of[Math.floor(dice.next() * of.length)];
const taken = [];
/** Hill trees come in a few turnings of each shape. The first of a kind is grown leaf by leaf; the rest are copies of it, each with its own height, girth, bark and leaves. */
                                                      
const patterns = new Map ();
const ratio = new Color();
function hillTree(x, z, size, letter) {
    const sort = SORTS.get(letter);
    if (sort === undefined) { return; }
    const kind = sort.kinds[Math.floor(dice.next() * sort.kinds.length)], way = Math.floor(dice.next() * (kind < 3 ? 3 : 2)), key = kind * 4 + way;
    let like = patterns.get(key);
    if (like === undefined) {
        const first = shapes.next, start = logs.mark();
        plant(shapes, logs, 0, 0, 1, way * 2.1 + kind, kind, 0, kind === CONIFER ? 420 : kind === 5 ? 250 : 330, kind === CONIFER ? 1.35 : kind === 5 ? 1.35 : kind === 3 ? 1.65 : 2.0, dice);
        like = { leaves: [first, shapes.next], wood: [start, logs.mark()] };
        patterns.set(key, like);
    }
    const leaves = pick(sort.leaves), was = TINTS[kind], tone = dice.range(0.90, 1.10), tall = dice.range(0.88, 1.16), y = landHeight(x, z);
    ratio.setRGB(leaves.r / was.r * tone * dice.range(0.92, 1.08), leaves.g / was.g * tone, leaves.b / was.b * tone);
    groves.copy(shapes, like.leaves[0], like.leaves[1], x, y, z, size, tall, ratio, Math.hypot(x, z) < 50 ? 1 : 0.42);
    wood.root.set(x, y, z);
    wood.kind = sort.barks[Math.floor(dice.next() * sort.barks.length)];
    // Old trees are stout, young ones slim.
    wood.copy(logs, like.wood[0], like.wood[1], size, tall, MathUtils.lerp(0.72, 1.15, (size - 0.6) / 0.9) * dice.range(0.85, 1.20));
    taken.push([x, z, size * (kind < 3 ? 2.4 : 1.6)]);
}
for (const g of GROVES) {
    const trees = g.trees;
    for (let i = 0; i < trees.length; i++) {
        const old = 1 - i / (trees.length - 1), size = MathUtils.clamp(MathUtils.lerp(0.68, 1.28, old) + dice.range(-0.14, 0.20), 0.58, 1.5), room = size * ("OL".includes(trees[i]) ? 2.4 : 1.6);
        for (let attempt = 0; attempt < 14; attempt++) {
            const a = dice.range(0, TAU), r = g.wide * Math.sqrt(dice.next()) * dice.range(0.6, 1.25), x = g.x + Math.cos(a) * r, z = g.z + Math.sin(a) * r;
            if (Math.hypot(x, z) < 31 || Math.abs(x - pathX(z)) < (z < 0 ? 13 : 8) || taken.some((t) => Math.hypot(t[0] - x, t[1] - z) < (t[2] + room) * 0.86)) { continue; }
            hillTree(x, z, size, trees[i]);
            break;
        }
    }
}
/** Single trees, set by eye for the first view and for the rim: place, size, letter. */
                                                                   
const SINGLES = [
    { x: -9.5, z: -60, size: 0.62, sort: "G" }, { x: -12.6, z: -65, size: 0.90, sort: "G" }, { x: 13.6, z: -49, size: 0.60, sort: "P" }, { x: 16.4, z: -53, size: 0.80, sort: "P" },
    { x: -20.5, z: -52, size: 1.05, sort: "P" }, { x: -17.6, z: -49, size: 0.72, sort: "P" },
];
for (const t of SINGLES) { hillTree(t.x, t.z, t.size, t.sort); }
wood.kind = 0;
crowns.build("Crowns", true);
groves.build("Groves", true);

export function updateTrees() {
    crowns.thin();
    groves.thin();
}
