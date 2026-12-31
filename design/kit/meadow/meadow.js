// The meadow as one thing you can film: make it, then call `draw` once a frame.
import { PerspectiveCamera, Vector3 } from "three";
import { light, renderer, scene } from "./clay.js";
import { updateDaylight } from "./field/daylight.js";
import { updateField } from "./field/index.js";
import { landHeight, pathX } from "./field/land.js";
import { updateMagic } from "./fx/magic.js";
import { drawScreen } from "./fx/screen.js";
import { updateArena } from "./graybox/arena.js";
import { updateSweep } from "./graybox/sweep.js";
import { finish, reveal, updateReveal } from "./reveal.js";

export { landHeight, pathX };
const camera = new PerspectiveCamera(50, 1, 0.1, 480), walker = new Vector3();
scene.add(camera);
light();

/** `grown: true` skips the gray arena and starts in the finished meadow. */
export function openMeadow(holder, { grown = false } = {}) {
    holder.append(renderer.domElement);
    renderer.setSize(holder.clientWidth, holder.clientHeight);
    camera.aspect = holder.clientWidth / holder.clientHeight;
    if (grown) { finish(); }
}

/**
 * One frame. `x`, `z`: where the camera stands, in metres. `high`: above the ground. `turn`: to the left, `tilt`: up, both in
 * radians. `lens`: how much it sees from top to bottom, in degrees. `dt`: seconds since the last frame.
 */
export function draw({ x, z, high = 1.6, turn = 0, tilt = 0, lens = 50 }, dt) {
    updateReveal(dt);
    updateSweep(dt);
    camera.position.set(x, landHeight(x, z) + high, z);
    camera.rotation.set(tilt, turn, 0, "YXZ");
    camera.fov = lens;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    walker.set(x, Math.max(0, high - 1.6), z);
    updateArena();
    updateDaylight(camera.position, reveal.day, dt);
    updateField(camera, walker, dt);
    updateMagic(dt);
    drawScreen(camera, reveal.day, dt);
}
