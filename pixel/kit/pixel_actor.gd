class_name PixelActor
extends Node3D
## Plays a SpriteKiln sheet (or any sheet with the same JSON) as a flat picture standing in the 3D world.
## Position is the point between the feet. Movement is smooth; poses change at the sheet's own slow rhythm.

signal anim_event(event: StringName)
signal anim_finished(anim: StringName)

const SHADER := preload("res://kit/pixel_sprite.gdshader")

var anim := &""
var facing := &"s"
var height := 2.0

var _clips: Dictionary
var _frames: Dictionary
var _atlas_size: Vector2
var _clip: Dictionary
var _index := 0
var _clock := 0.0
var _picture := MeshInstance3D.new()
var _material := ShaderMaterial.new()


static func create(sheet: String, first_anim := &"idle", look := &"s") -> PixelActor:
	var actor := PixelActor.new()
	actor._load_sheet(sheet if sheet.contains("/") else "res://assets/sprites/" + sheet)
	actor.facing = look
	actor.play(first_anim)
	return actor


func _load_sheet(path: String) -> void:
	var data: Dictionary = _read(path + ".json")
	var kiln: Dictionary = data.spritekiln
	_frames = data.frames
	_clips = kiln.animations
	var atlas: Texture2D = _picture_at(path + ".png")
	_atlas_size = atlas.get_size()
	_material.shader = SHADER
	_material.set_shader_parameter("atlas", atlas)
	_material.set_shader_parameter("normal_atlas", _picture_at(path + "_normal.png"))
	_material.set_shader_parameter("emissive_atlas", _picture_at(path + "_emissive.png"))
	var unit: float = kiln.camera.world_units_per_px
	var cell: float = kiln.frame_size
	var quad := QuadMesh.new()
	quad.size = Vector2.ONE * cell * unit
	quad.material = _material
	_picture.mesh = quad
	_picture.position = Vector3(cell * 0.5 - float(kiln.pivot.x), float(kiln.pivot.y) - cell * 0.5, 0.0) * unit
	_picture.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_DOUBLE_SIDED
	add_child(_picture)


## Sheets inside the project are imported; a character made for one film is read straight from its folder.
static func _read(path: String) -> Dictionary:
	if path.begins_with("res://"):
		return (load(path) as JSON).data
	return JSON.parse_string(FileAccess.get_file_as_string(path))


static func _picture_at(path: String) -> Texture2D:
	if path.begins_with("res://"):
		return load(path)
	return ImageTexture.create_from_image(Image.load_from_file(path))


func play(next: StringName, restart := false) -> void:
	if next == anim and not restart:
		return
	anim = next
	_index = 0
	_clock = 0.0
	_show_frame(true)


func has_move(move: StringName) -> bool:
	return _clips.has(move)


func face(direction: float) -> void:
	var wanted := &"e" if direction > 0.0 else &"w"
	if direction != 0.0 and wanted != facing:
		facing = wanted
		_show_frame(false)


func facing_sign() -> float:
	return -1.0 if facing == &"w" else 1.0


func flash() -> void:
	_material.set_shader_parameter("flash", 0.9)
	await get_tree().create_timer(0.07).timeout
	_material.set_shader_parameter("flash", 0.0)


func _process(delta: float) -> void:
	_clock += delta * 1000.0
	while _clock >= float(_clip.durations[_index]):
		_clock -= float(_clip.durations[_index])
		if _index + 1 < _clip.frames.size():
			_index += 1
		elif _clips[anim].loop:
			_index = 0
		else:
			_clock = 0.0
			set_process(false)
			anim_finished.emit(anim)
			return
		_show_frame(true)


func _show_frame(with_events: bool) -> void:
	_clip = _clips[anim].directions[facing]
	set_process(true)
	var cell: Dictionary = _frames[_clip.frames[_index]].frame
	_material.set_shader_parameter("region", Vector4(
		cell.x / _atlas_size.x, cell.y / _atlas_size.y, cell.w / _atlas_size.x, cell.h / _atlas_size.y))
	if with_events:
		for event in _clip.events.get(str(_index), []):
			anim_event.emit(StringName(event))
