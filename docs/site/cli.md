The command line reads the catalog from a clone of the repository, so it works offline. It needs Node.js 22 or later.

```sh
git clone {{repo}}.git
cd blueprintbin
npm ci
```

## Find and read

```sh
node cli.mjs goals
node cli.mjs search "river" --license MIT
node cli.mjs inspect water-surface-effects
node cli.mjs compare ocean-waves--gasgiant-fft-ocean water-surface-effects--wave-harmonic-crest
```

A technique id, such as `ocean-waves`, returns its leading implementation. An implementation id, such as `ocean-waves--gasgiant-fft-ocean`, returns that one.

`--license` takes `permissive` or an SPDX id such as `MIT`. Add `--json` to `goals` or `search` for output a script can read.

## Build a prompt

```sh
node cli.mjs prompt ocean-waves --mode Implement --target "Rust + wgpu"
```

| Mode        | What the prompt asks the AI to do                             |
| ----------- | ------------------------------------------------------------- |
| `Research`  | Compare the technique with your project. No edits.            |
| `Implement` | Build it in reversible steps and test it in the real runtime. |
| `Improve`   | Fix one weakness of an implementation you already have.       |

Leave `--target` out and the prompt uses the project's own stack.

## Packs

```sh
node cli.mjs packs
node cli.mjs pack rivers-coasts
```

## Write and check a guide

```sh
node cli.mjs new owner/repo --technique ocean-waves
node cli.mjs check --changed --live --fix
```

`new` starts a guide in the right place, with the repository's current revision and license filled in. `check` does what a reviewer would do by hand. [Add to the catalog](#docs/contribute) walks through both.

## Run the app on your machine

```sh
npm start
```

It serves the same interface as this site at `http://localhost:4317`, reading the catalog in the folder.
