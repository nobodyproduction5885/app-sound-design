# Sound Design

Build a sound effect from a recipe and compare takes before exporting a WAV. The studio keeps the seed, waveform and review decision together.

**Nobody Production** · Travis William Jones · Creative tool under review

[Current scope](docs/STATUS.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Notices](THIRD-PARTY-NOTICES.md) · [License](LICENSE)

![Air shift showing the waveform, seed 42, zero clipped samples and an unreviewed first take](docs/portfolio/preview.png)

*The local browser build rendered this 1.4-second effect. The interface retains the earlier Nobodyworld label.*

## Render and inspect Air shift

1. Follow the [source setup](START-HERE.txt) and select **Air shift** in the sound library.
2. Keep seed **42** and select **Render sound**. Inspect the waveform, peak and clipped sample count for **Take 01**.
3. Choose **Four variations** to compare takes. Listen at low volume before approving any result. After export, compare the WAV with its manifest.

The [example recipe](examples/air-shift.recipe.json) specifies 67,200 mono frames at 48 kHz. That gives the 1.4-second duration shown above.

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
