class_name Film
extends CanvasLayer
## The grade over the whole picture.

func _init() -> void:
	layer = 1
	var grade := ColorRect.new()
	var paint := ShaderMaterial.new()
	paint.shader = preload("res://kit/grade.gdshader")
	grade.material = paint
	grade.set_anchors_preset(Control.PRESET_FULL_RECT)
	grade.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(grade)
