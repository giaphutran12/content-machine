import { Color, Vector3 } from "three";

/** A colour as painters write it, `#RRGGBB`, for a shader: there it is linear light. */
export function hex(web) { const c = new Color(web); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; }
/**
 * Light and air for everything in the field, in the manner of a painted anime landscape: sunlit colour is the paint itself,
 * shade is the same paint cooled toward teal, and distance fades into pale blue haze.
 *
 * Colours are linear light.
 */
export const SUN = new Vector3(-0.60, 0.70, 0.38).normalize();
export const HAZE = new Color().setRGB(0.34, 0.60, 0.72);
/** The bright mist on the horizon, where land and sky meet. */
export const MIST = new Color().setRGB(0.62, 0.85, 0.95);

export const air = {
    /** Toward the sun, in world space. */
    uSun: { value: SUN },
    uSunTint: { value: new Color().setRGB(1.06, 1.0, 0.90) },
    /** What is left of a colour in full shade. */
    uShade: { value: new Color().setRGB(0.15, 0.27, 0.38) },
    uHaze: { value: HAZE },
    uMist: { value: MIST },
};

/** `sunlit` paints a surface, `inHaze` fades it with distance. Uses the four uniforms of `air`. */
export const AIR = `
uniform vec3 uSun;
uniform vec3 uSunTint;
uniform vec3 uShade;
uniform vec3 uHaze;
/** light: 0 full shade, 1 full sun. */
vec3 sunlit(vec3 paint, float light) { return paint * mix(uShade, uSunTint, light); }
/** Haze lies low, so far hills stand clear at the top and melt at the foot. */
vec3 inHaze(vec3 c, vec3 world) {
    vec3 ray = world - cameraPosition; float d = length(ray);
    float thick = 1.0 - exp(-pow(d / 150.0, 1.35) * mix(0.55, 1.25, exp(-max(0.0, world.y) / 26.0)));
    float glow = pow(max(0.0, dot(ray / max(d, 0.001), uSun)), 6.0);
    c = mix(c, uHaze + vec3(0.30, 0.22, 0.10) * glow, clamp(thick, 0.0, 1.0));
    // The last of the land melts into the mist on the horizon.
    return mix(c, vec3(${MIST.r}, ${MIST.g}, ${MIST.b}) + vec3(0.30, 0.22, 0.10) * glow, smoothstep(165.0, 228.0, length(world.xz)) * 0.9);
}
`;

/** Needs `lights: true`, <common> and <lights_pars_begin>. The lamps of the graybox and of the wave on a surface; both arguments are in view space. */
export const LAMPS = `
vec3 lamplight(vec3 at, vec3 n) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
        vec3 l = pointLights[i].position - at; float d = max(0.25, length(l)), far = max(0.01, pointLights[i].distance);
        float cut = clamp(1.0 - pow(d / far, 4.0), 0.0, 1.0);
        sum += pointLights[i].color * pow(d, -pointLights[i].decay) * cut * cut * (0.4 + 0.6 * max(0.0, dot(n, l / d)));
    }
    // By day a lamp only tints the ground; a strong one must not bleach it to neon.
    sum *= 0.13;
    return sum / (1.0 + 0.9 * max(sum.r, max(sum.g, sum.b)));
}
`;
