import os
import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pgvector.psycopg import register_vector

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")
_pool: ConnectionPool | None = None


def _configure_conn(conn: psycopg.Connection):
    """Register pgvector type adapters on every new physical connection."""
    try:
        register_vector(conn)
    except psycopg.ProgrammingError:
        # 'vector' extension may not exist yet before init_schema() runs
        pass


def get_pool() -> ConnectionPool:
    """Lazily create and return the shared Neon/Postgres connection pool."""
    global _pool
    if _pool is None:
        if not DATABASE_URL:
            raise RuntimeError("DATABASE_URL is not set in environment or .env")
        _pool = ConnectionPool(
            conninfo=DATABASE_URL,
            min_size=0,
            max_size=5,
            kwargs={"row_factory": dict_row},
            configure=_configure_conn,
            check=ConnectionPool.check_connection,
            open=True,
        )
    return _pool


def init_schema():
    """Enable pgvector and create graph, vector, and working_memory tables."""
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is not set in environment or .env")

    # Bootstrap extension before pooled connections call register_vector()
    with psycopg.connect(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.execute("CREATE EXTENSION IF NOT EXISTS vector;")
        conn.commit()

    schema_sql = """
    CREATE TABLE IF NOT EXISTS nodes (
        id TEXT PRIMARY KEY,
        parent_id TEXT REFERENCES nodes(id) ON DELETE SET NULL,
        node_type TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT DEFAULT '',
        meta JSONB DEFAULT '{}'::jsonb,
        created_at DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS edges (
        id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        target_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        relation TEXT NOT NULL,
        weight REAL DEFAULT 1.0
    );

    CREATE INDEX IF NOT EXISTS idx_nodes_parent ON nodes(parent_id);
    CREATE INDEX IF NOT EXISTS idx_edges_source ON edges(source_id);
    CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target_id);

    CREATE TABLE IF NOT EXISTS embeddings_cloud_multimodal (
        record_id TEXT PRIMARY KEY,
        screen_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        project_name TEXT NOT NULL,
        modality TEXT NOT NULL,
        label TEXT DEFAULT '',
        text_content TEXT DEFAULT '',
        embedding vector(768) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS embeddings_local_text (
        record_id TEXT PRIMARY KEY,
        screen_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        project_name TEXT NOT NULL,
        text_content TEXT DEFAULT '',
        embedding vector(384) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS embeddings_local_image (
        record_id TEXT PRIMARY KEY,
        screen_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        project_name TEXT NOT NULL,
        label TEXT DEFAULT '',
        file_path TEXT DEFAULT '',
        embedding vector(512) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_cloud_mm_hnsw
        ON embeddings_cloud_multimodal USING hnsw (embedding vector_cosine_ops);
    CREATE INDEX IF NOT EXISTS idx_local_text_hnsw
        ON embeddings_local_text USING hnsw (embedding vector_cosine_ops);
    CREATE INDEX IF NOT EXISTS idx_local_img_hnsw
        ON embeddings_local_image USING hnsw (embedding vector_cosine_ops);

    CREATE TABLE IF NOT EXISTS working_memory (
        project_name TEXT PRIMARY KEY,
        summary_md TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ DEFAULT now()
    );
    """

    with get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute(schema_sql)
        conn.commit()

