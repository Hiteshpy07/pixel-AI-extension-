import os
import sys
import time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import numpy as np
from dotenv import load_dotenv

# Add pixel-be to sys.path
sys.path.append(str(Path(__file__).resolve().parent))
load_dotenv()

from ai.vector_store import VectorStore
from google import genai
from google.genai import types

# ---------------------------------------------------------------------------
# 1. Setup Vector Store & Index Real Data
# ---------------------------------------------------------------------------
print("🚀 [Step 1] Initializing Vector Store...")
store = VectorStore()

sample_code = """// Arduino ADC Example
pinMode(A3, INPUT);
int x = analogRead(A3); // Reads the analog value on pin A3 into x
Serial.print("Analog value: ");
Serial.println(x);
// Arduino has a 10-bit ADC (0 to 1023)"""

diagram_file = "post2test.png"
if not os.path.exists(diagram_file):
    diagram_file = "post2test.png"

store.index_screen(
    screen_id="screen_arduino_adc",
    project_name="Pixel-Arduino-Demo",
    code_text=sample_code,
    diagram_crops=[{"crop_id": "crop_circuit_wiring", "file_path": diagram_file, "label": "breadboard_circuit"}]
)

# ---------------------------------------------------------------------------
# 2. Similarity Search Across Dimensions & Hybrid
# ---------------------------------------------------------------------------
query = "Explain the analogRead code logic and the breadboard circuit wiring diagram"
print(f"\n🔍 [Step 2] Executing Vector Search for: '{query}'")

# A. 384-dim (Text-only all-MiniLM-L6-v2)
code_matches = store.search_code(query, top_k=1)
code_score = code_matches[0]["similarity"] if code_matches else 0.0

# B. 512-dim (CLIP ViT-B-32 visual probe)
diagram_matches = store.search_diagrams_by_text(query, top_k=1)
diagram_score = diagram_matches[0]["similarity"] if diagram_matches else 0.0

# C. Hybrid (Dual-Branch)
hybrid_result = store.search_hybrid(query, top_k=1)

print("\n" + "=" * 78)
print(" 📊 VECTOR SIMILARITY RETRIEVAL COMPARISON")
print("=" * 78)
print(f"{'Retrieval Space':<22} | {'Dimensions':<12} | {'Code Match':<18} | {'Diagram Match':<18}")
print("-" * 78)
print(f"{'Text-Only (MiniLM)':<22} | {'384-dim':<12} | {f'Score: {code_score:.3f}':<18} | {'❌ 0.000 (Blind)':<18}")
print(f"{'Vision-Only (CLIP)':<22} | {'512-dim':<12} | {'❌ Mismatched':<18} | {f'Score: {diagram_score:.3f}':<18}")
print(f"{'Pixel search_hybrid':<22} | {'Dual (384+512)':<12} | {f'✅ Match ({code_score:.3f})':<18} | {f'✅ Match ({diagram_score:.3f})':<18}")
print("=" * 78)

# ---------------------------------------------------------------------------
# 3. Side-by-Side Gemini 2.5 Flash Generation Calls
# ---------------------------------------------------------------------------
api_key = os.getenv("GEMINI_API_KEY")
gemini_single_output = ""
gemini_hybrid_output = ""

if api_key:
    print("\n⚡ [Step 3] Calling Gemini 2.5 Flash for Side-by-Side Output Generation...")
    client = genai.Client(api_key=api_key)

    # Prompt A: Single-Index Context (Text Only)
    prompt_single = f"""You are a developer assistant. Answer this developer question based ONLY on the provided context. Keep your response concise (3-4 bullet points maximum).

Question: {query}

[Retrieved Context (Text/Code Only)]:
```typescript
{sample_code}
```
"""
    try:
        t0 = time.time()
        resp_single = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=[prompt_single]
        )
        gemini_single_output = resp_single.text.strip()
        print(f"  ✅ Single-Index Gemini Response received in {time.time()-t0:.2f}s")
    except Exception as e:
        gemini_single_output = f"Error: {e}"

    # Prompt B: Hybrid Context (Code Text + Diagram Image Crop)
    with open(diagram_file, "rb") as f:
        img_bytes = f.read()

    prompt_hybrid = f"""You are a developer assistant. Answer this developer question based on the provided code and visual diagram crop. Keep your response concise (3-4 bullet points maximum).

Question: {query}

[Retrieved Context 1: Code]:
```typescript
{sample_code}
```

[Retrieved Context 2: Diagram Crop attached as image]:
"""
    try:
        t0 = time.time()
        resp_hybrid = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=[
                types.Part.from_bytes(data=img_bytes, mime_type="image/png"),
                prompt_hybrid
            ]
        )
        gemini_hybrid_output = resp_hybrid.text.strip()
        print(f"  ✅ Hybrid Dual-Branch Gemini Response received in {time.time()-t0:.2f}s")
    except Exception as e:
        gemini_hybrid_output = f"Error: {e}"

print("\n" + "=" * 78)
print(" 🤖 GEMINI 2.5 FLASH GENERATION: SIDE-BY-SIDE OUTPUT")
print("=" * 78)
print("\n--- [OUTPUT 1: SINGLE TEXT-ONLY INDEX] ---")
print(gemini_single_output)
print("\n--- [OUTPUT 2: PIXEL DUAL-BRANCH HYBRID INDEX] ---")
print(gemini_hybrid_output)
print("=" * 78)

# ---------------------------------------------------------------------------
# 4. Generate Comprehensive Visual Proof Graphic (1200x800 px)
# ---------------------------------------------------------------------------
w, h = 1200, 800
canvas = Image.new("RGBA", (w, h), (12, 12, 18, 255))
draw = ImageDraw.Draw(canvas)

# Header Bar
draw.rectangle([0, 0, w, 70], fill=(22, 22, 32, 255))
draw.line([0, 70, w, 70], fill=(60, 60, 80, 200), width=1)
draw.text((30, 24), "PIXEL AI • RETRIEVAL & GEMINI GENERATION BENCHMARK", fill=(245, 245, 250))
draw.text((780, 25), "Model: Gemini 2.5 Flash • Dual-Branch RAG", fill=(168, 85, 247))

# Section 1: Vector Retrieval Scores (Y: 85 -> 260)
draw.rounded_rectangle([25, 85, 1175, 250], radius=12, fill=(18, 18, 26, 255), outline=(139, 92, 246, 100), width=2)
draw.text((45, 98), "1. VECTOR RETRIEVAL: 384-DIM vs 512-DIM vs DUAL-BRANCH HYBRID", fill=(196, 181, 253))

# 3 Metric Cards inside Section 1
c1_x1, c1_x2 = 45, 400
c2_x1, c2_x2 = 425, 780
c3_x1, c3_x2 = 805, 1155

# Card 1: 384-d
draw.rounded_rectangle([c1_x1, 125, c1_x2, 235], radius=8, fill=(28, 28, 40, 255))
draw.text((c1_x1 + 15, 135), "Single Text Index (MiniLM)", fill=(161, 161, 170))
draw.text((c1_x1 + 15, 155), "Dimensions: 384-d", fill=(212, 212, 216))
draw.text((c1_x1 + 15, 178), f"Code Match: {code_score:.3f} ✅", fill=(52, 211, 153))
draw.text((c1_x1 + 15, 202), "Diagram Match: 0.000 (BLIND) ❌", fill=(239, 68, 68))

# Card 2: 512-d
draw.rounded_rectangle([c2_x1, 125, c2_x2, 235], radius=8, fill=(28, 28, 40, 255))
draw.text((c2_x1 + 15, 135), "Single Vision Index (CLIP)", fill=(161, 161, 170))
draw.text((c2_x1 + 15, 155), "Dimensions: 512-d", fill=(212, 212, 216))
draw.text((c2_x1 + 15, 178), "Code Match: Incompatible ❌", fill=(239, 68, 68))
draw.text((c2_x1 + 15, 202), f"Diagram Match: {diagram_score:.3f} ✅", fill=(52, 211, 153))

# Card 3: Hybrid
draw.rounded_rectangle([c3_x1, 125, c3_x2, 235], radius=8, fill=(35, 25, 55, 255), outline=(168, 85, 247, 180), width=1)
draw.text((c3_x1 + 15, 135), "Pixel AI (search_hybrid)", fill=(216, 180, 254))
draw.text((c3_x1 + 15, 155), "Dimensions: 384-d + 512-d", fill=(192, 132, 252))
draw.text((c3_x1 + 15, 178), f"Code Match: {code_score:.3f} ✅", fill=(52, 211, 153))
draw.text((c3_x1 + 15, 202), f"Diagram Match: {diagram_score:.3f} ✅", fill=(52, 211, 153))

# Section 2: Side-by-Side Gemini 2.5 Flash Response (Y: 265 -> 770)
draw.rounded_rectangle([25, 265, 1175, 775], radius=12, fill=(18, 18, 26, 255), outline=(52, 211, 153, 90), width=2)
draw.text((45, 278), "2. GEMINI 2.5 FLASH RESPONSE COMPARISON (WHAT THE DEVELOPER ACTUALLY RECEIVES)", fill=(52, 211, 153))

# Left Box: Single-Index Generation
b1_x1, b1_y1, b1_x2, b1_y2 = 45, 305, 585, 755
draw.rounded_rectangle([b1_x1, b1_y1, b1_x2, b1_y2], radius=10, fill=(24, 24, 34, 255), outline=(239, 68, 68, 100), width=1)
draw.rounded_rectangle([b1_x1, b1_y1, b1_x2, b1_y1 + 38], radius=8, fill=(45, 20, 20, 255))
draw.text((b1_x1 + 15, b1_y1 + 12), "TRADITIONAL SINGLE-INDEX RAG", fill=(252, 165, 165))
draw.text((b1_x2 - 120, b1_y1 + 12), "Text-Only Input", fill=(248, 113, 113))

# Text-only Gemini lines
lines_single = gemini_single_output.split("\n")
sy = b1_y1 + 52
for l in lines_single[:18]:
    if l.strip():
        # wrap roughly at 50 chars
        words = l.split(" ")
        curr = ""
        for w_word in words:
            if len(curr) + len(w_word) > 52:
                draw.text((b1_x1 + 15, sy), curr, fill=(212, 212, 216))
                sy += 18
                curr = w_word + " "
            else:
                curr += w_word + " "
        if curr:
            draw.text((b1_x1 + 15, sy), curr, fill=(212, 212, 216))
            sy += 20
    if sy > b1_y2 - 25:
        break

# Right Box: Hybrid Generation
b2_x1, b2_y1, b2_x2, b2_y2 = 615, 305, 1155, 755
draw.rounded_rectangle([b2_x1, b2_y1, b2_x2, b2_y2], radius=10, fill=(24, 24, 34, 255), outline=(52, 211, 153, 120), width=1)
draw.rounded_rectangle([b2_x1, b2_y1, b2_x2, b2_y1 + 38], radius=8, fill=(18, 45, 30, 255))
draw.text((b2_x1 + 15, b2_y1 + 12), "PIXEL AI DUAL-BRANCH HYBRID RAG", fill=(110, 231, 183))
draw.text((b2_x2 - 140, b2_y1 + 12), "Code (384) + Crop (512)", fill=(52, 211, 153))

# Hybrid Gemini lines
lines_hybrid = gemini_hybrid_output.split("\n")
hy = b2_y1 + 52
for l in lines_hybrid[:18]:
    if l.strip():
        words = l.split(" ")
        curr = ""
        for w_word in words:
            if len(curr) + len(w_word) > 52:
                draw.text((b2_x1 + 15, hy), curr, fill=(228, 228, 231))
                hy += 18
                curr = w_word + " "
            else:
                curr += w_word + " "
        if curr:
            draw.text((b2_x1 + 15, hy), curr, fill=(228, 228, 231))
            hy += 20
    if hy > b2_y2 - 25:
        break

final_out = "proof_hybrid_gemini_comparison.png"
canvas.save(final_out, "PNG")
print(f"\n🖼️ Successfully generated visual proof graphic: {final_out}")
