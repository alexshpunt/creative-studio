"""NPZ of Kimodo -> JSON with the joints that llm-anim uses. Rotations are global, the T-pose is the identity."""
import glob, json, os
import numpy as np
from scipy.spatial.transform import Rotation
from kimodo.skeleton.definitions import SOMASkeleton77

names = [n for n, _ in SOMASkeleton77.bone_order_names_with_parents]
trunk = ["Hips", "Spine1", "Spine2", "Chest", "Neck1", "Head"]
limbs = [s + n for s in ("Left", "Right") for n in ("Shoulder", "Arm", "ForeArm", "Hand", "Leg", "Shin", "Foot", "ToeBase")]
report = json.load(open("out/report.json"))
os.makedirs("out/json", exist_ok=True)
for path in sorted(glob.glob("out/*.npz")):
    key = os.path.basename(path)[:-4]
    d = np.load(path)
    joints = {}
    for n in trunk + limbs:
        i = names.index(n)
        joints[n] = {"p": d["posed_joints"][:, i].round(4).tolist(), "q": Rotation.from_matrix(d["global_rot_mats"][:, i]).as_quat().round(5).tolist()}
    prompt = report.get(key.rsplit("_", 1)[0], {}).get("prompt", "")
    json.dump({"fps": 30, "prompt": prompt, "joints": joints}, open(f"out/json/{key}.json", "w"))
