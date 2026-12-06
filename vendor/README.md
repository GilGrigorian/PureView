# Model source provenance

`nudenet/320n.pt` is the unmodified 6,219,609-byte checkpoint from NudeNet's official `v3.4-weights` release, GitHub asset ID 176832011. Its SHA-256 is `1d25e219d536dcd6994651020d3c7cba642d13990e6eef934ed7a8ba650fb582`. The checkpoint was fetched with GitHub's asset API using `Accept: application/octet-stream`. The release download page can return HTML, so consumers should check the size, ZIP signature, and fingerprint. Python loads are restricted to this pinned checkpoint.

The selected readable NudeNet inference files and both original license files are from tree `6ccc81c6c305cccfd46d92b414f8a5c0a816574d` on upstream's `v3` branch. Unrelated demos and photographs are excluded. The upstream release advertises both this checkpoint and the matching ONNX. [Official release](https://github.com/notAI-tech/NudeNet/releases/tag/v3.4-weights) · [Inference source](https://github.com/notAI-tech/NudeNet/tree/6ccc81c6c305cccfd46d92b414f8a5c0a816574d/nudenet)

The two Ultralytics source distributions are unmodified PyPI archives. Version 8.2.38 is recorded in the checkpoint, and version 8.2.46 is recorded in the shipped ONNX and used by the export script. Each archive includes the AGPL license, architecture implementation, model loading, inference, training, and export source. `manifest.json` records hashes and sizes of these upstream files. The checkpoint contains its concrete 18-class architecture and label map. [8.2.38 source release](https://pypi.org/project/ultralytics/8.2.38/#files) · [8.2.46 source release](https://pypi.org/project/ultralytics/8.2.46/#files)

## Reproduce the export

Use Python 3.11.9 and an isolated virtual environment. Install CPU PyTorch and TorchVision using the index below, install the frozen export requirements, then install the vendored source archive without changing its dependencies.

```sh
python -m venv .venv
# Activate .venv using your platform's activation script.
python -m pip install torch==2.3.1 torchvision==0.18.1 --index-url https://download.pytorch.org/whl/cpu
python -m pip install -r vendor/ultralytics/export-requirements.txt
python -m pip install --no-deps --force-reinstall vendor/ultralytics/ultralytics-8.2.46.tar.gz
python scripts/export-nudenet.py
```

The script writes only into `.cache/nudenet-export` by default. It exports float32, batch 1, 320 pixels, opset 17, static shapes, and no simplification. Descriptive ONNX metadata is copied from the shipped release to remove the export timestamp and local path. The generated graph can differ structurally from the original export, and its file hash differs. Output equivalence is checked against the original ONNX and the editable PyTorch checkpoint. The script uses a fixed photo corpus and records tensor errors without measuring performance. A source ZIP omits one optional archival photo with conflicting rights metadata, so the script uses nine photos there and ten in the full local checkout.

The production build continues to copy the original verified ONNX. It does not invoke this Python environment or export script. General-purpose Python tools remain available from their publishers. The complete frozen environment is recorded for reproducibility.
