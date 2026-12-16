#!/usr/bin/env python3
"""Build quantized ONNX/WASM Tajik TTS artifacts from facebook/mms-tts-tgk.

Downloads the Meta AI MMS-TTS Tajik VITS checkpoint (CC-BY-NC 4.0, 36.3M params,
native Cyrillic Tajik alphabet including ҳ, қ, ҷ, ғ, ӯ, ӣ), exports or fetches
its ONNX graph, quantizes INT8 (and optionally FP16), writes vocab.json,
model_config.json, SHA256SUMS.txt, and synthesizes sample_tg.wav for manual QA.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import wave
from pathlib import Path

import numpy as np

MODEL_ID = "facebook/mms-tts-tgk"
PRE_EXPORTED_ONNX_REPO = "willwade/mms-tts-multilingual-models-onnx"
PRE_EXPORTED_ONNX_SUBDIR = "tgk"
SAMPLE_TEXT_TG = (
    "Салом! Хуш омадед ба Китобхона. "
    "Китоб беҳтарин дӯсти инсон аст: ҳар саҳифа қисса, ҷаҳон ва маърифати нав мекушояд. "
    "Ғайрат, ӯҳдадорӣ ва ӣстиқлолият — асоси пешрафт."
)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def write_wav(path: Path, samples: np.ndarray, sample_rate: int) -> None:
    arr = np.asarray(samples, dtype=np.float32).squeeze()
    peak = float(np.max(np.abs(arr))) if arr.size else 0.0
    if peak > 1.0:
        arr = arr / peak
    pcm = np.clip(arr * 32767.0, -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(int(sample_rate))
        wf.writeframes(pcm.tobytes())


def export_from_transformers(out_dir: Path) -> tuple[Path, dict, int, np.ndarray]:
    import torch
    from transformers import AutoTokenizer, VitsModel

    print(f"[1/4] Downloading {MODEL_ID} from Hugging Face...")
    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
    model = VitsModel.from_pretrained(MODEL_ID)
    model.eval()
    sample_rate = int(getattr(model.config, "sampling_rate", 16000))

    print("[2/4] Generating reference sample_tg.wav...")
    inputs = tokenizer(SAMPLE_TEXT_TG, return_tensors="pt")
    with torch.no_grad():
        waveform = model(**inputs).waveform.squeeze(0).cpu().numpy()

    fp32_path = out_dir / "mms-tts-tgk-fp32.onnx"
    print(f"[3/4] Exporting ONNX FP32 -> {fp32_path.name}...")

    class OnnxVitsWrapper(torch.nn.Module):
        def __init__(self, inner: VitsModel):
            super().__init__()
            self.inner = inner

        def forward(
            self,
            input_ids: torch.Tensor,
            attention_mask: torch.Tensor,
        ) -> torch.Tensor:
            return self.inner(input_ids=input_ids, attention_mask=attention_mask).waveform

    wrapper = OnnxVitsWrapper(model)
    dummy_ids = inputs["input_ids"].to(torch.long)
    dummy_mask = inputs["attention_mask"].to(torch.long)

    torch.onnx.export(
        wrapper,
        (dummy_ids, dummy_mask),
        str(fp32_path),
        input_names=["input_ids", "attention_mask"],
        output_names=["waveform"],
        dynamic_axes={
            "input_ids": {0: "batch", 1: "seq"},
            "attention_mask": {0: "batch", 1: "seq"},
            "waveform": {0: "batch", 1: "samples"},
        },
        opset_version=17,
        do_constant_folding=True,
    )

    vocab = tokenizer.get_vocab()
    add_blank = bool(getattr(tokenizer, "add_blank", True))
    config_payload = {
        "model_id": MODEL_ID,
        "language": "tgk",
        "license": "CC-BY-NC-4.0",
        "sample_rate": sample_rate,
        "add_blank": add_blank,
        "blank_id": 0,
        "vocab": vocab,
        "id2token": {str(v): k for k, v in vocab.items()},
        "inputs": ["input_ids", "attention_mask"],
        "outputs": ["waveform"],
        "notes": "Single-speaker Meta MMS-TTS Tajik VITS model. Native chars: ҳ, қ, ҷ, ғ, ӯ, ӣ. Speed & voice presets applied in browser via Web Audio API.",
    }
    return fp32_path, config_payload, sample_rate, waveform


def quantize_int8(fp32_path: Path, int8_path: Path) -> None:
    from onnxruntime.quantization import QuantType, quantize_dynamic

    print(f"[4/4] Quantizing INT8 -> {int8_path.name}...")
    quantize_dynamic(
        model_input=str(fp32_path),
        model_output=str(int8_path),
        weight_type=QuantType.QUInt8,
        op_types_to_quantize=["MatMul", "Gemm"],
        per_channel=False,
    )


def convert_fp16(fp32_path: Path, fp16_path: Path) -> bool:
    try:
        import onnx
        from onnxconverter_common import float16
    except Exception as exc:
        print(f"Skipping FP16 export (missing optional converter): {exc}")
        return False

    print(f"[4/4] Converting FP16 -> {fp16_path.name}...")
    model = onnx.load(str(fp32_path))
    model_fp16 = float16.convert_float_to_float16(model, keep_io_types=True)
    onnx.save(model_fp16, str(fp16_path))
    return True


def verify_onnx_model(onnx_path: Path, sample_rate: int, vocab: dict, out_wav: Path | None = None) -> None:
    import onnxruntime as ort

    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    ids = [0]
    for ch in SAMPLE_TEXT_TG.lower():
        if ch in vocab:
            ids.append(int(vocab[ch]))
            ids.append(0)
    if len(ids) < 5:
        ids = [0, 1, 0, 2, 0]
    input_ids = np.array([ids], dtype=np.int64)
    attention_mask = np.ones_like(input_ids, dtype=np.int64)
    scales = np.array([0.667, 1.0, 0.8], dtype=np.float32)

    feed = {}
    for inp in sess.get_inputs():
        if inp.name == "input_ids":
            feed[inp.name] = input_ids
        elif inp.name == "attention_mask":
            feed[inp.name] = attention_mask
        elif inp.name == "scales":
            feed[inp.name] = scales
    out = sess.run(None, feed)[0]
    if out_wav is not None:
        write_wav(out_wav, out, sample_rate)
    print(f"  Verified {onnx_path.name}: output shape={tuple(out.shape)}, size={onnx_path.stat().st_size / (1024*1024):.1f} MB")


def main() -> int:
    parser = argparse.ArgumentParser(description="Build quantized Tajik ONNX TTS pack")
    parser.add_argument("--out-dir", default="dist-tts", help="Output directory")
    parser.add_argument("--include-fp16", action="store_true", help="Also emit FP16 model (~60-70 MB)")
    parser.add_argument("--keep-fp32", action="store_true", help="Keep FP32 ONNX in output dir")
    args = parser.parse_args()

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    fp32_path, config_payload, sample_rate, ref_wave = export_from_transformers(out_dir)

    sample_path = out_dir / "sample_tg.wav"
    write_wav(sample_path, ref_wave, sample_rate)

    vocab_path = out_dir / "vocab.json"
    vocab_path.write_text(json.dumps(config_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    int8_path = out_dir / "mms-tts-tgk-int8.onnx"
    quantize_int8(fp32_path, int8_path)
    verify_onnx_model(int8_path, sample_rate, config_payload["vocab"], out_dir / "sample_tg_int8.wav")

    artifacts = [int8_path, vocab_path, sample_path, out_dir / "sample_tg_int8.wav"]

    if args.include_fp16:
        fp16_path = out_dir / "mms-tts-tgk-fp16.onnx"
        if convert_fp16(fp32_path, fp16_path):
            try:
                verify_onnx_model(fp16_path, sample_rate, config_payload["vocab"])
                artifacts.append(fp16_path)
            except Exception as exc:
                print(f"FP16 verification skipped: {exc}")
                fp16_path.unlink(missing_ok=True)

    if args.keep_fp32:
        artifacts.append(fp32_path)
    else:
        fp32_path.unlink(missing_ok=True)

    meta = {
        "model_id": MODEL_ID,
        "license": "CC-BY-NC-4.0",
        "sample_rate": sample_rate,
        "files": [
            {
                "name": p.name,
                "size_bytes": p.stat().st_size,
                "sha256": sha256_file(p),
            }
            for p in artifacts
            if p.exists()
        ],
    }
    manifest_path = out_dir / "model_config.json"
    manifest_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    artifacts.append(manifest_path)

    sums_lines = [f"{sha256_file(p)}  {p.name}" for p in artifacts if p.exists()]
    (out_dir / "SHA256SUMS.txt").write_text("\n".join(sums_lines) + "\n", encoding="utf-8")

    print("\nBuilt artifacts:")
    for p in artifacts:
        if p.exists():
            print(f"  {p.name}: {p.stat().st_size / (1024*1024):.2f} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
