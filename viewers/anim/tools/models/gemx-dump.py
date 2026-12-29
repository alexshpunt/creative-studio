"""NPZ of joints.py -> JSON with the joints that llm-anim uses. Run in the environment of Kimodo, from gem-x/."""
import json, os, sys
import numpy as np
from scipy.spatial.transform import Rotation, Slerp
from kimodo.skeleton.definitions import SOMASkeleton77

bones = SOMASkeleton77.bone_order_names_with_parents
names = [n for n, _ in bones]
trunk = ["Hips", "Spine1", "Spine2", "Chest", "Neck1", "Head"]
limbs = [s + n for s in ("Left", "Right") for n in ("Shoulder", "Arm", "ForeArm", "Hand", "Leg", "Shin", "Foot", "ToeBase")]
check = [("Hips", "Spine1"), ("Chest", "Neck1"), ("LeftArm", "LeftForeArm"), ("LeftForeArm", "LeftHand"), ("RightArm", "RightForeArm"),
         ("LeftLeg", "LeftShin"), ("LeftShin", "LeftFoot"), ("LeftFoot", "LeftToeBase")]

os.makedirs("out/json", exist_ok=True)
for arg in sys.argv[1:]:
    key, ratio = arg.split(":")
    ratio = float(ratio)
    d = np.load(f"out/{key}.npz")
    p, root, body = d["joints"], d["root"], d["body"]
    n = len(p)
    turn = {}
    for i, (bone, parent) in enumerate(bones):
        turn[bone] = Rotation.from_rotvec(root) if parent is None else turn[parent] * Rotation.from_rotvec(body[:, i - 1])
    print(key, n, "frames")
    for a, b in check:
        off = turn[a].inv().apply(p[:, names.index(b)] - p[:, names.index(a)])
        off /= np.linalg.norm(off, axis=1, keepdims=True)
        print(f"  {a:13s} rest direction {off.mean(0).round(2)} spread {off.std(0).max():.3f}")
    # Start at the origin, facing +Z, the lowest foot on the floor.
    side = p[:5, names.index("LeftLeg")].mean(0) - p[:5, names.index("RightLeg")].mean(0)
    yaw = Rotation.from_euler("y", np.arctan2(side[2], side[0]))
    flat = p[0, 0] * [1, 0, 1]
    p = yaw.apply((p - flat).reshape(-1, 3)).reshape(p.shape)
    toes = [names.index(s + j) for s in ("Left", "Right") for j in ("Foot", "ToeBase")]
    p[..., 1] -= np.percentile(p[:, toes, 1].min(1), 10) - 0.02
    # Slow motion back to real time.
    at = np.linspace(0, n - 1, int(round((n - 1) / ratio)) + 1)
    joints = {}
    for bone in trunk + limbs:
        i = names.index(bone)
        pos = np.stack([np.interp(at, np.arange(n), p[:, i, k]) for k in range(3)], 1)
        joints[bone] = {"p": pos.round(4).tolist(), "q": Slerp(np.arange(n), yaw * turn[bone])(at).as_quat().round(5).tolist()}
    json.dump({"fps": 30, "prompt": f"video: {key}", "joints": joints}, open(f"out/json/{key}.json", "w"))
    up = (yaw * turn["Hips"]).apply([0, 1, 0])
    angle = np.degrees(np.unwrap(np.arctan2(up[:, 2], up[:, 1])))
    print("  turn of the pelvis every 0.1 s:", angle[:: max(1, round(3 * ratio))].round().astype(int).tolist())
    print("  height of the pelvis every 0.1 s:", p[:: max(1, round(3 * ratio)), 0, 1].round(2).tolist())
