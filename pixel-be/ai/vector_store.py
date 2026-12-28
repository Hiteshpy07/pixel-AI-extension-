import os
import sys
from pathlib import Path
from typing import List, Dict, Any, Optional
import numpy as np

sys.path.append(str(Path(__file__).resolve().parent.parent))

from ai.embedding_engine import (
    embed_diagrams,
    embed_query,
    embed_text,
    get_embedding_provider,
)
from functions.db import get_pool


class VectorStore:
    """
    Dual-mode vector store supporting:
      - Neon / Postgres + pgvector (when DATABASE_URL is set), isolated by provider/dimension:
          * EMBEDDING_PROVIDER=gemini -> embeddings_cloud_multimodal (768-d)
          * EMBEDDING_PROVIDER=local  -> embeddings_local_text (384-d) & embeddings_local_image (512-d)
      - In-memory NumPy fallback (when DATABASE_URL is unset for offline tests).
    """

    def __init__(self):
        self.use_postgres = bool(os.getenv("DATABASE_URL"))
        self.text_records: List[Dict[str, Any]] = []
        self.visual_records: List[Dict[str, Any]] = []

    def index_screen(
        self,
        screen_id: str,
        project_name: str,
        code_text: str,
        diagram_crops: List[Dict[str, Any]],
    ):
        """Embed and store captured screen code text and diagram crops."""
        provider = get_embedding_provider()

        if code_text and code_text.strip():
            try:
                text_vector = embed_text(code_text)
                record_id = f"{screen_id}_text"
                if self.use_postgres:
                    with get_pool().connection() as conn:
                        with conn.cursor() as cur:
                            if provider == "gemini":
                                cur.execute(
                                    """
                                    INSERT INTO embeddings_cloud_multimodal
                                        (record_id, screen_id, project_name, modality, label, text_content, embedding)
                                    VALUES (%s, %s, %s, 'code', 'viewport_code', %s, %s)
                                    ON CONFLICT (record_id) DO UPDATE SET
                                        text_content = EXCLUDED.text_content,
                                        embedding = EXCLUDED.embedding
                                    """,
                                    (record_id, screen_id, project_name, code_text, text_vector),
                                )
                            else:
                                cur.execute(
                                    """
                                    INSERT INTO embeddings_local_text
                                        (record_id, screen_id, project_name, text_content, embedding)
                                    VALUES (%s, %s, %s, %s, %s)
                                    ON CONFLICT (record_id) DO UPDATE SET
                                        text_content = EXCLUDED.text_content,
                                        embedding = EXCLUDED.embedding
                                    """,
                                    (record_id, screen_id, project_name, code_text, text_vector),
                                )
                        conn.commit()
                else:
                    self.text_records.append({
                        "record_id": record_id,
                        "screen_id": screen_id,
                        "project": project_name,
                        "text": code_text,
                        "vector": text_vector,
                    })
            except Exception as e:
                print(f"⚠️ Failed to embed/index code for {screen_id}: {e}")

        for idx, crop in enumerate(diagram_crops or []):
            crop_path = crop.get("file_path")
            if not crop_path or not os.path.exists(crop_path):
                continue
            try:
                img_vec = embed_diagrams(crop_path)
                record_id = f"{screen_id}_{crop.get('crop_id', f'crop_{idx}')}"
                label = crop.get("label", "diagram")
                if self.use_postgres:
                    with get_pool().connection() as conn:
                        with conn.cursor() as cur:
                            if provider == "gemini":
                                cur.execute(
                                    """
                                    INSERT INTO embeddings_cloud_multimodal
                                        (record_id, screen_id, project_name, modality, label, text_content, embedding)
                                    VALUES (%s, %s, %s, 'diagram', %s, '', %s)
                                    ON CONFLICT (record_id) DO UPDATE SET
                                        label = EXCLUDED.label,
                                        embedding = EXCLUDED.embedding
                                    """,
                                    (record_id, screen_id, project_name, label, img_vec),
                                )
                            else:
                                cur.execute(
                                    """
                                    INSERT INTO embeddings_local_image
                                        (record_id, screen_id, project_name, label, file_path, embedding)
                                    VALUES (%s, %s, %s, %s, %s, %s)
                                    ON CONFLICT (record_id) DO UPDATE SET
                                        label = EXCLUDED.label,
                                        file_path = EXCLUDED.file_path,
                                        embedding = EXCLUDED.embedding
                                    """,
                                    (record_id, screen_id, project_name, label, crop_path, img_vec),
                                )
                        conn.commit()
                else:
                    self.visual_records.append({
                        "record_id": record_id,
                        "screen_id": screen_id,
                        "project": project_name,
                        "file_path": crop_path,
                        "label": label,
                        "vector": img_vec,
                    })
            except Exception as e:
                print(f"⚠️ Failed to embed/index diagram {crop_path}: {e}")

        print(f"📌 Indexed '{screen_id}' in '{project_name}' (provider={provider}, pg={self.use_postgres})")

    def _pg_search_cloud(self, query_vec: np.ndarray, modality: str, top_k: int) -> List[Dict[str, Any]]:
        with get_pool().connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT record_id, screen_id, project_name, label, text_content,
                           1 - (embedding <=> %s) AS similarity
                    FROM embeddings_cloud_multimodal
                    WHERE modality = %s
                    ORDER BY embedding <=> %s ASC
                    LIMIT %s
                    """,
                    (query_vec, modality, query_vec, top_k),
                )
                rows = cur.fetchall()
        results = []
        for r in rows:
            resolved_path = None
            if modality == "diagram":
                prefix = f"{r['screen_id']}_"
                crop_name = r["record_id"][len(prefix):] if r["record_id"].startswith(prefix) else r["record_id"]
                candidate = os.path.join("temp_images", r["screen_id"], "crops", f"{crop_name}.png")
                if os.path.exists(candidate):
                    resolved_path = candidate

            results.append({
                "record_id": r["record_id"],
                "screen_id": r["screen_id"],
                "project": r["project_name"],
                "label": r["label"],
                "text": r["text_content"],
                "file_path": resolved_path,
                "similarity": float(r["similarity"]),
            })
        return results

    def search_code(self, query: str, top_k: int = 3, query_vector: Optional[np.ndarray] = None) -> List[Dict[str, Any]]:
        """Search indexed code text in 768-d Gemini space or 384-d local MiniLM space."""
        provider = get_embedding_provider()
        qvec = query_vector if query_vector is not None else embed_text(query)

        if self.use_postgres:
            if provider == "gemini":
                return self._pg_search_cloud(qvec, "code", top_k)

            with get_pool().connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT record_id, screen_id, project_name, text_content,
                               1 - (embedding <=> %s) AS similarity
                        FROM embeddings_local_text
                        ORDER BY embedding <=> %s ASC
                        LIMIT %s
                        """,
                        (qvec, qvec, top_k),
                    )
                    rows = cur.fetchall()
            return [
                {
                    "record_id": r["record_id"],
                    "screen_id": r["screen_id"],
                    "project": r["project_name"],
                    "text": r["text_content"],
                    "similarity": float(r["similarity"]),
                }
                for r in rows
            ]

        if not self.text_records:
            return []
        scored = [{**r, "similarity": float(np.dot(qvec, r["vector"]))} for r in self.text_records]
        scored.sort(key=lambda x: x["similarity"], reverse=True)
        return scored[:top_k]

    def _pg_search_local_image(self, query_vec: np.ndarray, top_k: int) -> List[Dict[str, Any]]:
        with get_pool().connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT record_id, screen_id, project_name, label, file_path,
                           1 - (embedding <=> %s) AS similarity
                    FROM embeddings_local_image
                    ORDER BY embedding <=> %s ASC
                    LIMIT %s
                    """,
                    (query_vec, query_vec, top_k),
                )
                rows = cur.fetchall()
        return [
            {
                "record_id": r["record_id"],
                "screen_id": r["screen_id"],
                "project": r["project_name"],
                "label": r["label"],
                "file_path": r["file_path"],
                "similarity": float(r["similarity"]),
            }
            for r in rows
        ]

    def search_diagrams(self, query_img_path: str, top_k: int = 3) -> List[Dict[str, Any]]:
        """Search similar diagrams using an image probe."""
        provider = get_embedding_provider()
        qvec = embed_diagrams(query_img_path)

        if self.use_postgres:
            if provider == "gemini":
                return self._pg_search_cloud(qvec, "diagram", top_k)
            return self._pg_search_local_image(qvec, top_k)

        if not self.visual_records:
            return []
        scored = [{**r, "similarity": float(np.dot(qvec, r["vector"]))} for r in self.visual_records]
        scored.sort(key=lambda x: x["similarity"], reverse=True)
        return scored[:top_k]

    def search_diagrams_by_text(self, query: str, top_k: int = 3, query_vector: Optional[np.ndarray] = None) -> List[Dict[str, Any]]:
        """Search visual diagrams from a text query (768-d Gemini or 512-d local CLIP)."""
        provider = get_embedding_provider()
        qvec = query_vector if query_vector is not None else embed_query(query)

        if self.use_postgres:
            if provider == "gemini":
                return self._pg_search_cloud(qvec, "diagram", top_k)
            return self._pg_search_local_image(qvec, top_k)

        if not self.visual_records:
            return []
        scored = [{**r, "similarity": float(np.dot(qvec, r["vector"]))} for r in self.visual_records]
        scored.sort(key=lambda x: x["similarity"], reverse=True)
        return scored[:top_k]

    def search_hybrid(self, query: str, top_k: int = 3) -> Dict[str, Any]:
        """
        Dual-branch retrieval across code & diagrams.
        In 'gemini' mode, embeds the query ONCE into 768-d unified space and queries both modalities.
        """
        provider = get_embedding_provider()
        if provider == "gemini":
            shared_vec = embed_query(query)
            code_results = self.search_code(query, top_k=top_k, query_vector=shared_vec)
            visual_results = self.search_diagrams_by_text(query, top_k=top_k, query_vector=shared_vec)
        else:
            code_results = self.search_code(query, top_k=top_k)
            visual_results = self.search_diagrams_by_text(query, top_k=top_k)

        return {
            "query": query,
            "code_matches": code_results,
            "visual_matches": visual_results,
        }


# Singleton for shared access
vector_db = VectorStore()
