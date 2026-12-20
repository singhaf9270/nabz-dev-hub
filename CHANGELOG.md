# Changelog

All notable changes to Nabz Dev Hub are documented here.

## [1.0.5] - 2026-12-20

### Added
- Full recursive ZIP project-tree extraction and analysis, including nested source directories and project configuration files.
- ZIP path validation to prevent unsafe path traversal during extraction.
- Automatic source-project detection for ZIP files containing `package.json` and source code without a prebuilt `main.js`.
- Desktop source build pipeline: `npm install`, optional `npm test`, then `npm run build`; install or replace the generated `main.js`, `manifest.json`, and `styles.css`.
- Direct build and installation from a selected local source directory.
- Remember each plugin's source-directory path and provide one-click rebuild/reinstall and source-folder access from **Editor & Files**.
- macOS Node.js/npm path discovery for common Homebrew, NVM, Volta, and fnm locations, plus custom executable paths and an environment test.
- Live build progress and terminal output, cancellation, log copying, and source-folder opening.
- Desktop-only guidance when a source archive is dropped into a mobile workflow.
- Settings for automatic source ZIP builds, build workspace (default: `~/Nabz-Builds`), retaining source folders, optional tests, and custom Node/npm paths.

### Security
- Validate extracted ZIP paths to block path traversal and other unsafe archive paths.

### Notes
- Source-project building requires the desktop app with Node.js and npm available.
- Existing ready-to-install plugin ZIP workflows remain supported.
