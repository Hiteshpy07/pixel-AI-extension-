import gc
import os
import sys
import threading
from pathlib import Path
from typing import Dict, Any, Optional, Union
import numpy as np
from PIL import Image
from dotenv import load_dotenv
from google import genai
from google.genai import types

sys.path.append(str(Path(__file__).resolve().parent.parent))
from functions.screenshot import screenshot
from functions.splliting_img import splitnsave
from functions.redaction import redact_info

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
client = genai.Client(api_key=GEMINI_API_KEY)

_ocr_reader = None
_ocr_lock = threading.Lock()
MAX_OCR_DIM = int(os.getenv("OCR_MAX_WIDTH", "1440"))
OCR_THREADS = int(os.getenv("OCR_THREADS", "1"))


def get_ocr():
    """Singleton loader for Indra OCR (lightweight ONNX Runtime, threads=1)."""
    global _ocr_reader
    if _ocr_reader is None:
        with _ocr_lock:
            if _ocr_reader is None:
                import indra_ocr
                try:
                    _ocr_reader = indra_ocr.load(threads=OCR_THREADS, math=False)
                except TypeError:
                    _ocr_reader = indra_ocr.load(threads=OCR_THREADS)
    return _ocr_reader


def _prepare_ocr_array(image_path: str) -> np.ndarray:
    """
    Load image as grayscale and cap dimensions at MAX_OCR_DIM to prevent
    memory spikes on 4K/Retina captures inside 512MB containers.
    """
    with Image.open(image_path) as img:
        gray = img.convert("L")
        w, h = gray.size
        if max(w, h) > MAX_OCR_DIM:
            scale = MAX_OCR_DIM / float(max(w, h))
            new_size = (max(1, int(w * scale)), max(1, int(h * scale)))
            gray = gray.resize(new_size, Image.Resampling.LANCZOS)
        return np.array(gray, dtype=np.uint8)


def _extract_page_text(page) -> str:
    """Extract clean plain text from an Indra OCR Page result."""
    if page is None:
        return ""
    text = getattr(page, "text", None)
    if text and text.strip():
        return text.strip()
    lines = getattr(page, "lines", None)
    if lines:
        joined = "\n".join(
            getattr(line, "text", str(line)).strip()
            for line in lines
            if getattr(line, "text", str(line)).strip()
        )
        if joined:
            return joined
    md = getattr(page, "markdown", None)
    return md.strip() if md else ""


def ocr_img(image_path: Optional[str]) -> str:
    """Takes an image path and runs memory-capped local Indra OCR."""
    if not image_path or not os.path.exists(image_path):
        return ""

    gray_array = None
    try:
        reader = get_ocr()
        gray_array = _prepare_ocr_array(image_path)
        page = reader.ocr(gray_array)
        return _extract_page_text(page)
    except Exception as e:
        print(f"⚠️ OCR warning for {image_path}: {e}")
        return ""
    finally:
        if gray_array is not None:
            del gray_array
            gc.collect()


def send_to_model(
    img_input: Union[str, bytes, None] = None,
    user_prompt: str = "Analyze this screen. Explain the code, diagnose any errors, and describe the diagrams.",
) -> Dict[str, Any]:
    """
    1. screenshot() -> in-memory image
    2. splitnsave() -> tab_bar.png, viewport.png, diagram crops
    3. Indra OCR on tab_bar -> open tabs & project detection
    4. Indra OCR on viewport -> redact_info() for secrets
    5. Gemini 2.5 Flash -> multimodal reasoning
    """
    pil_img = screenshot(img_input)
    splitdata = splitnsave(pil_img)
    tabfile = splitdata["tab_bar_file"]
    viewport = splitdata["viewport_file"]
    diagram_crops = splitdata["diagram_crops"]

    open_tabs_text = ocr_img(tabfile)
    detected_tabs = [line.strip() for line in open_tabs_text.split("\n") if len(line.strip()) > 2]

    viewport_text = ocr_img(viewport)
    if viewport_text:
        viewport_text = redact_info(viewport_text)
    else:
        print("WARNING: Viewport OCR returned empty -> falling back to prompt/diagrams only")

    active_project = "General Workspace"
    for t in detected_tabs:
        if any(keyword in t.lower() for keyword in ["github", "localhost", "pixel", "vscode", "stripe"]):
            active_project = t.split("-")[0].strip()
            break

    contents = [
        f"You are Pixel, a senior software engineer and AI screen companion.\n"
        f"Active Project: {active_project}\n"
        f"Open Browser Tabs: {detected_tabs}\n\n"
        f"--- USER REQUEST ---\n{user_prompt}\n\n"
        f"--- EXTRACTED CODE & TERMINAL LOGS ---\n```\n{viewport_text}\n```\n"
    ]

    for crop in diagram_crops:
        crop_path = crop.get("file_path")
        if crop_path and os.path.exists(crop_path):
            with open(crop_path, "rb") as f:
                contents.append(types.Part.from_bytes(data=f.read(), mime_type="image/png"))

    response = client.models.generate_content(
        model="gemini-2.5-flash",
        contents=contents,
    )

    return {
        "status": "success",
        "active_project": active_project,
        "detected_tabs": detected_tabs,
        "diagrams_count": len(diagram_crops),
        "redacted_code": viewport_text,
        "ai_response": response.text,
    }
