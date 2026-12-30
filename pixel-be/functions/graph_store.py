import os
import sys
import sqlite3
import json
import uuid
import time
from pathlib import Path
from typing import List, Dict, Any, Optional
from dataclasses import dataclass

sys.path.append(str(Path(__file__).resolve().parent.parent))
from functions.db import get_pool


@dataclass
class GraphNode:
    id: str
    parent_id: Optional[str]
    node_type: str  # "project" | "screen" | "chat_message"
    title: str
    content: str
    meta: Dict[str, Any]
    created_at: float


@dataclass
class GraphEdge:
    id: str
    source_id: str
    target_id: str
    relation: str  # "belongs_to_project" | "branch_from" | "semantic_similarity"
    weight: float = 1.0


class GraphStore:
    """
    Knowledge graph persistence layer.
    Uses Neon/Postgres via functions.db.get_pool() when DATABASE_URL is set
    (or falls back to SQLite when db_path=':memory:' for unit tests).
    """

    def __init__(self, db_path: Optional[str] = None):
        self.db_path = db_path
        self.use_postgres = bool(os.getenv("DATABASE_URL")) and db_path != ":memory:"
        self._memory_conn = None

        if not self.use_postgres:
            target = db_path or "pixel_graph.db"
            if target == ":memory:":
                self._memory_conn = sqlite3.connect(":memory:")
                self._memory_conn.row_factory = sqlite3.Row
            self._init_sqlite_db(target)

    def _get_sqlite_conn(self) -> sqlite3.Connection:
        if self._memory_conn is not None:
            return self._memory_conn
        conn = sqlite3.connect(self.db_path or "pixel_graph.db")
        conn.row_factory = sqlite3.Row
        return conn

    def _init_sqlite_db(self, target: str):
        with self._get_sqlite_conn() as conn:
            cursor = conn.cursor()
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS nodes (
                    id TEXT PRIMARY KEY,
                    parent_id TEXT,
                    node_type TEXT NOT NULL,
                    title TEXT NOT NULL,
                    content TEXT,
                    meta_json TEXT,
                    created_at REAL NOT NULL,
                    FOREIGN KEY (parent_id) REFERENCES nodes (id) ON DELETE SET NULL
                )
            """)
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS edges (
                    id TEXT PRIMARY KEY,
                    source_id TEXT NOT NULL,
                    target_id TEXT NOT NULL,
                    relation TEXT NOT NULL,
                    weight REAL DEFAULT 1.0,
                    FOREIGN KEY (source_id) REFERENCES nodes (id) ON DELETE CASCADE,
                    FOREIGN KEY (target_id) REFERENCES nodes (id) ON DELETE CASCADE
                )
            """)
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_nodes_parent ON nodes (parent_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_edges_source ON edges (source_id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_edges_target ON edges (target_id)")
            conn.commit()

    def add_node(
        self,
        node_type: str,
        title: str,
        content: str = "",
        parent_id: Optional[str] = None,
        meta: Optional[Dict[str, Any]] = None,
        node_id: Optional[str] = None,
    ) -> GraphNode:
        """Creates or updates a node and automatically links a 'branch_from' edge to parent_id."""
        nid = node_id or f"node_{uuid.uuid4().hex[:8]}"
        now = time.time()
        meta = meta or {}
        node = GraphNode(
            id=nid,
            parent_id=parent_id,
            node_type=node_type,
            title=title,
            content=content,
            meta=meta,
            created_at=now,
        )

        if self.use_postgres:
            with get_pool().connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO nodes (id, parent_id, node_type, title, content, meta, created_at)
                        VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s)
                        ON CONFLICT (id) DO UPDATE SET
                            title = EXCLUDED.title,
                            content = EXCLUDED.content,
                            meta = EXCLUDED.meta
                        """,
                        (
                            node.id,
                            node.parent_id,
                            node.node_type,
                            node.title,
                            node.content,
                            json.dumps(node.meta),
                            node.created_at,
                        ),
                    )
                    if parent_id:
                        edge_id = f"edge_{uuid.uuid4().hex[:8]}"
                        cur.execute(
                            """
                            INSERT INTO edges (id, source_id, target_id, relation, weight)
                            VALUES (%s, %s, %s, %s, %s)
                            ON CONFLICT (id) DO NOTHING
                            """,
                            (edge_id, node.id, parent_id, "branch_from", 1.0),
                        )
                conn.commit()
            return node

        with self._get_sqlite_conn() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                INSERT OR REPLACE INTO nodes (id, parent_id, node_type, title, content, meta_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    node.id,
                    node.parent_id,
                    node.node_type,
                    node.title,
                    node.content,
                    json.dumps(node.meta),
                    node.created_at,
                ),
            )
            if parent_id:
                edge_id = f"edge_{uuid.uuid4().hex[:8]}"
                cursor.execute(
                    """
                    INSERT OR IGNORE INTO edges (id, source_id, target_id, relation, weight)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (edge_id, node.id, parent_id, "branch_from", 1.0),
                )
            conn.commit()
        return node

    def add_edge(self, source_id: str, target_id: str, relation: str, weight: float = 1.0) -> GraphEdge:
        """Creates an explicit connection (e.g. belongs_to_project or semantic link)."""
        edge_id = f"edge_{uuid.uuid4().hex[:8]}"
        edge = GraphEdge(id=edge_id, source_id=source_id, target_id=target_id, relation=relation, weight=weight)

        if self.use_postgres:
            with get_pool().connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO edges (id, source_id, target_id, relation, weight)
                        VALUES (%s, %s, %s, %s, %s)
                        ON CONFLICT (id) DO NOTHING
                        """,
                        (edge.id, edge.source_id, edge.target_id, edge.relation, edge.weight),
                    )
                conn.commit()
            return edge

        with self._get_sqlite_conn() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                INSERT OR IGNORE INTO edges (id, source_id, target_id, relation, weight)
                VALUES (?, ?, ?, ?, ?)
                """,
                (edge.id, edge.source_id, edge.target_id, edge.relation, edge.weight),
            )
            conn.commit()
        return edge

    def add_screen_with_project(
        self,
        proj_id: str,
        proj_title: str,
        screen_id: str,
        screen_title: str,
        screen_content: str,
        parent_id: Optional[str] = None,
        meta: Optional[Dict[str, Any]] = None,
    ) -> GraphNode:
        """
        Atomically inserts/updates project node, screen node, and belongs_to_project edge
        in a single DB transaction (1 Neon round-trip instead of 3).
        """
        now = time.time()
        meta = meta or {}
        effective_parent = parent_id or proj_id
        screen_node = GraphNode(
            id=screen_id,
            parent_id=effective_parent,
            node_type="screen",
            title=screen_title,
            content=screen_content,
            meta=meta,
            created_at=now,
        )

        if self.use_postgres:
            with get_pool().connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO nodes (id, parent_id, node_type, title, content, meta, created_at)
                        VALUES (%s, NULL, 'project', %s, '', '{}'::jsonb, %s)
                        ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title
                        """,
                        (proj_id, proj_title, now),
                    )
                    cur.execute(
                        """
                        INSERT INTO nodes (id, parent_id, node_type, title, content, meta, created_at)
                        VALUES (%s, %s, 'screen', %s, %s, %s::jsonb, %s)
                        ON CONFLICT (id) DO UPDATE SET
                            title = EXCLUDED.title,
                            content = EXCLUDED.content,
                            meta = EXCLUDED.meta
                        """,
                        (screen_id, effective_parent, screen_title, screen_content, json.dumps(meta), now),
                    )
                    cur.execute(
                        """
                        INSERT INTO edges (id, source_id, target_id, relation, weight)
                        VALUES (%s, %s, %s, 'branch_from', 1.0)
                        ON CONFLICT (id) DO NOTHING
                        """,
                        (f"edge_{uuid.uuid4().hex[:8]}", screen_id, effective_parent),
                    )
                    cur.execute(
                        """
                        INSERT INTO edges (id, source_id, target_id, relation, weight)
                        VALUES (%s, %s, %s, 'belongs_to_project', 1.0)
                        ON CONFLICT (id) DO NOTHING
                        """,
                        (f"edge_{uuid.uuid4().hex[:8]}", screen_id, proj_id),
                    )
                conn.commit()
            return screen_node

        self.add_node(node_type="project", title=proj_title, node_id=proj_id)
        node = self.add_node(
            node_id=screen_id,
            node_type="screen",
            title=screen_title,
            content=screen_content,
            parent_id=effective_parent,
            meta=meta,
        )
        self.add_edge(node.id, proj_id, "belongs_to_project")
        return node

    def add_chat_exchange(
        self,
        user_prompt: str,
        ai_reply: str,
        parent_id: Optional[str] = None,
    ) -> tuple[GraphNode, GraphNode]:
        """Atomically insert user + AI chat nodes and edges in a single DB transaction."""
        now = time.time()
        user_id = f"node_{uuid.uuid4().hex[:8]}"
        ai_id = f"node_{uuid.uuid4().hex[:8]}"
        user_title = f"User: {user_prompt[:30]}..."
        ai_title = f"AI: {ai_reply[:30]}..."

        user_node = GraphNode(
            id=user_id,
            parent_id=parent_id,
            node_type="chat_message",
            title=user_title,
            content=user_prompt,
            meta={},
            created_at=now,
        )
        ai_node = GraphNode(
            id=ai_id,
            parent_id=user_id,
            node_type="chat_message",
            title=ai_title,
            content=ai_reply,
            meta={},
            created_at=now + 0.001,
        )

        if self.use_postgres:
            with get_pool().connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO nodes (id, parent_id, node_type, title, content, meta, created_at)
                        VALUES (%s, %s, 'chat_message', %s, %s, '{}'::jsonb, %s),
                               (%s, %s, 'chat_message', %s, %s, '{}'::jsonb, %s)
                        """,
                        (
                            user_id, parent_id, user_title, user_prompt, now,
                            ai_id, user_id, ai_title, ai_reply, now + 0.001,
                        ),
                    )
                    if parent_id:
                        cur.execute(
                            """
                            INSERT INTO edges (id, source_id, target_id, relation, weight)
                            VALUES (%s, %s, %s, 'branch_from', 1.0)
                            ON CONFLICT (id) DO NOTHING
                            """,
                            (f"edge_{uuid.uuid4().hex[:8]}", user_id, parent_id),
                        )
                    cur.execute(
                        """
                        INSERT INTO edges (id, source_id, target_id, relation, weight)
                        VALUES (%s, %s, %s, 'branch_from', 1.0)
                        ON CONFLICT (id) DO NOTHING
                        """,
                        (f"edge_{uuid.uuid4().hex[:8]}", ai_id, user_id),
                    )
                conn.commit()
            return user_node, ai_node

        user_node = self.add_node(node_type="chat_message", title=user_title, content=user_prompt, parent_id=parent_id)
        ai_node = self.add_node(node_type="chat_message", title=ai_title, content=ai_reply, parent_id=user_node.id)
        return user_node, ai_node

    def get_branch_history(self, node_id: str) -> List[GraphNode]:
        """
        Climbs from node_id up to the root ancestor in a single round-trip
        using a Recursive CTE with cycle protection.
        Returns: [RootAncestor, ..., CurrentNode]
        """
        if self.use_postgres:
            with get_pool().connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        WITH RECURSIVE branch AS (
                            SELECT id, parent_id, node_type, title, content, meta, created_at,
                                   0 AS depth, ARRAY[id] AS path
                            FROM nodes
                            WHERE id = %s
                            UNION ALL
                            SELECT n.id, n.parent_id, n.node_type, n.title, n.content, n.meta, n.created_at,
                                   b.depth + 1, b.path || n.id
                            FROM nodes n
                            JOIN branch b ON n.id = b.parent_id
                            WHERE b.depth < 100
                              AND NOT (n.id = ANY(b.path))
                        )
                        SELECT id, parent_id, node_type, title, content, meta, created_at
                        FROM branch
                        ORDER BY depth DESC;
                        """,
                        (node_id,),
                    )
                    rows = cur.fetchall()

            return [
                GraphNode(
                    id=r["id"],
                    parent_id=r["parent_id"],
                    node_type=r["node_type"],
                    title=r["title"],
                    content=r["content"] or "",
                    meta=r["meta"] if isinstance(r["meta"], dict) else json.loads(r["meta"] or "{}"),
                    created_at=r["created_at"],
                )
                for r in rows
            ]

        chain: List[GraphNode] = []
        curr_id = node_id
        visited = set()
        with self._get_sqlite_conn() as conn:
            cursor = conn.cursor()
            while curr_id and curr_id not in visited:
                visited.add(curr_id)
                cursor.execute("SELECT * FROM nodes WHERE id = ?", (curr_id,))
                row = cursor.fetchone()
                if not row:
                    break
                chain.append(
                    GraphNode(
                        id=row["id"],
                        parent_id=row["parent_id"],
                        node_type=row["node_type"],
                        title=row["title"],
                        content=row["content"],
                        meta=json.loads(row["meta_json"] or "{}"),
                        created_at=row["created_at"],
                    )
                )
                curr_id = row["parent_id"]
        chain.reverse()
        return chain

    def get_branch_thread(self, node_id: str) -> List[GraphNode]:
        """
        Loads the full stored conversation thread for UI viewing:
        1. Climbs up from node_id to root (via get_branch_history).
        2. If node_id is a 'screen' or 'User:' node with stored chat replies below it,
           walks down the latest chat_message continuation so stored Q&A pairs load together.
        """
        chain = self.get_branch_history(node_id)
        if not chain:
            return []

        seen = {n.id for n in chain}
        curr_id = node_id

        if self.use_postgres:
            with get_pool().connection() as conn:
                with conn.cursor() as cur:
                    for _ in range(100):
                        cur.execute(
                            """
                            SELECT id, parent_id, node_type, title, content, meta, created_at
                            FROM nodes
                            WHERE parent_id = %s AND node_type = 'chat_message'
                            ORDER BY created_at DESC
                            LIMIT 1
                            """,
                            (curr_id,),
                        )
                        row = cur.fetchone()
                        if not row or row["id"] in seen:
                            break
                        seen.add(row["id"])
                        chain.append(
                            GraphNode(
                                id=row["id"],
                                parent_id=row["parent_id"],
                                node_type=row["node_type"],
                                title=row["title"],
                                content=row["content"] or "",
                                meta=row["meta"] if isinstance(row["meta"], dict) else json.loads(row["meta"] or "{}"),
                                created_at=row["created_at"],
                            )
                        )
                        curr_id = row["id"]
            return chain

        with self._get_sqlite_conn() as conn:
            cursor = conn.cursor()
            for _ in range(100):
                cursor.execute(
                    """
                    SELECT * FROM nodes
                    WHERE parent_id = ? AND node_type = 'chat_message'
                    ORDER BY created_at DESC
                    LIMIT 1
                    """,
                    (curr_id,),
                )
                row = cursor.fetchone()
                if not row or row["id"] in seen:
                    break
                seen.add(row["id"])
                chain.append(
                    GraphNode(
                        id=row["id"],
                        parent_id=row["parent_id"],
                        node_type=row["node_type"],
                        title=row["title"],
                        content=row["content"] or "",
                        meta=json.loads(row["meta_json"] or "{}"),
                        created_at=row["created_at"],
                    )
                )
                curr_id = row["id"]
        return chain

    def get_graph_data(self) -> Dict[str, Any]:
        """Outputs graph in { 'nodes': [...], 'links': [...] } format for frontend."""
        type_size = {
            "project": 22,
            "screen": 14,
            "chat_message": 9,
        }

        if self.use_postgres:
            with get_pool().connection() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT id, node_type, title, content, meta, created_at FROM nodes ORDER BY created_at ASC")
                    node_rows = cur.fetchall()
                    cur.execute("SELECT id, source_id, target_id, relation, weight FROM edges")
                    edge_rows = cur.fetchall()

            nodes = [
                {
                    "id": r["id"],
                    "name": r["title"],
                    "type": r["node_type"],
                    "content": r["content"],
                    "val": type_size.get(r["node_type"], 10),
                    "created_at": r["created_at"],
                    "meta": r["meta"] if isinstance(r["meta"], dict) else json.loads(r["meta"] or "{}"),
                }
                for r in node_rows
            ]
            links = [
                {
                    "id": r["id"],
                    "source": r["source_id"],
                    "target": r["target_id"],
                    "relation": r["relation"],
                    "weight": r["weight"],
                }
                for r in edge_rows
            ]
            return {"nodes": nodes, "links": links}

        with self._get_sqlite_conn() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM nodes ORDER BY created_at ASC")
            node_rows = cursor.fetchall()
            cursor.execute("SELECT * FROM edges")
            edge_rows = cursor.fetchall()

        nodes = [
            {
                "id": r["id"],
                "name": r["title"],
                "type": r["node_type"],
                "content": r["content"],
                "val": type_size.get(r["node_type"], 10),
                "created_at": r["created_at"],
                "meta": json.loads(r["meta_json"] or "{}"),
            }
            for r in node_rows
        ]
        links = [
            {
                "id": r["id"],
                "source": r["source_id"],
                "target": r["target_id"],
                "relation": r["relation"],
                "weight": r["weight"],
            }
            for r in edge_rows
        ]
        return {"nodes": nodes, "links": links}


if __name__ == "__main__":
    print("🧪 Testing GraphStore (In-Memory)...")
    store = GraphStore(":memory:")
    proj = store.add_node(node_type="project", title="Project: Pixel-BE")
    screen = store.add_node(node_type="screen", title="FastAPI Auth Screen", parent_id=proj.id)
    store.add_edge(screen.id, proj.id, "belongs_to_project")
    branch_a = store.add_node(node_type="chat_message", title="User: Why 401 Unauthorized?", parent_id=screen.id)
    ans_a = store.add_node(node_type="chat_message", title="AI: Token was expired", parent_id=branch_a.id)
    store.add_node(node_type="chat_message", title="User: Rewrite this in Go", parent_id=screen.id)
    lineage = store.get_branch_history(ans_a.id)
    lineage_titles = [n.title for n in lineage]
    assert "User: Rewrite this in Go" not in lineage_titles, "Crosstalk detected!"
    print("✅ Context isolation verified!")
    graph = store.get_graph_data()
    print(f"📊 Graph Data: {len(graph['nodes'])} nodes, {len(graph['links'])} links")
