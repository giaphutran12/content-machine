// The gray test arena, built from the numbers in layout.js.
import { BoxGeometry, BufferAttribute, ExtrudeGeometry, Group, Mesh, Shape } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BLOCKS, HALF, RAMPS } from "./layout.js";

const TILE = 4;
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Lays the 4 m tile over every face in world space, so the grid measures the arena, and paints the corners with `tone`. */
function finish(geometry, tone) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry, p = g.attributes.position, n = g.attributes.normal, color = [], uv = [];
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
        uv.push(...(ny > 0.6 ? [x, -z] : nx > nz ? [z, y] : [x, y]).map((v) => v / TILE));
        const t = tone(x, y, z);
        color.push(t, t, t * 1.01);
    }
    g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    g.setAttribute("color", new BufferAttribute(new Float32Array(color), 3));
    return g;
}

export function buildArena() {
    const wide = HALF * 2 + 2, parts = [];
    // The floor is cut into cells so that it can darken toward the walls.
    parts.push(finish(new BoxGeometry(wide, 0.4, wide, 24, 1, 24).translate(0, -0.2, 0), (x, _y, z) => 0.62 + 0.38 * smooth(-0.5, 5, HALF - Math.max(Math.abs(x), Math.abs(z)))));
    for (const b of BLOCKS) {
        parts.push(finish(new BoxGeometry(b.w, b.h, b.d).translate(b.x, b.h / 2, b.z), (_x, y) => b.tone * (0.72 + 0.28 * smooth(0, 1, y))));
    }
    for (const r of RAMPS) {
        const side = new Shape();
        side.moveTo(-r.d / 2, 0); side.lineTo(r.d / 2, 0); side.lineTo(r.d / 2, r.h);
        const wedge = new ExtrudeGeometry(side, { depth: r.w, bevelEnabled: false }).translate(0, 0, -r.w / 2).rotateY((r.rise - 1) * Math.PI / 2).translate(r.x, 0, r.z);
        parts.push(finish(wedge, () => 0.82));
    }
    const mesh = new Mesh(mergeGeometries(parts));
    mesh.name = "Surfaces";
    return new Group().add(mesh);
}
