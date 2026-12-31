// The few parts of Clay Engine that the meadow asks for, done with plain three.js.
import { PCFShadowMap, Scene, ShaderMaterial, TextureLoader, UniformsLib, UniformsUtils, WebGLRenderer } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { buildArena } from "./graybox/build.js";

const here = (path) => new URL("./" + path, import.meta.url).href;
const field = ["clouds", "cover", "leaves", "life", "rock", "rockface"].map((n) => `assets/textures/field/${n}.png`);
const arena = ["sky", "tile", "tile_normal"].map((n) => `assets/textures/graybox/${n}.png`);
const loaded = new Map();
await Promise.all([
    ...[...field, ...arena].map(async (path) => loaded.set(path, await new TextureLoader().loadAsync(here(path)))),
    ...["rocks", "scree"].map((n) => `assets/models/${n}.glb`).map(async (path) => loaded.set(path, await new GLTFLoader().loadAsync(here(path)))),
]);
loaded.set("assets/models/arena.glb", { scene: buildArena() });

export const assets = { texture: (path) => loaded.get(path), gltf: (path) => loaded.get(path) };
export const scene = new Scene();
export const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, reversedDepthBuffer: true, powerPreference: "high-performance" });
Object.defineProperty(renderer, "pixelRatio", { get: () => renderer.getPixelRatio(), set: (v) => { if (v !== renderer.getPixelRatio()) { renderer.setPixelRatio(v); } } });
renderer.bloom = {};

/** Clay hands every lit shader its lamps by itself; three.js wants them listed. Call once everything is in the scene. */
export function light() {
    const done = new Set();
    // While shadows are drawn there are no lamps yet, but the shaders still name them.
    const NO_LAMPS = `#include <lights_pars_begin>
#if NUM_POINT_LIGHTS == 0
struct PointLight { vec3 position; vec3 color; float distance; float decay; }; PointLight pointLights[1];
#endif
#if NUM_DIR_LIGHTS == 0
struct DirectionalLight { vec3 direction; vec3 color; }; DirectionalLight directionalLights[1];
#endif
#if NUM_HEMI_LIGHTS == 0
struct HemisphereLight { vec3 direction; vec3 skyColor; vec3 groundColor; }; HemisphereLight hemisphereLights[1];
vec3 getHemisphereLightIrradiance(const in HemisphereLight h, const in vec3 n) { return vec3(0.0); }
#endif
`;
    const dark = (shader) => "#undef USE_SHADOWMAP\n" + shader.replace("#include <lights_pars_begin>", NO_LAMPS);
    // Clay also draws the shadows of a thing with its own shader, so that leaves throw the shade of leaves.
    const inShade = (m) => new ShaderMaterial({
        uniforms: m.uniforms, side: m.side, vertexColors: m.vertexColors,
        vertexShader: dark(m.vertexShader), fragmentShader: dark(m.fragmentShader),
    });
    const casts = [];
    scene.traverse((o) => {
        if (o.castShadow && o.material?.isShaderMaterial) { casts.push(o); }
        for (const m of [o.material ?? []].flat()) {
            if (!m.isShaderMaterial || !m.lights || done.has(m)) { continue; }
            done.add(m);
            // Its own lamp code mentions slopes, which only exist for pixels.
            const common = m.vertexShader.includes("#include <common>") ? "" : "#include <common>\n";
            m.vertexShader = "#define dFdx(v) (v)\n#define dFdy(v) (v)\n" + common + m.vertexShader;
            m.vertexColors ||= o.geometry.hasAttribute("color");
            // three.js wants the place in the world before it looks up a shadow.
            m.vertexShader = m.vertexShader.replace("#include <shadowmap_vertex>", "vec4 worldPosition = inverse(viewMatrix) * mvPosition;\n#include <shadowmap_vertex>");
            const lamps = UniformsUtils.clone(UniformsLib.lights);
            for (const name in lamps) { m.uniforms[name] ??= lamps[name]; }
        }
    });
    for (const o of casts) { o.customDepthMaterial = inShade(o.material); }
}
