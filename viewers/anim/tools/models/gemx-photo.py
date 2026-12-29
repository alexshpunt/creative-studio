"""Pose of one image by GEM-X (out/NAME.pt) -> JSON with the joints that llm-anim uses. Run in the environment of GEM-X, from gem-x/."""
import json, sys
import numpy as np, torch
from scipy.spatial.transform import Rotation

names = json.load(open("tools/bones.json"))
trunk = ["Hips", "Spine1", "Spine2", "Chest", "Neck1", "Head"]
limbs = [s + n for s in ("Left", "Right") for n in ("Shoulder", "Arm", "ForeArm", "Hand", "Leg", "Shin", "Foot", "ToeBase")]
for key in sys.argv[1:]:
    one = torch.load(f"out/{key}.pt", map_location="cpu", weights_only=False)["frames"][0]["instances"][0]
    flip = Rotation.from_euler("x", 180, degrees=True)  # the camera looks along +Z with Y down
    p = flip.apply(one["joints_camera"].numpy())
    p -= p[0] * [1, 0, 1]
    p[:, 1] -= p[:, 1].min()
    local = torch.cat([one["parameters"]["global_orient"], one["parameters"]["body_pose"]]).numpy()
    turn, joints = {}, {}
    for i, (bone, parent) in enumerate(names):
        turn[bone] = Rotation.from_matrix(local[i]) if parent is None else turn[parent] * Rotation.from_matrix(local[i])
        if bone in trunk + limbs:
            joints[bone] = {"p": [p[i].round(4).tolist()] * 2, "q": [(flip * turn[bone]).as_quat().round(5).tolist()] * 2}
    json.dump({"fps": 1, "prompt": f"photo: {key}", "joints": joints}, open(f"out/json/{key}.json", "w"))
