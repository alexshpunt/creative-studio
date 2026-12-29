"""Generate a set of motions with one load of the model; print the time and the VRAM of each prompt.

python kimodo-text.py PROMPTS.json, where PROMPTS.json has { "walk": ["A person walks forward.", 4], … }: the prompt and the seconds.
"""
import json, os, sys, time
import torch
from kimodo import load_model
from kimodo.exports.motion_io import save_kimodo_npz
from kimodo.tools import seed_everything

PROMPTS = json.load(open(sys.argv[1]))
SAMPLES = 3

t0 = time.time()
model, name = load_model(None, device="cuda:0", default_family="Kimodo", return_resolved_name=True)
print("model", name, "fps", model.fps, "load s", round(time.time() - t0, 1), flush=True)
os.makedirs("out", exist_ok=True)
report = {}
for key, (prompt, seconds) in PROMPTS.items():
    seed_everything(7)
    torch.cuda.reset_peak_memory_stats()
    t0 = time.time()
    out = model([prompt], [int(seconds * model.fps)], constraint_lst=[], num_denoising_steps=100, num_samples=SAMPLES,
                multi_prompt=True, post_processing=True, return_numpy=True)
    spent, vram = time.time() - t0, torch.cuda.max_memory_reserved() / 2**30
    for i in range(SAMPLES):
        one = {k: (v[i] if getattr(v, "ndim", 0) and v.shape[0] == SAMPLES else v) for k, v in out.items()}
        save_kimodo_npz(f"out/{key}_{i}.npz", one)
    report[key] = {"prompt": prompt, "motion_s": seconds, "samples": SAMPLES, "spent_s": round(spent, 1), "vram_gb": round(vram, 2)}
    print(key, report[key], {k: getattr(v, "shape", None) for k, v in out.items()} if key == "walk" else "", flush=True)
with open("out/report.json", "w") as f:
    json.dump(report, f, indent=1)
