import os
from collections.abc import Iterator
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Path, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import (
    DEFAULT_DATABASE_URL,
    create_engine_for_url,
    create_session_factory,
    initialize_database,
)
from app.limits import MAX_SAFE_INTEGER
from app.schemas import (
    BreakdownGroup,
    InventoryItem,
    ProductOut,
    PurchaseInput,
    PurchaseOut,
    SaleDetailOut,
    SaleInput,
    SaleOut,
    StrictDate,
    SummaryOut,
)
from app.services.breakdown import get_breakdown as get_breakdown_service
from app.services.catalog import list_products as list_products_service
from app.services.demo import reset_demo as reset_demo_service
from app.services.inventory import get_inventory as get_inventory_service
from app.services.operations import OperationValidationError, ShortageError
from app.services.operations import add_purchase as add_purchase_service
from app.services.operations import add_sale as add_sale_service
from app.services.operations import get_sale as get_sale_service
from app.services.operations import list_operations as list_operations_service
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


def validation_exception(error: OperationValidationError) -> HTTPException:
    return HTTPException(
        status_code=422,
        detail=[
            {
                "loc": error.loc,
                "msg": error.message,
                "type": error.error_type,
            }
        ],
    )


@router.get("/products", response_model=list[ProductOut], tags=["catalog"])
def list_products(session: SessionDep) -> list[dict]:
    return list_products_service(session)


@router.get("/inventory", response_model=list[InventoryItem], tags=["inventory"])
def get_inventory(session: SessionDep, date_to: StrictDate | None = None) -> list[dict]:
    return get_inventory_service(session, date_to)


def validate_period(date_from: StrictDate | None, date_to: StrictDate | None) -> None:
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


@router.get("/analytics/summary", response_model=SummaryOut, tags=["analytics"])
def get_summary(
    session: SessionDep,
    date_from: StrictDate | None = None,
    date_to: StrictDate | None = None,
) -> dict:
    validate_period(date_from, date_to)
    return get_summary_service(session, date_from, date_to)


@router.get(
    "/analytics/breakdown",
    response_model=list[BreakdownGroup],
    tags=["analytics"],
)
def get_breakdown(
    session: SessionDep,
    date_from: StrictDate | None = None,
    date_to: StrictDate | None = None,
    group_by: Literal["product", "marketplace"] = "product",
) -> list[dict]:
    validate_period(date_from, date_to)
    return get_breakdown_service(session, date_from, date_to, group_by)


@router.get(
    "/operations", response_model=list[PurchaseOut | SaleOut], tags=["operations"]
)
def list_operations(
    session: SessionDep,
    date_from: StrictDate | None = None,
    date_to: StrictDate | None = None,
) -> list[dict]:
    validate_period(date_from, date_to)
    return list_operations_service(session, date_from, date_to)


@router.post(
    "/purchases", response_model=PurchaseOut, status_code=201, tags=["operations"]
)
def add_purchase(payload: PurchaseInput, session: SessionDep) -> dict:
    try:
        with session.begin():
            batch = add_purchase_service(
                session,
                product_id=payload.product_id,
                date=payload.date,
                quantity=payload.quantity,
                unit_cost=payload.unit_cost,
            )
            result = {
                "id": batch.id,
                "kind": "purchase",
                "date": batch.date,
                "product_id": batch.product_id,
                "quantity": batch.quantity,
                "unit_cost": batch.unit_cost,
            }
    except OperationValidationError as error:
        raise validation_exception(error) from error
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    return result


@router.post(
    "/sales", response_model=SaleDetailOut, status_code=201, tags=["operations"]
)
def add_sale(payload: SaleInput, session: SessionDep) -> dict | JSONResponse:
    try:
        with session.begin():
            sale = add_sale_service(
                session,
                product_id=payload.product_id,
                marketplace=payload.marketplace,
                date=payload.date,
                quantity=payload.quantity,
                unit_price=payload.unit_price,
                expenses=payload.expenses.model_dump(),
            )
            result = get_sale_service(session, sale.id)
    except OperationValidationError as error:
        raise validation_exception(error) from error
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ShortageError as error:
        return JSONResponse(
            status_code=409,
            content={
                "detail": error.detail,
                "product_id": error.product_id,
                "date": error.date.isoformat(),
                "available": error.available,
                "requested": error.requested,
            },
        )
    return result


@router.post(
    "/demo/reset", status_code=204, response_class=Response, tags=["demo"]
)
def reset_demo(session: SessionDep) -> Response:
    with session.begin():
        reset_demo_service(session)
    return Response(status_code=204)


@router.get("/sales/{id}", response_model=SaleDetailOut, tags=["sales"])
def get_sale(
    session: SessionDep, id: Annotated[int, Path(ge=1, le=MAX_SAFE_INTEGER)]
) -> dict:
    try:
        return get_sale_service(session, id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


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
