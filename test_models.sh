#!/bin/bash
MODELS=(
  "gpt-6-luna"
  "gemini-3.1-flash-lite"
  "anthropic/claude-haiku-5.5"
  "deepseek/deepseek-v4.1-flash"
  "qwen/qwen3.7-flash"
  "meta-llama/llama-4-scout"
  "mistralai/mistral-small-2603"
)
for m in "${MODELS[@]}"; do
  echo "===== MODEL: $m ====="
  curl -s -X POST "https://chati.pro/v1/chat/completions" \
    -H "Content-Type: application/json" \
    -H "Accept: text/event-stream" \
    -H "verification: taze-app" \
    -H "X-Client: taze-web/ce697ee5d9a6681b9021a595669eb78daef411cc (platform=web)" \
    -d "{\"messages\":[{\"role\":\"user\",\"content\":\"bonjour\"}],\"stream\":false,\"temperature\":0.7,\"path\":\"gemini\",\"model\":\"$m\"}" \
    | head -c 900
  echo ""
done
