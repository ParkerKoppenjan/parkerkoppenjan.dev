#!/usr/bin/env bash
# Rebuild the homepage painting and its loop. Needs the procedural-realism and procedural-painting skills, ffmpeg
# and about 8 GB of free memory; allow 40 minutes.   bash edge/art/render.sh <empty working folder>
set -euo pipefail
ART=$(cd "$(dirname "$0")" && pwd); PUBLIC=$ART/../public; mkdir -p "$1"; cd "$1"
source "$HOME/.local/share/procedural-art/venv/bin/activate"
R=$HOME/.claude/skills/procedural-realism/scripts; export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
# The three peaks from the northwest (44.305, -121.910), 500 m above the ground, low winter sun, open sky to the right.
VIEW="--peak 44.1484,-121.7839 --from 44.3050,-121.9100 --cam-height 0.5 --cam-offset 0 --hfov 28
 --layout left --horizon 0.665 --biome temperate --treeline 1950 --snowline 1900 --cloud 0 --haze 0.05 --mist 0
 --sun-az 243 --sky classic --size 2560x1440 --work work/west"
for el in 5 9 2.5; do
  aov=""; [ $el = 5 ] && aov="--aov"
  python "$R/pbr_terrain.py" $VIEW --sun-el $el --tag b$el $aov
  python "$R/post_terrain.py" --bands work/west/bands_2560x1440_b$el --out v_b$el.png --exposure 0.8
done
# Each writes a still, its relief, and 48 moments of the same strokes under changing light.
python "$ART/film.py" 48 "${JOBS:-5}" wide
python "$ART/film.py" 48 "${JOBS:-5}" tall
python "$ART/soak.py" relief.npz "$PUBLIC/creep.avif" wide
python "$ART/soak.py" relief-tall.npz "$PUBLIC/creep-tall.avif" tall
python "$ART/foot.py" "$PUBLIC"      # the unfinished edge, and the bare canvas; needs none of the above
python "$ART/print.py" "$PUBLIC"     # the print finish, bend and steel nails
python - "$PUBLIC" <<'PY'
import sys
from PIL import Image
out = sys.argv[1]
im, tall = Image.open('still.png').convert('RGB'), Image.open('still-tall.png').convert('RGB')
small = im.resize((1600, 900), Image.LANCZOS)
im.save(out + '/three-sisters.avif', quality=58, speed=4)
small.save(out + '/three-sisters-1600.avif', quality=60, speed=4)
small.save(out + '/three-sisters.jpg', quality=72, optimize=True, progressive=True)
tall.save(out + '/three-sisters-tall.avif', quality=58, speed=4)
tall.resize((720, 1600), Image.LANCZOS).save(out + '/three-sisters-tall.jpg', quality=66, optimize=True, progressive=True)
PY
python "$ART/encode.py" frames "$PUBLIC/three-sisters.mp4" 21
python "$ART/encode.py" frames-tall "$PUBLIC/three-sisters-tall.mp4" 22
