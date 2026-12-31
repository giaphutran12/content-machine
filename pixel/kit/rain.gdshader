// Raindrops and splashes: invisible in the dark, bright where they cross a lamp.
shader_type spatial;
render_mode blend_add, depth_draw_never, cull_disabled, shadows_disabled, ambient_light_disabled, specular_disabled;

uniform bool splash = false;
uniform float strength = 0.5;
varying float age;

void vertex() {
	age = INSTANCE_CUSTOM.y;
}

void fragment() {
	float shape = 1.0;
	if (splash) {
		// Three hand-placed frames on a 7x4 pixel grid.
		vec2 p = floor(vec2(UV.x * 7.0, (1.0 - UV.y) * 4.0));
		float side = abs(p.x - 3.0);
		if (age < 0.33) shape = float(side < 0.5 && p.y < 2.0);
		else if (age < 0.66) shape = float((side == 1.0 && p.y == 1.0) || (side == 2.0 && p.y == 2.0) || (side == 1.0 && p.y == 0.0));
		else shape = float((side == 3.0 && p.y == 1.0) || (side == 2.0 && p.y == 0.0));
	}
	ALBEDO = vec3(0.75, 0.85, 1.0);
	ALPHA = shape * strength;
}

void light() {
	// Capped, so a drop beside the bulb does not flare like a lamp of its own.
	DIFFUSE_LIGHT += min(ATTENUATION * LIGHT_COLOR / PI, vec3(0.9));
}
