import { PerspectiveCamera, Vector3 } from "three";
import { renderer } from "../clay.js";
import "./land.js";
import { updateBushes } from "./bushes.js";
import { updateButterflies } from "./butterflies.js";
import { updateDistance } from "./distance.js";
import { updateDrift } from "./drift.js";
import { updateFalls } from "./falls.js";
import { updateFlowers } from "./flowers.js";
import { updateGrass } from "./grass.js";
import { updateRocks } from "./rocks.js";
import { updateSky } from "./sky.js";
import { updateTrees } from "./trees.js";
import { countFrames } from "./wave.js";
import { wood } from "./wood.js";

const look = new Vector3();
// Trees and bushes have added their trunks and limbs by now.
wood.build();

/** Everything in the meadow, once a frame, after the camera has moved. The grass parts round `walker`. */
export function updateField(camera, walker, dt) {
    countFrames();
    camera.getWorldDirection(look);
    updateGrass(camera.position, look, walker, dt);
    updateTrees();
    updateBushes();
    updateRocks();
    updateFlowers(camera.position);
    updateButterflies();
    updateDrift();
    updateSky(camera.fov, window.innerHeight * renderer.pixelRatio);
    updateDistance();
    updateFalls();
}
