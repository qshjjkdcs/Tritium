#pragma once

#if defined(__linux__)
#include <sys/mman.h>
#endif
#include <cstdlib>

namespace Util {

  inline void* allocAlign(size_t size) {
#if defined(__linux__)
    constexpr size_t align = 2 * 1024 * 1024;
#else
    constexpr size_t align = 4096;
#endif
    size = ((size + align - 1) / align) * align; // not actually required
#if defined(_WIN32)
    void* result = _aligned_malloc(size, align);
#else
    void* result = nullptr;
    if (posix_memalign(&result, align, size) != 0) result = nullptr;
#endif
#if defined(__linux__)
    if (result) madvise(result, size, MADV_HUGEPAGE);
#endif
    return result;
  }

  inline void freeAlign(void* ptr) {
#if defined(_WIN32)
    _aligned_free(ptr);
#else
    free(ptr);
#endif
  }
}
