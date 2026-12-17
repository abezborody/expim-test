"""Storage and JSON-safe integer limits shared by schemas and services."""

# JavaScript numbers and JSON clients represent integers exactly up to 2**53 - 1.
# Keeping every stored and aggregated amount inside this range prevents SQLite
# 64-bit integer overflow/float promotion and browser precision loss.
MAX_SAFE_INTEGER = (1 << 53) - 1
