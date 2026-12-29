# Optional local neural viewport comparison

This is a local-only experimental OpenDLSS-NR WebGPU viewport post-process, not NVIDIA's native NGX runtime or DLSS Super Resolution. It performs a display-referred still-frame pass with an interactive Original/NR split and optional viewport following. It does not change the character, project, textures, or exports.

![Live panel on Humanoit 1.4.0, showing a completed WebGPU pass and comparison slider](../../docs/images/neural-viewport-panel.png)

## Independent synthetic comparison

Set HUMANOIT_NR_SYNTHETIC=1 before starting the local editor to test the comparison UI without any model or weights. The deterministic pixel transform is explicitly labeled synthetic, not neural inference. Camera and pose render revisions invalidate pending results. The model path is not ready for upstream acceptance: applicable publisher authorization and Companion package setup are separate unresolved requirements.

## Run

1. Complete Humanoit local setup as usual. Use a WebGPU-capable browser/GPU supporting shader-f16 and the required buffer/workgroup limits.
2. If you are authorized to use the compatible NVIDIA NR model with this implementation, set `HUMANOIT_NR_MODEL` in your local environment / ignored `.env.local` to the absolute path of your own model file. This build supports the pinned 310.9.16.0 NR resource (SHA-256 verified by the reader). No binaries, model weights, download links, private character assets, or credentials are provided; the open-source code license does not grant rights to model weights.
3. Run `npm run dev` or `npm run preview:web` on a supported **loopback** port. Open the editor, select **DLSS 5 NR**, and choose **Render NR**; follow-viewport is selected by default but does not start computation until requested.
4. Adjust Original/NR split, size, strength, detail preservation, or treatment. Use Original to stop and release model resources. Zoom or orbit with follow enabled; the previous output is invalidated and the comparison becomes available when the new frame completes. GPU limitations and missing model files are reported, leaving the ordinary renderer available.

The historic model route checks a locally pinned DLL hash, not a publisher signature or authorization. The screenshot above is evidence from the original pre-follow-up head, not a new GPU or publisher-authorization test. The integration only serves hash-pinned code and the hash-matched local model through same-origin, no-store routes. It is disabled by default and is not enabled or included in normal hosted deployments. Do not share the model directory or publish converted weights.

## Credits

The source under `upstream/` is an MIT-licensed OpenDLSS-NR WebGPU implementation by maan, see [OpenDLSS-NR browser-webgpu port at 9d08f418](https://github.com/maanHimself/OpenDLSS-NR/tree/9d08f4184bbcb9d858e2fb7a7834ec0837a9d2f1/ports/browser-webgpu) and the included license. All 53 vendored files were matched byte-for-byte to Git blobs at that revision. The pinned resource reader is adapted from [SamG-Coder/OpenDLSS-NR-WebCuda](https://github.com/SamG-Coder/OpenDLSS-NR-WebCuda), with the MIT notice in `weights.mjs`. The Humanoit viewport adapter, local routes and comparison interface are contributed by Forgekeeper Studios (Edward Silvia), with AI development assistance. The browser code hashes are recorded in `web-files.json`.

This implementation uses a local reconstructed OpenDLSS-NR network rather than claiming an official NVIDIA integration or certification. Hardware and output quality vary.
