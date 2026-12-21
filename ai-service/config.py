import os
from pathlib import Path

from dotenv import load_dotenv

BASE = Path(__file__).resolve().parent
load_dotenv(BASE / ".env")

INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", "")
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GROQ_MODEL = os.getenv("GROQ_MODEL") or "openai/gpt-oss-120b"
GROQ_BASE_URL = os.getenv("GROQ_BASE_URL") or None  # Only needed for tests or a proxy.
MODEL_DIR = BASE / "models"
DATASET_DIR = BASE / "datasets"
