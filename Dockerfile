# 1) Izgradi frontend (React) u statične datoteke
FROM node:20-alpine AS frontend
WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

# 2) Python backend + Tesseract s hrvatskim jezikom
FROM python:3.12-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-hrv tesseract-ocr-eng libglib2.0-0 fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/requirements.txt backend/requirements-dev.txt ./backend/
RUN pip install --no-cache-dir -r backend/requirements-dev.txt
COPY backend/ ./backend/
COPY --from=frontend /frontend/dist ./frontend/dist

ENV DATA_DIR=/app/data \
    FRONTEND_DIR=/app/frontend/dist \
    OCR_LANG=hrv+eng
WORKDIR /app/backend
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
