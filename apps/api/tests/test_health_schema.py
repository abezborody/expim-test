import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from app.main import Health


@given(
    st.one_of(
        st.none(), st.booleans(), st.integers(), st.text().filter(lambda s: s != "ok")
    )
)
def test_health_rejects_unexpected_status(status):
    with pytest.raises(ValidationError):
        Health.model_validate({"status": status})
