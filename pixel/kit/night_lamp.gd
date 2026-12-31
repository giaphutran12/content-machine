class_name NightLamp
extends Node3D
## A lamp that emits from its own bulb. Flicker is three layers of noise; the swing moves 12 times a second,
## the same slow steps as the characters.

var light: Light3D
var flicker := 0.12
var swing := 0.0

var _energy := 1.0
var _noise := FastNoiseLite.new()
var _time := randf() * 100.0


static func create(source: Light3D, color: Color, energy: float, reach: float) -> NightLamp:
	var lamp := NightLamp.new()
	source.light_color = color
	source.light_energy = energy
	source.shadow_enabled = true
	source.shadow_blur = 1.4
	source.shadow_bias = 0.06
	if source is OmniLight3D:
		source.omni_range = reach
	elif source is SpotLight3D:
		source.spot_range = reach
	lamp.light = source
	lamp._energy = energy
	lamp._noise.frequency = 1.0
	lamp.add_child(source)
	return lamp


func add_bulb(size: Vector3, color: Color, glow: float) -> void:
	var bulb := MeshInstance3D.new()
	var box := BoxMesh.new()
	var paint := StandardMaterial3D.new()
	paint.albedo_color = Color.BLACK
	paint.emission_enabled = true
	paint.emission = color
	paint.emission_energy_multiplier = glow
	box.size = size
	box.material = paint
	bulb.mesh = box
	bulb.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	light.add_child(bulb)


func _process(delta: float) -> void:
	_time += delta
	var slow := _noise.get_noise_1d(_time * 1.3)
	var middle := _noise.get_noise_1d(_time * 6.0 + 50.0)
	var fast := _noise.get_noise_1d(_time * 19.0 + 90.0)
	light.light_energy = _energy * (1.0 + flicker * (slow * 0.5 + middle * 0.3 + fast * 0.2) * 2.0)
	if swing > 0.0:
		rotation.z = sin(floorf(_time * 12.0) / 12.0 * 1.7) * swing
