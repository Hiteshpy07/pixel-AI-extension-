ARG INSTALL_TARGET=base

FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=5001 \
    ENV=prod

WORKDIR /app

# OpenCV + psycopg runtime libraries
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 \
    libgl1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements-base.txt requirements-local.txt ./

# Install cloud-slim base deps or full local ML stack (CPU-only PyTorch wheels)
ARG INSTALL_TARGET
RUN if [ "$INSTALL_TARGET" = "local" ]; then \
      pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r requirements-local.txt; \
    else \
      pip install --no-cache-dir -r requirements-base.txt; \
    fi

COPY . .

RUN mkdir -p /app/temp_images

EXPOSE 5001

CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-5001} --workers 1"]
