# Photo Viewer

## Project-specific conventions

- Create a handoff only when requested or needed to preserve material restart information.
- Library-location and relocation requirements: see `docs/library-relocation.md`. Settings must expose the effective location; relocation preserves existing IDs and annotations.

## Runtime Notes

- Photo Viewer AppLauncher package uses `photo-viewer` version `1.0.5` as a `containerApp`.
- AppLauncher opens Photo Viewer at `http://127.0.0.1:4820/`; the package maps host port `4820` to the container's internal port `3000`.
- AppLauncher package generation writes `dist/applauncher-launch-packages/photo-viewer/1.0.5/`; active installs live under `~/Library/Application Support/AppLauncher/launch-packages/photo-viewer/1.0.5/`.
- App-specific launch values are owned by repo config files, especially `config/applauncher.env` and `deploy/.env`. AppLauncher must not inject Photo Viewer env vars.
