"""Key poses of our scripts -> Kimodo fills the time between them. Reads keys/NAME.json of tools/keys.mjs, writes out/NAME-VARIANT_i.npz.
Arguments: the names, by default all. Without keys in the file only the text counts. SAMPLES and VARIANTS (text,blind) come from the environment."""
import glob, json, os, sys, time
import torch
from kimodo import load_model
from kimodo.constraints import FullBodyConstraintSet
from kimodo.exports.motion_io import save_kimodo_npz
from kimodo.geometry import quaternion_to_matrix
from kimodo.skeleton.definitions import SOMASkeleton77
from kimodo.tools import seed_everything

SAMPLES = int(os.environ.get("SAMPLES", 3))
VARIANTS = os.environ.get("VARIANTS", "text,blind").split(",")
model, name = load_model(None, device="cuda:0", default_family="Kimodo", return_resolved_name=True)
skeleton = model.skeleton
bones = SOMASkeleton77.bone_order_names_with_parents
names = [n for n, _ in bones]
report = json.load(open("out/report.json"))
from kimodo.constraints import _convert_constraint_local_rots_to_skeleton as convert


def constraint(keys):
    turns = []
    for key in keys:
        world, local = {}, []
        for bone, parent in bones:
            if bone in key["rotations"]:
                x, y, z, w = key["rotations"][bone]
                world[bone] = quaternion_to_matrix(torch.tensor([w, x, y, z]))
            else:
                world[bone] = world[parent]
            local.append(world[bone] if parent is None else world[parent].T @ world[bone])
        turns.append(torch.stack(local))
    local = convert(torch.stack(turns).float().to(model.device), skeleton)
    _, joints, _ = skeleton.fk(local, torch.zeros(len(keys), 3, device=model.device))
    legs = [i for i, (n, _) in enumerate(skeleton.bone_order_names_with_parents) if n in ("LeftLeg", "RightLeg")]
    root = torch.tensor([k["middle"] for k in keys], device=model.device).float() - joints[:, legs].mean(1)
    rots, joints, _ = skeleton.fk(local, root)
    return FullBodyConstraintSet(skeleton, frame_indices=torch.tensor([k["frame"] for k in keys]),
                                 global_joints_positions=joints, global_joints_rots=rots)


for path in sorted(glob.glob("keys/*.json")):
    key = os.path.basename(path)[:-5]
    if sys.argv[1:] and key not in sys.argv[1:]:
        continue
    data = json.load(open(path))
    fixed = constraint(data["keys"]) if data["keys"] else None
    for variant, prompt, weight in [("text", data["prompt"], [2.0, 2.0]), ("blind", "", [0.0, 2.0])]:
        if variant not in VARIANTS:
            continue
        seed_everything(7)
        torch.cuda.reset_peak_memory_stats()
        t0 = time.time()
        out = model([prompt], [data["frames"]], constraint_lst=[fixed] if fixed else [], num_denoising_steps=100, num_samples=SAMPLES,
                    multi_prompt=True, post_processing=True, return_numpy=True, cfg_type="separated", cfg_weight=weight)
        spent, vram = time.time() - t0, torch.cuda.max_memory_reserved() / 2**30
        for i in range(SAMPLES):
            one = {k: (v[i] if getattr(v, "ndim", 0) and v.shape[0] == SAMPLES else v) for k, v in out.items()}
            save_kimodo_npz(f"out/{key}-{variant}_{i}.npz", one)
        report[f"{key}-{variant}"] = {"prompt": prompt, "motion_s": data["frames"] / 30, "samples": SAMPLES, "spent_s": round(spent, 1), "vram_gb": round(vram, 2)}
        if not fixed:
            print(report[f"{key}-{variant}"], flush=True)
            continue
        got = torch.tensor(out["posed_joints"][:, fixed.frame_indices.numpy()])
        want = fixed.global_joints_positions.cpu()
        if got.shape[2] != want.shape[1]:
            pick = [names.index(n) for n, _ in skeleton.bone_order_names_with_parents]
            got = got[:, :, pick]
        miss = (got - want[None]).norm(dim=-1).mean(-1).mean(0)
        report[f"{key}-{variant}"] = {"prompt": prompt + f" [{len(data['keys'])} key poses]", "motion_s": data["frames"] / 30, "samples": SAMPLES,
                                      "spent_s": round(spent, 1), "vram_gb": round(vram, 2), "miss_cm": [round(float(m) * 100, 1) for m in miss]}
        print(report[f"{key}-{variant}"], flush=True)
with open("out/report.json", "w") as f:
    json.dump(report, f, indent=1)
