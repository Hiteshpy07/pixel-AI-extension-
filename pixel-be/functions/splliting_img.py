import os
import uuid
from PIL import Image
from typing import Dict, Any, Union
from visual_extractor import VisualExtractor


def splitnsave(
    image: Union[str, Image.Image],
    output_dir: str = "temp_images",
    tab_height: int = 70,
) -> Dict[str, Any]:
    """
    Splits a screenshot into tab_bar (top 70px) and viewport (>70px), extracts
    diagram regions via OpenCV, and saves them under a unique per-capture folder.
    """
    if not image:
        raise ValueError("image_input is required")

    capture_dir = os.path.join(output_dir, f"cap_{uuid.uuid4().hex[:8]}")
    os.makedirs(capture_dir, exist_ok=True)

    width, height = image.size
    print(f"📐 Original screenshot dimensions: {width}x{height}")

    if height > tab_height * 2:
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
        diagram_name = f"diagram{i}.png"
        diagram_path = os.path.join(capture_dir, diagram_name)
        region.image.save(diagram_path)

        saved_diagrams.append({
            "crop_id": region.crop_id,
            "file_path": diagram_path,
            "label": region.confidence_label,
            "bbox": region.bbox,
            "area": region.area,
        })

    return {
        "status": "success",
        "tab_bar_file": tab_bar_path,
        "viewport_file": viewport_path,
        "diagram_crops": saved_diagrams,
        "total_diagrams": len(saved_diagrams),
    }
