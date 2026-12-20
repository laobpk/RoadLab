"""Local, image-only YOLOX observer for a 640 x 360 simulator camera."""
import base64
import binascii
from functools import lru_cache
from hashlib import sha256
import importlib.util
from io import BytesIO
import json
from pathlib import Path
from threading import Lock
from time import perf_counter

REPLAY = Path(__file__).resolve().parents[2] / 'New project 2/adas-recorder/tools/replay'
MODEL = 'YOLOX · COCO'
THRESHOLD = .25
LOCK = Lock()


def _decode(payload):
    if not isinstance(payload, dict) or set(payload) != {'image'}:
        raise ValueError('仅接受 image 字段')
    text = payload['image']
    if not isinstance(text, str) or not 1 <= len(text) <= 1_000_000:
        raise ValueError('需要有效的 JPEG 图像')
    try:
        raw = base64.b64decode(text, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError('图像需要不带前缀的 Base64 编码') from exc
    if not raw.startswith(b'\xff\xd8') or not raw.endswith(b'\xff\xd9'):
        raise ValueError('需要完整的 JPEG 图像')
    # Inspect the image header before allocating pixel storage.
    try:
        import numpy as np
        from PIL import Image
        with Image.open(BytesIO(raw), formats=['JPEG']) as src:
            if src.size != (640, 360):
                raise ValueError('驾驶位图像必须为 640 × 360 JPEG')
            return np.asarray(src.convert('RGB'))
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError('驾驶位 JPEG 图像解码失败') from exc


@lru_cache(maxsize=1)
def _load():
    """Load only the Recorder object detector and its existing preprocessing/NMS."""
    try:
        import numpy as np
        import onnxruntime as ort
        spec = importlib.util.spec_from_file_location('roadlab_adas_perception', REPLAY/'perception.py')
        decoder = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(decoder)
        models = REPLAY/'models'
        model = models/'yolox.onnx'
        manifest = json.loads((models/'manifest.json').read_bytes())
        expected = next(item['sha256'] for item in manifest['models'] if item['file'] == model.name)
        weights = model.read_bytes()
        if sha256(weights).hexdigest() != expected:
            raise ValueError('本地 YOLOX 权重未通过校验')
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 4
        opts.inter_op_num_threads = 1
        ort_session = ort.InferenceSession(weights, opts, providers=['CPUExecutionProvider'])
        # Model output order is row-major at strides 8, 16 and 32.
        grids = []
        for stride in (8, 16, 32):
            yy, xx = np.indices((640//stride, 640//stride))
            grids.append(np.stack((xx, yy, np.full_like(xx, stride)), -1).reshape(-1, 3))
        return ort_session, np.vstack(grids).astype(np.float32), decoder
    except FileNotFoundError as exc:
        raise ValueError('缺少 ADAS Recorder 的本地 YOLOX 模型、清单或解码脚本') from exc
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError('本地 YOLOX 初始化失败，请检查模型与 ONNX Runtime') from exc


def _detect(rgb):
    import numpy as np
    session, grid, decoder = _load()
    canvas, transform = decoder.letterbox(rgb, False)
    image = np.ascontiguousarray(canvas.transpose(2, 0, 1)[None])
    raw = session.run(None, {session.get_inputs()[0].name: image})[0]
    if raw.shape != (1, 8400, 85) or not np.isfinite(raw).all():
        raise ValueError('YOLOX 输出形状或数值异常')
    raw = raw[0]
    boxes = raw[:, :4].copy()
    boxes[:, :2] = (boxes[:, :2] + grid[:, :2]) * grid[:, 2:]
    boxes[:, 2:] = np.exp(np.clip(boxes[:, 2:], -20, 20)) * grid[:, 2:]
    classes = np.argmax(raw[:, 5:], axis=1)
    scores = raw[:, 4] * np.max(raw[:, 5:], axis=1)
    objects = decoder.normalized_boxes(boxes, scores, classes, (640, 360), transform, THRESHOLD)
    return [[*(round(v*n, 2) for v, n in zip(d['box'], (640, 360, 640, 360))),
             d['score'], d['label']] for d in objects]


def infer(payload):
    """Accept just an encoded camera frame. 'ms' covers decode and CPU inference."""
    with LOCK:
        start = perf_counter()
        rgb = _decode(payload)
        try:
            boxes = _detect(rgb)
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError('本地 YOLOX 推理失败') from exc
        return dict(boxes=boxes, ms=round((perf_counter()-start)*1000, 1), model=MODEL)
