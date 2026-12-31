// Last pass: cool shadows, soft vignette.
shader_type canvas_item;

uniform sampler2D screen : hint_screen_texture, filter_nearest;
uniform float vignette = 0.55;
uniform vec3 shadows : source_color = vec3(0.05, 0.08, 0.17);

void fragment() {
	vec3 c = texture(screen, SCREEN_UV).rgb;
	float lum = dot(c, vec3(0.299, 0.587, 0.114));
	c += shadows * 0.16 * (1.0 - smoothstep(0.0, 0.35, lum));
	vec2 off = SCREEN_UV - 0.5;
	c *= 1.0 - vignette * smoothstep(0.25, 0.85, length(off) * 1.25);
	COLOR = vec4(c, 1.0);
}
