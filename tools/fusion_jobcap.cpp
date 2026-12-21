// Fusion CPU limiter (Windows Job Object, no admin).
// Usage: fusion_jobcap.exe --percent 95 [--report file] -- command [args...]
// Creates a Job Object with a HARD CPU-rate cap, starts the command suspended,
// assigns it to the job, then resumes it. Every descendant inherits the job, so
// the aggregate CPU of the whole Fusion worker stays within the requested cap.
// The cap is a percentage of total logical processor capacity (100 = all cores).
#ifdef _WIN32
#include <windows.h>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

static std::wstring quoteArg(const std::wstring& arg) {
  if (!arg.empty() && arg.find_first_of(L" \t\n\v\"") == std::wstring::npos) return arg;
  std::wstring out = L"\"";
  size_t backslashes = 0;
  for (wchar_t c : arg) {
    if (c == L'\\') { ++backslashes; continue; }
    if (c == L'"') {
      out.append(backslashes * 2 + 1, L'\\');
      out.push_back(L'"');
      backslashes = 0;
    } else {
      out.append(backslashes, L'\\');
      backslashes = 0;
      out.push_back(c);
    }
  }
  out.append(backslashes * 2, L'\\');
  out.push_back(L'"');
  return out;
}

static void writeReport(const std::wstring& path, int percent, DWORD childPid) {
  if (path.empty()) return;
  HANDLE f = CreateFileW(path.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f == INVALID_HANDLE_VALUE) return;
  char buf[256];
  int n = std::snprintf(buf, sizeof(buf), "enforced=1\npercent=%d\nchildPid=%lu\n", percent, (unsigned long)childPid);
  DWORD written = 0;
  WriteFile(f, buf, (DWORD)n, &written, nullptr);
  CloseHandle(f);
}

static void writeStats(const std::wstring& path, HANDLE job, ULONGLONG startTick) {
  if (path.empty()) return;
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION acct{};
  if (!QueryInformationJobObject(job, JobObjectBasicAccountingInformation, &acct, sizeof(acct), nullptr)) return;
  HANDLE f = CreateFileW(path.c_str(), GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f == INVALID_HANDLE_VALUE) return;
  const unsigned long long cpu100ns = (unsigned long long)acct.TotalUserTime.QuadPart + (unsigned long long)acct.TotalKernelTime.QuadPart;
  char buf[384];
  int n = std::snprintf(buf, sizeof(buf), "cpuTime100ns=%llu\nwallMs=%llu\nactiveProcesses=%lu\ntotalProcesses=%lu\n",
                        cpu100ns, (unsigned long long)(GetTickCount64() - startTick),
                        (unsigned long)acct.ActiveProcesses, (unsigned long)acct.TotalProcesses);
  DWORD written = 0;
  WriteFile(f, buf, (DWORD)n, &written, nullptr);
  CloseHandle(f);
}

int wmain(int argc, wchar_t** argv) {
  int percent = 95;
  std::wstring report, stats;
  int commandStart = -1;
  for (int i = 1; i < argc; ++i) {
    std::wstring a = argv[i];
    if (a == L"--percent" && i + 1 < argc) percent = _wtoi(argv[++i]);
    else if (a == L"--report" && i + 1 < argc) report = argv[++i];
    else if (a == L"--stats" && i + 1 < argc) stats = argv[++i];
    else if (a == L"--") { commandStart = i + 1; break; }
    else { std::fwprintf(stderr, L"fusion_jobcap: unknown argument %ls\n", a.c_str()); return 64; }
  }
  if (commandStart < 0 || commandStart >= argc) {
    std::fwprintf(stderr, L"usage: fusion_jobcap --percent N [--report FILE] -- command [args...]\n");
    return 64;
  }
  if (percent < 1 || percent > 100) { std::fwprintf(stderr, L"fusion_jobcap: percent must be 1..100\n"); return 64; }

  HANDLE job = CreateJobObjectW(nullptr, nullptr);
  if (!job) { std::fwprintf(stderr, L"fusion_jobcap: CreateJobObject failed (%lu)\n", GetLastError()); return 70; }

  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof(limits))) {
    std::fwprintf(stderr, L"fusion_jobcap: SetInformationJobObject(limits) failed (%lu)\n", GetLastError());
    CloseHandle(job); return 71;
  }
  JOBOBJECT_CPU_RATE_CONTROL_INFORMATION cpu{};
  cpu.ControlFlags = JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP;
  cpu.CpuRate = (DWORD)percent * 100; // 1..10000 = 0.01% units
  if (!SetInformationJobObject(job, JobObjectCpuRateControlInformation, &cpu, sizeof(cpu))) {
    std::fwprintf(stderr, L"fusion_jobcap: CPU rate cap rejected (%lu)\n", GetLastError());
    CloseHandle(job); return 72;
  }

  std::wstring cmd;
  for (int i = commandStart; i < argc; ++i) {
    if (!cmd.empty()) cmd.push_back(L' ');
    cmd += quoteArg(argv[i]);
  }
  std::vector<wchar_t> mutableCmd(cmd.begin(), cmd.end());
  mutableCmd.push_back(L'\0');
  STARTUPINFOW si{};
  si.cb = sizeof(si);
  PROCESS_INFORMATION pi{};
  const ULONGLONG startTick = GetTickCount64();
  if (!CreateProcessW(nullptr, mutableCmd.data(), nullptr, nullptr, TRUE, CREATE_SUSPENDED,
                      nullptr, nullptr, &si, &pi)) {
    std::fwprintf(stderr, L"fusion_jobcap: CreateProcess failed (%lu)\n", GetLastError());
    CloseHandle(job); return 73;
  }
  if (!AssignProcessToJobObject(job, pi.hProcess)) {
    DWORD err = GetLastError();
    std::fwprintf(stderr, L"fusion_jobcap: AssignProcessToJobObject failed (%lu)\n", err);
    TerminateProcess(pi.hProcess, 74);
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess); CloseHandle(job);
    return 74;
  }
  writeReport(report, percent, pi.dwProcessId);
  ResumeThread(pi.hThread);
  CloseHandle(pi.hThread);
  for (;;) {
    const DWORD waited = WaitForSingleObject(pi.hProcess, 400);
    writeStats(stats, job, startTick);
    if (waited == WAIT_OBJECT_0) break;
  }
  writeStats(stats, job, startTick);
  DWORD code = 0;
  GetExitCodeProcess(pi.hProcess, &code);
  CloseHandle(pi.hProcess);
  CloseHandle(job);
  return (int)code;
}
#else
#include <cstdio>
int main() { std::fprintf(stderr, "fusion_jobcap is Windows-only\n"); return 2; }
#endif
