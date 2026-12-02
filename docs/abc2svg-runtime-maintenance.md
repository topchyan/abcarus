# abc2svg Runtime Maintenance

ABCarus consumes a qualified, immutable abc2svg runtime. Upstream remains the
preferred home for fixes; the local patch queue is an exception mechanism for
release-blocking defects while an upstream correction is pending.

## Layout

- `config/abc2svg-runtime.json` pins the upstream release, check-in, archive
  hash, runtime hashes, and ordered patch queue.
- `patches/abc2svg/` contains reviewable source patches and exact generated
  runtime recipes. Recipes refuse to run when their input hash or replacement
  context differs.
- `third_party/abc2svg/runtime-manifest.json` is the generated provenance copy
  shipped with the desktop runtime.
- `third_party/abc2svg/runtime-files.json` locks every file copied from the
  official distribution archive, including dynamically loaded modules.
- `scripts/abc2svg_runtime.mjs` applies and verifies the pinned runtime.

## Upgrade Procedure

1. Download the candidate archive into the ignored `third_party/_upd/`
   directory. Retain each qualified archive locally for reproducible rollback;
   the manifest records its immutable SHA256 even if the upstream download URL
   later points to a newer release.
2. Run the abc2svg candidate gates and SoundFont A/B checks.

   ```sh
   npm run test:abc2svg-upgrade     # validates the vendored runtime by default
   ABC2SVG_CANDIDATE_DIR=<built-candidate> npm run test:abc2svg-upgrade
   ```

2b. Tip builds (fixes that landed after the last release). Upstream ships built
   dist only in release archives, so a tip candidate is built from source and
   repacked into the release layout before it can be pinned:

   ```sh
   npm run abc2svg:fetch-tip
   mkdir -p third_party/_upd/.cand && unzip -q third_party/_upd/<tip>.zip -d third_party/_upd/.cand
   (cd third_party/_upd/.cand/<tip-root> && bash ./build)
   npm run abc2svg:tip-pin -- \
     --built third_party/_upd/.cand/<tip-root> \
     --source-zip third_party/_upd/<tip>.zip \
     --out third_party/_upd/abc2svg-tip-dist-<date>.zip \
     --root-name abc2svg-<version>-tip-<date> --write
   npm run abc2svg:runtime:apply -- --archive third_party/_upd/abc2svg-tip-dist-<date>.zip
   ```

   The script keeps the managed file set unchanged, drops patches whose exact
   target no longer exists upstream, rebases the remaining recipe hashes, and
   records `distribution: "tip-build"` plus the source zip URL/SHA256 in the
   manifest. Everything else (apply, verify, mobile sync, tests) stays identical.
3. Update `config/abc2svg-runtime.json` with the candidate release, archive,
   and unpatched artifact hashes (`abc2svg:tip-pin --write` does this for tip
   builds).
4. Remove patches already present upstream. Rebase any remaining recipes on
   the new exact input hashes (`abc2svg:tip-pin --write` does this too).
5. Apply the candidate. Use `--verify` for a transactional apply:

   ```sh
   npm run abc2svg:runtime:apply -- --archive /path/to/abc2svg.zip --verify
   ```

   `--verify` snapshots `third_party/abc2svg`, `config/abc2svg-runtime.json` and
   `patches/abc2svg`, applies the runtime, then runs the runtime, upgrade,
   playback, diagnostics and measures harnesses. If any step fails, the previous
   runtime, config and patches are restored automatically. It does not run the
   UI smoke or manual playback checks, and it does not sync `abcarus-mobile`.

   Without `--verify`, apply still validates hashes and runs `verifyRuntime()`
   after writing, but a later test failure must be rolled back with
   `git restore` and the previous qualified archive.

6. Run `npm run abc2svg:runtime:verify`, the abc2svg harnesses
   (`test:abc2svg-runtime-update`, `test:abc2svg-upgrade`, playback, diagnostics,
   measures), and the release preflight. The runtime-update harness exercises
   the transactional rollback path when the qualified archive is available
   locally.
7. In `abcarus-mobile`, run `tool/sync_abc2svg.sh` and its Flutter tests. The
   mobile script rejects runtime files whose hashes differ from the desktop
   manifest.

## Version identity

`third_party/abc2svg/version.txt` is a build input, not part of the managed
runtime, and is not authoritative. The identity users see (About, diagnostics,
`runtime-manifest.json`) comes from `abc2svg-1.js` (`abc2svg.version` /
`abc2svg.vdate`). Do not hand-edit either file; they change only through the
procedure above.

## Upstream Preservation

Run `npm run abc2svg:mirror` periodically to maintain a complete Fossil mirror
under ignored `scripts/local/upstream-mirrors/`. This mirror is a continuity
backup, not the ABCarus development branch. Qualified releases still enter the
applications only through the archive, manifest, patch, and test procedure
above.

## Patch Admission

A downstream patch requires an automated regression test, an upstream ticket,
an exact upstream base, and a removal condition. Never edit generated files in
`third_party/abc2svg` or `assets/abc2svg` by hand. Regenerate them through the
runtime scripts so desktop and mobile remain byte-identical.

Keep the last qualified runtime available for rollback. Do not consume abc2svg
`tip` automatically.
