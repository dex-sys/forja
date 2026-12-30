"""The bridge as it ships, but offering this computer: CI has no phone. Only for the tests."""

import importlib.util
import os
import sys

spec = importlib.util.spec_from_file_location("bridge", sys.argv[1])
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)
bridge.MAX_MEMORY = int(os.environ.get("FORJA_TEST_MAX_MEMORY", bridge.MAX_MEMORY))
bridge.main(lambda device: device.type == "local")
