class_name Shots
extends Node3D
## Camera moves by name. Phantom Camera does the moving; this decides where to stand for each frame shape.

const FOV := 33.0
const TILT := -2.0

var camera := Camera3D.new()

var _lens := CameraAttributesPractical.new()
var _shake := 0.0
var _turn := 0
var _current: PhantomCamera3D


func _ready() -> void:
	add_child(camera)
	camera.attributes = _lens
	_lens.dof_blur_far_enabled = true
	_lens.dof_blur_amount = 0.07
	camera.add_child(PhantomCameraHost.new())


## Follow one person along the street.
func follow(who: PixelActor, seconds := 1.3) -> void:
	var offset := Vector3(-0.8 * _wideness(), 2.05, 10.4)
	var shot := _start(who.position + offset, seconds)
	shot.follow_mode = PhantomCamera3D.FollowMode.SIMPLE
	shot.follow_target = who
	shot.follow_offset = offset
	shot.follow_damping_value = Vector3(0.5, 0.5, 0.5)
	# Smoothing starts a moment later, so the shot opens in place instead of drifting in.
	get_tree().create_timer(0.1).timeout.connect(func() -> void:
		if is_instance_valid(shot):
			shot.follow_damping = true)


## Everyone in the conversation, with room for the bubble.
func talk(people: Array[PixelActor], seconds := 1.3) -> void:
	var left := INF
	var right := -INF
	for who in people:
		left = minf(left, who.position.x)
		right = maxf(right, who.position.x)
	var far := maxf(6.4, _distance_for(right - left + 1.5))
	_start(Vector3((left + right) * 0.5, 1.45 + far * 0.05, far), seconds)


## One face.
func close(who: PixelActor, seconds := 0.9) -> void:
	var far := maxf(3.6, _distance_for(1.7))
	_start(Vector3(who.position.x + 0.35 * who.facing_sign() * _wideness(), 1.72, far), seconds)


func shake() -> void:
	_shake = 1.0


func _wideness() -> float:
	return clampf(_aspect() / 1.7, 0.3, 1.0)


func _aspect() -> float:
	return get_viewport().get_visible_rect().size.aspect()


func _distance_for(width: float) -> float:
	return width / _aspect() / (2.0 * tan(deg_to_rad(FOV * 0.5)))


func _start(at: Vector3, seconds: float) -> PhantomCamera3D:
	_turn += 1
	var shot := PhantomCamera3D.new()
	var lens := Camera3DResource.new()
	lens.fov = FOV
	shot.camera_3d_resource = lens
	var move := PhantomCameraTween.new()
	move.duration = seconds
	move.transition = PhantomCameraTween.TransitionType.SINE
	shot.tween_resource = move
	shot.position = at
	shot.rotation_degrees.x = TILT
	add_child(shot)
	shot.priority = _turn
	if _current != null:
		get_tree().create_timer(seconds + 0.5).timeout.connect(_current.queue_free)
	_current = shot
	return shot


func _process(delta: float) -> void:
	_lens.dof_blur_far_distance = camera.position.z + 4.5
	_lens.dof_blur_far_transition = 8.0
	_shake = maxf(0.0, _shake - delta * 5.0)
	camera.h_offset = randi_range(-1, 1) * _shake * 0.04
	camera.v_offset = randi_range(-1, 1) * _shake * 0.03
