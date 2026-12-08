from fastapi import FastAPI

from app.api.routes import router

# Internal service. Express calls it with a shared token; the browser never does.
app = FastAPI(title="MSME Copilot AI Service", version="0.1.0", docs_url=None, redoc_url=None)
app.include_router(router, prefix="/v1")


@app.get("/health")
def health():
    return {"status": "ok"}
