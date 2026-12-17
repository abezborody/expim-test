from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="EXPIM", version="0.1.0")


class Health(BaseModel):
    status: Literal["ok"]


@app.get("/api/health", tags=["system"])
def health() -> Health:
    return Health(status="ok")
