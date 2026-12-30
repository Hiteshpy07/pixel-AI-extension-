import os
import re
import uuid
from PIL import Image
from typing import Dict, Any, Optional, Union
from visual_extractor import VisualExtractor


def _sanitize_prompt_id(prompt_id: Optional[str]) -> str:
    """Ensure prompt_id is safe to use as a directory name."""
    if not prompt_id or not str(prompt_id).strip():
        return f"prompt_{uuid.uuid4().hex[:8]}"
    cleaned = re.sub(r"[^a-zA-Z0-9_-]", "_", str(prompt_id).strip())
    return cleaned or f"prompt_{uuid.uuid4().hex[:8]}"


def splitnsave(
    image: Union[str, Image.Image],
    output_dir: str = "temp_images",
    tab_height: int = 70,
    prompt_id: Optional[str] = None,
    skip_tab_bar: bool = False,
) -> Dict[str, Any]:
    """
    Splits a screenshot into tab_bar and viewport (unless skip_tab_bar=True),
    extracts diagram regions via OpenCV, and saves all outputs under:
      <output_dir>/<prompt_id>/
        ├── tab_bar.png (optional)
        ├── viewport.png
        └── crops/
            ├── diagram_1.png
            └── ...
    """
    if not image:
        raise ValueError("image_input is required")

    safe_prompt_id = _sanitize_prompt_id(prompt_id)
    capture_dir = os.path.join(output_dir, safe_prompt_id)
    crops_dir = os.path.join(capture_dir, "crops")
    os.makedirs(crops_dir, exist_ok=True)

    width, height = image.size
    print(f"📐 Original screenshot dimensions: {width}x{height}")

    if not skip_tab_bar and height > tab_height * 2:
        tab_bar_img = image.crop((0, 0, width, tab_height))
        viewport_img = image.crop((0, tab_height, width, height))
    else:
        tab_bar_img = None
        viewport_img = image

    tab_bar_path = None
    if tab_bar_img:
        tab_bar_path = os.path.join(capture_dir, "tab_bar.png")
        tab_bar_img.save(tab_bar_path)

    viewport_path = os.path.join(capture_dir, "viewport.png")
    viewport_img.save(viewport_path)

    extractor = VisualExtractor(min_area=8000)
    diagram_regions = extractor.extract_regions(viewport_img)

    saved_diagrams = []
    for i, region in enumerate(diagram_regions, start=1):
        crop_id = region.crop_id or f"diagram_{i}"
        diagram_name = f"{crop_id}.png"
        diagram_path = os.path.join(crops_dir, diagram_name)
        region.image.save(diagram_path)

        saved_diagrams.append({
            "crop_id": crop_id,
            "file_path": diagram_path,
            "label": region.confidence_label,
            "bbox": region.bbox,
            "area": region.area,
        })

    return {
        "status": "success",
        "prompt_id": safe_prompt_id,
        "capture_dir": capture_dir,
        "crops_dir": crops_dir,
        "tab_bar_file": tab_bar_path,
        "viewport_file": viewport_path,
        "diagram_crops": saved_diagrams,
        "total_diagrams": len(saved_diagrams),
    }
