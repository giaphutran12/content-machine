#!/bin/sh
# Download Godot 4.8 (MIT) once for pixel scenes. Nothing is installed system-wide. No account needed.
set -eu
home="${PIXEL_ENGINE_HOME:-$HOME/.cache/content-machine/godot-4.8}"
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) file=Godot_v4.8-stable_macos.arm64.zip; bin=Godot.app/Contents/MacOS/Godot
    sha=3df1db4f3b3ecfaf9d759166e3129881a3cf88e3c2ad9190cbd6d7831c42826aa13aa468e71d83c27368c6fabd0f5689b6902ce3ce350e60a04ac081ae8991b5 ;;
  Darwin-x86_64) file=Godot_v4.8-stable_macos.x86_64.zip; bin=Godot.app/Contents/MacOS/Godot
    sha=17bfb243272f764d2b29e3748f102ea9a4115b8f2dd40d88b951415b996d158b70dd79f9df3236bab06084ae06123e5374b098a4f84e6b070904f17c9e9eb5f8 ;;
  Linux-x86_64) file=Godot_v4.8-stable_linux.x86_64.zip; bin=Godot_v4.8-stable_linux.x86_64
    sha=3b56f9fe8f0ea24c9af9ed820d6f7897664aef4aa0fba5fa8cfc2ed6022782bba1a7a1ca69b940e680b0e942b3e154c651db1609c9eb9c96f31f2fad8352193b ;;
  Linux-aarch64|Linux-arm64) file=Godot_v4.8-stable_linux.arm64.zip; bin=Godot_v4.8-stable_linux.arm64
    sha=c137be7214ece88592209cb92d9b6e23c841941a2ddd919469232cff6acd284d9122cdec958bc791277da62b0520d828c370894601cbffc087054bcfa90a289c ;;
  *) echo "Pixel scenes need macOS or Linux" >&2; exit 1 ;;
esac
if [ ! -x "$home/godot" ]; then
  mkdir -p "$home"
  curl -fsSL --retry 3 -o "$home/$file" "https://github.com/godotengine/godot/releases/download/4.8-stable/$file"
  python3 -c 'import hashlib,sys; sys.exit(hashlib.sha512(open(sys.argv[1],"rb").read()).hexdigest() != sys.argv[2])' "$home/$file" "$sha" \
    || { rm -f "$home/$file"; echo "Godot checksum mismatch" >&2; exit 1; }
  python3 -m zipfile -e "$home/$file" "$home"
  rm -f "$home/$file"
  chmod -R u+x "$home/$bin"
  ln -sf "$home/$bin" "$home/godot"
fi
# A Linux server has no screen and often no graphics card. These two packages stand in for both.
if [ "$(uname -s)" = Linux ]; then
  if ! command -v xvfb-run >/dev/null || ! ls /usr/share/vulkan/icd.d/*.json >/dev/null 2>&1; then
    as_root=""; [ "$(id -u)" = 0 ] || as_root="sudo -n"
    { $as_root apt-get update -q && $as_root apt-get install -y -q xvfb xauth mesa-vulkan-drivers libvulkan1 libxcursor1 libxinerama1 libxrandr2 libxi6 libxkbcommon0 libgl1; } >/dev/null 2>&1 \
      || { echo "Run this once, then try again: sudo apt-get install xvfb xauth mesa-vulkan-drivers libvulkan1 libxcursor1 libxinerama1 libxrandr2 libxi6 libxkbcommon0 libgl1" >&2; exit 1; }
  fi
fi
echo "Pixel engine ready: $home/godot"
