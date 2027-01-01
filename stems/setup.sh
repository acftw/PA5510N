#!/bin/sh
# One-time setup for splitting tracks into vocals, instruments and beats, and reading their words. Needs uv (https://docs.astral.sh/uv/).
# Downloads Demucs, Whisper and their models (about 1 GB) into this folder.
set -e
cd "$(dirname "$0")"
[ -d env ] || uv venv env --python 3.12
uv pip install --python env/bin/python demucs==4.1.0 mlx-whisper==0.4.3 numpy
HF_HOME="$PWD/model" env/bin/python -c "from demucs.pretrained import get_model; get_model('htdemucs')"
HF_HOME="$PWD/model" env/bin/python -c "from huggingface_hub import snapshot_download; snapshot_download('mlx-community/whisper-large-v3-turbo-q4')"
echo "Done. Restart Auto DJ."
