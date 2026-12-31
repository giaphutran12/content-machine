extends Node3D
## The same street as a small game: walk, talk to the coach, hit the pads or the bag.

const WALK_SPEED := 1.37  # from the sheet: the speed at which the feet do not slide
const RUN_SPEED := 2.58
const REACH := 1.35
const STREET := Vector2(-7.5, 7.5)
const TALK := preload("res://dialogue/gym_night.dialogue")
const NAMES := {"Fighter": Color("7fc4ff"), "Coach": Color("ffb45a")}

var place := Place.new()
var shots := Shots.new()
var fighter: PixelActor
var coach: PixelActor
var bubble := SpeechBubble.new()
var help := Label.new()

var talking := false
var choosing := false
var punching := false
var pads_up := false
var walk_to := NAN  # set by the demo to walk without a keyboard

var _take_answer := false

signal _advance


func _ready() -> void:
	_bind_keys()
	add_child(place)
	coach = _add_person("coach", &"e", Vector3(-0.9, 0, 0))
	fighter = _add_person("fighter", &"w", Vector3(6.6, 0, 0.05))
	fighter.anim_event.connect(_on_fighter_event)
	fighter.anim_finished.connect(func(_anim: StringName) -> void: punching = false)
	coach.anim_finished.connect(func(_anim: StringName) -> void: coach.play(&"pads"))
	add_child(shots)
	shots.follow(fighter, 0.0)
	add_child(Film.new())
	add_child(bubble)
	_add_help()
	if "--demo" in OS.get_cmdline_user_args():
		add_child(preload("res://scenes/demo.gd").new())


func _add_person(sheet: String, look: StringName, at: Vector3) -> PixelActor:
	var who := PixelActor.create(sheet, &"idle", look)
	who.position = at
	add_child(who)
	return who


func _add_help() -> void:
	help.add_theme_font_override("font", SpeechBubble.pixel_font)
	help.add_theme_font_size_override("font_size", 32)
	help.add_theme_color_override("font_color", Color("d9cfb8"))
	help.add_theme_color_override("font_outline_color", Color("0b0d18"))
	help.add_theme_constant_override("outline_size", 8)
	help.position = Vector2(24, 18)
	var top := CanvasLayer.new()
	top.layer = 4
	top.add_child(help)
	add_child(top)


# ---- play

func _bind_keys() -> void:
	var keys := {left = [KEY_A, KEY_LEFT], right = [KEY_D, KEY_RIGHT], run = [KEY_SHIFT], talk = [KEY_E, KEY_SPACE],
		jab = [KEY_J], cross = [KEY_K], up = [KEY_W, KEY_UP], down = [KEY_S, KEY_DOWN]}
	for action: String in keys:
		InputMap.add_action(action)
		for code: Key in keys[action]:
			var key := InputEventKey.new()
			key.physical_keycode = code
			InputMap.action_add_event(action, key)


func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("talk"):
		press_talk()
	elif event.is_action_pressed("jab"):
		punch(&"jab")
	elif event.is_action_pressed("cross"):
		punch(&"cross")


func press_talk() -> void:
	if choosing:
		_take_answer = true
	elif talking:
		_advance.emit()
	elif _near(coach, 2.2):
		_talk("arrive")


func punch(kind: StringName) -> void:
	if talking or punching:
		return
	punching = true
	fighter.play(kind, true)


func _near(other: PixelActor, reach: float) -> bool:
	return absf(other.position.x - fighter.position.x) < reach


func _process(delta: float) -> void:
	if talking:
		return
	help.text = "E  talk" if _near(coach, 2.2) and not pads_up else "A D  walk    SHIFT  run    J K  punch"
	if punching:
		return
	var direction := Input.get_axis("left", "right")
	if not is_nan(walk_to):
		direction = signf(walk_to - fighter.position.x) if absf(walk_to - fighter.position.x) > 0.03 else 0.0
	if direction == 0.0:
		fighter.play(&"guard" if pads_up and _near(coach, 2.2) else &"idle")
		return
	var running := Input.is_action_pressed("run")
	fighter.face(direction)
	fighter.play(&"run" if running else &"walk")
	fighter.position.x = clampf(
		fighter.position.x + direction * (RUN_SPEED if running else WALK_SPEED) * delta, STREET.x, STREET.y)


func _on_fighter_event(event: StringName) -> void:
	if event != &"hit":
		return
	for target: PixelActor in [coach, place.bag]:
		var gap := target.position.x - fighter.position.x
		if absf(gap) > REACH or signf(gap) != fighter.facing_sign() or (target == coach and not pads_up):
			continue
		target.play(&"catch" if target == coach else &"hit", true)
		target.flash()
		shots.shake()
			return


func _talk(cue: String) -> void:
	talking = true
	help.text = ""
	fighter.play(&"idle")
	fighter.face(coach.position.x - fighter.position.x)
	coach.face(fighter.position.x - coach.position.x)
	var line: DialogueLine = await DialogueManager.get_next_dialogue_line(TALK, cue)
	while line != null:
		if line.has_tag("close"):
			shots.close(coach if line.character == "Coach" else fighter)
		else:
			shots.talk([coach, fighter])
		await _speak(line.character, line.text)
		var next := line.next_id
		if not line.responses.is_empty():
			next = await _choose(line.responses)
		line = await DialogueManager.get_next_dialogue_line(TALK, next)
	bubble.visible = false
	pads_up = true
	coach.play(&"pads")
	shots.follow(fighter)
	talking = false


func _speak(who: String, words: String) -> void:
	coach.play(&"talk" if who == "Coach" else &"idle")
	bubble.say(coach if who == "Coach" else fighter, who, NAMES[who], words)
	await _advance
	if bubble.is_typing():
		bubble.finish()
		await _advance


func _choose(options: Array) -> String:
	shots.talk([coach, fighter])
	coach.play(&"idle")
	var picked := 0
	choosing = true
	while true:
		var lines := PackedStringArray()
		for i in options.size():
			lines.append(("> " if i == picked else "  ") + options[i].text)
		bubble.say(fighter, "Fighter", NAMES.Fighter, "\n".join(lines))
		bubble.finish()
		while true:
			await get_tree().process_frame
			if Input.is_action_just_pressed("up") or Input.is_action_just_pressed("down"):
				picked = wrapi(picked + (1 if Input.is_action_just_pressed("down") else -1), 0, options.size())
				break
			if _take_answer:
				_take_answer = false
				choosing = false
				return options[picked].next_id
	return ""

