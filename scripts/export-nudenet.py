"""Export the official checkpoint into a verification directory and compare outputs."""
import argparse
import ast
import hashlib
import json
import shutil
from pathlib import Path

import cv2
import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnx import numpy_helper
from ultralytics import YOLO


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('.cache/nudenet-export'))
    args = parser.parse_args()
    checkpoint = Path('vendor/nudenet/320n.pt')
    reference = Path('assets/nudenet-320n.onnx')
    assert digest(checkpoint) == '1d25e219d536dcd6994651020d3c7cba642d13990e6eef934ed7a8ba650fb582'
    assert digest(reference) == 'c15d8273adad2d0a92f014cc69ab2d6c311a06777a55545f2c4eb46f51911f0f'
    args.output.mkdir(parents=True, exist_ok=True)
    copied = args.output / '320n.pt'
    shutil.copyfile(checkpoint, copied)
    torch.set_num_threads(1)
    model = YOLO(str(copied), task='detect')
    model.model.float().eval()
    original = onnx.load(reference)
    metadata = {entry.key: entry.value for entry in original.metadata_props}
    labels = ast.literal_eval(metadata['names'])
    assert model.names == labels
    assert model.model.yaml['nc'] == 18
    opset = next(entry.version for entry in original.opset_import if not entry.domain)
    exported = model.export(format='onnx', imgsz=320, batch=1, dynamic=False,
                            simplify=False, opset=opset, half=False, device='cpu')
    generated = onnx.load(exported)
    # Anchor descriptive metadata to the distributed release instead of the current date/path.
    del generated.metadata_props[:]
    generated.metadata_props.extend(original.metadata_props)
    onnx.save(generated, exported)
    onnx.checker.check_model(generated)
    original_tensors = {entry.name: numpy_helper.to_array(entry) for entry in original.graph.initializer}
    exported_tensors = {entry.name: numpy_helper.to_array(entry) for entry in generated.graph.initializer}
    for name, tensor in exported_tensors.items():
        np.testing.assert_array_equal(original_tensors[name], tensor, err_msg=name)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    sessions = [ort.InferenceSession(str(path), options, providers=['CPUExecutionProvider'])
                for path in [reference, exported]]
    photos = [Path('test/assets/runner.jpg'), *sorted(Path('test/assets/strict').glob('*.jpg'))]
    rows = []
    # Match PureView's right/bottom padding, RGB order, planar layout, and scaling.
    for photo in photos:
        image = cv2.imread(str(photo))
        assert image is not None, str(photo)
        height, width = image.shape[:2]
        longest = max(height, width)
        padded = cv2.copyMakeBorder(image, 0, longest-height, 0, longest-width,
                                   cv2.BORDER_CONSTANT, value=(0, 0, 0))
        resized = cv2.resize(padded, (320, 320), interpolation=cv2.INTER_LINEAR)
        values = np.ascontiguousarray(resized[:, :, ::-1].transpose(2, 0, 1)[None], dtype=np.float32) / 255
        outputs = [session.run(None, {session.get_inputs()[0].name: values})[0] for session in sessions]
        with torch.inference_mode():
            prediction = model.model(torch.from_numpy(values))[0].cpu().numpy()
        assert outputs[0].shape == outputs[1].shape == (1, 22, 2100)
        np.testing.assert_allclose(outputs[0], outputs[1], rtol=1e-5, atol=1e-4)
        np.testing.assert_allclose(outputs[0], prediction, rtol=1e-4, atol=1e-3)
        rows.append({'file': photo.as_posix(), 'maxAbsoluteError': float(np.abs(outputs[0]-outputs[1]).max()),
                     'torchMaxAbsoluteError': float(np.abs(outputs[0]-prediction).max())})
    report = {'checkpointSHA256': digest(checkpoint), 'shippedSHA256': digest(reference),
              'exportSHA256': digest(exported), 'opset': opset, 'labels': labels,
              'architecture': model.model.yaml, 'outputShape': [1, 22, 2100],
              'graphNodes': [len(original.graph.node), len(generated.graph.node)],
              'identicalExportedInitializers': len(exported_tensors),
              'identicalGraph': original.graph.SerializeToString() == generated.graph.SerializeToString(), 'samples': rows}
    (args.output / 'equivalence.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
