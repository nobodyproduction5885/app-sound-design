# Sound Design

**Fun project · Creative sandbox** · Source under review

Design sound effects from recipes and export variations for listening tests.

[Current scope](docs/STATUS.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Notices](THIRD-PARTY-NOTICES.md)

## Try a small example

Start with [`examples/air-shift.recipe.json`](examples/air-shift.recipe.json).

Inspect a recipe, render one short variation and compare the exported WAV with its manifest. Read [source setup](START-HERE.txt) before testing playback.

## Scope and data

The source build uses a locally installed TypeScript compiler. Generated audio needs listening review. Desktop installation and physical playback are separate checks.

Use fictional inputs in a separate workspace. Keep credentials, personal data, exports and backups outside the checkout.

## Check the source

Use Node 24.18 or a compatible later 24.x release and npm. See [package scripts](package.json) for the full command list. Start in a clean checkout at the repository root.

```sh
npm ci --ignore-scripts
npm run build
```

Run `npm start` only after a successful build. The desktop crate and physical audio path require separate testing.

After building, run `npm test`. The transfer tests use disposable files and the desktop checks compare configuration without starting the app. The disk tests require a filesystem that supports hard links. Windows path tests also need permission to create a junction. Record any blocked or skipped checks before relying on local project recovery.

These checks cover selected components. See [validation boundaries](docs/STATUS.md) before using the results to assess a release.

## License

[Source-available evaluation](LICENSE) applies to the original project material. Third-party components retain their own terms.
