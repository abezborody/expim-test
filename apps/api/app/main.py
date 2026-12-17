import os
from collections.abc import Iterator
from contextlib import asynccontextmanager
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import (
    DEFAULT_DATABASE_URL,
    create_engine_for_url,
    create_session_factory,
    initialize_database,
)
from app.schemas import InventoryItem, ProductOut, SummaryOut
from app.services.catalog import list_products as list_products_service
from app.services.inventory import get_inventory as get_inventory_service
from app.services.summary import get_summary as get_summary_service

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


@router.get("/analytics/summary", response_model=SummaryOut, tags=["analytics"])
def get_summary(
    session: SessionDep,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict:
    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(
            status_code=422,
            detail=[
                {
                    "loc": ["query", "date_to"],
                    "msg": "date_to must not be earlier than date_from",
                    "type": "value_error",
                }
            ],
        )
    return get_summary_service(session, date_from, date_to)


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
