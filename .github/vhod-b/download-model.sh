#!/usr/bin/env bash
set -euo pipefail

model_dir=$1
mkdir -p "$model_dir"

download() {
  local url=$1 checksum=$2 destination=$3
  if [[ -f "$destination" ]] && echo "$checksum  $destination" | sha256sum --check --status; then
    return
  fi
  curl --fail --location --silent --show-error --retry 2 --retry-max-time 660 --max-time 600 "$url" -o "$destination.part"
  echo "$checksum  $destination.part" | sha256sum --check
  mv "$destination.part" "$destination"
}

download 'https://github.com/ggml-org/llama.cpp/releases/download/b7300/llama-b7300-bin-ubuntu-x64.tar.gz' \
  f4c4c9a7e69da3cedf9fc5ab7c261b1765a6dbc8b0a5f1913e7d08021cfe1887 "$model_dir/llama.tar.gz"
download 'https://huggingface.co/bartowski/Qwen_Qwen3-4B-Instruct-2507-GGUF/resolve/ae44f08e1392f39c0e474af10c3ff8355c8b6688/Qwen_Qwen3-4B-Instruct-2507-Q4_K_M.gguf?download=true' \
  2fde00ce69dd4899c70d020845e2638353015bba0fdf161b3eb965f2bca4464e "$model_dir/model.gguf"

tar -xzf "$model_dir/llama.tar.gz" -C "$model_dir"
