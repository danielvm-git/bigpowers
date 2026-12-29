#!/usr/bin/env bash
IMAGE="${EBILLING_PROBE_IMAGE:-mcr.microsoft.com/playwright:v1.63.0-jammy}"
docker run --rm --network host -v "$PWD:/app" "$IMAGE" sh -c "npm i playwright@1.63.0 && node probe.js"
