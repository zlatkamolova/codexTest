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

model_hash='0a270ec9fe6b34f4a0d33992b6135117b484ebc4766ab76b51d4ae8c457e4c42'
if ! verify "$model_hash" model.gguf 2>/dev/null; then
  export GEMMA_MODEL_URL='https://huggingface.co/unsloth/gemma-4-12b-it-GGUF/resolve/fc034cfff751157913579611efad8462ac1be606/gemma-4-12b-it-Q4_K_M.gguf?download=true'
  truncate -s 7121861440 model.gguf.part
  seq 0 13 | xargs -P 6 -I '{}' bash -ec '
    size=7121861440
    i=$1
    start=$(( i * 536870912 ))
    end=$(( start + 536870911 ))
    if (( end >= size )); then end=$((size - 1)); fi
    part="range-$i.part"
    code=$(curl -fsSL --retry 2 --retry-max-time 240 --max-time 180 \
      --range "$start-$end" --write-out "%{http_code}" "$GEMMA_MODEL_URL" -o "$part")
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
