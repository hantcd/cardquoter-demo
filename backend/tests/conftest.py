import os
import sys
from pathlib import Path

os.environ["SAMPLE_MODE"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
