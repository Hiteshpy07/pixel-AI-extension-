import os
import sys
from pathlib import Path
from typing import Optional, Union
import numpy as np
from PIL import Image
from dotenv import load_dotenv

sys.path.append(str(Path(__file__).resolve().parent.parent))
load_dotenv()

# Lazy-loaded model & client instances
_text_model = None
_clip_model = None
_genai_client = None


def get_embedding_provider() -> str:
    """Return active embedding provider: 'gemini' (768-d) or 'local' (384-d / 512-d)."""
    return os.getenv("EMBEDDING_PROVIDER", "local").strip().lower()


def get_gemini_dim() -> int:
    return int(os.getenv("EMBEDDING_DIM", "768"))


def _get_genai_client():
    global _genai_client
    if _genai_client is None:
        from google import genai
        api_key = os.getenv("GEMINI_API_KEY")
        if not api_key:
            raise RuntimeError("GEMINI_API_KEY is required when EMBEDDING_PROVIDER=gemini")
        _genai_client = genai.Client(api_key=api_key)
    return _genai_client


def text_model():
    """Lazy-load local 384-d MiniLM text embedding model."""
    global _text_model
    if _text_model is None:
        try:
            from sentence_transformers import SentenceTransformer
            print("⏳ Loading 384-d MiniLM model (all-MiniLM-L6-v2)...")
            _text_model = SentenceTransformer("all-MiniLM-L6-v2")
            print("✅ Local text model ready")
        except ImportError:
            print("⚠️ sentence-transformers not installed; local text model unavailable")
    return _text_model


def clipmodel():
    """Lazy-load local 512-d CLIP multimodal model."""
    global _clip_model
    if _clip_model is None:
        try:
            from sentence_transformers import SentenceTransformer
            print("⏳ Loading 512-d CLIP (clip-ViT-B-32)...")
            _clip_model = SentenceTransformer("clip-ViT-B-32")
            print("✅ Local CLIP model ready")
        except ImportError:
            print("⚠️ sentence-transformers not installed; local CLIP model unavailable")
    return _clip_model


def _normalize(vec: np.ndarray) -> np.ndarray:
    norm = float(np.linalg.norm(vec))
    return (vec / norm).astype(np.float32) if norm > 0 else vec.astype(np.float32)


def _gemini_embed(contents) -> np.ndarray:
    from google.genai import types
    client = _get_genai_client()
    dim = get_gemini_dim()
    response = client.models.embed_content(
        model="gemini-embedding-2",
        contents=contents,
        config=types.EmbedContentConfig(output_dimensionality=dim),
    )
    values = response.embeddings[0].values
    return _normalize(np.array(values, dtype=np.float32))


def embed_text(text: str) -> Optional[np.ndarray]:
    """Convert text/code into an embedding using the configured EMBEDDING_PROVIDER."""
    provider = get_embedding_provider()
    if provider == "gemini":
        if not text or not text.strip():
            return np.zeros(get_gemini_dim(), dtype=np.float32)
        return _gemini_embed(text)

    if not text or not text.strip():
        return np.zeros(384, dtype=np.float32)

    model = text_model()
    if model:
        vector = model.encode(text, normalize_embeddings=True)
        return np.array(vector, dtype=np.float32)

    # Deterministic offline fallback when sentence-transformers is absent in local mode
    np.random.seed(abs(hash(text)) % (2**32))
    v = np.random.randn(384).astype(np.float32)
    return _normalize(v)


def embed_diagrams(image_input: Union[str, Image.Image]) -> Optional[np.ndarray]:
    """Convert a cropped diagram image into an embedding using the configured EMBEDDING_PROVIDER."""
    provider = get_embedding_provider()
    if isinstance(image_input, str):
        if not os.path.exists(image_input):
            dim = get_gemini_dim() if provider == "gemini" else 512
            return np.zeros(dim, dtype=np.float32)
        img = Image.open(image_input).convert("RGB")
    else:
        img = image_input.convert("RGB") if image_input.mode != "RGB" else image_input

    if provider == "gemini":
        return _gemini_embed(img)

    model = clipmodel()
    if model:
        vector = model.encode(img, normalize_embeddings=True)
        return np.array(vector, dtype=np.float32)

    np.random.seed((img.size[0] * img.size[1]) % (2**32))
    v = np.random.randn(512).astype(np.float32)
    return _normalize(v)


def embed_query(query: str) -> Optional[np.ndarray]:
    """Convert a user search query into the image/multimodal vector space."""
    provider = get_embedding_provider()
    if provider == "gemini":
        # gemini-embedding-2 shares one unified 768-d space for both text and diagrams
        return embed_text(query)

    if not query or not query.strip():
        return np.zeros(512, dtype=np.float32)

    model = clipmodel()
    if model:
        vector = model.encode(query, normalize_embeddings=True)
        return np.array(vector, dtype=np.float32)

    np.random.seed(abs(hash(query)) % (2**32))
    v = np.random.randn(512).astype(np.float32)
    return _normalize(v)
