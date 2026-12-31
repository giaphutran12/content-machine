class_name Place
extends Node3D
## A rainy Vietnamese street corner at night with one lit house: a boxing gym or a coffee shop.
## The game and the cutscene player both stand on it.

const LOOKS := {
	gym = {wall = "brick", tint = Color.WHITE, sign = "PHÒNG TẬP BOXING", neon = Color(1.0, 0.13, 0.10)},
	cafe = {wall = "plaster", tint = Color(0.55, 0.82, 0.74), sign = "CÀ PHÊ ĐÊM", neon = Color(0.10, 0.85, 0.62)},
}

var place := "gym"
var raining := true
var sign_text := ""
var bag: PixelActor

var _look: Dictionary


func _ready() -> void:
	_look = LOOKS[place]
	_build_night()
	_build_street()
	_build_house()
	if raining:
		_build_rain()


func _build_night() -> void:
	var sky := Environment.new()
	sky.background_mode = Environment.BG_COLOR
	sky.background_color = Color(0.012, 0.018, 0.042)
	sky.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	sky.ambient_light_color = Color(0.36, 0.48, 0.85)
	sky.ambient_light_energy = 0.16
	sky.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	sky.glow_enabled = true
	sky.glow_intensity = 0.7
	sky.glow_bloom = 0.04
	sky.glow_hdr_threshold = 1.0
	sky.glow_blend_mode = Environment.GLOW_BLEND_MODE_ADDITIVE
	sky.ssr_enabled = true
	sky.ssr_max_steps = 512
	sky.ssr_fade_out = 1.0
	sky.volumetric_fog_enabled = true
	sky.volumetric_fog_density = 0.012
	sky.volumetric_fog_albedo = Color(0.7, 0.8, 1.0)
	sky.volumetric_fog_length = 32.0
	sky.volumetric_fog_ambient_inject = 0.0
	var world := WorldEnvironment.new()
	world.environment = sky
	add_child(world)

	var moon := DirectionalLight3D.new()
	moon.light_color = Color(0.45, 0.6, 1.0)
	moon.light_energy = 0.12
	moon.light_volumetric_fog_energy = 0.0
	moon.rotation_degrees = Vector3(-48, 32, 0)
	moon.shadow_enabled = true
	add_child(moon)


func _build_street() -> void:
	var wet := 1.0 if raining else 0.25
	add_child(PixelWorld.block(Vector3(44, 1, 3.5), Vector3(0, -0.5, -0.75), "paving", {wet = 0.8 * wet, puddles = 0.8 * wet}))
	add_child(PixelWorld.block(Vector3(44, 1, 0.16), Vector3(0, -0.49, 1.08), "plaster", {wet = 0.6, tint = Color(0.7, 0.7, 0.72)}))
	add_child(PixelWorld.block(Vector3(44, 1, 12), Vector3(0, -0.66, 7.16), "asphalt", {wet = wet, puddles = wet}))
	add_child(PixelWorld.block(Vector3(44, 1, 26), Vector3(0, -0.52, -15.5), "asphalt", {wet = 1.0, puddles = 0.6}))
	add_child(PixelWorld.backdrop("city0", Vector3(6, 4.4, -17), 0.075, 0.75))
	add_child(PixelWorld.backdrop("city1", Vector3(-2, 8.0, -27), 0.115, 0.5))

	# The next house, across a narrow alley.
	add_child(PixelWorld.block(Vector3(7, 6.4, 4), Vector3(11.2, 3.2, -4.5), "plaster", {wet = 0.4, tint = Color(0.62, 0.74, 0.82)}))
	add_child(PixelWorld.block(Vector3(3.0, 2.5, 0.12), Vector3(10.2, 1.25, -2.46), "shutter", {wet = 0.5}))

	# Street lamp.
	add_child(PixelWorld.block(Vector3(0.14, 5.0, 0.14), Vector3(6.2, 2.5, -1.9), "shutter", {relief = 0.0}))
	add_child(PixelWorld.block(Vector3(0.10, 0.10, 1.5), Vector3(6.2, 4.95, -1.2), "shutter", {relief = 0.0}))
	var street := SpotLight3D.new()
	street.spot_angle = 48.0
	street.spot_attenuation = 0.7
	street.rotation_degrees.x = -90
	street.light_volumetric_fog_energy = 3.0
	var lamp := NightLamp.create(street, Color(1.0, 0.64, 0.32), 10.0, 8.0)
	lamp.position = Vector3(6.2, 4.82, -0.45)
	lamp.flicker = 0.05
	lamp.add_bulb(Vector3(0.22, 0.22, 0.10), Color(1.0, 0.72, 0.4), 6.0)
	add_child(lamp)

	_add_prop("motorbike", Vector3(4.7, 0, -1.1))
	_add_prop("plant", Vector3(3.0, 0, -1.95))
	_add_prop("plant", Vector3(-5.9, 0, -1.9))


func _build_house() -> void:
	# Facade with a door and a window left open for the light inside.
	var wall := {wet = 0.25, tint = _look.tint}
	for part: Array in [
		[Vector3(3.6, 5.2, 0.4), Vector3(-7.0, 2.6, -2.5)],
		[Vector3(1.5, 5.2, 0.4), Vector3(-3.05, 2.6, -2.5)],
		[Vector3(1.4, 2.7, 0.4), Vector3(-4.5, 3.85, -2.5)],
		[Vector3(1.8, 1.0, 0.4), Vector3(-1.4, 0.5, -2.5)],
		[Vector3(1.8, 2.7, 0.4), Vector3(-1.4, 3.85, -2.5)],
		[Vector3(4.2, 5.2, 0.4), Vector3(1.6, 2.6, -2.5)],
	]:
		add_child(PixelWorld.block(part[0], part[1], _look.wall, wall))
	add_child(PixelWorld.block(Vector3(12.9, 0.25, 0.7), Vector3(-2.55, 5.3, -2.45), "plaster", {wet = 0.6}))
	add_child(PixelWorld.block(Vector3(0.4, 5.2, 6), Vector3(3.5, 2.6, -5.7), "plaster", {wet = 0.3}))
	add_child(PixelWorld.block(Vector3(2.4, 2.5, 0.1), Vector3(1.9, 1.25, -2.27), "shutter", {wet = 0.4}))
	for bar in 4:
		add_child(PixelWorld.block(Vector3(0.05, 1.5, 0.05), Vector3(-2.0 + bar * 0.4, 1.75, -2.35), "shutter", {relief = 0.0}))
	# Back room.
	add_child(PixelWorld.block(Vector3(9, 5, 0.2), Vector3(-3, 2.5, -5.4), "plaster", {tint = Color(0.95, 0.8, 0.6)}))
	_add_prop("heavybag" if place == "gym" else "plant", Vector3(-1.5, -0.3 if place == "gym" else 0.85, -4.2))
	var inside := OmniLight3D.new()
	var room := NightLamp.create(inside, Color(1.0, 0.72, 0.38), 4.5, 7.0)
	room.position = Vector3(-3.0, 2.6, -3.9)
	room.flicker = 0.03
	add_child(room)

	# Tin awning on two posts, with the working bulb under it.
	var awning := PixelWorld.block(Vector3(5.6, 0.08, 3.0), Vector3(-0.2, 3.25, -0.95), "tin", {wet = 0.7})
	awning.rotation_degrees.x = 7.0
	add_child(awning)
	for x: float in [-2.9, 2.5]:
		add_child(PixelWorld.block(Vector3(0.09, 3.1, 0.09), Vector3(x, 1.55, 0.35), "shutter", {relief = 0.0}))
	var bulb := OmniLight3D.new()
	bulb.position.y = -0.62
	bulb.light_volumetric_fog_energy = 1.6
	bulb.omni_attenuation = 1.1
	var work := NightLamp.create(bulb, Color(1.0, 0.72, 0.42), 2.3, 6.0)
	work.position = Vector3(-0.1, 3.15, 0.25)
	work.swing = 0.10
	work.add_bulb(Vector3(0.11, 0.15, 0.11), Color(1.0, 0.78, 0.45), 5.0)
	work.add_child(PixelWorld.block(Vector3(0.03, 0.5, 0.03), Vector3(0, -0.27, 0), "shutter", {relief = 0.0}))
	add_child(work)

	# Neon sign.
	var letters := TextMesh.new()
	letters.text = sign_text if sign_text != "" else String(_look.sign)
	letters.font = SpeechBubble.pixel_font
	letters.font_size = 16
	letters.pixel_size = PixelWorld.ART_PIXEL * 1.3
	letters.depth = 0.05
	var tube := StandardMaterial3D.new()
	tube.albedo_color = Color.BLACK
	tube.emission_enabled = true
	tube.emission = _look.neon
	tube.emission_energy_multiplier = 3.2
	letters.material = tube
	var sign_board := MeshInstance3D.new()
	sign_board.mesh = letters
	sign_board.position = Vector3(-0.2, 4.2, -2.2)
	sign_board.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(sign_board)
	var neon := NightLamp.create(OmniLight3D.new(), _look.neon, 3.0, 5.0)
	neon.position = Vector3(-0.2, 4.15, -1.5)
	neon.flicker = 0.25
	add_child(neon)

	if place == "gym":
		bag = _add_prop("heavybag", Vector3(1.75, 0.1, -0.35))
		bag.anim_finished.connect(func(_anim: StringName) -> void: bag.play(&"idle"))
		_add_prop("stool", Vector3(-2.1, 0, -0.9))
	else:
		for x: float in [-2.2, 1.75]:
			_add_prop("table", Vector3(x, 0, -0.95))
			_add_prop("stool", Vector3(x - 0.62, 0, -0.8))
			_add_prop("stool", Vector3(x + 0.62, 0, -0.75))


func _build_rain() -> void:
	add_child(PixelWorld.rain(Vector3(0, 7.2, -7), Vector3(13, 0.5, 3.5), 900, 0.30))
	add_child(PixelWorld.rain(Vector3(0, 7.2, 0.2), Vector3(11, 0.5, 1.8), 620, 0.34))
	add_child(PixelWorld.rain(Vector3(0, 7.2, 1.9), Vector3(9, 0.5, 0.4), 130, 0.22))
	add_child(PixelWorld.shelter(Vector3(5.6, 0.6, 3.0), Vector3(-0.2, 3.3, -0.95)))
	add_child(PixelWorld.shelter(Vector3(44, 1, 40), Vector3(0, -0.6, 0)))
	add_child(PixelWorld.splashes(Vector3(0, -0.15, 2.8), Vector3(10, 0, 1.5), 70))
	add_child(PixelWorld.splashes(Vector3(6.4, 0.0, -0.6), Vector3(3.4, 0, 1.4), 24))
	# Water running off the awning's edge.
	var drips := PixelWorld.rain(Vector3(-0.2, 3.05, 0.6), Vector3(2.75, 0, 0.01), 24, 0.3)
	(drips.process_material as ParticleProcessMaterial).initial_velocity_min = 3.0
	(drips.process_material as ParticleProcessMaterial).initial_velocity_max = 4.0
	(drips.process_material as ParticleProcessMaterial).gravity = Vector3(0, -9.8, 0)
	(drips.process_material as ParticleProcessMaterial).direction = Vector3.DOWN
	(drips.draw_pass_1 as QuadMesh).size = Vector2(PixelWorld.ART_PIXEL * 0.45, 0.12)
	add_child(drips)
	add_child(PixelWorld.splashes(Vector3(-0.2, 0.0, 0.62), Vector3(2.75, 0, 0.05), 11))


func _add_prop(sheet: String, at: Vector3) -> PixelActor:
	var prop := PixelActor.create(sheet)
	prop.position = at
	add_child(prop)
	return prop
