# Limits

Collet runs on your device, so its limits are your browser's memory and processor. These figures were measured on 2026-12-22 in headless Chromium on a computer with an Apple M4 Pro and 24 GB of memory, by opening a generated file in each tool on a fresh page and pressing Run where the tool asks for it. The time runs from opening the file to the result on screen, and includes starting the tool's worker. A phone will be slower and will run out of memory sooner.

| Tool and mode | Input size | Time |
| --- | --- | --- |
| JSON: format | 1 MB | 0.4 s |
| JSON: format | 10 MB | 0.5 s |
| JSON: format | 50 MB | 1.3 s |
| JSON: format | 100 MB | 2.5 s |
| jq: `.[0]` | 1 MB | 0.3 s |
| jq: `.[0]` | 10 MB | 0.3 s |
| jq: `.[0]` | 15 MB | 0.8 s |
| jq: `.[0]` | 20 MB | refused: This input is 20.0 MB; jq here takes up to 16.0 MB. |
| Convert: JSON to YAML | 1 MB | 0.4 s |
| Convert: JSON to YAML | 10 MB | 1.3 s |
| Convert: JSON to YAML | 50 MB | 5.4 s |
| Convert: JSON to YAML | 100 MB | 10.5 s |
| Hash: every digest | 10 MB | 0.3 s |
| Hash: every digest | 100 MB | 1.8 s |
| Hash: every digest | 500 MB | 6.9 s |
| Compress: gzip | 10 MB | 0.1 s |
| Compress: gzip | 100 MB | 0.3 s |
| Compress: gzip | 500 MB | 0.9 s |
| Base64: encode | 10 MB | 0.2 s |
| Base64: encode | 50 MB | 0.3 s |
| Base64: encode | 100 MB | 0.3 s |

Inputs over 2 MB wait for you to press Run instead of running as you type. A job that takes too long can be cancelled from the status line under the output; cancelling stops the worker, so it frees the memory at once.

The script that produced this page is `scripts/limits.mjs` in the repository.
