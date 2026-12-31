"""Turn each skill into a vector: python pipeline/embed_skills.py --model-dir <folder>

The folder holds tokenizer.json and onnx/model_quantized.onnx from
https://huggingface.co/Xenova/all-MiniLM-L6-v2. The browser loads the same
files, so vectors made here and there can be compared directly.
Writes data/skill_vectors.json.
"""
import argparse
import base64
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

DATA = Path(__file__).resolve().parent.parent / "data"


class Embedder:
    def __init__(self, model_dir):
        model_dir = Path(model_dir)
        self.tokenizer = Tokenizer.from_file(str(model_dir / "tokenizer.json"))
        self.tokenizer.no_padding()
        self.session = ort.InferenceSession(str(model_dir / "onnx" / "model_quantized.onnx"))
        self.inputs = {i.name for i in self.session.get_inputs()}

    def __call__(self, texts):
        """One text at a time: padding changes the result of the quantised model slightly."""
        out = []
        for text in texts:
            enc = self.tokenizer.encode(text)
            feed = {
                "input_ids": np.array([enc.ids], dtype=np.int64),
                "attention_mask": np.array([enc.attention_mask], dtype=np.int64),
                "token_type_ids": np.array([enc.type_ids], dtype=np.int64),
            }
            hidden = self.session.run(None, {k: v for k, v in feed.items() if k in self.inputs})[0][0]
            mean = hidden.mean(axis=0)
            out.append(mean / np.linalg.norm(mean))
        return np.array(out, dtype=np.float32)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True)
    args = parser.parse_args()
    skills = json.loads((DATA / "catalogue.json").read_text(encoding="utf-8"))["skills"]
    vectors = Embedder(args.model_dir)([f"{s['name']}. {s['about']}. {s['terms']}." for s in skills])
    (DATA / "skill_vectors.json").write_text(json.dumps({
        "model": "Xenova/all-MiniLM-L6-v2",
        "file": "onnx/model_quantized.onnx",
        "size": int(vectors.shape[1]),
        "skills": [s["id"] for s in skills],
        "float32": base64.b64encode(vectors.astype("<f4").tobytes()).decode(),
    }) + "\n", encoding="utf-8")
    print(f"{len(skills)} skills, {vectors.shape[1]} numbers each")


if __name__ == "__main__":
    main()
