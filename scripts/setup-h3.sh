#!/usr/bin/env bash
set -euo pipefail

project="$(cd "$(dirname "$0")/.." && pwd)"
root="$project/apps/web/.storyforge-h3"
release=5.2.19
engine_revision=b14a15385006c3449d78e1c94bb29fce0207918b
studio="$root/phosphene"
engine="$root/engine"

if [[ $(uname -s) != Darwin || $(uname -m) != arm64 ]]; then
  echo 'MiniMax H3 setup requires an Apple Silicon Mac.' >&2
  exit 1
fi
for tool in curl tar uv ffmpeg; do
  if ! command -v "$tool" >/dev/null; then
    echo "MiniMax H3 setup requires $tool." >&2
    exit 1
  fi
done
mkdir -p "$root/downloads"
export UV_CACHE_DIR="$root/downloads/uv-cache"
export UV_PYTHON_INSTALL_DIR="$root/downloads/python"

unpack() {
  local url="$1" archive="$2" dest="$3" check="$4"
  if [[ -f "$dest/$check" ]]; then return; fi
  if [[ ! -f "$archive" ]]; then
    curl -fSL --retry 3 --connect-timeout 20 -o "$archive.partial" "$url"
    mv "$archive.partial" "$archive"
  fi
  mkdir -p "$dest"
  tar -xzf "$archive" -C "$dest" --strip-components=1
  test -f "$dest/$check"
}

unpack "https://codeload.github.com/mrbizarro/Phosphene/tar.gz/refs/tags/v$release" \
  "$root/downloads/phosphene-$release.tar.gz" "$studio" scripts/pinokio/h3_app_fetch.py

setup_runtime() {
  unpack "https://codeload.github.com/mrbizarro/minimax-h3-mlx/tar.gz/$engine_revision" \
    "$root/downloads/minimax-h3-mlx-$engine_revision.tar.gz" "$engine" scripts/generate_staged.py
  if [[ ! -x "$engine/.venv/bin/python" ]]; then
    uv venv --python 3.11 "$engine/.venv"
  fi
  bash "$studio/scripts/pinokio/h3_deps.sh" "$engine"
  "$engine/.venv/bin/python" "$engine/scripts/generate_staged.py" --help >/dev/null
}

setup_fast_adapter() {
  local repo=https://huggingface.co/Kijai/MiniMax-H3_comfy/resolve/098f8c48fccead9a93191c166ca31a130659d3bd
  local source=minimax_h3_taomate_3step_lora_avg_rank_19_bf16.safetensors
  local digest=de9663d974a884b477556748239c6f28239f7ca1825be270f98f023ff5dab6a7
  local adapter="$root/models/taomate-fast.safetensors"
  if [[ -f "$adapter" ]]; then return; fi
  local partial="$root/downloads/taomate-fast.part"
  if curl -fsSL --retry 2 --connect-timeout 20 -C - -o "$partial" "$repo/loras/$source" &&
     (cd "$root/downloads" && printf '%s  %s\n' "$digest" taomate-fast.part | shasum -a 256 -c -); then
    mv "$partial" "$adapter"
  else
    echo 'Fast adapter unavailable. MiniMax H3 can still render with the standard sampler.' >&2
  fi
}

setup_runtime &
runtime_pid=$!
trap 'kill "$runtime_pid" 2>/dev/null || true' EXIT
/usr/bin/python3 "$studio/scripts/pinokio/h3_app_fetch.py" --root "$root/models" --option q4
wait "$runtime_pid"
trap - EXIT

setup_fast_adapter
touch "$root/ready"
echo "MiniMax H3 is installed in $root."
