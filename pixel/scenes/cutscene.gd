extends Node3D
## Plays one prepared scene file and quits. engine/pixel.py checks the file and records this.
##   godot --path pixel res://scenes/cutscene.tscn --write-movie out.avi -- --scene=ready.json --log=times.json

const WALK_SPEED := 1.37
const RUN_SPEED := 2.58

var _place := Place.new()
var _shots := Shots.new()
var _bubble := SpeechBubble.new()
var _people := {}
var _colors := {}
var _spoken: Array[Dictionary] = []
var _clock := 0.0
var _last_shot := ""


func _ready() -> void:
	DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_NO_FOCUS, true)
	var scene: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(_argument("scene")))
	# Letters land on whole pixels: the 16 px font is drawn 3x in wide frames and 4x in tall ones.
	var frame := get_window().content_scale_size
	get_window().content_scale_factor = mini(frame.x, frame.y) / 1080.0 * (2.0 if frame.y > frame.x else 1.5)
	_place.place = scene.place
	_place.raining = scene.weather == "rain"
	_place.sign_text = scene.sign
	add_child(_place)
	for person: Dictionary in scene.cast:
		var who := PixelActor.create(person.sheet, &"idle", &"e" if person.faces == "right" else &"w")
		who.position = Vector3(person.at, 0, 0.02 * _people.size())
		add_child(who)
		who.anim_finished.connect(func(move: StringName) -> void: who.play(&"pads" if move == &"catch" else &"idle"))
		_people[person.name] = who
		_colors[person.name] = Color(person.color)
	add_child(_shots)
	add_child(Film.new())
	add_child(_bubble)
	_frame_shot(scene.steps[0], 0.0)
	await _seconds(0.6)
	for step: Dictionary in scene.steps:
		await _play(step)
	_bubble.visible = false
	await _seconds(0.9)
	var log_file := FileAccess.open(_argument("log"), FileAccess.WRITE)
	log_file.store_string(JSON.stringify({seconds = _clock, spoken = _spoken}))
	log_file.close()
	get_tree().quit()


func _process(delta: float) -> void:
	_clock += delta
	# The system stops drawing a window that something else covers. The film must not freeze with it.
	if not DisplayServer.window_can_draw():
		RenderingServer.force_draw(false, delta)


func _argument(wanted: String) -> String:
	for argument in OS.get_cmdline_user_args():
		if argument.begins_with("--%s=" % wanted):
			return argument.split("=", true, 1)[1]
	push_error("missing --" + wanted)
	return ""


func _seconds(length: float) -> void:
	var until := _clock + length
	while _clock < until:
		await get_tree().process_frame


func _play(step: Dictionary) -> void:
	var who: PixelActor = _people.get(step.get("who", ""))
	_frame_shot(step, 0.0 if step.get("cut", false) else 1.1)
	match step.do:
		"say":
			_bubble.say(who, step.who, _colors[step.who], step.text)
			_bubble.speed = step.text.length() / maxf(0.4, step.typing)
			_spoken.append({step = step.index, at = _clock})
			who.play(&"talk")
			await _seconds(step.typing)
			who.play(&"idle")
			await _seconds(step.seconds - step.typing)
			_bubble.visible = false
			await _seconds(0.15)
		"walk", "run":
			_bubble.visible = false
			who.face(step.to - who.position.x)
			who.play(StringName(step.do))
			var speed := RUN_SPEED if step.do == "run" else WALK_SPEED
			while not is_equal_approx(who.position.x, step.to):
				await get_tree().process_frame
				who.position.x = move_toward(who.position.x, step.to, speed * get_process_delta_time())
			who.play(&"idle")
		"turn":
			who.face(1.0 if step.faces == "right" else -1.0)
			await _seconds(0.25)
		"act":
			await _act(who, StringName(step.move), step.seconds)
		"wait":
			await _seconds(step.seconds)


func _act(who: PixelActor, move: StringName, seconds: float) -> void:
	who.play(move, true)
	if move in [&"jab", &"cross"]:
		while await who.anim_event != &"hit":
			pass
		_land(who)
	await _seconds(seconds)


## A punch moves whoever is in reach: a partner holding pads, or the bag.
func _land(who: PixelActor) -> void:
	for target: PixelActor in _people.values() + [_place.bag]:
		if target == null or target == who:
			continue
		var gap := target.position.x - who.position.x
		if absf(gap) < 1.4 and signf(gap) == who.facing_sign() and (target == _place.bag or target.anim in [&"pads", &"catch"]):
			target.play(&"hit" if target == _place.bag else &"catch", true)
			target.flash()
			_shots.shake()
			return


func _frame_shot(step: Dictionary, seconds: float) -> void:
	var shot: String = step.get("shot", "")
	var who: PixelActor = _people.get(step.get("who", ""), _people.values()[0])
	var key := shot + String(step.get("who", "")) if shot != "talk" else shot
	if shot == "" or key == _last_shot:
		return
	_last_shot = key
	match shot:
		"close":
			_shots.close(who, seconds)
		"follow":
			_shots.follow(who, seconds)
		"talk":
			var near: Array[PixelActor] = []
			for other: PixelActor in _people.values():
				if absf(other.position.x - who.position.x) < 3.5:
					near.append(other)
			_shots.talk(near, seconds)
