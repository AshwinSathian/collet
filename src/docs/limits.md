# Limits

Collet runs on your device, so its limits are your browser's memory and processor. These figures were measured on 2026-12-22 in headless Chromium on a computer with an Apple M4 Pro and 24 GB of memory, by opening a generated file in each tool on a fresh page and pressing Run where the tool asks for it. The time runs from opening the file to the result on screen, and includes starting the tool's worker. A phone will be slower and will run out of memory sooner.

| Tool and mode | Input size | Time |
| --- | --- | --- |
| JSON: format | 1 MB | 0.6 s |
| JSON: format | 10 MB | 1.0 s |
| JSON: format | 50 MB | 1.9 s |
| JSON: format | 100 MB | 3.5 s |

Inputs over 2 MB wait for you to press Run instead of running as you type. A job that takes too long can be cancelled from the status line under the output; cancelling stops the worker, so it frees the memory at once.

The script that produced this page is `scripts/limits.mjs` in the repository.
