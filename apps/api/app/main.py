from typing import Literal

from fastapi import APIRouter, FastAPI
from pydantic import BaseModel

router = APIRouter(prefix="/api")


class Health(BaseModel):
    status: Literal["ok"]


@router.get("/health", tags=["system"])
def health() -> Health:
    return Health(status="ok")


def create_app() -> FastAPI:
    application = FastAPI(title="EXPIM", version="0.1.0")
    application.include_router(router)
    return application


app = create_app()
