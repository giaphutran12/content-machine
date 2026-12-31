extends Node
## Plays the game by itself: godot --path pixel -- --demo --stills=/some/folder
## Saves a picture at each step. Used to check the game after a change.

@onready var game := get_parent()

var _folder := ""


func _ready() -> void:
	DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_NO_FOCUS, true)
	for argument in OS.get_cmdline_user_args():
		if argument.begins_with("--stills="):
			_folder = argument.trim_prefix("--stills=")
	await _wait(1.2)
	await _still("1-street")
	game.walk_to = 0.35
	await _wait(2.2)
	await _still("2-walk")
	while absf(game.fighter.position.x - 0.35) > 0.05:
		await _wait(0.1)
	await _wait(0.5)
	game.press_talk()
	await _line("3-talk")
	await _line("4-reply")
	await _line("5-close")
	await _wait(1.0)
	await _still("6-choice")
	game.press_talk()
	await _line("7-ready")
	await _wait(1.6)
	for kind: StringName in [&"jab", &"jab", &"cross", &"jab", &"cross"]:
		game.punch(kind)
		await _wait(0.1)
		await _still("8-" + kind)
		await _wait(0.42)
	game.walk_to = 0.7
	await _wait(1.2)
	game.punch(&"cross")
	await _wait(0.25)
	await _still("9-bag")
	await _wait(1.6)
	print("demo fps: ", Engine.get_frames_per_second())
	get_tree().quit()


func _process(delta: float) -> void:
	if not DisplayServer.window_can_draw():  # covered by another window
		RenderingServer.force_draw(false, delta)


func _line(label: String) -> void:
	while game.bubble.is_typing():
		await _wait(0.05)
	await _wait(1.3)
	await _still(label)
	game.press_talk()
	await _wait(0.1)


func _wait(seconds: float) -> void:
	await get_tree().create_timer(seconds).timeout


func _still(label: String) -> void:
	if _folder != "":
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png(_folder.path_join(label + ".png"))
