"""Time bands in local time (Asia/Kolkata)."""

from __future__ import annotations

from datetime import datetime
from typing import Optional
from zoneinfo import ZoneInfo

import pandas as pd

from ml.src.config import LOCAL_TIMEZONE, TIME_BAND_HOURS, TIME_BANDS

_TZ = ZoneInfo(LOCAL_TIMEZONE)


def band_for_hour(hour: int) -> str:
    if not 0 <= int(hour) <= 23:
        raise ValueError(f"hour out of range: {hour}")
    for band, (start, end) in TIME_BAND_HOURS.items():
        if start <= hour < end:
            return band
    raise ValueError(f"no band for hour {hour}")  # pragma: no cover - bands cover 0..23


def band_for_datetime(dt: datetime) -> str:
    """Band for a datetime. Naive datetimes are treated as local time."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=_TZ)
    return band_for_hour(dt.astimezone(_TZ).hour)


def normalize_band(value: object) -> Optional[str]:
    """Accepts 'evening', 'EVENING', ' Evening ' -> 'EVENING'; anything else -> None."""
    if not isinstance(value, str):
        return None
    v = value.strip().upper()
    return v if v in TIME_BANDS else None


def to_local(series: pd.Series) -> pd.Series:
    """Parse timestamps; tz-aware values are converted, naive ones are taken as local."""
    def _one(value: object):
        if value is None or (isinstance(value, float) and pd.isna(value)):
            return pd.NaT
        try:
            ts = pd.Timestamp(value)
        except (ValueError, TypeError):
            return pd.NaT
        if ts is pd.NaT:
            return pd.NaT
        if ts.tzinfo is None:
            return ts.tz_localize(LOCAL_TIMEZONE)
        return ts.tz_convert(LOCAL_TIMEZONE)

    return pd.to_datetime(series.map(_one), errors="coerce").dt.tz_convert(LOCAL_TIMEZONE) \
        if len(series) else pd.Series(pd.DatetimeIndex([], tz=LOCAL_TIMEZONE))


def bands_for_series(local_ts: pd.Series) -> pd.Series:
    hours = local_ts.dt.hour
    out = pd.Series(index=local_ts.index, dtype="object")
    for band, (start, end) in TIME_BAND_HOURS.items():
        out[(hours >= start) & (hours < end)] = band
    return out
