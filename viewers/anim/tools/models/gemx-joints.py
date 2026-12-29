"""GEM-X results -> NPZ with joint positions and rotations. Run in the environment of GEM-X, from repo/."""
import sys, glob, os
import numpy as np, torch
from gem.motion.geometry import MotionGeometry

def show(value, name="", depth=0):
    if isinstance(value, dict) and depth < 4:
        for k, v in value.items(): show(v, f"{name}.{k}", depth + 1)
    elif isinstance(value, list) and value and depth < 4: show(value[0], name + "[0]", depth + 1)
    elif hasattr(value, "shape"): print("  ", name, tuple(value.shape))

geometry = MotionGeometry("assets/soma", device="cuda", apply_correctives=False)
for path in sorted(glob.glob("../out/*.pt")):
    result = torch.load(path, map_location="cpu", weights_only=False)
    key = os.path.basename(path)[:-3]
    print(key)
    if "pred_soma_params_global" not in result:
        show(result); continue
    p = result["pred_soma_params_global"]
    p = {k: (v if v.ndim == 3 or k in ("identity_coeffs", "scale_params") and v.ndim == 2 and v.shape[0] == 1 else v[None]) for k, v in p.items() if hasattr(v, "ndim")}
    joints = geometry(p)["joints"][0].numpy()
    np.savez(f"../out/{key}.npz", joints=joints, root=p["global_orient"][0].numpy(), body=p["body_pose"][0].reshape(len(joints), -1, 3).numpy())
    print("  joints", joints.shape, "camera", result.get("camera_mode"))
