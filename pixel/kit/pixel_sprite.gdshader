// A flat pixel picture that takes real 3D light. The art keeps its pixels, the light stays smooth.
shader_type spatial;
render_mode cull_disabled, specular_disabled;

uniform sampler2D atlas : source_color, filter_nearest;
uniform sampler2D normal_atlas : filter_nearest;
uniform sampler2D emissive_atlas : source_color, filter_nearest;
uniform vec4 region = vec4(0.0, 0.0, 1.0, 1.0);
uniform float glow = 5.0;
uniform float flash = 0.0;

void vertex() {
	UV = region.xy + UV * region.zw;
}

void fragment() {
	vec4 art = texture(atlas, UV);
	ALPHA = art.a;
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	ALBEDO = art.rgb;
	vec3 relief = normalize(mix(texture(normal_atlas, UV).rgb * 2.0 - 1.0, vec3(0.0, 0.0, 1.0), 0.4));
	NORMAL = normalize((VIEW_MATRIX * vec4(relief, 0.0)).xyz);
	vec4 lit = texture(emissive_atlas, UV);
	EMISSION = lit.rgb * lit.a * glow + art.rgb * flash;
}

// Wrapped light: a lamp slightly behind a flat figure still rims it instead of leaving it black.
void light() {
	float facing = clamp(dot(NORMAL, LIGHT) * 0.65 + 0.35, 0.0, 1.0);
	// Rolls off near a lamp, so a lit face keeps its own colours instead of burning to yellow.
	vec3 lit = facing * ATTENUATION * LIGHT_COLOR / PI;
	DIFFUSE_LIGHT += lit / (1.0 + 0.45 * max(lit.r, max(lit.g, lit.b)));
}
