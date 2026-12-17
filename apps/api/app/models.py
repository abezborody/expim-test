from datetime import date

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class Product(Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sku: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)

    cards: Mapped[list["MarketplaceProduct"]] = relationship(
        back_populates="product", cascade="all, delete-orphan"
    )
    purchase_batches: Mapped[list["PurchaseBatch"]] = relationship(
        back_populates="product", cascade="all, delete-orphan"
    )


class Marketplace(Base):
    __tablename__ = "marketplaces"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)

    cards: Mapped[list["MarketplaceProduct"]] = relationship(
        back_populates="marketplace", cascade="all, delete-orphan"
    )


class MarketplaceProduct(Base):
    __tablename__ = "marketplace_products"
    __table_args__ = (
        UniqueConstraint("marketplace_id", "external_sku"),
        UniqueConstraint("product_id", "marketplace_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[int] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=False
    )
    marketplace_id: Mapped[int] = mapped_column(
        ForeignKey("marketplaces.id", ondelete="CASCADE"), nullable=False
    )
    external_sku: Mapped[str] = mapped_column(String, nullable=False)

    product: Mapped[Product] = relationship(back_populates="cards")
    marketplace: Mapped[Marketplace] = relationship(back_populates="cards")
    sales: Mapped[list["Sale"]] = relationship(back_populates="marketplace_product")


class PurchaseBatch(Base):
    __tablename__ = "purchase_batches"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="purchase_quantity_positive"),
        CheckConstraint("unit_cost >= 0", name="purchase_unit_cost_nonnegative"),
        Index("ix_purchase_batches_product_history", "product_id", "date", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[int] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_cost: Mapped[int] = mapped_column(BigInteger, nullable=False)

    product: Mapped[Product] = relationship(back_populates="purchase_batches")
    allocations: Mapped[list["SaleAllocation"]] = relationship(
        back_populates="purchase_batch"
    )


class Sale(Base):
    __tablename__ = "sales"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="sale_quantity_positive"),
        CheckConstraint("unit_price >= 0", name="sale_unit_price_nonnegative"),
        Index("ix_sales_marketplace_history", "marketplace_product_id", "date", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    marketplace_product_id: Mapped[int] = mapped_column(
        ForeignKey("marketplace_products.id", ondelete="RESTRICT"), nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[int] = mapped_column(BigInteger, nullable=False)

    marketplace_product: Mapped[MarketplaceProduct] = relationship(
        back_populates="sales"
    )
    expenses: Mapped[list["Expense"]] = relationship(
        back_populates="sale", cascade="all, delete-orphan"
    )
    allocations: Mapped[list["SaleAllocation"]] = relationship(
        back_populates="sale", cascade="all, delete-orphan"
    )


class Expense(Base):
    __tablename__ = "expenses"
    __table_args__ = (
        UniqueConstraint("sale_id", "category"),
        CheckConstraint(
            "category IN ('commission', 'logistics', 'advertising')",
            name="expense_category_valid",
        ),
        CheckConstraint("amount >= 0", name="expense_amount_nonnegative"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sale_id: Mapped[int] = mapped_column(
        ForeignKey("sales.id", ondelete="CASCADE"), nullable=False
    )
    category: Mapped[str] = mapped_column(String, nullable=False)
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)

    sale: Mapped[Sale] = relationship(back_populates="expenses")


class SaleAllocation(Base):
    __tablename__ = "sale_allocations"
    __table_args__ = (
        UniqueConstraint("sale_id", "purchase_batch_id"),
        CheckConstraint("quantity > 0", name="allocation_quantity_positive"),
        CheckConstraint("unit_cost >= 0", name="allocation_unit_cost_nonnegative"),
        Index("ix_sale_allocations_purchase_batch", "purchase_batch_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sale_id: Mapped[int] = mapped_column(
        ForeignKey("sales.id", ondelete="CASCADE"), nullable=False
    )
    purchase_batch_id: Mapped[int] = mapped_column(
        ForeignKey("purchase_batches.id", ondelete="RESTRICT"), nullable=False
    )
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_cost: Mapped[int] = mapped_column(BigInteger, nullable=False)

    sale: Mapped[Sale] = relationship(back_populates="allocations")
    purchase_batch: Mapped[PurchaseBatch] = relationship(back_populates="allocations")
