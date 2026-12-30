import os
import base64
import warnings
from typing import List, Optional
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from dotenv import load_dotenv
from google import genai
from google.genai import types

# # Suppress PyTorch MPS pin_memory warning on macOS
# warnings.filterwarnings("ignore", category=UserWarning)

# # Load environment variables
load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
if not GEMINI_API_KEY:
    print("⚠️ WARNING: GEMINI_API_KEY not found in environment or .env file.")

# Initialize Gemini Client
client = genai.Client(api_key=GEMINI_API_KEY)

# # Lazy loading for EasyOCR reader
# easyocr_reader = None

# def get_ocr_reader():
#     global easyocr_reader
#     if easyocr_reader is None:
#         import easyocr
#         easyocr_reader = easyocr.Reader(['en'])
#     return easyocr_reader

# # Initialize FastAPI App
app = FastAPI(
    title="Pixel Brain Backend",
    description="Python FastAPI backend for Pixel AI Screen Recorder with Gemini Vision & EasyOCR",
    version="1.1.0"
)

# CORS Configuration
origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://screengrabber.netlify.app",
    "*"
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# # Request / Response Schemas
# class AnalyzeRequest(BaseModel):
#     image: str
#     prompt: Optional[str] = "Analyze this screenshot in detail. If code or errors are visible, explain what it does and how to improve or fix it."
#     mode: Optional[str] = "vision"  # "vision" | "code" | "ocr"

# class ChatMessage(BaseModel):
#     role: str
#     text: str

# class ChatRequest(BaseModel):
#     message: str
#     analysis: Optional[str] = ""
#     history: Optional[List[ChatMessage]] = []

# class OCRRequest(BaseModel):
#     image: str
#     with_ai_summary: Optional[bool] = False
#     prompt: Optional[str] = "Summarize the extracted text and highlight key points."

# def clean_base64_image(image_data: str) -> tuple[bytes, str]:
#     """Helper to strip data URI headers and decode base64 image bytes."""
#     mime_type = "image/png"
#     if "," in image_data:
#         header, base64_str = image_data.split(",", 1)
#         if "image/jpeg" in header:
#             mime_type = "image/jpeg"
#         elif "image/webp" in header:
#             mime_type = "image/webp"
#     else:
#         base64_str = image_data

#     try:
#         decoded_bytes = base64.b64decode(base64_str)
#         return decoded_bytes, mime_type
#     except Exception as e:
#         raise HTTPException(status_code=400, detail=f"Invalid base64 image encoding: {str(e)}")

# @app.get("/")
# def root():
#     return {"status": "ok", "message": "🚀 Pixel Brain is live (FastAPI)"}

# @app.get("/health")
# def health():
#     return {"status": "healthy"}

# @app.post("/stream-analyze")
# async def stream_analyze_screenshot(payload: AnalyzeRequest):
#     """Stream response tokens in real-time using Server-Sent Events / Chunked transfer."""
#     if not payload.image:
#         raise HTTPException(status_code=400, detail="No image data received")

#     try:
#         image_bytes, mime_type = clean_base64_image(payload.image)
#         prompt_prefix = "You are Pixel, an expert software engineer and AI screen companion. "
#         if payload.mode == "code":
#             prompt_prefix += "Convert the UI or code in this screenshot into clean, production-ready React + Tailwind CSS components with minimal explanations. "
#         elif payload.mode == "ocr":
#             reader = get_ocr_reader()
#             lines = reader.readtext(image_bytes, detail=0)
#             full_text = "\n".join(lines)
#             def stream_ocr():
#                 yield f"### 📝 Extracted Text:\n\n{full_text}"
#             return StreamingResponse(stream_ocr(), media_type="text/plain")
        
#         full_prompt = f"{prompt_prefix}\n\nUser Request: {payload.prompt}"

#         def generate_chunks():
#             response_stream = client.models.generate_content_stream(
#                 model="gemini-2.5-flash",
#                 contents=[
#                     full_prompt,
#                     types.Part.from_bytes(data=image_bytes, mime_type=mime_type)
#                 ]
#             )
#             for chunk in response_stream:
#                 if chunk.text:
#                     yield chunk.text

#         return StreamingResponse(generate_chunks(), media_type="text/plain")
#     except Exception as e:
#         print(f"STREAM ANALYZE ERROR: {e}")
#         raise HTTPException(status_code=500, detail=str(e))

# @app.post("/analyze")
# async def analyze_screenshot(payload: AnalyzeRequest):
#     """Analyze screenshot using Gemini 2.5 Flash Vision."""
#     if not payload.image:
#         raise HTTPException(status_code=400, detail="No image data received")

#     try:
#         image_bytes, mime_type = clean_base64_image(payload.image)
#         prompt = f"You are Pixel, a helpful AI assistant. {payload.prompt}"

#         response = client.models.generate_content(
#             model="gemini-2.5-flash",
#             contents=[
#                 prompt,
#                 types.Part.from_bytes(data=image_bytes, mime_type=mime_type)
#             ]
#         )

#         return {"text": response.text, "method": "Gemini Vision"}
#     except Exception as e:
#         print(f"ANALYZE ERROR: {e}")
#         raise HTTPException(status_code=500, detail=str(e))

# @app.post("/chat")
# async def chat_interaction(payload: ChatRequest):
#     """Multi-turn contextual chat answering follow-ups about the analyzed screenshot."""
#     if not payload.message:
#         raise HTTPException(status_code=400, detail="No message provided")

#     try:
#         system_instruction = (
#             f'You are Pixel, a helpful AI assistant. You already analyzed a screenshot '
#             f'and this was your finding: "{payload.analysis}". '
#             f'Answer follow-up questions concisely based on this context.'
#         )

#         contents: List[types.Content] = []
#         found_user = False

#         if payload.history:
#             for msg in payload.history:
#                 role = "model" if msg.role in ["model", "assistant"] else "user"
#                 if role == "user":
#                     found_user = True
#                 if found_user:
#                     contents.append(
#                         types.Content(
#                             role=role,
#                             parts=[types.Part.from_text(text=msg.text)]
#                         )
#                     )

#         contents.append(
#             types.Content(
#                 role="user",
#                 parts=[types.Part.from_text(text=payload.message)]
#             )
#         )

#         response = client.models.generate_content(
#             model="gemini-2.5-flash",
#             contents=contents,
#             config=types.GenerateContentConfig(
#                 system_instruction=system_instruction
#             )
#         )

#         return {"text": response.text}
#     except Exception as e:
#         print(f"CHAT ERROR: {e}")
#         raise HTTPException(status_code=500, detail=str(e))

# @app.post("/ocr")
# async def extract_ocr(payload: OCRRequest):
#     """Extract all text directly from an image using EasyOCR with optional AI summary."""
#     if not payload.image:
#         raise HTTPException(status_code=400, detail="No image data received")

#     try:
#         image_bytes, _ = clean_base64_image(payload.image)
#         reader = get_ocr_reader()
#         lines = reader.readtext(image_bytes, detail=0)
#         full_text = "\n".join(lines)

#         ai_summary = None
#         if payload.with_ai_summary and full_text.strip():
#             summary_response = client.models.generate_content(
#                 model="gemini-2.5-flash",
#                 contents=f"You are Pixel. Summarize this extracted text concisely:\n\n{full_text}"
#             )
#             ai_summary = summary_response.text

#         return {
#             "lines": lines,
#             "text": full_text,
#             "summary": ai_summary
#         }
#     except Exception as e:
#         print(f"OCR ERROR: {e}")
#         raise HTTPException(status_code=500, detail=str(e))

# if __name__ == "__main__":
#     import uvicorn
#     print("🚀 Pixel Brain is live on port 5001")
#     uvicorn.run("main:app", host="0.0.0.0", port=5001, reload=True)






#new code , for the latest degin 


import os
import sys
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional, List, Dict, Any
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from google import genai
from google.genai import types

sys.path.append(str(Path(__file__).resolve().parent))
from functions.db import init_schema
from functions.screenshot import screenshot
from functions.splliting_img import splitnsave
from functions.redaction import redact_info
from functions.graph_store import GraphStore
from ai.vector_store import VectorStore
from ai.model_processor import ocr_img





load_dotenv()

#intialising gemini api 
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
if not GEMINI_API_KEY:
    print("⚠️ WARNING: GEMINI_API_KEY not found in .env!")


client = genai.Client(api_key=GEMINI_API_KEY)
graph_store = GraphStore()
vector_store = VectorStore()


@asynccontextmanager
async def lifespan(app: FastAPI):
    if os.getenv("DATABASE_URL"):
        init_schema()
    yield


#setting uo the fastapi client 
app = FastAPI(
    title="Pixel AI Brain",
    description="scrnshot and learn with ai",
    version="2.0.0",
    lifespan=lifespan,
)
#cors config
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ChatRequest(BaseModel):
    message: str #wht th euse asked...                                
    parent_node_id: Optional[str] = None

class CaptureRequest(BaseModel):
    image: str                                   # Base64 string or file path
    prompt: Optional[str] = None                 # Optional question about the screen
    project_name: Optional[str] = None           # Optional project name override
    parent_node_id: Optional[str] = None         # Optional branch parent
    prompt_id: Optional[str] = None              # Optional folder/node ID for saved assets
    page_title: Optional[str] = None             # Browser tab title (avoids tab_bar OCR pass)
    page_url: Optional[str] = None               # Browser hostname (avoids tab_bar OCR pass)


def _derive_project_from_context(
    project_name: Optional[str],
    page_title: Optional[str],
    page_url: Optional[str],
    detected_tabs: List[str],
) -> str:
    if project_name and project_name.strip():
        return project_name.strip()
    if page_title and page_title.strip():
        cleaned = page_title.split(" - ")[0].split(" | ")[0].strip()
        if cleaned:
            return cleaned[:40]
    if page_url and page_url.strip():
        return page_url.strip()[:40]
    for t in detected_tabs:
        if any(k in t.lower() for k in ["github", "localhost", "pixel", "vscode", "stripe"]):
            return t.split("-")[0].strip()
    return "General Workspace"


@app.get("/")
@app.get("/health")
def root():
    """DB-free health check route for frontend and Render."""
    return {
        "status": "online",
        "app": "Pixel AI Brain",
        "version": "2.0.0",
    }


@app.post("/capture")
def capture_screen(req: CaptureRequest, background_tasks: BackgroundTasks):
    """
    Captures screen, runs viewport OCR, extracts diagrams, redacts secrets,
    persists graph nodes atomically, answers prompt immediately, and offloads
    vector indexing to FastAPI BackgroundTasks to cut response latency.
    """
    try:
        capture_prompt_id = req.prompt_id or f"node_{uuid.uuid4().hex[:8]}"
        has_browser_context = bool(req.project_name or req.page_title or req.page_url)

        pil_image = screenshot(req.image)
        split_data = splitnsave(
            pil_image,
            prompt_id=capture_prompt_id,
            skip_tab_bar=has_browser_context,
        )

        tab_file = split_data["tab_bar_file"]
        viewport_file = split_data["viewport_file"]
        diagram_crops = split_data["diagram_crops"]

        # Skip tab_bar OCR pass when browser context (page_title / page_url) is provided
        detected_tabs: List[str] = []
        if has_browser_context:
            if req.page_title:
                detected_tabs.append(req.page_title.strip())
            if req.page_url:
                detected_tabs.append(req.page_url.strip())
        elif tab_file:
            raw_tabs = ocr_img(tab_file)
            detected_tabs = [line.strip() for line in raw_tabs.split("\n") if len(line.strip()) > 2]

        active_project = _derive_project_from_context(
            req.project_name, req.page_title, req.page_url, detected_tabs
        )

        # Single OCR pass on viewport + local secret redaction before Gemini
        raw_code = ocr_img(viewport_file)
        safe_code = redact_info(raw_code)

        # Single-transaction Postgres write for project + screen + edges
        proj_id = f"proj_{active_project.lower().replace(' ', '_')}"
        screen_node = graph_store.add_screen_with_project(
            proj_id=proj_id,
            proj_title=f"Project: {active_project}",
            screen_id=split_data["prompt_id"],
            screen_title=f"Screen: {active_project} ({len(diagram_crops)} diagrams)",
            screen_content=safe_code[:300] if safe_code else "No code extracted",
            parent_id=req.parent_node_id,
            meta={
                "tabs": detected_tabs,
                "project": active_project,
                "diagram_count": len(diagram_crops),
                "capture_dir": split_data["capture_dir"],
                "crops": [
                    {
                        "crop_id": c["crop_id"],
                        "label": c["label"],
                        "bbox": c["bbox"],
                        "file_path": c["file_path"],
                    }
                    for c in diagram_crops
                ],
                "full_code": safe_code,
            },
        )

        # Call Gemini immediately without waiting on slow embedding calls
        ai_reply = None
        if req.prompt:
            contents = [
                f"You are Pixel, a senior software companion.\n"
                f"Project: {active_project}\n"
                f"Tabs: {detected_tabs}\n\n"
                f"User Question: {req.prompt}\n\n"
                f"Extracted Code:\n```\n{safe_code}\n```"
            ]
            for crop in diagram_crops:
                crop_path = crop.get("file_path")
                if crop_path and os.path.exists(crop_path):
                    with open(crop_path, "rb") as f:
                        contents.append(types.Part.from_bytes(data=f.read(), mime_type="image/png"))

            resp = client.models.generate_content(
                model="gemini-2.5-flash",
                contents=contents,
            )
            ai_reply = resp.text

            graph_store.add_chat_exchange(
                user_prompt=req.prompt,
                ai_reply=ai_reply,
                parent_id=screen_node.id,
            )

        # Offload gemini-embedding-2 + pgvector inserts to BackgroundTasks
        background_tasks.add_task(
            vector_store.index_screen,
            screen_id=screen_node.id,
            project_name=active_project,
            code_text=safe_code,
            diagram_crops=diagram_crops,
        )

        return {
            "status": "success",
            "screen_node_id": screen_node.id,
            "project": active_project,
            "detected_tabs": detected_tabs,
            "diagrams_found": len(diagram_crops),
            "ai_response": ai_reply,
        }
    except Exception as e:
        print(f"CAPTURE ERROR: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

    


@app.post('/chat')
def chat_endpoint(req: ChatRequest):
    """
    Searches the vector memory with the user's query, retrieves matching code/visuals,
    reconstructs branch conversation history, and prompts Gemini 2.5 Flash.
    """
    try:
        hybrid_memory = vector_store.search_hybrid(req.message, top_k=2)

        # Context from previous conversation branch in graph
        lineage_context = ""
        branch_crop_paths = []
        if req.parent_node_id:
            chain = graph_store.get_branch_history(req.parent_node_id)
            for node in chain:
                lineage_context += f"[{node.node_type.upper()}]: {node.title}\n{node.content}\n\n"
                if node.node_type == "screen" and isinstance(node.meta, dict):
                    for c in node.meta.get("crops", []):
                        if c.get("file_path"):
                            branch_crop_paths.append(c["file_path"])

        # Prompt text to get the answer
        prompt_text = (
            f"You are Pixel, an expert software engineering companion.\n\n"
            f"--- RELEVANT PAST SCREEN MEMORY ---\n"
            f"Code Matches: {[m['text'][:150] for m in hybrid_memory['code_matches']]}\n\n"
            f"--- CONVERSATION BRANCH CONTEXT ---\n{lineage_context}\n"
            f"User Question: {req.message}\n"
        )
        contents = [prompt_text]

        # Attach matching visuals (deduplicated across vector matches & branch screen crops)
        seen_paths = set()
        candidate_paths = [m.get("file_path") for m in hybrid_memory.get("visual_matches", [])] + branch_crop_paths
        for img_path in candidate_paths:
            if img_path and img_path not in seen_paths and os.path.exists(img_path):
                seen_paths.add(img_path)
                with open(img_path, "rb") as f:
                    contents.append(types.Part.from_bytes(data=f.read(), mime_type="image/png"))

        # Calling Gemini 2.5 Flash
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=contents
        )
        ai_reply = response.text

        # Storing the question and reply as graph nodes in 1 transaction
        user_node, ai_node = graph_store.add_chat_exchange(
            user_prompt=req.message,
            ai_reply=ai_reply,
            parent_id=req.parent_node_id,
        )
        return {
            "status": "success",
            "reply": ai_reply,
            "user_node_id": user_node.id,
            "ai_node_id": ai_node.id
        }
    except Exception as e:
        print(f"CHAT ERROR: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/graph")
def get_graph():
    """
    Returns the full knowledge graph in Obsidian/D3 Force-Graph format:
    { "nodes": [...], "links": [...] }
    Used directly by the frontend (react-force-graph-2d) to render
    interactive visual bubbles for projects, screens, and chat branches.
    """
    try:
        data = graph_store.get_graph_data()
        return data
    except Exception as e:
        print(f"GRAPH ERROR: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/graph/branch/{node_id}")
def get_branch_history(node_id: str):
    """
    Returns the stored conversation thread for this node (ancestors + stored reply chain).
    Used when the user clicks a bubble to load that exact past chat branch without re-querying.
    """
    try:
        chain = graph_store.get_branch_thread(node_id)
        leaf_node_id = chain[-1].id if chain else node_id
        return {
            "node_id": node_id,
            "leaf_node_id": leaf_node_id,
            "chain": [
                {
                    "id": n.id,
                    "parent_id": n.parent_id,
                    "type": n.node_type,
                    "title": n.title,
                    "content": n.content,
                    "created_at": n.created_at,
                    "meta": n.meta
                }
                for n in chain
            ]
        }
    except Exception as e:
        print(f"BRANCH ERROR: {e}")
        raise HTTPException(status_code=500, detail=str(e))


if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", "5001"))
    is_dev = os.getenv("ENV", "dev") == "dev"
    print(f"🚀 Pixel AI Brain is live on http://localhost:{port}")
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=is_dev)


