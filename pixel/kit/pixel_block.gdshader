// Real 3D blocks (walls, road, crates) painted with pixel tiles at the characters' density.
// Tile alpha is height: it becomes relief per art pixel. Optional puddles for the ground.
shader_type spatial;

uniform sampler2D tile : source_color, filter_nearest_mipmap_anisotropic, repeat_enable;
uniform vec3 tint : source_color = vec3(1.0);
uniform float density = 26.0;
uniform float relief = 1.0;
uniform float wet = 0.0;
uniform float puddles = 0.0;

varying vec3 world;
varying vec3 face;

void vertex() {
	world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	face = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
	vec2 i = floor(p), f = smoothstep(0.0, 1.0, fract(p));
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

// Expanding rain rings, one per cell, returned as a slope.
vec2 rings(vec2 p, float seed) {
	vec2 cell = floor(p);
	float start = hash(cell + seed);
	float age = fract(TIME * 1.1 + start);
	vec2 centre = cell + 0.3 + 0.4 * vec2(hash(cell + seed + 3.0), hash(cell + seed + 7.0));
	vec2 away = p - centre;
	float ring = 1.0 - smoothstep(0.0, 0.07, abs(length(away) - age * 0.4));
	return normalize(away + 0.0001) * ring * (1.0 - age);
}

void fragment() {
	vec3 side = abs(face);
	vec2 at;
	vec3 along_u, along_v;
	if (side.y > 0.5) { at = world.xz; along_u = vec3(1, 0, 0); along_v = vec3(0, 0, 1); }
	else if (side.x > 0.5) { at = vec2(world.z, -world.y); along_u = vec3(0, 0, 1); along_v = vec3(0, -1, 0); }
	else { at = vec2(world.x, -world.y); along_u = vec3(1, 0, 0); along_v = vec3(0, -1, 0); }

	vec2 size = vec2(textureSize(tile, 0));
	vec2 uv = at * density / size;
	vec4 art = texture(tile, uv);
	float right = texture(tile, uv + vec2(1.0 / size.x, 0.0)).a;
	float below = texture(tile, uv + vec2(0.0, 1.0 / size.y)).a;
	vec3 slope = (along_u * (art.a - right) + along_v * (art.a - below)) * relief * 1.1;

	vec2 texel = floor(at * density) / density;
	float pool = noise(texel * vec2(0.55, 1.1)) * 0.72 + noise(texel * 2.3 + 9.0) * 0.28;
	float water = puddles * smoothstep(0.52, 0.56, pool);
	vec2 drops = (rings(texel * 2.2, 1.0) + rings(texel * 3.1 + 5.0, 2.0)) * 0.09;
	vec3 bump = mix(slope, vec3(drops.x, 0.0, drops.y), water);

	NORMAL = normalize((VIEW_MATRIX * vec4(normalize(face + bump), 0.0)).xyz);
	// Water is a dark mirror: the picture above it, dimmed, not a grey film.
	ALBEDO = mix(art.rgb * tint * mix(1.0, 0.62, wet), vec3(0.62, 0.68, 0.78), water);
	METALLIC = water * 0.95;
	ROUGHNESS = mix(mix(0.95, 0.42, wet), 0.06, water);
	SPECULAR = mix(0.3, 0.75, max(wet * 0.7, water));
}
