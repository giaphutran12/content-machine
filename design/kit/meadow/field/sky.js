import { Mesh, NoColorSpace, PlaneGeometry, ShaderMaterial } from "three";
import { assets, scene } from "../clay.js";
import { settings } from "../settings.js";
import { air } from "./air.js";
import { breeze } from "./grass.js";
import { MOUNTAINS_STAND } from "./distance.js";
import { NOISE, drawn, wave } from "./wave.js";

/**
 * The clear sky: one sheet behind everything, drawn last so hills and trees hide most of it for free.
 *
 * The big clouds are a painted panorama (`tools/make_sky.py`), warped a little so they swell as they drift.
 *
 * In the opening it finishes the view from the ground up: blue climbs from the horizon over the graybox's overcast dome, and only
 * when the mountains stand do the clouds gather. Each forms where it will stay: a small bright puff at its heart that swells outward to
 * its painted edge and takes on light and shade as it fills. The high wisps come last.
 */
/** Seconds into the wave when the blue sets out from the horizon, a quarter of the way through, and how long it climbs. */
const BLUE = 1.3;
const CLIMB = 1.9;
/** When the clouds begin to gather, how many seconds they take, and when the whole view is finished. */
const GATHER = MOUNTAINS_STAND - 0.10;
const SWELL = 1.9;
export const SKY_DONE = GATHER + SWELL;
const clouds = assets.texture("assets/textures/field/clouds.png");
clouds.colorSpace = NoColorSpace;

const uniforms = {
    uClouds: { value: clouds },
    /** Mip level that puts about one texel on a pixel; the same all over the sky. */
    uFine: { value: 0 },
    uRich: { value: 1 },
    uTime: breeze.uTime, uWave: wave.uWave, uSun: air.uSun, uMist: air.uMist,
};
const paint = new ShaderMaterial({
    uniforms, transparent: true, depthTest: true, depthWrite: false,
    vertexShader: `
varying vec3 vRay;
void main() {
    vRay = transpose(mat3(viewMatrix)) * vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0);
    gl_Position = vec4(position.xy, 0.0, 1.0); // The far plane: depth is reversed.
}`,
    fragmentShader: `
uniform sampler2D uClouds;
uniform float uFine;
uniform float uRich;
uniform float uTime;
uniform float uWave;
uniform vec3 uSun;
uniform vec3 uMist;
varying vec3 vRay;
${NOISE}
/** Tone and coverage of the painted clouds along an azimuth (0 ahead, turning right) and elevation, in radians. */
vec2 cloudAt(float az, float el, float fine) {
    float back = step(1.5708, abs(az));
    vec2 uv = vec2((az - back * sign(az) * 3.14159265) / 3.17649924 + 0.5, (el * 57.29578 + 1.0) / 48.0);
    vec4 t = textureLod(uClouds, uv, fine);
    return mix(t.rg, t.ba, back);
}
/** How far the clouds hereabouts have formed, 0 to 1. Neighbours are a little apart. */
float formed(float az, float el) {
    float t = clamp((uWave - ${GATHER.toFixed(2)}) / ${SWELL.toFixed(2)} * 1.3 - 0.3 * noise2(vec2(az * 2.4 + 9.0, el * 3.0)), 0.0, 1.0);
    return t * (2.0 - t) * 0.6 + t * t * (3.0 - 2.0 * t) * 0.4;
}
/** Where the clouds are thick, blurred so far that only their mass is left. */
float massAt(float az, float el) { return cloudAt(az, el, 5.0).y; }
void main() {
    vec3 d = normalize(vRay); float up = max(d.y, 0.0), toward = max(0.0, dot(d, uSun));
    float el = asin(clamp(d.y, -1.0, 1.0)), az = atan(d.x, -d.z);

    // Deep blue overhead, cyan lower down, bright mist on the horizon, all of it paler toward the sun.
    vec3 c = mix(vec3(0.020, 0.225, 0.640), vec3(0.090, 0.470, 0.870), exp(-up * 2.8));
    c = mix(c, uMist, exp(-up * 5.2) * 0.95);
    float glow = pow(toward, 5.0);
    c = mix(c, vec3(1.02, 0.99, 0.88), pow(toward, 7.0) * 0.52 + pow(toward, 60.0) * 0.45);
    c = mix(c, vec3(3.2, 2.9, 2.3), smoothstep(0.99930, 0.99965, toward));

    float come = uWave > ${SKY_DONE.toFixed(2)} ? 1.0 : formed(az, el);
    // Thin brushed wisps, high up and flat, so nothing pinches overhead. They fade in last.
    if (uRich > 0.5 && d.y > 0.22) {
        vec2 q = d.xz / (d.y + 0.12); q = mat2(0.82, 0.57, -0.57, 0.82) * q + vec2(uTime * 0.0016, 0.0);
        q.x += (noise2(q * 0.9) - 0.5) * 0.42;
        float strand = noise2(q * vec2(8.0, 0.9) + 4.0) * 0.55 + noise2(q * vec2(26.0, 1.7) + 9.0) * 0.45, patchy = noise2(q * vec2(1.7, 1.0) + 7.7);
        c = mix(c, vec3(1.0, 1.02, 1.04), smoothstep(0.34, 0.90, strand) * smoothstep(0.52, 0.86, patchy) * smoothstep(0.22, 0.60, d.y) * 0.5 * come * come);
    }

    // The painted clouds. They drift to and fro over many minutes, which keeps their light side toward the sun.
    float a = az + 0.10 * sin(uTime * 0.012), t = uTime;
    if (a > 3.14159265) a -= 6.2831853;
    if (a < -3.14159265) a += 6.2831853;
    vec2 swell = vec2(sin(el * 47.0 + a * 19.0 + t * 0.13) + 0.6 * sin(el * 96.0 - a * 57.0 + t * 0.21), sin(a * 41.0 - el * 23.0 + t * 0.11) + 0.6 * sin(a * 88.0 + el * 61.0 - t * 0.19)) * 0.0016;
    vec2 look = vec2(a, el) + swell; float body1 = 1.0;
    if (come < 1.0) {
        // While a cloud forms, each spot shows what lies farther out from its heart. The cloud is smaller for it, with the same crisp edge.
        vec2 inward = vec2(massAt(a + 0.035, el) - massAt(a - 0.035, el), massAt(a, el + 0.035) - massAt(a, el - 0.035));
        look -= inward / (length(inward) + 0.12) * 0.17 * (1.0 - come) * (1.0 - come);
        float heart = massAt(a, el) + (noise2(vec2(a, el) * 26.0 + t * 0.4) - 0.5) * 0.30, need = mix(1.12, -0.25, sqrt(come));
        body1 = smoothstep(need - 0.12, need + 0.12, heart) * smoothstep(0.0, 0.40, come);
    }
    vec2 cloud = cloudAt(look.x, look.y, uFine);
    // It starts as plain white vapour; its folds deepen as it fills.
    cloud.x = mix(0.68, cloud.x, smoothstep(0.10, 0.95, come));
    float cover = smoothstep(0.15, 0.85, cloud.y) * smoothstep(0.0, 0.06, el) * body1;
    vec3 body = mix(vec3(0.360, 0.520, 0.790), vec3(0.640, 0.810, 0.950), smoothstep(0.0, 0.5, cloud.x));
    body = mix(body, vec3(1.08, 1.10, 1.10), smoothstep(0.50, 0.78, cloud.x)); body = mix(body, vec3(1.38, 1.33, 1.22), smoothstep(0.74, 1.0, cloud.x));
    body += vec3(0.50, 0.38, 0.20) * glow * (0.3 + cloud.x);
    // Their feet sink into the mist.
    c = mix(c, mix(body, uMist, exp(-up * 13.0) * 0.95), cover);
    gl_FragColor = vec4(c, 1.0);

    // Blue climbs from the horizon into the grey behind a broad, soft front, with a pale band of morning along it.
    if (uWave < ${(BLUE + CLIMB).toFixed(2)}) {
        float x = max(0.0, uWave - ${BLUE.toFixed(2)}) / ${CLIMB.toFixed(2)}, drift = noise2(vec2(az * 2.6, el * 4.0 - uTime * 0.15)) * 0.6 + noise2(vec2(az * 6.5 + 3.0, el * 9.0 - uTime * 0.25)) * 0.4;
        float front = 1.75 * x * (0.45 + 0.55 * x) - 0.02, open = smoothstep(0.42, 0.0, max(el, 0.0) - front + (drift - 0.5) * 0.20) * smoothstep(0.0, 0.10, x);
        gl_FragColor = vec4(mix(c, vec3(0.98, 0.96, 0.84), open * (1.0 - open) * 1.1), open);
    }
    // Breaks up the bands that 8 bits would show in a smooth sky.
    gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 160.0;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
});
const sky = new Mesh(new PlaneGeometry(2, 2), paint);
sky.name = "Sky";
sky.frustumCulled = false;
sky.renderOrder = -9;
scene.add(sky);

/** `fov` is the camera's vertical field of view in degrees and `tall` the height of the picture in pixels. */
export function updateSky(fov, tall) {
    // Also in the first frames, unseen, so that its shader is ready.
    sky.visible = drawn();
    uniforms.uRich.value = settings.rich ? 1 : 0;
    // The panorama has 22.5 texels to a degree.
    const perDegree = tall / 2 / Math.tan(fov * Math.PI / 360) * Math.PI / 180;
    uniforms.uFine.value = Math.max(0, Math.log2(22.5 / perDegree) - 0.25);
}
