# Ruler: click once to set the start, click again to read the distance.
import json
import os
import tempfile

store = os.path.join(tempfile.gettempdir(), "kernest-ruler.json")
here = [params.get("x", 0), params.get("y", 0)]
try:
    with open(store, encoding="utf-8") as fh:
        start = json.load(fh)
except (OSError, ValueError):
    start = None

if start is None:
    with open(store, "w", encoding="utf-8") as fh:
        json.dump(here, fh)
    print(f"Start {here[0]:g}, {here[1]:g}. Click the other end.")
else:
    os.remove(store)
    dx, dy = here[0] - start[0], here[1] - start[1]
    print(f"Distance {(dx * dx + dy * dy) ** 0.5:.1f}  (across {abs(dx):g}, up {abs(dy):g})")
