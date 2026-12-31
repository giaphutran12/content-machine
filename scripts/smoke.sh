#!/bin/sh
set -eu
pkg=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
py="${PYTHON:-$pkg/.venv/bin/python}"
base=$(mktemp -d "${TMPDIR:-/tmp}/content-machine-smoke.XXXXXX")
echo "Synthetic job: $base"
mkdir "$base/raw" "$base/job"
ffmpeg -v error -f lavfi -i testsrc2=s=640x360:r=30:d=20 -f lavfi -i anoisesrc=color=pink:amplitude=0.015:d=20 -c:a aac -c:v libx264 -pix_fmt yuv420p "$base/raw/motion.mp4"
ffmpeg -v error -f lavfi -i "aevalsrc=0.12*sin(2*PI*330*t)*(between(mod(t\,2)\,0.10\,0.24)+between(mod(t\,2)\,0.35\,0.44)+between(mod(t\,2)\,0.56\,0.72)+between(mod(t\,2)\,0.83\,0.94)):s=48000:d=14" -c:a pcm_s16le "$base/raw/test-voice.wav"
ffmpeg -v error -f lavfi -i "sine=frequency=220:duration=3:sample_rate=48000" -c:a pcm_s16le "$base/job/instrumental.wav"
cd "$base/job"
"$py" -B "$pkg/engine/cli.py" inventory "$base/raw" --expect 2
PYTHONPATH="$pkg/engine" "$py" -B - <<'PY'
from pathlib import Path
from sources import read, save
j=Path.cwd()
p=j/'words';p.mkdir()
f=read(j/'inventory.json')['files']['test-voice.wav']
words=[[round(2*i+a,3),round(2*i+b,3),t] for i in range(6) for a,b,t in [(0.10,0.24,'Synthetic'),(0.35,0.44,'um'),(0.56,0.72,'fixture'),(0.83,0.94,'only.')]]
save(p/(f['sha256']+'.json'),{'name':'test-voice.wav','model':'fixture','words':words})
g=read(j/"inventory.json")["files"]["motion.mp4"];save(p/(g["sha256"]+".json"),{"name":"motion.mp4","model":"fixture","words":[]})
PY
"$py" -B "$pkg/engine/cli.py" framework "$base/raw"
PYTHONPATH="$pkg/engine" "$py" -B - <<'PY'
from pathlib import Path
from sources import read, save
p=Path('story.template.json')
story=read(p); story.update(dict(strongest='motion.mp4',discarded=[],required=[],instrumental=True,cuts=['Reviewed interior fixture hesitation removed at measured quiet joins.'],beats=[
dict(id=i,phase=phase,thoughts=[dict(takes=[dict(file='test-voice.wav',words=[i*4,i*4+4],remove_words=[{'words':[i*4+1,i*4+2],'reason':'filler'}],safe_until=i*2+1.8,complete=True)])],shots=[{'file':'motion.mp4','in':i*3,'x':.5,'view':'wide','weight':1,'sound':'ambience','action':True}])
for i,phase in enumerate(['hook','journey','people','peak','reflection','ending'])]))
story['beats'][-1]['live']=[{'file':'motion.mp4','in':18,'x':.5,'view':'wide','sound':'reaction','duration':1.0,'nonverbal':True}]
story['beats'][1]['breathe']=1.5
story['beats'][1]['title']={'style':'step','n':1,'said':'fixture'}
save(Path('story.json'),story)
PY
"$py" -B "$pkg/engine/cli.py" plan "$base/raw"
for t in check preview render; do "$py" -B "$pkg/engine/cli.py" "$t" plan.json; done
"$py" -B "$pkg/engine/cli.py" export plan.json --to "$base/draft"
"$py" -B "$pkg/engine/cli.py" verify "$base/draft"
