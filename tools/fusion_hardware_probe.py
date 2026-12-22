#!/usr/bin/env python3
"""Report Fusion hardware capabilities as JSON (read-only; safe to run anywhere)."""
import json
import os
import platform
import shutil
import sys

out = {
    'machine': platform.machine(), 'system': platform.system(), 'python': sys.version.split()[0],
    'cpuCount': os.cpu_count(), 'node': shutil.which('node') or '',
}
try:
    import torch
    out['torch'] = torch.__version__
    out['cudaAvailable'] = bool(torch.cuda.is_available())
    out['cudaDevices'] = []
    if out['cudaAvailable']:
        for i in range(torch.cuda.device_count()):
            p = torch.cuda.get_device_properties(i)
            out['cudaDevices'].append({
                'index': i, 'name': p.name, 'totalMiB': round(p.total_memory / 1048576, 1),
                'computeCapability': f'{p.major}.{p.minor}',
            })
    out['xpuAvailable'] = bool(hasattr(torch, 'xpu') and torch.xpu.is_available())
    out['xpuDevices'] = []
    if out['xpuAvailable']:
        for i in range(torch.xpu.device_count()):
            out['xpuDevices'].append({'index': i, 'name': torch.xpu.get_device_name(i)})
    out['mpsAvailable'] = bool(hasattr(torch.backends, 'mps') and torch.backends.mps.is_available())
    try:
        out['cpuCapability'] = torch.backends.cpu.get_cpu_capability()
    except Exception:
        out['cpuCapability'] = None
    out['backends'] = [name for name, ok in (
        ('cuda/rocm', out['cudaAvailable']), ('xpu', out['xpuAvailable']),
        ('mps', out['mpsAvailable']), ('cpu', True)) if ok]
except Exception as e:
    out['torchError'] = str(e)
    out['backends'] = ['cpu']
print(json.dumps(out, ensure_ascii=False))
