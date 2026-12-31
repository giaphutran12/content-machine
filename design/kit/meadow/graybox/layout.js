/** The graybox in metres. The bake script models it, and the squares that fly off it are cut from the same numbers. */
                                                                                                            
/** A wedge that rises toward `rise`: 0 is +Z, 1 is +X, 2 is -Z, 3 is -X. */
                                                                                                          

export const HALF = 24;
export const WALL = 4.6;
/** Where the wave sets off, a few steps in front of the first view. */
export const START = { x: 0, z: 8.4 };

const walls = [
    { x: 0, z: -HALF - 0.5, w: HALF * 2 + 2, d: 1, h: WALL, tone: 0.60 },
    { x: 0, z: HALF + 0.5, w: HALF * 2 + 2, d: 1, h: WALL, tone: 0.60 },
    { x: -HALF - 0.5, z: 0, w: 1, d: HALF * 2, h: WALL, tone: 0.60 },
    { x: HALF + 0.5, z: 0, w: 1, d: HALF * 2, h: WALL, tone: 0.60 },
];

function pillars() {
    const out = [];
    for (const at of [-20, -10, 0, 10, 20]) {
        for (const side of [-1, 1]) {
            out.push({ x: at, z: side * (HALF - 0.45), w: 1.7, d: 0.9, h: WALL + 0.35, tone: 0.70 });
            out.push({ x: side * (HALF - 0.45), z: at, w: 0.9, d: 1.7, h: WALL + 0.35, tone: 0.70 });
        }
    }
    return out;
}

const props = [
    { x: 0, z: -13.5, w: 9, d: 1.4, h: 1.0, tone: 0.60, label: "1 m" },
    { x: 12.5, z: 3.5, w: 3, d: 3, h: 0.5, tone: 0.72, label: "0.5 m" },
    { x: 16, z: 3.5, w: 3, d: 3, h: 1.0, tone: 0.68, label: "1 m" },
    { x: 19.5, z: 3.5, w: 3, d: 3, h: 1.5, tone: 0.64, label: "1.5 m" },
    { x: 19.5, z: -0.6, w: 3, d: 3, h: 2.2, tone: 0.60, label: "2.2 m" },
    { x: 13.4, z: -0.6, w: 4, d: 2, h: 1.6, tone: 0.66, label: "gap 2.2 m" },
    { x: -17, z: -4, w: 5, d: 6, h: 1.6, tone: 0.62, label: "1.6 m" },
    { x: -11, z: -17.5, w: 3.4, d: 3.4, h: 2.8, tone: 0.55 },
    { x: 12, z: -17.0, w: 4.2, d: 3.0, h: 2.2, tone: 0.55 },
    { x: -12.5, z: 14, w: 1.2, d: 6, h: 1.2, tone: 0.60 },
    { x: 10.5, z: 14.5, w: 6, d: 1.2, h: 1.2, tone: 0.60 },
];

export const BLOCKS = [...walls, ...pillars(), ...props];
export const RAMPS = [
    { x: -17, z: 2.0, w: 5, d: 6, h: 1.6, rise: 2, label: "15°" },
    { x: -12.9, z: -4, w: 4, d: 3.2, h: 1.6, rise: 3, label: "27°" },
];
