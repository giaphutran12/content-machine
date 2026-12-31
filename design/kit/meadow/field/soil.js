/**
 * The fine paint of the ground in land.ts: what one sees from close by on the sand of the path, on its border and in the turf. Each function
 * takes a colour that land.ts has mixed and gives it back with more in it.
 *
 * `sees` is how many metres of ground half a pixel covers. Whatever is finer than that fades before it can flicker. Needs NOISE and LAND.
 */
export const SOIL = `
/** How much of something "size" metres large can still be seen. */
float seenAt(float size, float sees) { return 1.0 - smoothstep(0.35, 1.10, sees / size); }
/** Tongues of turf at the border, and islets of it a little way out on the sand. Added to "edge". */
float frayAt(vec2 p, float edge, float fleck, float fine, float sees) {
    float islet = noise2(p * 1.9 + vec2(61.0, 17.0));
    return (fine - 0.5) * 0.10 * seenAt(0.10, sees) - 0.24 * smoothstep(0.66, 0.80, islet + (fleck - 0.5) * 0.22) * (1.0 - smoothstep(0.62, 0.86, edge));
}

/** The outline of a small stone: below 1 inside. One corner is knocked off. */
float stoneAt(vec2 o, vec2 turn, float slim) {
    vec2 q = vec2(dot(o, turn), (o.y * turn.x - o.x * turn.y) * slim), a = abs(q);
    return max(pow(a.x * a.x * a.x + a.y * a.y * a.y + 0.000001, 0.33333), abs(q.x * 0.62 + q.y * 0.79) * 1.02);
}
/** Small stones, "s" places to a metre, on a grid turned by "way" so that no rows show. x: 0 on the shaded side to 1 on the lit one; y: the stone; z: the shade beside it; w: a number of its own. */
vec4 pebbleAt(vec2 p, float s, vec2 way, float seed, float some, float least, float most) {
    vec2 q = vec2(p.x * way.x - p.y * way.y, p.x * way.y + p.y * way.x) * s, cell = floor(q);
    float h = hash1(cell + vec2(seed, seed * 1.7));
    if (h > some) return vec4(0.0);
    vec2 r2 = hash2(cell + vec2(seed + 3.0, seed)), sun1 = vec2(-0.845 * way.x - 0.535 * way.y, 0.535 * way.x - 0.845 * way.y);
    float r = mix(least, most, fract(h * 57.3)), turn = h * 913.0;
    vec2 o = (fract(q) - 0.5 - (r2 - 0.5) * (1.0 - 3.0 * r * s)) / (s * r), t = vec2(cos(turn), sin(turn));
    float slim = 1.15 + 0.5 * r2.y, d = stoneAt(o, t, slim), side = clamp(0.5 + 0.62 * dot(o, sun1) * min(1.0, d), 0.0, 1.0);
    return vec4(side, 1.0 - smoothstep(0.84, 1.0, d), (1.0 - smoothstep(0.75, 1.35, stoneAt(o + sun1 * 0.42, t, slim))) * smoothstep(0.8, 1.0, d), r2.x);
}
vec3 pebbled(vec3 c, vec4 k, float fleck, float much) {
    c *= mix(vec3(1.0), vec3(0.60, 0.55, 0.52), k.z * 0.75 * much);
    vec3 body = k.w > 0.75 ? vec3(0.470, 0.500, 0.500) : mix(vec3(0.560, 0.535, 0.470), vec3(0.700, 0.590, 0.400), k.w);
    body *= mix(vec3(0.62, 0.62, 0.70), vec3(1.22, 1.17, 1.05), smoothstep(0.22, 0.80, k.x + (fleck - 0.5) * 0.15));
    return mix(c, body, k.y * much);
}

/** The sand: worn and damp patches, two faint ruts along the path, grain, and stones in drifts. "border" is above 0.5 on sand. */
vec3 sandPaint(vec3 c, vec2 p, float edge, float border, float fleck, float fine, float near, float sees) {
    if (near <= 0.0) return c;
    float worn = noise2(p * 0.75 + vec2(80.0, 3.0)) * 0.7 + fleck * 0.3 + (fine - 0.5) * 0.13 * seenAt(0.10, sees);
    vec3 was = c;
    c = mix(c, vec3(0.900, 0.785, 0.480), 0.42 * smoothstep(0.535, 0.580, worn));
    c *= mix(vec3(1.0), vec3(0.80, 0.77, 0.74), 0.55 * (1.0 - smoothstep(0.325, 0.380, worn)));
    float off = abs(p.x - pathX(p.y) + (noise2(vec2(p.y * 0.6, 7.0)) - 0.5) * 0.35), here = noise2(vec2(p.y * 0.33 + 9.0, p.x * 0.2)) + (fleck - 0.5) * 0.3, a = (off - 0.46) / 0.11, b = (off - 0.68) / 0.07;
    c *= mix(vec3(1.0), vec3(0.80, 0.77, 0.72), 0.75 * exp(-a * a) * smoothstep(0.25, 0.55, here));
    c *= 1.0 + 0.08 * exp(-b * b) * smoothstep(0.35, 0.60, here);
    c *= 1.0 + (noise2(p * 31.0) - 0.5) * 0.13 * seenAt(0.032, sees) + (fine - 0.5) * 0.10 * seenAt(0.10, sees);
    // Stones of three sizes, thickest beside the turf.
    float drift = 0.10 + 0.75 * smoothstep(0.42, 0.72, noise2(p * 0.38 + 50.0)) + 0.35 * (1.0 - smoothstep(0.60, 0.80, edge));
    float s1 = seenAt(0.022, sees), s2 = seenAt(0.054, sees), s3 = seenAt(0.128, sees);
    if (s1 > 0.0) c = pebbled(c, pebbleAt(p, 13.0, vec2(0.0044, -1.0), 11.0, 0.42 * drift, 0.006, 0.014), fleck, 0.65 * s1);
    if (s2 > 0.0) c = pebbled(c, pebbleAt(p, 5.2, vec2(-0.5328, -0.8462), 23.0, 0.40 * drift, 0.014, 0.034), fleck, 0.90 * s2);
    if (s3 > 0.0) c = pebbled(c, pebbleAt(p, 1.9, vec2(0.7654, -0.6435), 37.0, 0.24 * drift, 0.038, 0.080), fleck, s3);
    // Right beside the turf the sand lies in its shade.
    c *= mix(vec3(1.0), vec3(0.66, 0.70, 0.52), 0.70 * (1.0 - smoothstep(0.53, 0.60, border)));
    return mix(was, c, near);
}

/** The turf: dark clover, sunnier patches, larger ones on the hills, and a dark rim where it ends at sand ("rim"). */
vec3 turfPaint(vec3 c, vec2 p, float rim, float fleck, float fine, float near, float sees) {
    float clover = noise2(p * 0.30 + vec2(70.0, 12.0)) * 0.62 + noise2(p * 0.95 + vec2(5.0, 31.0)) * 0.38 + (fleck - 0.5) * 0.10 * near;
    c = mix(c, c * vec3(0.62, 0.80, 1.05), 0.75 * smoothstep(0.54, 0.60, clover));
    c = mix(c, c * vec3(1.22, 1.10, 0.90), 0.55 * (1.0 - smoothstep(0.33, 0.40, clover)));
    if (near < 1.0) {
        float broad = noise2(p * 0.075 + 31.0) * 0.6 + noise2(p * vec2(0.17, 0.21) + 9.0) * 0.4;
        c = mix(c, c * vec3(0.66, 0.84, 1.00), 0.60 * (1.0 - near) * smoothstep(0.53, 0.59, broad));
        c = mix(c, c * vec3(1.20, 1.10, 0.92), 0.50 * (1.0 - near) * (1.0 - smoothstep(0.38, 0.45, broad)));
    }
    c *= 1.0 + (fine - 0.5) * 0.34 * seenAt(0.10, sees);
    return c * mix(vec3(1.0), vec3(0.72, 0.84, 0.80), rim * 0.8);
}

/** Petals that have come down, most of them beside the turf. */
vec3 petalled(vec3 c, vec2 p, float edge, float much) {
    if (much <= 0.0) return c;
    vec2 q = p * 3.1, cell = floor(q); float h = hash1(cell + vec2(7.0, 91.0));
    if (h > 0.02 + 0.30 * (1.0 - smoothstep(0.60, 0.95, edge))) return c;
    vec2 r2 = hash2(cell + vec2(17.0, 5.0)), o = (fract(q) - 0.25 - 0.5 * r2) / 3.1; float turn = h * 431.0, wide = 0.017 + 0.012 * r2.y;
    o = vec2(o.x * cos(turn) + o.y * sin(turn), o.y * cos(turn) - o.x * sin(turn)) / wide;
    float k = abs(o.x), d = max(k, abs(o.y) / (0.62 * sqrt(max(0.02, 1.0 - k * k))));
    vec3 petal = r2.x > 0.95 ? vec3(0.44, 0.60, 0.88) : r2.x > 0.68 ? vec3(0.95, 0.70, 0.18) : vec3(0.93, 0.90, 0.80);
    return mix(c, petal * (0.86 + 0.20 * r2.y), (1.0 - smoothstep(0.8, 1.0, d)) * much);
}
`;
