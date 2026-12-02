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

model_hash='5a6b5bdd9276aa59b583886100bdfe753a112f7ed865df1edad759b30ab71ee1'
if ! verify "$model_hash" model.gguf 2>/dev/null; then
  export VHOD_MODEL_URL='https://huggingface.co/INSAIT-Institute/BgGPT-Gemma-3-12B-IT-GGUF/resolve/16b305fa95ce23dcbdc561873c6bb75921e86475/BgGPT-Gemma-3-12B-IT-Q4_K_M.gguf?download=true'
  truncate -s 7300778080 model.gguf.part
  seq 0 13 | xargs -P 6 -I '{}' bash -ec '
    size=7300778080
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
