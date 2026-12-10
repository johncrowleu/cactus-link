"""Compatibility entry point for current scanner acceptance test."""
from pathlib import Path
import runpy
runpy.run_path(str(Path(__file__).with_name('browser-scanner-v44.py')),run_name='__main__')
