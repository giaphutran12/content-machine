/** Where things stand in the field, in metres. Models and shaders all read these lists. */

/** Trees round the clearing. `size` 1 is about 7.5 m tall; `kind` picks one of the tree shapes. */
                                                                                         
/** Half the thickness of a trunk at size 1, by kind: 0 to 2 broad and round, 3 upright like an egg, 4 conifer, 5 birch. */
export const GIRTH = [0.40, 0.40, 0.40, 0.29, 0.30, 0.17];
export const trunkRadius = (t) => (GIRTH[t.kind] + 0.06) * t.size;
export const TREES = [
    { x: -12.6, z: -8.8, size: 1.05, turn: 0.4, kind: 0 },
    { x: 12.4, z: -11.8, size: 1.15, turn: 2.1, kind: 1 },
    { x: 2.6, z: -21.0, size: 0.95, turn: 4.0, kind: 2 },
    { x: -16.8, z: 5.6, size: 1.12, turn: 1.2, kind: 4 },
    { x: 17.0, z: 4.2, size: 1.00, turn: 5.2, kind: 0 },
    { x: 13.2, z: 16.4, size: 1.10, turn: 3.3, kind: 5 },
    { x: -11.4, z: 17.6, size: 1.00, turn: 0.9, kind: 0 },
    { x: -8.2, z: -20.4, size: 0.86, turn: 2.7, kind: 3 },
];

/** The boulders. `r` is the footprint radius and `h` the height of the flat top. */
                                                                                                 
export const ROCKS = [
    { x: 9.4, z: 8.2, r: 1.5, h: 0.75, turn: 0.5, kind: 0 },
    { x: 11.9, z: 6.4, r: 1.9, h: 1.45, turn: 2.2, kind: 1 },
    { x: -10.4, z: 0.6, r: 1.6, h: 0.90, turn: 4.1, kind: 0 },
    { x: -14.6, z: -14.6, r: 2.3, h: 1.60, turn: 1.3, kind: 1 },
    { x: 7.2, z: -13.6, r: 1.7, h: 1.05, turn: 3.0, kind: 0 },
    { x: -5.6, z: 14.2, r: 1.4, h: 0.60, turn: 5.4, kind: 0 },
];
