# Model and dependency licenses

## NudeNet 320n

PureView bundles the unmodified 320 × 320 ONNX export of NudeNet’s YOLOv8n detector. The file came from the official `nudenet==3.4.2` PyPI wheel and matches the published `v3.4-weights` ONNX asset size. `npm run build` verifies its SHA-256.

| Item | Value |
| --- | --- |
| ONNX file | `assets/nudenet-320n.onnx` |
| Size | 12,150,158 bytes |
| SHA-256 | `c15d8273adad2d0a92f014cc69ab2d6c311a06777a55545f2c4eb46f51911f0f` |
| Model license | GNU AGPL-3.0, as published in the NudeNet upstream project and applicable to this distribution of the weights |
| Input and output | `float32[1,3,320,320]` planar RGB and `float32[1,22,2100]` boxes and class confidences |

NudeNet ships 18 labels, including exposed or covered body-part classes and faces. PureView maps documented anatomical labels to configurable categories, including faces and exposed feet. The 320n export is smaller and uses a lower inference resolution than the published 640m model. The bundled ONNX package was verified in Chromium on WASM and on a software WebGPU adapter. [NudeNet model files and source references](../assets/NudeNet-MODEL.md) · [PyPI release](https://pypi.org/project/nudenet/3.4.2/) · [NudeNet license](../assets/NudeNet-LICENSE.txt)

### Source distribution status

Treat a private transfer of the XPI to a beta participant as distribution. Keeping the beta free or unlisted does not remove the AGPL obligations. The bundled AGPL text describes Corresponding Source and obligations when conveying object code in sections 1 and 6. Section 13 addresses network interaction with a modified covered program. PureView runs locally. [AGPL-3.0 text](../assets/NudeNet-LICENSE.txt)

PureView application source is licensed under GNU AGPL-3.0 in the root `LICENSE`. Distribute matching source and notices with each XPI, including free and commercial copies. The source archive includes the official editable checkpoint, matching Ultralytics sources, and a verified export script. [Source inventory](../docs/source-distribution.md) · [AGPL-3.0 text](../LICENSE)

The official checkpoint, architecture, label map, inference source, and versioned export tools are recorded with hashes. The export's tensors matched the original ONNX on ten photo inputs. The AGPL assessment does not assume that the original training dataset must be redistributed. [Checkpoint and upstream source](../vendor/README.md) · [Equivalence results](../docs/nudenet-equivalence.json)

## Supplemental models

Both supplemental models were published under Apache-2.0, which permits use and redistribution in commercial software subject to its notice and license conditions. The bundled ONNX files are unmodified copies of the pinned conversions. [Apache-2.0 license](Apache-2.0.txt)

| Bundled file | Provenance | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| `selfie-multiclass.onnx` | Google MediaPipe Selfie Multiclass, converted by senty-au, revision `6db8421` | 16,454,560 | `35ec1ecd9ee7f85073c99c00020b7f6751b69506eeacf683bc8665f6117f85b0` |
| `movenet-multipose.onnx` | Google MoveNet MultiPose Lightning, full-precision ONNX conversion by Xenova, revision `8506174` | 19,049,169 | `60f724a56f0119d22d2afcf530019db307c77d4ea598eb5bd53bb65afe93930d` |

The model cards describe the intended input, output, training scope and limitations. The build verifies both hashes and includes the notices. The Apache terms of the additional models leave the separate NudeNet AGPL-3.0 obligations in place. [MediaPipe model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Multiclass%20Segmentation.pdf) · [MediaPipe ONNX conversion](https://huggingface.co/senty-au/selfie_multiclass_256x256-ONNX/tree/6db8421a7150ac20558f2c24675078eb3a1a04d0) · [MoveNet model card](https://storage.googleapis.com/movenet/MoveNet.MultiPose%20Model%20Card.pdf) · [MoveNet ONNX conversion](https://huggingface.co/Xenova/movenet-multipose-lightning/tree/8506174df310cf154b97352afa98d1ea4b1e4b47)

## ONNX Runtime Web and development tools

| Component | Version | License |
| --- | --- | --- |
| ONNX Runtime Web and ONNX Runtime Common | 1.31.1 | MIT |
| FlatBuffers, Long | 25.9.23, 5.3.2 | Apache-2.0 |
| GUID TypeScript | 1.0.9 | ISC |
| Platform.js | 1.3.6 | MIT |
| Protobuf.js | 7.6.6 | BSD-3-Clause |
| TypeScript, Playwright Core | 6.0.3, 1.65.2 | Apache-2.0 |
| esbuild, ESLint, typescript-eslint, Chrome type declarations | See lockfile | MIT |
| fflate (build-time XPI tool) | 0.8.2 | MIT |

ONNX Runtime Web’s prebuilt JavaScript, loader and binary are from the same npm release. The MIT text and broad native third-party notices are reproduced from Microsoft’s official ONNX Runtime 1.31.1 wheel. The web runtime’s locked JavaScript dependency versions and the full development dependency graph are in `package-lock.json`. The build copies runtime notices into `dist/licenses`. [ONNX Runtime MIT license](ONNX-Runtime-LICENSE.txt) · [ONNX Runtime notices](ONNX-Runtime-ThirdPartyNotices.txt) · [npm runtime package](https://www.npmjs.com/package/onnxruntime-web/v/1.31.1) · [Microsoft wheel](https://pypi.org/project/onnxruntime/1.31.1/)

## WASM notice coverage

The complete Microsoft 1.31.1 native notice bundle is retained byte for byte from the official same-version wheel. It includes ONNX, protobuf, Eigen, FlatBuffers, XNNPACK, Emscripten SDK, LLVM, and Dawn/Tint notices. The SIMD and Asyncify loader/binary pairs are unmodified copies from the locked npm runtime. Additional Emscripten and musl copyright texts cover the generated JavaScript and libc toolchain. Runtime npm dependency copyright texts are retained separately. The broad Microsoft bundle includes platform components that the WASM release may omit. Retaining it avoids removing upstream notices based on unverified pruning assumptions. [Emscripten license](Emscripten-LICENSE.txt) · [musl notices](musl-COPYRIGHT.txt) · [Runtime npm notices](Runtime-npm-notices.md) · [Microsoft notices](ONNX-Runtime-ThirdPartyNotices.txt)

## Test asset

`test/assets/astronaut.png` is the public-domain NASA portrait of astronaut Eileen Collins distributed by scikit-image. `test/assets/runner.jpg` is Tim Hipps’s U.S. Army photograph of Samia Akbar at the 2009 Army Ten-Miler, public domain in the United States. Both images stay in the test fixtures. [scikit-image asset credits](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.astronaut) · [U.S. Army image record](https://commons.wikimedia.org/wiki/File:US_Army_52377_Akbar_sets_women%27s_Ten-Miler_record.jpg)

The bundled Creative Commons legal-code pages are offline copies with website scripts, decorative images, and stylesheet references removed. Their legal text and original license links are preserved.
