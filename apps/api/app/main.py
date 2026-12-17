import os
from collections.abc import Iterator
from contextlib import asynccontextmanager
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, FastAPI, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import (
    DEFAULT_DATABASE_URL,
    create_engine_for_url,
    create_session_factory,
    initialize_database,
)
from app.schemas import InventoryItem, ProductOut
from app.services.catalog import list_products as list_products_service
from app.services.inventory import get_inventory as get_inventory_service

router = APIRouter(prefix="/api")


class Health(BaseModel):
    status: Literal["ok"]


@router.get("/health", tags=["system"])
def health() -> Health:
    return Health(status="ok")


def get_session(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as session:
        yield session


SessionDep = Annotated[Session, Depends(get_session)]


@router.get("/products", response_model=list[ProductOut], tags=["catalog"])
def list_products(session: SessionDep) -> list[dict]:
    return list_products_service(session)


@router.get("/inventory", response_model=list[InventoryItem], tags=["inventory"])
def get_inventory(session: SessionDep, date_to: date | None = None) -> list[dict]:
    return get_inventory_service(session, date_to)


def create_app() -> FastAPI:
    database_url = os.getenv("EXPIM_DATABASE_URL", DEFAULT_DATABASE_URL)
    engine = create_engine_for_url(database_url)
    session_factory = create_session_factory(engine)

    @asynccontextmanager
    async def lifespan(_application: FastAPI):
        initialize_database(engine, session_factory)
        yield
        engine.dispose()

    application = FastAPI(title="EXPIM", version="0.1.0", lifespan=lifespan)
    application.state.engine = engine
    application.state.session_factory = session_factory
    application.include_router(router)
    return application


app = create_app()
