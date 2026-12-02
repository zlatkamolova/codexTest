#!/usr/bin/env bash
set -euo pipefail

cache=$1
mkdir -p "$cache"
cd "$cache"

verify() {
  printf '%s  %s\n' "$1" "$2" | sha256sum --check --status
}

binary_hash='ab5837cca2317cfb7ecb5f85b550934e7355cd9df74cdde6e106581457034dbb'
if ! verify "$binary_hash" llama.tar.gz 2>/dev/null; then
  curl -fsSL --retry 2 --max-time 90 \
    'https://github.com/ggml-org/llama.cpp/releases/download/b12774/llama-b12774-bin-ubuntu-x64.tar.gz' \
    -o llama.tar.gz.part
  verify "$binary_hash" llama.tar.gz.part
  mv llama.tar.gz.part llama.tar.gz
fi

model_hash='03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8'
if ! verify "$model_hash" model.gguf 2>/dev/null; then
  export VHOD_MODEL_URL='https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/Qwen3.5-9B-Q4_K_M.gguf?download=true'
  truncate -s 5680522464 model.gguf.part
  seq 0 10 | xargs -P 6 -I '{}' bash -ec '
    size=5680522464
    i=$1
    start=$(( i * 536870912 ))
    end=$(( start + 536870911 ))
    if (( end >= size )); then end=$((size - 1)); fi
    part="range-$i.part"
    code=$(curl -fsSL --retry 2 --retry-max-time 240 --max-time 180 \
      --range "$start-$end" --write-out "%{http_code}" "$VHOD_MODEL_URL" -o "$part")
    test "$code" = 206
    test "$(stat -c %s "$part")" -eq $((end-start+1))
    dd if="$part" of=model.gguf.part bs=1M seek=$((i * 512)) conv=notrunc status=none
    rm "$part"
    printf "Downloaded range %s\n" "$i"
  ' _ '{}'
  verify "$model_hash" model.gguf.part
  mv model.gguf.part model.gguf
fi

tar -xzf llama.tar.gz
