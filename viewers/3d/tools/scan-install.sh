#!/usr/bin/env bash
# Prepares tools/scan.py on a machine with an NVIDIA card: ComfyUI as a library, and the weights of Pixal3D (MIT), 9 GB.
#   tools/scan-install.sh [FOLDER]      a second run continues or does nothing
# Then:  FOLDER/.venv/bin/python tools/scan.py make …     (COMFY=FOLDER, if it is not the usual one)
set -euo pipefail
folder=${1:-$HOME/.cache/creative-studio-3d/comfy}
[ -d "$folder" ] || git clone -q --depth 1 --branch v0.39.2 https://github.com/comfyanonymous/ComfyUI "$folder"
cd "$folder"
[ -d .venv ] || uv venv -q --python 3.12 .venv
uv pip install -q --python .venv/bin/python torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128
uv pip install -q --python .venv/bin/python -r requirements.txt
for file in clip_vision/dino_v3_L_naf_fp32 vae/trellis_2_shape_vae_bf16 vae/trellis_2_texture_vae_bf16 diffusion_models/pixal3d_multiview_int8_convrot; do
  [ -s "models/$file.safetensors" ] && continue
  curl -sSfL --retry 5 -C - -o "models/$file.part" "https://huggingface.co/Comfy-Org/Pixal3D/resolve/main/$file.safetensors"
  mv "models/$file.part" "models/$file.safetensors"
done
.venv/bin/python -c 'import torch; print(torch.__version__, torch.cuda.get_device_name())'
