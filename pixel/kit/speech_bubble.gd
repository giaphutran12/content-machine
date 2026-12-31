class_name SpeechBubble
extends CanvasLayer
## Cream pixel bubble that follows a speaker's head, with the name above it and a stepped tail.

const PIXEL := 4.0
const PAPER := Color("f3e7cb")
const EDGE := Color("1a1220")
const INK := Color("241a26")
const WIDEST := 380.0

static var pixel_font := _crisp(load("res://assets/fonts/VT323.ttf"))

var speaker: PixelActor
var speed := 42.0  # letters per second

var _board := Control.new()
var _name := Label.new()
var _text := Label.new()
var _shown := 0.0
var _paper := Vector2.ZERO


static func _crisp(font: FontFile) -> FontFile:
	font.antialiasing = TextServer.FONT_ANTIALIASING_NONE
	font.hinting = TextServer.HINTING_NONE
	font.subpixel_positioning = TextServer.SUBPIXEL_POSITIONING_DISABLED
	return font


func _init() -> void:
	layer = 5
	visible = false
	add_child(_board)
	_board.draw.connect(_draw_board)
	for label: Label in [_name, _text]:
		label.add_theme_font_override("font", pixel_font)
		label.add_theme_font_size_override("font_size", 32)
		_board.add_child(label)
	_text.add_theme_color_override("font_color", INK)
	_text.add_theme_constant_override("line_spacing", -4)
	_name.add_theme_color_override("font_outline_color", EDGE)
	_name.add_theme_constant_override("outline_size", 8)


func say(who: PixelActor, title: String, color: Color, words: String) -> void:
	speaker = who
	_name.text = title
	_name.add_theme_color_override("font_color", color)
	_text.text = words
	_text.autowrap_mode = TextServer.AUTOWRAP_OFF
	_text.size = Vector2.ZERO
	var size := pixel_font.get_multiline_string_size(words, HORIZONTAL_ALIGNMENT_LEFT, WIDEST, 32)
	_text.autowrap_mode = TextServer.AUTOWRAP_WORD
	_text.custom_minimum_size = Vector2(minf(size.x + 4.0, WIDEST + 4.0), 0)
	_text.size = _text.custom_minimum_size
	_paper = Vector2(_text.custom_minimum_size.x, size.y)
	_text.visible_characters = 0
	_shown = 0.0
	visible = true
	_place()


func is_typing() -> bool:
	return _text.visible_characters < _text.text.length()


func finish() -> void:
	_shown = _text.text.length()
	_text.visible_characters = _text.text.length()


func _process(delta: float) -> void:
	if not visible:
		return
	_shown += delta * speed
	_text.visible_characters = mini(int(_shown), _text.text.length())
	_place()


func _place() -> void:
	var camera := get_viewport().get_camera_3d()
	if camera == null or speaker == null:
		return
	var head := camera.unproject_position(speaker.global_position + Vector3(0, speaker.height + 0.12, 0))
	var frame := _board.get_viewport_rect().size
	var padding := Vector2(18, 10)
	_board.size = _paper + padding * 2.0
	_text.position = padding + Vector2(2, 0)
	_name.position = Vector2(6, -36)
	var corner := head - Vector2(_board.size.x * 0.5, _board.size.y + 24.0)
	corner = corner.clamp(Vector2(20, 52), (frame - _board.size - Vector2(20, 40)).max(Vector2(20, 52)))
	_board.position = (corner / PIXEL).round() * PIXEL
	_board.set_meta("tail", clampf(head.x - _board.position.x, 28.0, _board.size.x - 28.0))
	_board.queue_redraw()


func _draw_board() -> void:
	var size := _board.size
	var p := PIXEL
	_board.draw_rect(Rect2(p, -p, size.x - 2 * p, size.y + 2 * p), EDGE)
	_board.draw_rect(Rect2(-p, p, size.x + 2 * p, size.y - 2 * p), EDGE)
	_board.draw_rect(Rect2(0, 0, size.x, size.y), EDGE)
	var tail: float = roundf(float(_board.get_meta("tail", 40.0)) / p) * p
	for step in 4:
		_board.draw_rect(Rect2(tail - (4 - step) * p, size.y + step * p, (8 - step * 2) * p, 2 * p), EDGE)
	_board.draw_rect(Rect2(p, 0, size.x - 2 * p, size.y), PAPER)
	_board.draw_rect(Rect2(0, p, size.x, size.y - 2 * p), PAPER)
	for step in 3:
		_board.draw_rect(Rect2(tail - (3 - step) * p, size.y + step * p, (6 - step * 2) * p, p), PAPER)
	_board.draw_rect(Rect2(p, size.y - p, size.x - 2 * p, p), PAPER.darkened(0.12))

