#!/bin/sh
set -eu
python_dir=/opt/emoi-audio-python
export PYTHONHOME="$python_dir"
export LD_LIBRARY_PATH="$python_dir/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
exec "$python_dir/bin/python3.10" "$@"
