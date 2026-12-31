class_name PixelWorld
extends RefCounted
## Small builders shared by every scene: blocks, backdrops, rain.

const BLOCK := preload("res://kit/pixel_block.gdshader")
const RAIN := preload("res://kit/rain.gdshader")
const ART_PIXEL := 0.03846


static func block(size: Vector3, centre: Vector3, tile: String, options := {}) -> MeshInstance3D:
	var paint := ShaderMaterial.new()
	paint.shader = BLOCK
	paint.set_shader_parameter("tile", load("res://assets/tiles/%s.png" % tile))
	for key: String in options:
		paint.set_shader_parameter(key, options[key])
	var mesh := BoxMesh.new()
	mesh.size = size
	mesh.material = paint
	var node := MeshInstance3D.new()
	node.mesh = mesh
	node.position = centre
	return node


## A far skyline: too far for lamps to reach, so it is drawn at its own brightness.
static func backdrop(picture: String, centre: Vector3, pixel: float, brightness: float) -> MeshInstance3D:
	var art: Texture2D = load("res://assets/tiles/%s.png" % picture)
	var paint := StandardMaterial3D.new()
	paint.albedo_texture = art
	paint.albedo_color = Color(brightness, brightness, brightness)
	paint.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	paint.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
	paint.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
	var quad := QuadMesh.new()
	quad.size = art.get_size() * pixel
	quad.material = paint
	var node := MeshInstance3D.new()
	node.mesh = quad
	node.position = centre
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return node


## One depth layer of rain. area is half the size of the box it falls from.
static func rain(centre: Vector3, area: Vector3, amount: int, strength: float) -> GPUParticles3D:
	var fall := ParticleProcessMaterial.new()
	fall.direction = Vector3(-0.09, -1.0, 0.0)
	fall.spread = 0.6
	fall.initial_velocity_min = 11.0
	fall.initial_velocity_max = 13.5
	fall.gravity = Vector3.ZERO
	fall.collision_mode = ParticleProcessMaterial.COLLISION_HIDE_ON_CONTACT
	var layer := _particles(centre, area, amount, strength, fall, Vector2(ART_PIXEL * 0.45, 0.34), 0.75)
	layer.collision_base_size = 0.05
	return layer


static func splashes(centre: Vector3, area: Vector3, amount: int) -> GPUParticles3D:
	var still := ParticleProcessMaterial.new()
	still.gravity = Vector3.ZERO
	still.scale_min = 0.55
	still.scale_max = 1.1
	var layer := _particles(centre, area, amount, 0.42, still, Vector2(7.0, 4.0) * ART_PIXEL * 0.75, 0.26)
	(layer.draw_pass_1 as QuadMesh).material.set_shader_parameter("splash", true)
	(layer.draw_pass_1 as QuadMesh).center_offset = Vector3(0.0, 1.5 * ART_PIXEL, 0.0)
	return layer


## Keeps rain from falling through a roof or the ground.
static func shelter(size: Vector3, centre: Vector3) -> GPUParticlesCollisionBox3D:
	var roof := GPUParticlesCollisionBox3D.new()
	roof.size = size
	roof.position = centre
	return roof


static func _particles(centre: Vector3, area: Vector3, amount: int, strength: float,
		motion: ParticleProcessMaterial, size: Vector2, life: float) -> GPUParticles3D:
	var look := ShaderMaterial.new()
	look.shader = RAIN
	look.set_shader_parameter("strength", strength)
	motion.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	motion.emission_box_extents = area
	var quad := QuadMesh.new()
	quad.size = size
	quad.material = look
	var layer := GPUParticles3D.new()
	layer.amount = amount
	layer.lifetime = life
	layer.preprocess = 1.0
	layer.process_material = motion
	layer.draw_pass_1 = quad
	layer.position = centre
	layer.visibility_aabb = AABB(-area - Vector3(2, 12, 2), area * 2.0 + Vector3(4, 14, 4))
	layer.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return layer
