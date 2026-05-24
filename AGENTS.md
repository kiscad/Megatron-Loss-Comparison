# Repository Guidelines

## Project Structure & Module Organization

This repository currently stores benchmark/training output logs for loss and throughput comparison work.

- `logs/` contains raw stdout captures from platform runs, for example `stdout-cuda-A100.log` and `stdout-s5000.log`.
- Keep generated outputs grouped by run target, accelerator, or experiment name. Prefer descriptive names such as `stdout-cuda-A100-YYYYMMDD.log`.
- If analysis code is added, place reusable scripts under `scripts/`, tests under `tests/`, and derived artifacts under a separate `reports/` or `results/` directory. Do not mix generated summaries into `logs/` unless they are raw run output.

## Build, Test, and Development Commands

There is no build system or package manifest in the repository yet. Useful local commands are:

- `rg "lm loss|throughput" logs/` searches the captured logs for key metrics.
- `head -40 logs/stdout-cuda-A100.log` previews run metadata and early iterations.
- `git status --short` checks which logs or guide files are staged or untracked.

When adding code, include a minimal runner in the project root, such as a `Makefile`, `pyproject.toml`, or shell entry point, and document the exact command here.

## Coding Style & Naming Conventions

Keep text files and scripts ASCII unless experiment data requires otherwise. Use clear, lowercase directory names (`logs/`, `scripts/`, `tests/`). For Python scripts, use 4-space indentation, `snake_case` filenames and functions, and prefer structured parsing over fragile ad hoc string slicing when extracting metrics from logs.

## Testing Guidelines

No automated tests exist yet. If parsers or comparison tools are added, create focused tests under `tests/` with names like `test_parse_training_log.py`. Include small fixtures that cover CUDA and MUSA/S5000-style output. Tests should verify parsed iteration, loss, throughput, skipped iterations, and NaN iteration counts.

## Commit & Pull Request Guidelines

This repository has no commit history yet, so use simple imperative commit subjects such as `Add A100 training log` or `Add parser for loss comparison`. Keep commits scoped: separate raw data additions from parser or documentation changes.

Pull requests should describe the run source, accelerator/platform, date, and whether files are raw logs or derived outputs. Link related experiments or issues when available, and include sample command output for any new analysis tooling.

## Security & Configuration Tips

Review logs before committing. Remove private paths, hostnames, credentials, tokens, and internal URLs unless they are intentionally preserved for private analysis. Large raw logs should remain in `logs/` with stable, descriptive filenames so downstream scripts can locate them reliably.
