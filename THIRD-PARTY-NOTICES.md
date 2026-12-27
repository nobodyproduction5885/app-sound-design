# Third-party components

This offline source delivery contains actual third-party bytes, not reimplementations:

| Component | Version | Origin | License |
|---|---|---|---|
| React | 18.2.0 | Installed JupyterLab 4.5.3 static production modules | MIT; vendor/react/react-LICENSE.txt |
| ReactDOM | 18.2.0 | Same installed production modules | MIT; vendor/react/react-dom-LICENSE.txt |
| scheduler | 0.23.0 | Same installed production modules | MIT; vendor/react/scheduler-LICENSE.txt |
| TypeScript compiler and standard declarations | 5.8.3 | Installed TypeScript distribution | Apache-2.0; vendor/typescript/LICENSE.txt and ThirdPartyNoticeText.txt |

`vendor/react/PROVENANCE.json` identifies original chunk hashes and the narrow
module-loader adaptation. React's public API declarations in src/ui/react.ts are
an app-local TypeScript facade, not a replacement React implementation. Original
license notices remain included. No font files are distributed.

The Tauri Rust manifest declares third-party dependencies but does not bundle their
bytes or claim they have been restored/compiled. Windows construction must generate
and review Cargo.lock and the resulting third-party notices before distribution.
